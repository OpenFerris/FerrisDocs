---
title: El contrato WIT
description: El world ferris-app, las dieciocho interfaces, los nueve exports, el descriptor con `declarations`, los tipos fundamentales y la regla de compatibilidad.
---

El contrato es un fichero WIT con una versión de paquete y un world. Todo lo
demás —tu lenguaje, tu runtime, tu estructura de proyecto— es indiferente.

```wit
package ferris:framework@0.4.0;

world ferris-app {
    use types.{error, request, response, stream-event};
    use descriptor.{descriptor};

    import types;
    import data;
    import schema;
    import http;
    import streams;
    import datagrams;
    import dns;
    import platform;
    import config;
    import cache;
    import jobs;
    import pki;
    import process;
    import events;
    import descriptor;

    export describe: async func() -> result<descriptor, error>;
    export handle-request: async func(route-id: string, req: request) -> result<response, error>;
    export doctype-event: async func(event: string, doctype: string, name: string, data: string) -> result<_, error>;
    export handle-stream: async func(stream-id: string, chunk: list<u8>) -> result<list<u8>, error>;
    export handle-stream-event: async func(stream-id: string, event: stream-event) -> result<_, error>;
    export handle-datagram: async func(stream-id: string, data: list<u8>, peer: string) -> result<list<u8>, error>;
    export handle-job: async func(job-type: string, payload: string) -> result<string, error>;
    export ui-asset: async func(path: string) -> result<list<u8>, error>;
    export ui-widget: async func(widget: string, params: list<tuple<string, string>>) -> result<string, error>;
}
```

El paquete declara **dieciocho interfaces** y el world importa quince: las tres
restantes (`descriptor-data`, `descriptor-ui`, `descriptor-network`) las compone
la interfaz `descriptor` que devuelve `describe()`. Las **63 funciones** de esas
quince interfaces son `async func`, igual que los nueve exports: el guest espera
cada llamada importada.

## Las dieciocho interfaces

| Interfaz | Qué aporta | Importada | Capacidad |
|---|---|---|---|
| `types` | vocabulario común: `error`, `capability`, `http-policy`, TLS, `route-auth` | sí | — |
| `data` | documentos, listas, escrituras, agregados, naming, metadatos y `call` | sí | `docstore-read`, `docstore-write`, `schema` |
| `schema` | declaración de un DocType completo desde JSON | sí | `schema` |
| `http` | `send`: una petición saliente bajo política | sí | `http`, `http-unrestricted` |
| `streams` | `connect`, `listen`, `send`, `close`, `describe`, `read-state`, `write-state` | sí | `streams`, `streams-listen`, `tls-server` |
| `datagrams` | `udp-connect`, `udp-listen`, `udp-send`, `udp-close`, `raw-open`, `raw-send`, `raw-close` | sí | `udp`, `raw-sockets` |
| `dns` | `serve`, `update`, `stop` de una zona autoritativa | sí | `dns-server` |
| `platform` | `current-user`, `can`, `grants`, `features`, `context`, `log` | sí | — |
| `config` | `get`, `set`, `%list`, `delete` de claves no secretas | sí | `config` |
| `cache` | `get`, `set`, `delete`, `clear` de una caché efímera por app | sí | — |
| `jobs` | `schedule`, `enqueue`, `enqueue-id`, `status`, `cancel`, `%list` | sí | `scheduler` |
| `pki` | `sign`, `ca`, `revoke`, `is-revoked` con la CA del host | sí | `pki` |
| `process` | `run`, `spawn`, `wait`, `kill` de programas del mundo | sí | `process` |
| `events` | `publish` a un canal declarado y `notify` a un destinatario | sí | `pubsub`, `notifications` |
| `descriptor-data` | records `doctype`, `field`, `field-config` e `index` | no | — |
| `descriptor-ui` | `doc-view`, temas, navegación, métodos, `form-view`, widgets, dashboards, web y `config-item` | no | — |
| `descriptor-network` | `route` y `route-kind` | no | — |
| `descriptor` | `declaration` y el record que devuelve `describe()` | sí | — |

