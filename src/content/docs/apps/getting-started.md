---
title: Primeros pasos
description: "El recorrido común para cualquier lenguaje: copiar el WIT, generar bindings, implementar describe y un handler, construir, validar y cargar el componente."
---

Este recorrido es el mismo en todos los lenguajes. Solo cambian las dos
herramientas: la que genera los bindings y la que produce el componente. Si ya
tienes un `.wasm` que implementa el world, salta directamente al paso 7.

## Lo que necesitas

El contrato (`wit/ferris.wit`), un toolchain de componentes, `wasm-tools` y un
host en marcha (`ferris dev`, `ferris run` o `ferris serve --all`). `wasm-tools`
es la única herramienta común a todos los lenguajes:

```bash
wasm-tools validate mi-app.wasm
wasm-tools component wit mi-app.wasm
```

La segunda orden imprime el world del componente. Debe listar los imports
`ferris:framework/*@0.4.0` y los nueve exports; los nueve exports y las 62
funciones importadas son `async func`. Si no, el binario no es el que el host
espera.

## Paso 1 — Obtén el contrato

Copia `ferris.wit` desde la instalación del host o desde el scaffold de
`ferris new`:

```text
mi-app/
  wit/
    ferris.wit      # copia exacta; no lo edites
```

El fichero es la fuente de verdad del contrato. No lo adaptes, no lo recortes y
no le cambies el `package`: el host enlaza exactamente las interfaces de
`ferris:framework@0.4.0`.

:::caution[No inventes el WIT]
Un contrato parafraseado produce un componente que compila y no instancia. Si
dudas de un tipo, lee el fichero; la página [El contrato WIT](/apps/wit/) lo
explica, pero el `.wit` manda.
:::

## Paso 2 — Genera los bindings

Cada toolchain tiene su orden. La idea es siempre la misma: leer `wit/ferris.wit`,
elegir el world `ferris-app` y generar tipos y esqueletos de exportación en tu
lenguaje.

| Lenguaje | Orden |
|---|---|
| Rust | `wit-bindgen` en `build.rs` o macro; ver [Rust](/apps/languages/rust/) |
| Python | `componentize-py -d wit -w ferris-app bindings <modulo>` |
| JS/TS | `npx jco scaffold mi-app --wit wit/ferris.wit` |
| Go | `componentize-go --world ferris-app bindings --format` |
| Otros | `wit-bindgen <lenguaje> wit --world ferris-app` |

Los bindings generan dos cosas: los **tipos** del contrato (records, variantes,
enums) y los **stubs** de los exports que debes implementar. Las interfaces que
importa el world (`types`, `data`, `http`, `streams`, `datagrams`, `dns`,
`platform`, `config`, `cache`, `jobs`, `pki`, `process`, `events` y `descriptor`)
aparecen como funciones y tipos que usas.

Los nueve exports y las 62 funciones importadas son **`async func`**:
implementa los exports en su forma asíncrona y espera cada llamada importada
(`.await` en Rust). El tipo de *lift* lo fija el WIT, no una opción del
generador; un export síncrono no encaja con el world. El scaffold de Rust activa
la feature `async-spawn` de `wit-bindgen` para escribir la respuesta en una tarea
hija. Ver [asincronía e hilos](/apps/async-y-hilos/).

## Paso 3 — Implementa `describe()`

`describe()` es el único export que el host llama siempre. Devuelve el
`descriptor`; empieza por lo mínimo y crece después:

```wit
// Forma del valor devuelto, no código de tu lenguaje.
capabilities: []
declarations: []
version: none
```

Eso ya es una app válida: se carga y no expone nada. A partir de ahí añade
secciones. Un `describe()` mínimo con una ruta se ve así en el contrato:

```wit
declarations: [
    route({
        id: "api",
        method: "*",
        path: "/notas",
        kind: http,
        auth: session,
    }),
]
```

`auth` se puede omitir: entonces hereda la `declaration` `auth-mode`. Consulta
[descriptor](/apps/descriptor/) para cada campo y sus valores por defecto.

