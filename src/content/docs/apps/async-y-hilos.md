---
title: Ejecución asíncrona e hilos
description: Las 62 funciones importadas y los nueve exports asíncronos del contrato 0.4.0, los cuerpos stream<u8>, el pool de instancias, el outbox duradero y la política opt-in de hilos.
---

El contrato `0.4.0` es asíncrono en los dos sentidos: las 62 funciones de las
interfaces importadas y los nueve exports del world son `async func`, y los
cuerpos de la petición y la respuesta de la app son `stream<u8>`. El target por
defecto de una app nueva sigue siendo `wasm32-wasip3`; los hilos siguen siendo
una excepción opt-in que hoy no se puede publicar.

## Todo el contrato es asíncrono

Desde `ferris:framework@0.4.0`, las 62 funciones importadas —`data`, `http`,
`streams`, `datagrams`, `dns`, `platform`, `config`, `cache`, `jobs`, `pki`,
`process` y `events`— y los nueve exports del world `ferris-app` son
`async func`:

```wit
export describe: async func() -> result<descriptor, error>;
export handle-request: async func(route-id: string, req: request) -> result<response, error>;
export doctype-event: async func(event: string, doctype: string, name: string, data: string) -> result<_, error>;
export handle-stream: async func(stream-id: string, chunk: list<u8>) -> result<list<u8>, error>;
export handle-stream-event: async func(stream-id: string, event: stream-event) -> result<_, error>;
export handle-datagram: async func(stream-id: string, data: list<u8>, peer: string) -> result<list<u8>, error>;
export handle-job: async func(job-type: string, payload: string) -> result<string, error>;
export ui-asset: async func(path: string) -> result<list<u8>, error>;
export ui-widget: async func(widget: string, params: list<tuple<string, string>>) -> result<string, error>;
```

El host conduce cada export como una **tarea concurrente del invitado**, y cada
import es una operación asíncrona que el guest espera. Una implementación puede
suspenderse en una operación de fichero, stream o socket de WASI p3 sin bloquear
al worker del host. En Rust, cada llamada importada se escribe con `.await`:

```rust
let user = platform::current_user().await?;
let filas = data::list("Nota".to_string(), query).await?;
events::publish("app:avisos".to_string(), "nota".to_string(), json).await?;
```

El binding de tu lenguaje decide la sintaxis exacta (`await`, un future o una
tarea); lo que no cambia es que la llamada se espera en vez de bloquear el
hilo. `streams::send`, `http::send`, `jobs::enqueue` y el resto de imports
siguen la misma regla.

La regla del *lift* es parte del contrato:

- implementa los nueve exports en su forma asíncrona (`async fn` en Rust, la
  forma que fije tu binding en el resto de lenguajes);
- en Rust, `wit_bindgen::generate!` **no** lleva `async: true`: el WIT ya declara
  el lift asíncrono de exports e imports;
- un export con lift síncrono no cumple el contrato y, si bloquea una tarea de
  E/S p3, hace *trap*. No es un detalle de estilo: es la firma del world.

## Los cuerpos de la app son streams

`types.request.body` y `types.response.body` son `stream<u8>`. La app lee el
cuerpo de la petición como un stream y devuelve otro stream para la respuesta.
Los cuerpos del HTTP **saliente** (`http.request.body` y `http.response.body`)
no cambian: siguen siendo `list<u8>` bajo los topes de la política.

En Rust, `wit_stream::new::<u8>()` devuelve un par `(writer, reader)`. El writer
no puede escribir todo y luego devolver el export: `write_all` solo progresa
cuando el host lee, y el host no recibe el stream hasta que el export retorna.
La respuesta se construye quedándose el writer y devolviendo el reader de
inmediato; la escritura ocurre en una tarea hija:

```rust
fn response(status: u16, body: Vec<u8>) -> Response {
    let (mut writer, reader) = wit_stream::new::<u8>();
    wit_bindgen::spawn_local(async move {
        // Un corte significa que el host cerró el reader: es cancelación.
        let _leftover = writer.write_all(body).await;
        drop(writer);
    });
    Response { status, headers: Vec::new(), body: reader }
}

async fn handle_request(_route_id: String, req: Request) -> Result<Response, Error> {
    let body = req.body.collect().await;
    Ok(response(200, body))
}
```

`spawn_local` lo aporta la feature `async-spawn` de `wit-bindgen`; el scaffold
la activa en `Cargo.toml`. `drop(writer)` cierra el stream. Si devuelves el
reader sin escribir y sin soltar el writer, el host espera para siempre:
wasmtime no ejecuta el temporizador de época mientras el guest está suspendido
en un stream. Vaciar el cuerpo entrante también es responsabilidad del guest: el
host sigue escribiendo la petición hasta que la lees.