Las interfaces se declaran siempre para que el contrato sea estático, pero un
host puede estar compilado sin un vertical (realtime, jobs, email…).
`platform::features()` dice qué contiene el binario que te ejecuta; llamar a una
superficie ausente produce la variante tipada `unsupported` (o `unimplemented`
cuando no existe implementación alguna).

### Documentos, ciclo de vida y metadata

`data` no solo lee y escribe documentos: expone el ciclo de vida y la metadata
completa para que una app no tenga que adivinar la forma de un DocType.

| Función | Para qué |
|---|---|
| `list`/`get`/`count`/`aggregate` | consultas tipadas y agregados (`list` acepta `or-groups` y `search`) |
| `list-json` | el JSON de `POST /api/resource/<doctype>/list`: grupos OR, `search`, orden y paginación por el mismo motor |
| `write`/`apply` | crear, actualizar, upsert y borrar (una transacción en el batch) |
| `next-name` | reservar el siguiente valor de una serie |
| `rename` | mover la clave primaria con `before-rename`/`after-rename` |
| `set-status` | `submit`, `cancel` o `amend` con las mismas reglas que la ruta REST |
| `meta` | la metadata **efectiva** en JSON: campos, layout, `virtual`, `allow-on-submit`, naming, vistas, actions, links y permission types |
| `field-types` | el vocabulario canónico de fieldtypes |
| `doctypes` | todos los DocType conocidos por el registro |
| `call` | ejecutar el handler siguiente en la cadena de overrides |

`list` es `%list` en el WIT porque `list` es palabra reservada; el binding de tu
lenguaje decide el nombre (`list`, `list_`, …). `meta` es la vía para leer la
metadata efectiva sin hardcodear campos; el Desk usa la misma proyección en
`GET /api/doctype/meta/{doctype}`. Las operaciones nuevas son funciones, no
campos de un record, así que un guest compilado contra una versión anterior sigue
instanciando.

### Declarar un DocType completo

`descriptor-data.doctype` es el subconjunto cómodo que el host valida al cargar.
Si tu app necesita una propiedad que ese subconjunto no lleva (tipo de naming, una
vista guardada, `allow-on-submit`, `mask`, cambios rastreados, flags de impresión
por campo…), llama a `schema.declare-doctype(json)` **dentro de `describe()`**
con un JSON de `ferris_schema::DoctypeMeta` (la definición de registro; la
proyección de lectura es `data.meta`). Las propiedades ausentes toman su valor
por defecto; `name`, `fieldname` y `fieldtype` se validan antes de registrar:

```text
import schema;

// dentro de describe(): un import asíncrono, se espera
schema.declare-doctype(metadata-json).await?;
```

El nombre exacto y la forma de esperar la llamada los fija tu binding; en Rust
es `.await`. El host valida el JSON (fieldtypes canónicos, nombre no reservado,
propiedad exclusiva de la app) y lo registra antes de servir la primera
petición. Una declaración inválida falla `describe()`: no queda una app a medio
registrar.

## Los exports y los imports

Los nueve exports son `async func`, y también las 63 funciones importadas. El
host conduce cada export como una tarea concurrente del invitado y cada import
como una operación asíncrona que el guest espera, así que la implementación
puede suspenderse en E/S de WASI p3 sin bloquear al worker. En el guest, cada
import se espera (`.await` en Rust) en lugar de bloquear el hilo. El tipo de
*lift* forma parte del contrato: un export con lift síncrono no
encaja con la firma y, si bloquea una tarea p3, hace *trap*. En Rust,
`wit_bindgen::generate!` no lleva `async: true`; el WIT ya declara el lift de
exports e imports. El recorrido completo —incluidos los cuerpos en stream, el
target WASIp3 y la política de hilos— está en
[ejecución asíncrona e hilos](/apps/async-y-hilos/).

| Export | Contrato |
|---|---|
| `describe` | se llama al cargar; devuelve el `descriptor` |
| `handle-request` | una petición HTTP despachada con la política de su ruta |
| `doctype-event` | un punto del ciclo de vida de un DocType |
| `handle-stream` | un fragmento de bytes de un stream |
| `handle-stream-event` | `opened`, `closed` o `error` de un stream |
| `handle-datagram` | un datagrama UDP/raw/ICMP, con el peer que lo envió |
| `handle-job` | un trabajo con su `job-type` y su payload JSON |
| `ui-asset` | bytes de un asset servidos en `/plugins/<app>/asset/<path>` |
| `ui-widget` | HTML de un widget, que el host publica en `/plugins/<app>/widget/<name>` |

