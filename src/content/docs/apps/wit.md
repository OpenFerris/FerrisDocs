---
title: El contrato WIT
description: El world ferris-app, las seis interfaces de importación, los nueve exports, los tipos fundamentales y la regla de compatibilidad.
---

El contrato es un fichero WIT con una versión de paquete y un world. Todo lo
demás —tu lenguaje, tu runtime, tu estructura de proyecto— es indiferente.

```wit
package ferris:framework@0.4.0;

world ferris-app {
    import types;
    import data;
    import schema;
    import io;
    import platform;
    import descriptor;

    export describe: func() -> result<descriptor, error>;
    export handle-request: func(route-id: string, req: http-request) -> result<response, error>;
    export doctype-event: func(event: string, doctype: string, name: string, data: string) -> result<_, error>;
    export handle-stream: func(stream-id: string, chunk: list<u8>) -> result<list<u8>, error>;
    export handle-stream-event: func(stream-id: string, event: stream-event) -> result<_, error>;
    export handle-datagram: func(stream-id: string, data: list<u8>, peer: string) -> result<list<u8>, error>;
    export handle-job: func(job-type: string, payload: string) -> result<string, error>;
    export ui-asset: func(path: string) -> result<list<u8>, error>;
    export ui-widget: func(widget: string, params: list<tuple<string, string>>) -> result<string, error>;
}
```

Ese bloque es el contrato entero desde el punto de vista del host: seis imports
que la app puede llamar y nueve exports que el host puede llamar.

## Las seis interfaces

| Interfaz | Qué aporta | Capacidad asociada |
|---|---|---|
| `types` | vocabulario común: `error`, `capability`, `http-policy`, TLS, `route-auth` | — |
| `data` | documentos, consultas, agregados, naming, metadatos y `call-method` | `docstore-read`, `docstore-write`, `schema` |
| `schema` | declaración de un DocType completo desde JSON | `schema` |
| `io` | HTTP saliente, streams, datagramas, DNS, `publish`, `notify` (`email`, `push`, `in-app`, `webhook`, `sms`, `all`) | `http`, `streams`, `streams-listen`, `udp`, `raw-sockets`, `dns-server`, `pubsub`, `notifications` |
| `platform` | usuario, permisos, contexto de ejecución, log, config, caché efímera, scheduler, PKI, procesos y detección de features | `config`, `scheduler`, `pki`, `process`, `threads` (contexto, log y caché no piden ninguna) |
| `descriptor` | la forma tipada de `describe()`; incluye `requires-apps` para el orden de carga | — |

Las interfaces se declaran siempre para que el contrato sea estático, pero un
host puede estar compilado sin un vertical (realtime, jobs, email…).
`platform::features()` dice qué contiene el binario que te ejecuta; llamar a una
superficie ausente produce la variante tipada `unsupported` (o
`unimplemented` cuando no existe implementación alguna).

### Documentos, ciclo de vida y metadata

`data` no solo lee y escribe documentos. La misma interfaz expone el ciclo de
vida y la metadata completa, para que una app no tenga que adivinar la forma de
un DocType:

| Función | Para qué |
|---|---|
| `list-docs`/`get-docs`/`count-docs`/`aggregate-docs` | consultas tipadas y agregados (`list-docs` acepta `or-groups` y `search`) |
| `list-docs-json` | el JSON de `POST /api/resource/<doctype>/list`: grupos OR, `search`, orden y paginación por el mismo motor |
| `write-doc`/`apply-ops` | crear, actualizar, upsert y borrar (una transacción en el batch) |
| `next-name` | reservar el siguiente valor de una serie |
| `rename-doc` | mover la clave primaria con `before-rename`/`after-rename` |
| `set-docstatus` | `submit`, `cancel` o `amend` con las mismas reglas que la ruta REST |
| `doctype-json` | la metadata completa: campos, layout, `virtual`, `allow-on-submit`, naming, vistas, actions, links y permission types |
| `field-types` | el vocabulario canónico de fieldtypes |
| `get-doctype`/`list-doctypes` | la forma básica y el catálogo |
| `call-method` | ejecutar el handler siguiente en la cadena de overrides |