### El límite del host

Los streams están en el contrato, pero el host **no** los propaga de extremo a
extremo todavía:

- **Entrada.** El servidor lee el cuerpo y aplica el `body-limit` de la ruta
  antes de cruzar el límite; el runtime mueve ese `Vec<u8>` a un `StreamReader`
  para que el guest lo lea. No es zero-copy.
- **Salida.** El export devuelve un `StreamReader`; el host lo drena a `Vec<u8>`
  dentro del lock de la instancia y entrega un único body a axum. La respuesta
  no se reenvía en vivo.
- **Consecuencia.** Un componente que no cierra su stream de respuesta deja la
  llamada aparcada: el temporizador de época no corre mientras el guest está
  suspendido en el stream.

## WASIp3: el target de una app nueva

`ferris new` escribe `.cargo/config.toml` con:

```toml
[build]
target = "wasm32-wasip3"
```

También fija `wasm32-wasip3` y `wasm32-wasip2` en `rust-toolchain.toml`, para
que el mismo checkout pueda compilar una app nueva y una anterior. Una app
creada antes de `0.4.0` que declara `wasm32-wasip2` **sigue compilando ahí**: la
declaración de la app manda y actualizar `ferris` no la mueve de target. Para
cargarla en un host `0.4.0` hay que recompilarla contra el contrato nuevo (WIT
`0.4.0`, imports y exports `async`) y adaptar los cuerpos a `stream<u8>`; el
target puede seguir siendo preview 2. El orden completo con el que `ferris
build` y `ferris dev` resuelven el target está en
[`ferris build`](/cli/build-y-deploy/).

El host enlaza a la vez las superficies selectivas de WASI preview 2
(`wasi:*@0.2.x`) y preview 3 (`wasi:*@0.3.0`); las versiones de paquete no
colisionan y cada componente resuelve solo los imports que trae. En ambas
superficies el sistema de ficheros se enlaza únicamente si la app tiene su mundo
montado, y `wasi:sockets` no se enlaza nunca: la red sale por `http`, `streams`,
`datagrams` y `dns`.

:::caution[WASIp3 todavía es experimental]
La superficie p3 de `wasmtime-wasi` 49 es experimental e incompleta. El host
enlaza relojes, aleatoriedad, consola/CLI y sistema de ficheros; no enlaza
sockets. Un toolchain que emita un import p3 fuera de ese conjunto no instancia.
El target de Rust está fijado, pero el ecosistema p3 todavía cambia.
:::

## Pool de instancias por app

Una app no tiene por qué servirse desde una sola instancia. El operador fija el
tamaño del pool:

```toml
[wasm]
instances_per_app = 2          # valor por defecto: 1
max_instances_per_app = 32     # techo del operador

[wasm.app_instances]
facturacion = 4                # override por app
```

En un sitio, `site_config.json` puede fijar `plugins.<app>.instances` y el CLI lo
traduce al mismo override. Un valor `0`, o por encima del techo, **falla el
boot**; no se recorta en silencio.

- La selección es *least-busy* con desempate round-robin.
- `describe()` corre **una vez por app** y su respuesta se aplica a todas las
  instancias. Una recarga es un pool nuevo.
- Una instancia que hace *trap* se reemplaza sola; las demás siguen sirviendo.
- Un stream (byte-stream o datagrama) se fija a la instancia que lo registró.
- El outbox de eventos entrega cada fila **exactamente una vez** aunque haya
  varias instancias; el precio es que dos instancias pueden entregar eventos de
  la misma app fuera de orden.
- Una app con `doc_events` o `patch` en `hooks.json` tiene un **mínimo de dos
  instancias**: un handler disparado por una escritura que nace en el guest de
  la propia app vuelve a entrar en ella y necesita una instancia libre. El
  arranque sube el suelo sin bajar un override mayor. Un handler reentrante que
  no encuentra instancia libre devuelve `503 plugin-busy` (reintentable) en vez
  de esperar al store ocupado; la fila `scheduler` no cuenta para ese mínimo
  porque solo encola un job.

El pool es **por proceso**. Varias réplicas del servidor siguen necesitando
sesiones compartidas, un único scheduler y ningún estado de negocio en la memoria
de un guest.

## Outbox de eventos