El host solo llama a los exports cuya superficie declaraste: sin rutas no hay
`handle-request`; sin DocTypes no hay `doctype-event`; sin widgets no hay
`ui-widget`.

## El descriptor: capacidades y `declarations`

`describe()` devuelve un único registro con tres campos:

```wit
record descriptor {
    capabilities: list<capability>,
    declarations: list<declaration>,
    version: option<string>,
}
```

`capabilities` es lo que la app pide; `declarations` es una **lista plana**
—no una sección por cada cosa— y el host la proyecta por tipo. Cada variante es
opcional: una app enumera solo lo que usa y la ausencia de un tipo es una sección
vacía, nunca un valor por defecto inventado.

| `declaration` | Qué monta |
|---|---|
| `route(route)` | un endpoint HTTP o un listener de stream |
| `doctype(doctype)` | un DocType con su subconjunto de schema |
| `theme(theme)` | una paleta de variables CSS |
| `folder(folder)` | un grupo de iconos en la rejilla del Desk |
| `workspace(workspace)` | una sección del sidebar |
| `method(method)` | un método en `/api/method/<name>`, o el override de uno existente |
| `form-view(form-view)` | el cuerpo del formulario de un DocType; el único slot de UI |
| `widget(widget-def)` | una definición en el catálogo global de widgets |
| `dashboard(dashboard)` | un tablero de instancias de widget |
| `website(website-route)` | una ruta del sitio público |
| `config(config-item)` | una clave de configuración no secreta |
| `locale(string)` | un idioma que la app traduce (BCP 47) |
| `asset(string)` | una ruta de asset same-origin |
| `subscription(string)` | un canal de pubsub al que publica |
| `auth-mode(route-auth)` | la autenticación por defecto de las rutas (ausente = `session`) |
| `http-policy(http-policy)` | la política HTTP saliente de toda la app |
| `tls-client(tls-client)` | los valores TLS salientes por defecto |
| `tls-server(tls-server)` | los valores TLS entrantes por defecto |
| `requires-app(app)` | una app que debe cargarse antes |

El detalle de cada record y su ejemplo completo están en
[descriptor y describe()](/apps/descriptor/).

## El host ejecuta; la app controla

| Superficie | La app controla | El host posee |
|---|---|---|
| HTTP (`http`) | método, URL, cabeceras y cuerpo | el socket, la política, los topes y los redirects |
| Streams (`streams`) | el framing y el protocolo | conecta, liga, negocia TLS y lee/escribe |
| UDP (`udp`) | el payload de cada datagrama y su respuesta | el descriptor, el bind y los límites |
| Raw/ICMP (`raw-sockets`) | la cabecera IP completa del paquete | el descriptor y la política |
| DNS (`dns-server`) | la zona: `origin`, registros y SOA | los sockets UDP+TCP, el puerto y las respuestas |
| Procesos (`process`) | programa, argumentos, entorno y `cwd` | el fork, las tuberías, el deadline y la limpieza |

