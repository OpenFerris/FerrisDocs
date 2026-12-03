---
title: Capacidades
description: Las nueve capacidades primordiales, las doce específicas, cómo se piden y se aprueban, qué devuelve permission-denied y quién posee los sockets, los procesos y los certificados.
---

Una **capacidad** es un permiso sobre la app, no sobre una persona. Decide si la
app puede *llamar* a un import. Después, el host decide además qué filas ve el
usuario que actúa. Las dos comprobaciones son independientes y ambas obligatorias.

En el contrato `0.4.0` todos los imports son `async func`: las llamadas de los
ejemplos (`platform::grants()`, `platform::features()`, …) se esperan en el guest
(`.await` en Rust).

No hay perfiles ni una segunda tabla de aprobación para lo primordial. Una
capacidad **específica** añade un paso: el operador la aprueba en `grants.toml`.
La app no puede autoconcederse ni una ni otra.

## Primordiales — siempre concedidas

Están desde que la app se instancia. No hace falta declararlas (listarlas es
redundante pero inocuo), no se configuran y no se pueden retirar:

| Capacidad | Qué abre |
|---|---|
| `routes` | declarar rutas y recibirlas en `handle-request` |
| `http` | HTTP saliente bajo `http-policy` y los topes del host |
| `docstore-read` | `data::list`, `get`, `count`, `aggregate`, metadatos |
| `docstore-write` | `data::write`, `apply`, `next-name` |
| `filesystem` | el mundo propio, `<wasm_dir>/<app>/` montado en `/world` |
| `config` | claves de configuración no secretas de la app |
| `scheduler` | `jobs::schedule`, `enqueue`, `enqueue-id`, `status`, `cancel`, `%list` |
| `notifications` | `events::notify` |
| `pubsub` | `events::publish` en los canales declarados |

El guest recibe WASI preview 2 para reloj, random y stdio; `wasi:filesystem` solo se enlaza con el world montado, así que `std::fs` ve `/world` y nada más. Los sockets no se enlazan: toda la red pasa por `http`, `streams`, `datagrams` y `dns`.

`filesystem` es primordial porque el montaje se resuelve al **instanciar**, antes
de que `describe()` pueda ejecutarse. Si dependiera de una declaración, ninguna
app tendría mundo. El preopen es el límite, no un flag posterior.