`doctype-json` es la vía para leer la metadata efectiva sin hardcodear campos;
el Desk usa la misma proyección en `GET /api/doctype/meta/{doctype}`. Las
operaciones nuevas son funciones, no campos de un `record`, así que un guest
compilado contra una versión anterior sigue instanciando.

### Declarar un DocType completo

`descriptor.doctype` es el subconjunto cómodo que el host valida al cargar. Si
tu app necesita una propiedad que ese subconjunto no lleva (tipo de naming, una
vista guardada, `allow-on-submit`, `mask`, cambios rastreados, flags de impresión
por campo…), llama a `schema.declare-doctype(json)` **dentro de `describe()`**
con un JSON de `ferris_schema::DoctypeMeta` (la definición de registro; la
proyección de lectura es `data.doctype-json`). Las propiedades ausentes toman su
valor por defecto; `name`, `fieldname` y `fieldtype` se validan antes de
registrar:

```wit
import schema;

// dentro de describe():
schema.declare-doctype(metadata-json)?;
```

El host valida el JSON (fieldtypes canónicos, nombre no reservado, propiedad
exclusiva de la app) y lo registra antes de servir la primera petición. Una
declaración inválida falla `describe()`: no queda una app a medio registrar.

## Los nueve exports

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

## Sustituir un método publicado

Una app no solo añade métodos: puede **reemplazar** uno que ya existe —el de una
base del framework o el de otra app—. Declara el método con `overrides: true` en
`descriptor.methods` (la capacidad `overrides` es obligatoria) y el host no crea
un método nuevo: sustituye el handler del método con ese `name` en una cadena
ordenada `base → apps`.

Desde el handler, `data::call-method(name, params)` ejecuta la implementación
**siguiente** de la cadena: la base si tu app es la primera, o la app siguiente
si hay más de una. Recibe y devuelve JSON, igual que el cuerpo de
`handle-request`. La llamada está limitada a tu propia entrada: un método que no
sobrescribes es `permission-denied` y no puedes reentrar en ti mismo. Así una
app puede envolver un método publicado, no solo duplicarlo.

## El host ejecuta; la app controla

Las superficies nuevas siguen la misma regla: la app declara qué quiere y
controla el protocolo; el host posee el recurso.

| Superficie | La app controla | El host posee |
|---|---|---|
| UDP (`udp`) | el payload de cada datagrama y su respuesta | el descriptor, el bind y los límites |
| Raw/ICMP (`raw-sockets`) | la cabecera IP completa del paquete | el descriptor y la política |
| DNS (`dns-server`) | la zona: `origin`, registros y SOA | los sockets UDP+TCP, el puerto y las respuestas |
| Procesos (`process`) | programa, argumentos, entorno y `cwd` | el fork, las tuberías, el deadline y la limpieza |

Los datagramas entran por `handle-datagram(stream-id, data, peer)`: devuelves los
bytes que el host manda al mismo `peer`, o una lista vacía para descartar.
`stream-info.protocol` dice `udp`, `raw` o `icmp`. `threads` es la única capacidad
sin función WIT: el guest usa su propio runtime y solo consulta
`platform::features()`/`grants()`.

Los puertos no se configuran por app: `port` `none`/`0` es inferido y
`stream-describe` lo reporta junto a `local-addr`/`remote-addr`. `dns-serve` liga
UDP y TCP en el mismo puerto (53 por defecto). `platform::process-run` y
`process-spawn` capturan `stdout`/`stderr` y aplican `timeout-ms` (`0` = sin
límite); `cwd` es relativo a `/world` y no puede salir de él.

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
lo inventa. Úsalo para elegir idioma, formatear una fecha o correlacionar tu
propia traza con la petición.

`platform::log(level, message)` escribe una línea en el `tracing` del host con
el nombre de tu app. Los niveles son exactamente `debug`, `info`, `warn` y
`error`; el mensaje no puede estar vacío ni superar 8 KiB. Un nivel desconocido,
un mensaje vacío o uno demasiado largo es `validation-failed`, nunca una línea
truncada o descartada en silencio. El host añade el nombre de la app: no hace
falta repetirlo, y **nunca escribas secretos, tokens o contraseñas** en el
mensaje — el texto lo decides tú.

## Caché efímera por app

`platform` expone cuatro funciones de caché de texto. El namespace es la app:
una clave escrita por una app es invisible para las demás y el host nunca
devuelve el valor de otra. El valor es texto libre —JSON es el caso habitual— y
el host no lo interpreta.