Los puntos `after-*` de `doctype-event` no viven en una cola en memoria: cada uno
se escribe en `app_event_outbox` antes de intentar la entrega. La fila sobrevive a
un reinicio, una recarga o un trap y se reclama de forma atómica
(`pending → delivering`). La aceptación es ilimitada —una escritura confirmada no
pierde su evento—; los topes son de entrega (lote por app y pasada, filas
`delivering` por app y aviso de backlog). Un fallo se reintenta con backoff y
acaba en `dead` con su `last_error`, reprocesable. El detalle está en
[ciclo de vida](/apps/ciclo-de-vida/#puntos-síncronos-y-duraderos).

## Hilos: opt-in y decidido por el artefacto

La política es **threads opt-in**. El motor no se enciende con una declaración
del guest: se enciende en el runtime, y solo después el descriptor y
`grants.toml` pueden aprobar la capacidad. Los pasos son estos:

1. **El runtime está apagado por defecto.** `RuntimeConfig::wasm_threads` vale
   `false` y el binario `ferris` construye `RuntimeConfig::default()`, así que
   hoy no hay una clave de `ferris.toml` ni una variable de entorno que encienda
   el motor con hilos. Encenderlos exige un host que construya
   `RuntimeConfig { wasm_threads: true, .. }`; el motor ordinario rechaza una
   memoria compartida en la validación.
2. **El artefacto decide, antes de compilar.** El host escanea el `.wasm`
   (`sandbox::scan_component`) antes de crear el motor. Una memoria compartida o
   una instrucción atómica con los hilos apagados falla con
   `ThreadsDisabled`. Una memoria compartida sin máximo, o cuyo máximo declarado
   supera el tope, se rechaza antes de ejecutar código del guest.
3. **El tope es de 64 MiB.** `RuntimeConfig::max_shared_memory_bytes` vale
   `64 * 1024 * 1024` por defecto; cuenta la suma declarada de todas las
   instanciaciones y `0` rechaza cualquier componente con memoria compartida.
   El motor no ve el crecimiento de una memoria compartida, así que el máximo
   declarado es el único techo real.
4. **Después de instanciar, dos llaves.** El descriptor debe declarar la
   capacidad `threads` **y** el operador debe haberla aprobado en
   `grants.toml`; si falta la declaración, el error es `ThreadsNotDeclared`, y
   si falta la aprobación, `ThreadsNotApproved`. `ferris app install` escribe
   las concesiones aprobadas (`--yes` aprueba todas; `--grant` una a una) y un
   `grants.toml` ausente no aprueba ninguna capacidad específica.

`platform::features()` incluye `threads` cuando el motor soporta el proposal, y
`platform::grants()` dice si esta app lo tiene. `threads` es la única capacidad
sin función WIT: el guest arranca sus propios hilos en su runtime y el host solo
responde si el motor lo permite.

### Lo que hoy no se puede

- **No hay un target de Rust que produzca un componente threaded válido.** Con
  el toolchain fijado, ningún target emite un componente con la memoria
  canónica no compartida y una memoria compartida a la vez. El camino threaded
  se ejercita en tests forzando el motor sobre un artefacto normal, no con una
  app real. No publiques una app con hilos: no es un escenario soportado.
- **Un `atomic.wait` sin timeout puede aparcar un worker del sistema.** Una
  memoria compartida tampoco pasa por `StoreLimits` al crecer. Por eso los
  hilos se reservan a artefactos de confianza, fuera de banda, y no a apps que
  se instalan como cualquier otra.
- **La aprobación no crea el soporte.** Aunque declares `threads` y el operador
  lo apruebe, el artefacto tiene que pasar el escaneo y el motor tiene que
  existir; si no, el host falla cerrado en vez de degradar a un componente
  ordinario.

## Qué comprobar

| Síntoma | Causa |
|---|---|
| `ThreadsDisabled` | el `.wasm` usa memoria compartida o átomos y el runtime no tiene hilos |
| `SharedMemoryLimit` | el máximo declarado supera `max_shared_memory_bytes` |
| `ThreadsNotDeclared` | el descriptor no pide `threads` |
| `ThreadsNotApproved` | `grants.toml` no incluye `threads` |
| un componente p3 no instancia | importa una superficie p3 que el host no enlaza (por ejemplo, sockets) |
| un export con lift síncrono bloquea una tarea p3 y hace trap | el WIT exige lift asíncrono y el binding emitió uno síncrono |
| el guest se queda colgado en un stream | el writer no se soltó o el cuerpo entrante no se leyó |

Sigue en [El contrato WIT](/apps/wit/) para el resto de interfaces y en
[Capacidades](/apps/capacidades/) para la diferencia entre una feature y una
concesión.