Los datagramas entran por `handle-datagram(stream-id, data, peer)`: devuelves los
bytes que el host manda al mismo `peer`, o una lista vacía para descartar.
`streams::describe(id).protocol` dice `udp`, `raw` o `icmp`. `threads` es la única
capacidad sin función WIT: el guest usa su propio runtime y solo consulta
`platform::features()`/`grants()`. Es opt-in y la decide el artefacto, no el
descriptor: el runtime la trae apagada, el escáner rechaza memoria compartida o
átomos sin ella y el máximo compartido está topado. **Hoy ningún target de Rust
produce un componente threaded válido**, así que no es una capacidad
publicable; el detalle está en
[asincronía e hilos](/apps/async-y-hilos/#hilos-opt-in-y-decidido-por-el-artefacto).

Los puertos no se configuran por app: `port` `none`/`0` es inferido y
`streams::describe` lo reporta junto a `local-addr`/`remote-addr`. `dns::serve`
liga UDP y TCP en el mismo puerto (53 por defecto). `process::run`/`spawn`
capturan `stdout`/`stderr` y aplican `timeout-ms` (`0` = sin límite); `cwd` es
relativo a `/world` y no puede salir de él.

## Contexto de ejecución y log

`platform::context()` devuelve dónde y para quién corre la llamada. Es
**informativo y primordial**: no concede nada ni revela otro tenant.

```wit
record execution-context {
    site: string,                    // el tenant configurado por el host
    locale: string,                  // BCP 47 resuelto para el llamante (o el defecto)
    timezone: string,                // IANA resuelto para el llamante (o el defecto)
    request-id: option<string>,      // solo si la petición HTTP lo trae
}
```

El record se llama `execution-context` porque WIT comparte un único espacio de
nombres por interfaz y no puede existir junto a la función `context()`.

El `site` lo fija el host (nunca una cabecera del cliente). `locale` sale de
`accept-language`, `timezone` de `x-timezone`, y `request-id` de
`x-request-id`/`x-correlation-id`/`x-frappe-request-id`. En un job, un evento de
stream o cualquier llamada que no sea HTTP, `request-id` es `none`: el host no
lo inventa.

`platform::log(level, message)` escribe una línea en el `tracing` del host con
el nombre de tu app. Los niveles son exactamente `debug`, `info`, `warn` y
`error`; el mensaje no puede estar vacío ni superar 8 KiB. Un nivel desconocido,
un mensaje vacío o uno demasiado largo es `validation-failed`, nunca una línea
truncada o descartada en silencio. **Nunca escribas secretos, tokens o
contraseñas** en el mensaje: el texto lo decides tú.

`platform::current-user()` devuelve el usuario firmado (o el invitado anónimo) y
no pide capacidad. `platform::can(checks)` responde varias preguntas de permiso
en una llamada —una por `permission-check`, en orden—; sin `name` la pregunta es
sobre el DocType, con `name` es por fila y honra `if_owner`. `platform::grants()`
devuelve el `grant-set` efectivo para que la app ramifique en vez de provocar
fallos.

## Config, caché y trabajos

`config` guarda claves **no secretas** de la app (`get`, `set`, `%list`,
`delete`). Una clave declarada como `secret` es del operador: el guest recibe
`permission-denied` y sus propios secretos van en `/world/secrets/`.

`cache` es una caché de texto **efímera y primordial**, con namespace por app:

```wit
get:    async func(key: string) -> result<option<string>, error>;
set:    async func(key: string, value: string, ttl-seconds: option<u32>) -> result<_, error>;
delete: async func(key: string) -> result<bool, error>;
clear:  async func() -> result<_, error>;
```

| Límite | Valor | Al superarlo |
|---|---|---|
| clave | 256 bytes | `validation-failed` |
| valor | 64 KiB | `validation-failed` |
| `ttl-seconds` | 86 400 s (24 h); `none`/`0` = sin caducidad | `validation-failed` |
| entradas por app | 1 024 | se descarta la más antigua |
| bytes por app (clave + valor) | 4 MiB | se descarta la más antigua |

**No es Redis.** Vive en la memoria del proceso del host, no se comparte entre
procesos ni sobrevive a un reinicio.

`jobs` encola trabajo de un solo uso y registra cron. El worker vuelve a entrar
por `handle-job` con el `job-type` y el payload JSON.

```wit
schedule:   async func(payload: string) -> result<string, error>;
enqueue:    async func(job-type: string, payload: string) -> result<_, error>;
enqueue-id: async func(job-type: string, payload: string) -> result<string, error>;
status:     async func(job-id: string) -> result<job-state, error>;
cancel:     async func(schedule-id: string) -> result<_, error>;
%list:      async func() -> result<list<schedule-info>, error>;

record job-state {
    id: string,
    status: string,             // pending, queued, running, success, failed, …
    error: option<string>,      // el fallo del job, si lo hubo
}
```

El tipo debe ser `<tu-app>.<job>` (o un nombre sin prefijo en una instalación de
una sola app). `status` es más estricto: solo el dueño del prefijo `<app>.`
puede leer el job; el de otra app es `permission-denied`, un id inexistente es
`not-found` y un tipo sin prefijo no es consultable. Sin backend de cola,
`enqueue-id` y `status` fallan con `unsupported`: un id que no nombra ningún job
no es un éxito.

`pki` firma CSR con la CA del host (`sign`), entrega su certificado (`ca`) y
revoca por huella SHA-256 (`revoke`, `is-revoked`). La clave privada de la CA
nunca cruza al guest.

`events::publish(channel, event-type, payload)` publica en un canal que la app
debe haber declarado con `subscription`; `events::notify(to, channel, title,
message)` entrega por `email`, `push`, `in-app`, `webhook`, `sms` o `all`.

## DocTypes y campos virtuales

Una app puede aportar el proveedor de un DocType o de un campo virtual sin una
función WIT nueva. Declara el DocType con `"is_virtual": true` (o el campo con
`"virtual": true`) en `schema.declare-doctype` y responde en `handle-request` a
una ruta reservada:

| Ruta reservada | Cuándo la llama el host |
|---|---|
| `virtual-call` | cada `list`/`get`/`count`/`create`/`update`/`delete` del DocType virtual |
| `virtual-field` | cada lectura del campo virtual de `(doctype, field)` |
| `app-install` | tras copiar el world en `ferris app install` / `ferris site install-app` |
| `app-migrate` | en `ferris migrate` / `ferris site migrate` |
| `app-uninstall` | antes de `ferris app remove` / `ferris site uninstall-app` (best effort) |

Un `app-install`, `app-migrate` o `app-uninstall` no implementado se contesta
con `404` (o el `not-found` tipado) y el host sigue: una app compilada contra un
contrato anterior no deja de instalarse. La petición es `POST /<id>` con
`{"app","from_version","to_version"}`; un estado que no sea `2xx` hace fallar
install/migrate, mientras que uninstall solo lo registra.

El host registra el proveedor al cablear la app y rechaza un `route-id` que
declare esos nombres. `count` debe ser el total real ignorando `limit`/`offset`;
si no, la lista paginada mentiría en `total`. El detalle de la petición y la
respuesta está en [DocTypes virtuales](/conceptos/doctypes-virtuales/) y
[Campos virtuales](/conceptos/campos-virtuales/).

## Sustituir un método publicado

Una app no solo añade métodos: puede **reemplazar** uno que ya existe —el de una
base del framework o el de otra app—. Declara `method` con `overrides: true`
(la capacidad `overrides` es obligatoria) y el host no crea un método nuevo:
sustituye el handler de ese `name` en una cadena ordenada `base → apps`.

Desde el handler, `data::call(name, params)` ejecuta la implementación
**siguiente** de la cadena. Recibe y devuelve JSON, igual que el cuerpo de
`handle-request`. La llamada está limitada a tu propia entrada: un método que no
sobrescribes es `permission-denied` y no puedes reentrar en ti mismo.

## Tipos fundamentales

### `error`

Es el único canal de fallo. No hay excepciones ni códigos de estado inventados:
el host traduce el variante a un status HTTP sin leer el mensaje.

```wit
variant error {
    not-found(string),        // 404
    permission-denied(string),// 403
    validation-failed(string),// 422
    conflict(string),         // 409
    rate-limited(u32),        // 429, el número son segundos
    timeout(string),          // 504
    unsupported(string),      // 501, el host no puede servir esta forma
    unimplemented(string),    // 501, el host no tiene la superficie
    internal(string),         // 500
}
```

En `permission-denied` el texto es el **nombre kebab-case de la capacidad** que
falta, no un mensaje libre.

### `request` y `response`

```wit
record request {
    method: string,
    path: string,          // lo que sigue al prefijo; "/" para el prefijo mismo
    query: string,         // sin el "?"
    headers: list<tuple<string, string>>,
    body: stream<u8>,      // el guest lo lee; no es list<u8>
    client-identity: option<client-identity>,
}

record response {
    status: u16,
    headers: list<tuple<string, string>>,
    body: stream<u8>,      // el guest lo devuelve; no es list<u8>
}
```

Los nombres de cabecera llegan en minúsculas. `client-identity` solo aparece si
el host verificó un certificado de cliente; mapearlo a un dispositivo o a un
usuario es asunto tuyo.

La respuesta es `status`, `headers` y un `body` en stream. El host descarta
cabeceras hop-by-hop, `content-length` y las que posee el framework, y respeta
tu status. Los cuerpos del HTTP saliente (`http.request`/`http.response`) no
cambian: siguen siendo `list<u8>` bajo los topes de la política.

En Rust, el stream de respuesta se crea con `wit_stream::new::<u8>()` y se
escribe desde una tarea hija (`wit_bindgen::spawn_local`), no antes de devolver:
el host no lee el stream hasta que el export retorna, así que escribir todo y
luego devolver bloquea la llamada. El patrón completo y el límite de buffering
del host están en [ejecución asíncrona e hilos](/apps/async-y-hilos/#los-cuerpos-de-la-app-son-streams).

### `document`

```wit
record document {
    name: string,
    doctype: string,
    owner: string,
    docstatus: string,  // draft | submitted | cancelled
    data: string,      // el cuerpo del documento en JSON
}
```

`data` es siempre JSON, no un tipo generado por DocType. El límite es estable
aunque un DocType añada campos: tu app lee el JSON que pidió.

### `grant-set` y `capability`

`capability` es un enum de 22 valores (diez primordiales y doce específicas);
`grant-set` es la lista efectiva que devuelve `platform::grants()`. Las
capacidades se explican en [capacidades](/apps/capacidades/).

### `descriptor`

El registro raíz de `describe()`. Se documenta aparte, con un ejemplo completo,
en [descriptor](/apps/descriptor/).

## Compatibilidad

- **Misma versión de paquete.** El host enlaza las interfaces de
  `ferris:framework@0.4.0`. Un componente compilado contra un paquete
  incompatible no instancia: los nombres de import y export no coinciden.
  Desde `1.0.0`, un host de la misma major acepta componentes compilados contra
  una versión anterior; mientras Ferris esté en `0.x`, cada minor se trata como
  un contrato distinto y el componente se recompila.
- **Adiciones.** Desde `1.0.0` una minor añade superficie retrocompatible;
  `platform::features()` es una lista **abierta**: una entrada que no conoces es
  una feature nueva, no un error. Consulta
  [Versionado](/referencia/versionado/) para la regla completa.
- **Ningún éxito inventado.** Si una superficie no está compilada en el host, la
  llamada falla con la variante `unsupported` (o `unimplemented`). Es
  deliberadamente distinto de un error de la petición: aparece en logs y no se
  arregla reintentando.
- **Los nombres reservados son contrato.** Los route ids `plugins`, `api`,
  `virtual-call`, `virtual-field`, `app-install`, `app-migrate`,
  `app-uninstall` y `method:<name>` no los eliges tú; los asigna el host.

## Cómo leer el contrato de tu propio binario

```bash
wasm-tools component wit mi-app.wasm
```

Debe listar los imports de `ferris:framework` con la versión `0.4.0`, los nueve
exports y las 63 funciones importadas, todas con firmas `async`. Si aparece otro
paquete o faltan exports, el componente no es una app de Ferris aunque compile.

```bash
wasm-tools validate mi-app.wasm
```

La validación comprueba la estructura del componente, no la semántica de tu
código: un componente válido puede seguir devolviendo errores en cada llamada.

:::note[El WIT no es documentación opcional]
El host no decodifica JSON para descubrir tu superficie. `describe()` devuelve el
record tipado, y cada llamada cruza el límite con los tipos del contrato. Si un
tipo no está en el `.wit`, no existe.
:::

## Detalle de cada interfaz

| Quieres… | Lee |
|---|---|
| declarar DocTypes, rutas, métodos y UI | [descriptor](/apps/descriptor/) |
| saber qué te concede el host | [capacidades](/apps/capacidades/) |
| reaccionar a cambios de documentos | [ciclo de vida](/apps/ciclo-de-vida/) |
| leer y escribir documentos | [documentos](/apps/data/) |
| servir endpoints y páginas | [mundo, rutas y métodos](/apps/mundo-y-rutas/) |
| montar widgets y páginas | [UI extensions](/apps/ui-extensions/) |