```wit
cache-get: func(key: string) -> result<option<string>, error>;
cache-set: func(key: string, value: string, ttl-seconds: option<u32>) -> result<_, error>;
cache-delete: func(key: string) -> result<bool, error>;
cache-clear: func() -> result<_, error>;
```

Es **primordial**: está disponible desde que la app se instancia, como
`current-user` o `features`, y no añade una variante al enum `capability` (un
cambio de cable incompatible con los guests ya compilados). Su frontera es el
namespace de la app más los topes, no un grant.
**No es Redis.** Vive en la memoria del proceso del host, no se comparte entre
procesos ni sobrevive a un reinicio; úsala para resultados memoizados y estado
corto, nunca para datos que deban persistir o ser visibles desde otra instancia.

| Límite | Valor | Al superarlo |
|---|---|---|
| clave | 256 bytes | `validation-failed` |
| valor | 64 KiB | `validation-failed` |
| `ttl-seconds` | 86 400 s (24 h); `none`/`0` = sin caducidad | `validation-failed` |
| entradas por app | 1 024 | se descarta la más antigua |
| bytes por app (clave + valor) | 4 MiB | se descarta la más antigua |

La limpieza es perezosa: una lectura de una clave caducada la elimina, y cada
escritura purga primero las caducadas de esa app. Cuando aun así no cabe, el host
descarta la entrada más antigua, así que `cache-set` nunca falla por falta de
espacio. `cache-delete` devuelve `true` solo si la clave existía y no había
caducado; `cache-clear` vacía únicamente el namespace de quien llama.

## Jobs y su estado

Una app encola trabajo de un solo uso con `platform::enqueue-job` (compatibilidad)
o `platform::enqueue-job-id`, que devuelve el id real asignado por la cola. El
worker vuelve a entrar por `handle-job` con el `job-type` y el payload JSON.

```wit
enqueue-job:    func(job-type: string, payload: string) -> result<_, error>;
enqueue-job-id: func(job-type: string, payload: string) -> result<string, error>;
job-status:     func(job-id: string) -> result<job-state, error>;

record job-state {
    id: string,
    status: string,             // pending, queued, running, success, failed, …
    error: option<string>,      // el fallo del job, si lo hubo
}
```

El tipo debe ser `<tu-app>.<job>` (o un nombre sin prefijo en una instalación de
una sola app, igual que `enqueue-job`). `job-status` es más estricto: solo el
dueño del prefijo `<app>.` puede leer el job; el de otra app es
`permission-denied`, un id inexistente es `not-found` y un tipo sin prefijo no
es consultable. Sin backend de cola, `enqueue-job-id` y `job-status` fallan con
`unsupported`: un id que no nombra ningún job no es un éxito.

## DocTypes y campos virtuales

Una app puede aportar el proveedor de un DocType o de un campo virtual sin una
función WIT nueva. Declara el DocType con `"is_virtual": true` (o el campo con
`"virtual": true`) y responde en `handle-request` a una ruta reservada:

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

### `http-request` y `http-response`

```wit
record http-request {
    method: string,
    path: string,          // lo que sigue al prefijo; "/" para el prefijo mismo
    query: string,         // sin el "?"
    headers: list<tuple<string, string>>,
    body: list<u8>,
    client-identity: option<client-identity>,
}
```

Los nombres de cabecera llegan en minúsculas. `client-identity` solo aparece si
el host verificó un certificado de cliente; mapearlo a un dispositivo o a un
usuario es asunto tuyo.

La respuesta es `status`, `headers` y `body`. El host descarta cabeceras
hop-by-hop, `content-length` y las que posee el framework, y respeta tu status.

### `doc`

```wit
record doc {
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
  `page`, `virtual-call`, `virtual-field`, `app-install`, `app-migrate`,
  `app-uninstall` y `method:<name>` no los eliges tú; los asigna el host.

## Cómo leer el contrato de tu propio binario

```bash
wasm-tools component wit mi-app.wasm
```

Debe listar los imports de `ferris:framework` con la versión `0.4.0` y los nueve
exports. Si aparece otro paquete o faltan exports, el componente no es una app de
Ferris aunque compile.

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
