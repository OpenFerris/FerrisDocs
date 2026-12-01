---
title: Construir el componente
description: Comandos exactos por toolchain para producir un componente del world ferris-app, validarlo y comprobarlo antes de cargarlo.
---

El host solo acepta un **componente WebAssembly** cuyo world sea
`ferris:framework@0.4.0` / `ferris-app`. Un módulo core, un binario nativo o un
componente de otro world no instancian. En el contrato `0.4.0` las 63 funciones
importadas y los nueve exports son `async func`, y los cuerpos de la petición y
la respuesta de la app son `stream<u8>`; el HTTP saliente sigue en `list<u8>`.

Una app nueva compila para **`wasm32-wasip3`** (WASI preview 3). Una app creada
antes de `0.4.0` que declara `wasm32-wasip2` en su `.cargo/config.toml` sigue
compilando en ese target: la declaración de la app manda. El host enlaza a la vez
las superficies selectivas de preview 2 y preview 3, así que un componente del
contrato `0.4.0` puede venir de cualquiera de los dos. La superficie p3 de
`wasmtime-wasi` 49 es experimental e incompleta;
ver [asincronía e hilos](/apps/async-y-hilos/).

Elige tu toolchain; el resto del recorrido es idéntico.

## Matriz de toolchains

| Lenguaje | Herramienta | Comando de build | Salida |
|---|---|---|---|
| Rust | `wit-bindgen` 0.62 | `cargo build --target wasm32-wasip3 --release` | `target/wasm32-wasip3/release/<crate>.wasm` |
| Python 3.10+ | `componentize-py` | `componentize-py … componentize` | `app.wasm` |
| JS/TS | `jco` + `componentize-js` | `npm run build` | el `.wasm` del proyecto |
| Go 1.27.1+ | `componentize-go` | `componentize-go --world ferris-app build` | `main.wasm` |
| C/C++/C#/Zig | `wit-bindgen` + `wasm-tools` | `wasm-tools component new` | el `.wasm` que nombres |

## Rust

`wit-bindgen = "0.62"` genera los tipos y el trait de exports del world. El crate
es un `cdylib` para `wasm32-wasip3`:

```toml
[lib]
crate-type = ["cdylib"]

[dependencies]
wit-bindgen = { version = "0.62", features = ["async-spawn"] }
```

La feature `async-spawn` aporta `wit_bindgen::spawn_local`, necesario para
escribir un cuerpo de respuesta en una tarea hija. Sin ella, el guest no puede
devolver un `stream<u8>` sin bloquearse.

```bash
cargo build --target wasm32-wasip3 --release
```

Salida: `target/wasm32-wasip3/release/<nombre_del_crate>.wasm`. El nombre del
crate usa guiones bajos donde el paquete usa guiones (`mi-app` →
`mi_app.wasm`); el nombre de la **app** es el que le des al publicarlo. En perfil
de desarrollo la ruta es `debug/`.

Una app anterior a `0.4.0` que declara `wasm32-wasip2` conserva su ruta
`target/wasm32-wasip2/…` y sigue compilando ahí. Los nueve exports deben ser
`async`: el trait `Guest` los declara `async fn` y una firma síncrona no cumple
el world.

`ferris build --app <name>` hace lo mismo, escribe
`apps/<name>/plugins/<paquete>.wasm` y el paquete de catálogo
`apps/<name>/<paquete>.wasm` con `plugin.toml`, `world/` y `assets/`. En un
`--standalone` todo queda en `plugins/`. Guía completa:
[Rust](/apps/languages/rust/).

### Cuerpos en stream

`types.request.body` y `types.response.body` son `stream<u8>`. El guest lee el
cuerpo entrante (`req.body.collect().await`) y devuelve un stream creado con
`wit_stream::new::<u8>()`; el writer escribe desde `wit_bindgen::spawn_local` y
el export retorna el reader. Escribir todo el cuerpo antes de devolver bloquea
la llamada, porque el host no lee el stream hasta que el export termina.

El host todavía bufferiza en el límite: el servidor lee la petición antes de
entregarla y drena la respuesta a un `Vec<u8>` dentro del lock de la instancia
antes de responder. Los streams están en el contrato, pero no son zero-copy ni
un reenvío en vivo. Detalle en
[asincronía e hilos](/apps/async-y-hilos/).

## Python 3.10+

```bash
pip install componentize-py
componentize-py -d wit -w ferris-app bindings mi_app
```

Esto genera los bindings (tipos y clases de exportación) en el directorio que
nombres. Implementa los exports y empaqueta:

```bash
componentize-py -d wit -w ferris-app componentize --stub-wasi mi_app -o app.wasm
```

- `-d wit` apunta al directorio que contiene `ferris.wit`;
- `-w ferris-app` selecciona el world;
- `--stub-wasi` sustituye las importaciones WASI que el host no usa por stubs, y
  evita exigir un adaptador;
- `-o app.wasm` es el componente final.

El módulo debe estar en el directorio de trabajo (o en uno que `PYTHONPATH`
incluya). Detalle y limitaciones: [Python](/apps/languages/python/).

