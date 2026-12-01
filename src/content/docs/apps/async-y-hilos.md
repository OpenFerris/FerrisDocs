---
title: Ejecución asíncrona e hilos
description: Los nueve exports asíncronos del contrato 0.5.0, el target WASIp3 todavía experimental y la política opt-in de hilos con memoria compartida.
---

Dos cambios de la versión `0.5.0` afectan a cómo se ejecuta un componente: los
nueve exports pasan a ser `async func` y el target por defecto de una app nueva
es `wasm32-wasip3`. Los hilos siguen siendo una excepción opt-in que hoy no se
puede publicar.

## Los nueve exports son asíncronos

Desde `ferris:framework@0.5.0` las nueve funciones del world `ferris-app` son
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

El host conduce cada llamada como una **tarea concurrente del invitado**, así
que una implementación puede suspenderse —por ejemplo, en una operación de
fichero o de stream de WASI p3— sin bloquear al worker. Las **interfaces
importadas siguen siendo síncronas**: tu código las llama exactamente igual que
antes y no aparecen `.await` nuevos en esas llamadas.

La regla del *lift* es parte del contrato:

- implementa los nueve exports en su forma asíncrona (`async fn` en Rust, la
  forma que fije tu binding en el resto de lenguajes);
- en Rust, `wit_bindgen::generate!` **no** lleva `async: true`: el WIT ya declara
  el lift asíncrono y la opción forzaría también los imports a asíncrono;
- un export con lift síncrono no cumple el contrato y, si bloquea una tarea de
  E/S p3, hace *trap*. No es un detalle de estilo: es la firma del world.

## WASIp3: el target de una app nueva

`ferris new` escribe `.cargo/config.toml` con:

```toml
[build]
target = "wasm32-wasip3"
```

También fija `wasm32-wasip3` y `wasm32-wasip2` en `rust-toolchain.toml`, para
que el mismo checkout pueda compilar una app nueva y una anterior. Una app
creada antes de `0.5.0` que declara `wasm32-wasip2` **sigue compilando ahí**: la
declaración de la app manda y actualizar `ferris` no la mueve de target. Para
cargarla en un host `0.5.0` hay que recompilarla contra el contrato nuevo (WIT
`0.5.0` y exports `async`); el target puede seguir siendo preview 2. El
orden completo con el que `ferris build` y `ferris dev` resuelven el target está
en [`ferris build`](/cli/build-y-deploy/).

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

Sigue en [El contrato WIT](/apps/wit/) para el resto de interfaces y en
[Capacidades](/apps/capacidades/) para la diferencia entre una feature y una
concesión.