Un DocType **no** va en `describe()`. El scaffold lo escribe en el mundo de la
app y el host lo aplica:

```json
// plugins/mi-app/doctypes/Nota.json
{
  "name": "Nota",
  "fields": [
    { "fieldname": "titulo", "fieldtype": "Data", "reqd": true, "in_list_view": true },
    { "fieldname": "cuerpo", "fieldtype": "Text" }
  ]
}
```

`ferris new` genera además `fixtures/`, un `hooks.json` vacío y las carpetas de
informes, formatos y scripts. El formato completo está en
[apps en disco](/configuracion/apps/#metadata-en-archivos).

## Paso 4 — Implementa un handler

Elige uno de los dos caminos según lo que quieras demostrar.

### Una ruta HTTP

```text
handle-request(route-id, petición) -> respuesta
```

- `route-id` es el `id` que declaraste, o uno reservado (`plugins`, `api`,
  `method:<name>`).
- `req.path` (el campo `path` de la petición) es lo que sigue al prefijo;
  analízalo tú. Los nombres exactos de los parámetros los fija tu binding.
- La respuesta lleva `status`, `headers` y `body`, pero `body` es un
  `stream<u8>`, igual que `req.body`: no es una lista de bytes.

En Rust, el cuerpo entrante se lee con `req.body.collect().await` y el saliente
se crea con `wit_stream::new::<u8>()`: el writer escribe en
`wit_bindgen::spawn_local` y el export devuelve el reader de inmediato. Escribir
todo el cuerpo antes de devolver bloquea la llamada, porque el host no lee el
stream hasta recibirlo. El patrón completo está en
[Rust](/apps/languages/rust/#los-cuerpos-son-streams).

Devuelve `404` para lo que no reconozcas. El host respeta tu status y filtra
solo cabeceras hop-by-hop y las que posee el framework.

### Un evento de DocType

```text
doctype-event(event, doctype, name, data) -> resultado
```

`data` es el documento en JSON canónico. En un punto `before-*`, devolver un
error **aborta** la escritura; en el resto, el documento ya está persistido. La
tabla completa está en [ciclo de vida](/apps/ciclo-de-vida/).

:::tip[Empieza por `validate`]
Un `doctype-event` que rechaza un documento inválido es la forma más rápida de
comprobar que el contrato, los bindings y la carga funcionan de extremo a
extremo.
:::

## Paso 5 — Construye el `.wasm`

El resultado debe ser un **componente**, no un módulo core. El nombre del
fichero será el nombre de la app.

| Lenguaje | Salida típica |
|---|---|
| Rust | `target/wasm32-wasip3/release/<crate>.wasm` (una app legacy puede seguir en `wasm32-wasip2`) |
| Python | `app.wasm` (`-o app.wasm`) |
| JS/TS | `dist/<nombre>.wasm` del proyecto generado |
| Go | `main.wasm` |

Los comandos exactos, con sus banderas, están en [Construir](/apps/building/).

## Paso 6 — Valida

```bash
wasm-tools validate mi-app.wasm
wasm-tools component wit mi-app.wasm
```

Criterios de aceptación:

- valida sin errores y la salida importa `ferris:framework/*@0.4.0` (el world
  sintetizado puede llamarse `root`; lo que importa son las interfaces);
- están los nueve exports `async` (`describe`, `handle-request`, `doctype-event`,
  `handle-stream`, `handle-stream-event`, `handle-datagram`, `handle-job`,
  `ui-asset`, `ui-widget`) y las 62 funciones importadas también son `async`;
- los cuerpos de `request` y `response` son `stream<u8>` (el HTTP saliente sigue
  en `list<u8>`);
- no hay imports fuera del contrato (WASI permitido, nada de SQL ni sockets).

## Paso 7 — Cárgalo

El host publica lo que `[apps] wasm_dir` contiene. En un bench, `ferris build`
deja el paquete en `apps/<app>/` y lo publica; un `.wasm` de otro lenguaje entra
con `ferris app install mi-app.wasm`, que crea el paquete mínimo en el catálogo
global. En un `--standalone`, el directorio es `plugins/`:

```bash
# desde un .wasm ya compilado: paquete mínimo en el catálogo global
ferris app install mi-app.wasm

# desde las fuentes del bench
ferris dev --app mi-app
ferris serve                            # producción: roles de [server] roles
```

`ferris serve --all` también sirve todos los roles. Con la configuración por
defecto del bench no hay nada que editar: `[apps] wasm_dir = "apps"` y su lista
de permitidos está vacía, lo que significa "publica todos los componentes que
encuentre":

```toml
[apps]
wasm_dir = "apps"
enabled = []        # vacío = todas las que haya
```

`enabled` es una lista de permitidos. Añadir un nombre sin fichero es un error de
arranque: el host no ignora una app que le pidieron servir.

Para un sitio, el paquete se copia y se fija su versión:

```bash
ferris site install-app mi-app --site acme
```

## Paso 8 — Comprueba que está viva

```bash
curl -s localhost:8000/plugins/mi-app | jq '{capabilities, routes, doctypes, methods}'
```

Si responde `404`, el host no encontró el componente o no pudo instanciarlo. Si
responde el descriptor, la app está cargada y la superficie es la que declaró.
Prueba después la ruta declarada y el evento:

```bash
# el scaffold declara /apps/<app>; una ruta propia usa el path que declaraste
curl -s localhost:8000/apps/mi-app

# la API de la app, con la política de la ruta declarada o sesión por defecto
curl -s localhost:8000/api/plugins/mi-app/notas

curl -s -X POST localhost:8000/api/resource/Nota -H 'content-type: application/json' \
  -d '{"titulo": "Primera"}'
```

:::caution[`/plugins/<app>/*` solo en desarrollo]
El reenvío directo al guest (`/plugins/mi-app/notas`) es una superficie de
`ferris dev`. En `serve` solo se sirven el descriptor, los assets y los widgets
bajo `/plugins/<app>/…`; el resto responde `404`. La entrada de producción es la
ruta declarada o `/api/plugins/<app>/*`.
:::

## Estructura de proyecto, sin elegir lenguaje

| Lenguaje | Estructura típica |
|---|---|
| Rust (bench) | `apps/<app>/{.cargo/config.toml,Cargo.toml,src/lib.rs,wit/ferris.wit}`, `config/ferris.toml`, `sites/` |
| Rust (`--standalone`) | `.cargo/config.toml`, `Cargo.toml`, `src/lib.rs`, `wit/ferris.wit`, `plugins/` |
| Python | `mi_app.py`, `wit/ferris.wit`, `app.wasm` |
| JS/TS | `package.json`, `src/`, `wit/`, `types/`, `dist/` |
| Go | `go.mod`, `main.go`, `wit/`, `main.wasm` |
| C/C++/C#/Zig | el manifiesto de tu build, `wit/` y el `.wasm` final |

Nada de eso lo impone el host: solo importan el componente y el directorio que
`[apps] wasm_dir` nombra. La página [Lenguajes](/apps/languages/) compara los
toolchains.

## Errores de la primera vez

| Síntoma | Causa habitual |
|---|---|
| `404` en `/plugins/<app>` | el fichero no está en `wasm_dir` o el nombre no coincide |
| `404` en `/plugins/<app>/algo` bajo `serve` | el reenvío solo existe en `ferris dev`; usa la ruta declarada o `/api/plugins` |
| fallo al instanciar | es un módulo core, no un componente, o el world no es el contrato |
| `403` con `permission-denied` | falta una capacidad específica en `describe()` |
| la ruta responde `404` | no hay una `declaration` `route` para ella, o choca con un prefijo del framework |
| el evento no llega | el DocType no es el que declaraste, o el punto no se emite |

Sigue en [Depuración](/apps/depuracion/) para el detalle de cada uno.