## JavaScript y TypeScript

Node 22.12 o superior:

```bash
npm i -D @bytecodealliance/jco
npx jco scaffold mi-app --wit wit/ferris.wit
cd mi-app
npm install
npm run build
```

`jco scaffold` acepta un fichero WIT o un directorio de paquetes (`--wit wit`).
El proyecto generado incluye declaraciones de tipos, un esqueleto de
implementación y los scripts de build; `npm run build` produce el componente con
`componentize-js`. La ruta exacta la imprime el propio proyecto (habitualmente
`dist/<nombre>.wasm`).

Guía completa: [JavaScript y TypeScript](/apps/languages/javascript/).

## Go 1.27.1+

```bash
go install github.com/bytecodealliance/componentize-go@latest

componentize-go --world ferris-app bindings --format
go mod tidy
componentize-go --world ferris-app build
```

- `bindings --format` genera los paquetes de bindings y los formatea;
- `go mod tidy` resuelve las dependencias que esos paquetes declaran;
- `build` compila el módulo a un componente.

Salida: `main.wasm`. El world se puede fijar también en un
`componentize-go.toml`; si pasas `--world` en la línea de órdenes, ese valor
manda. Guía completa: [Go](/apps/languages/go/).

## C, C++, C#, Zig y otros

Cualquier toolchain que produzca un componente del world `ferris-app` sirve. El
camino habitual es:

1. generar bindings C con `wit-bindgen c wit --world ferris-app`;
2. compilar a un módulo core wasm (por ejemplo, `wasm32-wasi`);
3. convertirlo en componente:

```bash
wasm-tools component new core.wasm -o mi-app.wasm \
  --adapt wasi_snapshot_preview1=<ruta>/wasi_snapshot_preview1.reactor.wasm
```

El adaptador traduce `wasi_snapshot_preview1` al world de WASI preview 2. Solo
hace falta si tu módulo importa WASI preview 1; un módulo que ya es un componente
no se vuelve a envolver.

Requisitos del resultado, sea cual sea el lenguaje:

- exports del world `ferris-app`, con los nombres exactos;
- imports del contrato (`ferris:framework/*`) y, si hace falta, WASI;
- sin imports de host propietarios (`wasi:sql`, sockets directos, etc.);
- memoria y pila razonables para el presupuesto del host.

Guía completa: [Otros lenguajes](/apps/languages/other/).

## Validación

Dos comprobaciones, siempre:

```bash
wasm-tools validate mi-app.wasm
wasm-tools component wit mi-app.wasm
```

La primera comprueba la estructura del componente. La segunda imprime su world:
debe listar los imports de `ferris:framework` con la versión `0.4.0` y los nueve
exports; tanto los nueve exports como las 63 funciones importadas aparecen
declarados `async func`, y `request.body`/`response.body` como `stream<u8>`. El
world sintetizado puede llamarse `root`; el nombre del world no es lo que se
valida, sino las interfaces y las firmas.

```bash
# ¿es un componente y no un módulo core?
wasm-tools print mi-app.wasm | head -5
```

## Criterios de aceptación

Antes de publicar el fichero:

- [ ] `wasm-tools validate` termina sin error.
- [ ] `wasm-tools component wit` muestra los imports `ferris:framework/*@0.4.0`
      y los nueve exports del contrato, todos `async`; las 63 funciones
      importadas también son `async`.
- [ ] `request.body` y `response.body` son `stream<u8>` en el WIT del
      componente (el HTTP saliente sigue en `list<u8>`).
- [ ] están `describe`, `handle-request`, `doctype-event`, `handle-stream`,
      `handle-stream-event`, `handle-datagram`, `handle-job`, `ui-asset` y
      `ui-widget` (los que no uses pueden devolver un error tipado, pero deben
      existir);
- [ ] el tamaño es razonable para el runtime (un runtime embebido, como el de
      JavaScript, pesa varios MB antes de tu código);
- [ ] el fichero se llama como la app que quieres publicar;
- [ ] no hay rutas absolutas del sistema de ficheros del host en tu código: el
      guest solo ve `/world`.

## Después del build

En un bench, el paquete que produce `ferris build`:

```text
apps/mi-app/
├── mi-app.wasm
├── plugin.toml
├── world/
└── assets/
```

```toml
[apps]
wasm_dir = "apps"
enabled = []
```

```bash
ferris site install-app mi-app --site acme   # bench: copia el paquete a un sitio
ferris app install mi-app.wasm               # registra un .wasm suelto en el catálogo
```

```bash
curl -s localhost:8000/plugins/mi-app | jq .
```

Si el descriptor responde, el componente está bien construido y bien enlazado. Si
el host responde `404`, revisa [Depuración](/apps/depuracion/): el fallo está en
la carga, no en tu lógica.

:::caution[Un `.wasm` válido no es una app válida]
La validación estructural no ejecuta `describe()`. Un componente perfectamente
válido puede fallar al instanciar por un import que el host no ofrece o por un
`describe()` que devuelve un error. La prueba real es `/plugins/<app>`.
:::
