---
title: Building the component
description: Exact commands per toolchain to produce a component of the ferris-app world, validate it and check it before loading it.
---

The host only accepts a **WebAssembly component** whose world is
`ferris:framework@0.5.0` / `ferris-app`. A core module, a native binary or a
component of another world does not instantiate. In the `0.5.0` contract the 62
imported functions and the nine exports are `async func`, and the bodies of the
app's request and response are `stream<u8>`; outbound HTTP stays as `list<u8>`.

A new app compiles for **`wasm32-wasip3`** (WASI preview 3). An app created before
`0.5.0` that declares `wasm32-wasip2` in its `.cargo/config.toml` keeps compiling
on that target: the app's declaration rules. The host links both the selective
preview 2 and preview 3 surfaces at once, so a component of the `0.5.0` contract
can come from either. The p3 surface of `wasmtime-wasi` 49 is experimental and
incomplete; see [asynchrony and threads](/apps/async-y-hilos/).

Choose your toolchain; the rest of the path is identical.

## Toolchain matrix

| Language | Tool | Build command | Output |
|---|---|---|---|
| Rust | `wit-bindgen` 0.62 | `cargo build --target wasm32-wasip3 --release` | `target/wasm32-wasip3/release/<crate>.wasm` |
| Python 3.10+ | `componentize-py` | `componentize-py … componentize` | `app.wasm` |
| JS/TS | `jco` + `componentize-js` | `npm run build` | the project's `.wasm` |
| Go 1.27.1+ | `componentize-go` | `componentize-go --world ferris-app build` | `main.wasm` |
| C/C++/C#/Zig | `wit-bindgen` + `wasm-tools` | `wasm-tools component new` | the `.wasm` you name |

## Rust

`wit-bindgen = "0.62"` generates the types and the export trait of the world. The
crate is a `cdylib` for `wasm32-wasip3`:

```toml
[lib]
crate-type = ["cdylib"]

[dependencies]
wit-bindgen = { version = "0.62", features = ["async-spawn"] }
```

The `async-spawn` feature provides `wit_bindgen::spawn_local`, needed to write a
response body in a child task. Without it, the guest cannot return a `stream<u8>`
without blocking.

```bash
cargo build --target wasm32-wasip3 --release
```

Output: `target/wasm32-wasip3/release/<nombre_del_crate>.wasm`. The crate name
uses underscores where the package uses hyphens (`mi-app` → `mi_app.wasm`); the
**app** name is the one you give it when publishing. In a development profile the
path is `debug/`.

An app older than `0.4.0` that declares `wasm32-wasip2` keeps its
`target/wasm32-wasip2/…` path and keeps compiling there. The nine exports must be
`async`: the `Guest` trait declares them `async fn` and a synchronous signature
does not meet the world.

`ferris build --app <name>` does the same, writes
`apps/<name>/plugins/<package>.wasm` and the catalogue package
`apps/<name>/<package>.wasm` with `plugin.toml`, `world/` and `assets/`. The
durable metadata — including the manifest — lives in `world/`; `plugin.toml` at
the package root is generated from `world/plugin.toml`. In a `--standalone`
everything stays in `plugins/`. Full guide:
[Rust](/apps/languages/rust/).

### Stream bodies

`types.request.body` and `types.response.body` are `stream<u8>`. The guest reads
the incoming body (`req.body.collect().await`) and returns a stream created with
`wit_stream::new::<u8>()`; the writer writes from `wit_bindgen::spawn_local` and
the export returns the reader. Writing the whole body before returning blocks the
call, because the host does not read the stream until the export finishes.

The host still buffers at the boundary: the server reads the request before
delivering it and drains the response into a `Vec<u8>` inside the instance lock
before answering. The streams are in the contract, but they are not zero-copy or a
live forward. Details in [asynchrony and threads](/apps/async-y-hilos/).

## Python 3.10+

```bash
pip install componentize-py
componentize-py -d wit -w ferris-app bindings mi_app
```

This generates the bindings (types and export classes) in the directory you name.
Implement the exports and package:

```bash
componentize-py -d wit -w ferris-app componentize --stub-wasi mi_app -o app.wasm
```

- `-d wit` points to the directory containing `ferris.wit`;
- `-w ferris-app` selects the world;
- `--stub-wasi` replaces the WASI imports the host does not use with stubs, and
  avoids requiring an adapter;
- `-o app.wasm` is the final component.

The module must be in the working directory (or in one that `PYTHONPATH`
includes). Details and limitations: [Python](/apps/languages/python/).