La **caché efímera** (`cache::get/set/delete/clear`) es primordial:
está disponible desde que la app se instancia, sin declararla y sin aprobación
del operador. No añade una variante al enum `capability` —eso sería un cambio de
cable incompatible con los guests ya compilados— ni aparece en `grants()`; su
frontera es el namespace de la app y sus topes (256 bytes de clave, 64 KiB de
valor, 24 h de TTL, 1 024 entradas y 4 MiB por app), no un permiso. No es Redis:
vive en la memoria del proceso y no sobrevive a un reinicio. Se documenta en
[el contrato WIT](/apps/wit/#config-caché-y-trabajos).

## Específicas — declarar y aprobar

Se piden en `describe().capabilities` y el operador las aprueba al instalar:

```bash
ferris app install apps/mi-app --yes
ferris app install apps/mi-app --grant tls-client --grant process
```

La aprobación queda en `grants.toml`, junto al manifiesto; el host comprueba la
declaración **y** el grant. Sin `grants.toml`, o con una capacidad no aprobada,
la llamada falla con `permission-denied` nombrando la app y el archivo que el
host buscó. `ferris app list` muestra lo aprobado.

| Capacidad | Qué amplía |
|---|---|
| `http-unrestricted` | ignora `allowed-hosts` y `allow-private`; conserva tamaño, timeout y redirects |
| `tls-client` | TLS saliente con certificado de cliente, CA propia, SNI y ALPN |
| `tls-server` | servir TLS/mTLS con el material de la app |
| `streams` | abrir streams salientes y recibir los entrantes aceptados |
| `streams-listen` | bindear un listener propio (`streams::listen`) |
| `overrides` | sustituir un método existente (base del host u otra app) |
| `pki` | firmar CSR con la CA del host, leer su certificado, revocar lo propio |
| `udp` | abrir sockets UDP (`datagrams::udp-connect`, `udp-listen`) y recibir datagramas |
| `dns-server` | servir una zona autoritativa (`dns::serve`) sobre UDP y TCP |
| `raw-sockets` | abrir sockets raw/ICMP (`datagrams::raw-open`) y construir paquetes enteros |
| `process` | ejecutar programas del mundo (`process::run`/`spawn`) |
| `threads` | usar los hilos del propio guest (propuesta threads de WebAssembly) |

```wit
// En describe()
capabilities: [tls-client, overrides, pki],
```

`tls-server` y `streams-listen` abren puertos del host; por eso quedan visibles en
`/plugins/<app>` y en el log al instalar la app. `tls-client` y `http-unrestricted`
son concesiones de **egreso**: el operador también puede limitarlas con la
política del host.

## Datagramas, DNS, raw, procesos e hilos

Las capacidades específicas de red y ejecución siguen la regla de
siempre: **el host ejecuta; la app controla**. La app declara la capacidad,
decide el protocolo y el payload; el host posee el descriptor, el socket, el
proceso y los límites. Ninguna de ellas se configura por app en el operador.

| Capacidad | La app controla | El host posee |
|---|---|---|
| `udp` | cada datagrama y su respuesta | el socket, el bind, el tamaño y los timeouts |
| `dns-server` | la zona: `origin`, registros y `soa` | los sockets UDP y TCP, el puerto y las respuestas |
| `raw-sockets` | las cabeceras IP del paquete completo | el descriptor y la política de egress |
| `process` | programa, argumentos, entorno, `cwd` y `stdin` | el fork, las tuberías, el deadline y la limpieza |
| `threads` | los hilos del propio guest | solo reporta si el motor los soporta |

`udp` y `raw-sockets` reciben los datagramas en `handle-datagram`, nunca en
`handle-stream`:

```wit
// Un datagrama entra con su peer; los bytes devueltos salen al mismo peer.
export handle-datagram: async func(stream-id: string, data: list<u8>, peer: string)
    -> result<list<u8>, error>;
```

`streams::describe(id).protocol` dice `udp`, `raw` o `icmp`, y
`local-addr`/`remote-addr` el par efectivo. En un socket raw la app construye la
cabecera IP completa; el host solo mueve los bytes y aplica sus topes.

`dns-server` es la excepción deliberada: la app entrega la zona y **nunca ve una
consulta ni un socket**. El host contesta las preguntas con los registros
declarados, liga UDP y TCP en el mismo puerto (53 por defecto) y aplica
`dns::update` de forma atómica.

`process` ejecuta programas que viven en el mundo de la app, sin shell: los
argumentos llegan literales y el entorno es el declarado (el host añade solo
`PATH` y un `HOME` dentro del directorio de trabajo temporal). `process::run`
espera y devuelve `stdout`/`stderr` capturados; `process::spawn`/`wait`/`kill`
cubren el ciclo largo. Un proceso que supera el tope de salida se mata y la
llamada falla con `validation-failed` nombrando el tope: nunca se trunca en
silencio.

`threads` no tiene función WIT: el guest arranca sus hilos con su runtime y el
host solo lo anuncia en `platform::features()` y `platform::grants()`. Si el
motor no soporta la propuesta, la entrada no aparece y la capacidad no se
concede.

### Puertos y configuración

Los puertos y direcciones no se configuran por app: cada llamada lleva
`address`/`port`, `none`/`0` significa **inferido** y `streams::describe` reporta
el par efectivo. `dns::serve` usa 53 cuando el host puede ligarlo y un puerto
inferido en caso contrario; `0` siempre pide uno inferido. No existe una tabla
de límites por app: los topes globales del host se aplican a todas por igual, así
que una app nueva no necesita una treintena de parámetros para arrancar.

## `permission-denied` nombra la capacidad

Una llamada fuera de la concesión devuelve:

```wit
permission-denied("http-unrestricted")
```

El texto es el nombre kebab-case de la capacidad, no un mensaje libre. El host lo
traduce a **403**. Si el grant existe en la declaración pero falta la aprobación,
el mensaje nombra `grants.toml` y la app. Ramifica sobre `platform::grants()` en
lugar de probar llamadas y capturar fallos:

```text
grant-set = platform::grants()
puede_pki = "pki" in grant-set.capabilities
```

`grants()` responde «¿qué declaró esta app, más lo primordial?». No responde
«¿qué aprobó el operador?»: una capacidad específica puede aparecer en la lista y
aun así ser denegada si no está en `grants.toml`. Para la aprobación, mira
`ferris app list` o el archivo. Para saber qué compiló el host, hay otra llamada.

## `platform::features()` no es una concesión

| Pregunta | Responde | Significado |
|---|---|---|
| `platform::grants()` | ¿qué puede esta app? | la concesión efectiva |
| `platform::features()` | ¿qué compiló este host? | qué superficies existen |

Una app necesita **las dos**. `features()` devuelve nombres como `api`, `web`,
`realtime`, `jobs`, `scheduler`, `email`, `files`, `print`, `report`,
`integrations`, `wasm` y `full`, ordenados. La lista es abierta: una
entrada desconocida es una feature nueva, no un error.

```text
features = platform::features()
puede_pki = "pki" in platform::grants().capabilities
```

Cuando el host no compiló el subsistema, la superficie no existe: llamarla
devuelve la variante tipada `unsupported` (o `unimplemented` si no hay
implementación alguna). Es la señal de «este binario no tiene la superficie»,
deliberadamente distinta de un error de la petición.

## El host es el dueño del socket

La app **nunca** resuelve un nombre, abre un socket ni hace un handshake. Declara
política y material; el host conecta:

```wit
record http-policy {
    allowed-hosts: list<string>,   // host exacto o "*.sufijo"; vacío = cualquiera
    allow-private: bool,           // loopback, RFC 1918, link-local
    max-body: option<u64>,
    timeout-ms: option<u32>,
    redirects: redirect-policy,    // none | limited(u8) | follow
    allow-credentials: bool,       // reenvía Authorization/Cookie
}
```

La política efectiva es la **más estricta** entre la declaración de la app, la de
la llamada concreta y los topes del host. Una llamada solo puede endurecer, nunca
ampliar. `max-body`, `timeout-ms` y `redirects` no se eluden ni con
`http-unrestricted`.

Lo mismo vale para TLS: el material tiene dos formas.

```wit
variant tls-material {
    pem(string),      // inline; el host lo redacta en toda proyección JSON
    secret(string),   // ruta dentro del mundo, p. ej. "secrets/client.pem"
}
```

`secret` es la forma recomendada para cualquier clave privada: rota sin un nuevo
`describe()`, no aparece en `/plugins/<app>` y el fichero vive en tu mundo, que es
tuyo.

:::danger[`verify: false` necesita `http-unrestricted`]
Desactivar la verificación del par es ampliar un límite de seguridad. Sin
`http-unrestricted`, la llamada es `permission-denied`, aunque tengas
`tls-client`.
:::

## Las claves `secret` son del operador

Una clave declarada con `config-item.value-type = "secret"` no se puede leer ni
escribir desde el guest:

```wit
permission-denied("config key `route.ingest.token` is `secret`")
```

El host la resuelve él mismo cuando la necesita (material TLS detrás de
`tls-material.secret`). Los secretos **de la app** van en `/world/secrets/`, que
es su propio directorio y no pasa por la configuración.

## Qué no hace una capacidad

- No salta los permisos por rol: una lectura que el usuario no puede hacer sigue
  siendo `permission-denied` con `docstore-read`.
- No añade un vertical al binario: `print` en `grants()` no crea la superficie si
  `features()` no lo lista.
- No autoriza a otra app: cada concesión está ligada a la app que la declaró.
- No es un secreto: `/plugins/<app>` publica las capacidades declaradas.

## Comprobarlo

```bash
curl -s localhost:8000/plugins/mi-app | jq '.capabilities'
```

Lo que aparece ahí es lo que la app **pidió**. La aprobación vive en
`grants.toml` y la reporta `ferris app list`; `platform::grants()` devuelve la
declaración más lo primordial. Una capacidad específica necesita las dos cosas:
aparecer en el descriptor y estar aprobada.