## JavaScript and TypeScript

Node 22.12 or higher:

```bash
npm i -D @bytecodealliance/jco
npx jco scaffold mi-app --wit wit/ferris.wit
cd mi-app
npm install
npm run build
```

`jco scaffold` accepts a WIT file or a package directory (`--wit wit`). The
generated project includes type declarations, an implementation skeleton and the
build scripts; `npm run build` produces the component with `componentize-js`. The
exact path is printed by the project itself (usually `dist/<name>.wasm`).

Full guide: [JavaScript and TypeScript](/apps/languages/javascript/).

## Go 1.27.1+

```bash
go install github.com/bytecodealliance/componentize-go@latest

componentize-go --world ferris-app bindings --format
go mod tidy
componentize-go --world ferris-app build
```

- `bindings --format` generates the binding packages and formats them;
- `go mod tidy` resolves the dependencies those packages declare;
- `build` compiles the module into a component.

Output: `main.wasm`. The world can also be fixed in a `componentize-go.toml`; if
you pass `--world` on the command line, that value rules. Full guide:
[Go](/apps/languages/go/).

## C, C++, C#, Zig and others

Any toolchain that produces a component of the `ferris-app` world works. The usual
path is:

1. generate C bindings with `wit-bindgen c wit --world ferris-app`;
2. compile to a wasm core module (for example, `wasm32-wasi`);
3. turn it into a component:

```bash
wasm-tools component new core.wasm -o mi-app.wasm \
  --adapt wasi_snapshot_preview1=<path>/wasi_snapshot_preview1.reactor.wasm
```

The adapter translates `wasi_snapshot_preview1` to the WASI preview 2 world. It is
only needed if your module imports WASI preview 1; a module that already is a
component is not wrapped again.

Requirements for the result, whatever the language:

- exports of the `ferris-app` world, with the exact names;
- imports of the contract (`ferris:framework/*`) and, if needed, WASI;
- no proprietary host imports (`wasi:sql`, direct sockets, etc.);
- reasonable memory and stack for the host budget.

Full guide: [Other languages](/apps/languages/other/).

## Validation

Two checks, always:

```bash
wasm-tools validate mi-app.wasm
wasm-tools component wit mi-app.wasm
```

The first checks the component's structure. The second prints its world: it must
list the `ferris:framework` imports with version `0.5.0` and the nine exports;
both the nine exports and the 62 imported functions appear declared `async func`,
and `request.body`/`response.body` as `stream<u8>`. The synthesised world may be
called `root`; what is validated is not the world's name but the interfaces and
the signatures.

```bash
# is it a component and not a core module?
wasm-tools print mi-app.wasm | head -5
```

## Acceptance criteria

Before publishing the file:

- [ ] `wasm-tools validate` finishes without error.
- [ ] `wasm-tools component wit` shows the `ferris:framework/*@0.5.0` imports and
      the contract's nine exports, all `async`; the 62 imported functions are also
      `async`.
- [ ] `request.body` and `response.body` are `stream<u8>` in the component's WIT
      (outbound HTTP stays as `list<u8>`).
- [ ] `describe`, `handle-request`, `doctype-event`, `handle-stream`,
      `handle-stream-event`, `handle-datagram`, `handle-job`, `ui-asset` and
      `ui-widget` are present (the ones you do not use can return a typed error,
      but they must exist);
- [ ] the size is reasonable for the runtime (an embedded runtime, like the
      JavaScript one, weighs several MB before your code);
- [ ] the file is named like the app you want to publish;
- [ ] there are no absolute host filesystem paths in your code: the guest only
      sees `/world`.

## After the build

In a bench, the package `ferris build` produces:

```text
apps/mi-app/
├── mi-app.wasm
├── plugin.toml          # generated from world/plugin.toml
├── world/               # durable metadata source + package template
└── assets/
```

```toml
[apps]
wasm_dir = "apps"
enabled = []
```

```bash
ferris site install-app mi-app --site acme   # bench: copies the package to a site
ferris app install mi-app.wasm               # registers a loose .wasm in the catalogue
```

```bash
curl -s localhost:8000/plugins/mi-app | jq .
```

If the descriptor answers, the component is well built and well linked. If the
host answers `404`, check [Debugging](/apps/depuracion/): the failure is in the
load, not in your logic.

:::caution[A valid `.wasm` is not a valid app]
Structural validation does not run `describe()`. A perfectly valid component can
fail to instantiate because of an import the host does not offer or a `describe()`
that returns an error. The real test is `/plugins/<app>`.
:::
