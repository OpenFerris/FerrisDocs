---
title: Getting started
description: "The common path for any language: copy the WIT, generate bindings, implement describe and one handler, build, validate and load the component."
---

This path is the same in every language. Only the two tools change: the one that
generates the bindings and the one that produces the component. If you already
have a `.wasm` that implements the world, jump straight to step 7.

## What you need

The contract (`wit/ferris.wit`), a component toolchain, `wasm-tools` and a
running host (`ferris dev`, `ferris run` or `ferris serve --all`). `wasm-tools`
is the only tool common to all languages:

```bash
wasm-tools validate mi-app.wasm
wasm-tools component wit mi-app.wasm
```

The second command prints the component's world. It must list the
`ferris:framework/*@0.5.0` imports and the nine exports; the nine exports and
the 62 imported functions are `async func`. If not, the binary is not the one the
host expects.

## Step 1 — Get the contract

Copy `ferris.wit` from the host installation or from the `ferris new` scaffold:

```text
mi-app/
  wit/
    ferris.wit      # exact copy; do not edit it
```

The file is the source of truth for the contract. Do not adapt it, do not trim it
and do not change its `package`: the host links exactly the
`ferris:framework@0.5.0` interfaces.

:::caution[Do not invent the WIT]
A paraphrased contract produces a component that compiles and does not
instantiate. If you are unsure about a type, read the file; the
[The WIT contract](/apps/wit/) page explains it, but the `.wit` is authoritative.
:::

## Step 2 — Generate the bindings

Each toolchain has its own command. The idea is always the same: read
`wit/ferris.wit`, pick the `ferris-app` world and generate types and export
skeletons in your language.

| Language | Command |
|---|---|
| Rust | `wit-bindgen` in `build.rs` or a macro; see [Rust](/apps/languages/rust/) |
| Python | `componentize-py -d wit -w ferris-app bindings <modulo>` |
| JS/TS | `npx jco scaffold mi-app --wit wit/ferris.wit` |
| Go | `componentize-go --world ferris-app bindings --format` |
| Others | `wit-bindgen <language> wit --world ferris-app` |

The bindings generate two things: the contract's **types** (records, variants,
enums) and the **stubs** of the exports you must implement. The interfaces the
world imports (`types`, `data`, `http`, `streams`, `datagrams`, `dns`, `platform`,
`config`, `cache`, `jobs`, `pki`, `process`, `events` and `descriptor`) show up as
functions and types you use.

The nine exports and the 62 imported functions are **`async func`**: implement
the exports in their asynchronous form and await every imported call (`.await` in
Rust). The *lift* type is fixed by the WIT, not by a generator option; a
synchronous export does not fit the world. The Rust scaffold enables the
`async-spawn` feature of `wit-bindgen` to write the response in a child task. See
[asynchrony and threads](/apps/async-y-hilos/).

## Step 3 — Implement `describe()`

`describe()` is the only export the host always calls. It returns the
`descriptor`; start with the minimum and grow afterwards:

```wit
// Shape of the returned value, not code in your language.
capabilities: []
declarations: []
version: none
```

That is already a valid app: it loads and exposes nothing. From there, add
runtime declarations such as `locale`, `asset`, `subscription`, `theme` or
`website`. Routes and methods are fixtures: a minimal route is a row of the
`Route` DocType in `fixtures/route.json`:

```json
{
  "doctype": "Route",
  "records": [{
    "name": "api",
    "method": "*",
    "path": "/notas",
    "kind": "http",
    "auth": "session"
  }]
}
```

`auth` can be omitted: it then inherits the `auth-mode` declaration. Check
[descriptor](/apps/descriptor/) for every field and its defaults.

A DocType does **not** go in `describe()`. The scaffold writes it in the app's
world and the host applies it:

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

`ferris new` also generates `fixtures/` with `Route`, `Method`, `Folder` and
`Workspace` definitions, an empty `hooks.json` and the report, format and script
folders. The full format is in
[apps on disk](/configuracion/apps/#metadata-en-archivos).

## Step 4 — Implement a handler

Pick one of the two paths depending on what you want to demonstrate.

### An HTTP route

```text
handle-request(route-id, request) -> response
```

- `route-id` is the `id` you declared, or a reserved one (`plugins`, `api`,
  `method:<name>`).
- `req.path` (the request's `path` field) is what follows the prefix; parse it
  yourself. The exact parameter names are fixed by your binding.
- The response carries `status`, `headers` and `body`, but `body` is a
  `stream<u8>`, just like `req.body`: it is not a byte list.

In Rust, the incoming body is read with `req.body.collect().await` and the
outgoing one is created with `wit_stream::new::<u8>()`: the writer writes in
`wit_bindgen::spawn_local` and the export returns the reader immediately. Writing
the whole body before returning blocks the call, because the host does not read
the stream until it receives it. The full pattern is in
[Rust](/apps/languages/rust/#los-cuerpos-son-streams).

Return `404` for anything you do not recognise. The host respects your status and
filters only hop-by-hop headers and the ones the framework owns.

### A DocType event

```text
doctype-event(event, doctype, name, data) -> result
```

`data` is the document in canonical JSON. At a `before-*` point, returning an
error **aborts** the write; everywhere else, the document is already persisted.
The full table is in [lifecycle](/apps/ciclo-de-vida/).

:::tip[Start with `validate`]
A `doctype-event` that rejects an invalid document is the fastest way to check
that the contract, the bindings and the load work end to end.
:::

## Step 5 — Build the `.wasm`

The result must be a **component**, not a core module. The file name will be the
app name.

| Language | Typical output |
|---|---|
| Rust | `target/wasm32-wasip3/release/<crate>.wasm` (a legacy app can stay on `wasm32-wasip2`) |
| Python | `app.wasm` (`-o app.wasm`) |
| JS/TS | `dist/<name>.wasm` from the generated project |
| Go | `main.wasm` |

The exact commands, with their flags, are in [Building](/apps/building/).

## Step 6 — Validate

```bash
wasm-tools validate mi-app.wasm
wasm-tools component wit mi-app.wasm
```

Acceptance criteria:

- it validates without errors and the output imports `ferris:framework/*@0.5.0`
  (the synthesised world may be called `root`; the interfaces are what matters);
- the nine `async` exports are present (`describe`, `handle-request`,
  `doctype-event`, `handle-stream`, `handle-stream-event`, `handle-datagram`,
  `handle-job`, `ui-asset`, `ui-widget`) and the 62 imported functions are also
  `async`;
- the `request` and `response` bodies are `stream<u8>` (outbound HTTP stays as
  `list<u8>`);
- there are no imports outside the contract (WASI allowed, no SQL and no
  sockets).

## Step 7 — Load it

The host publishes what `[apps] wasm_dir` contains. In a bench, `ferris build`
leaves the package in `apps/<app>/` and publishes it; a `.wasm` from another
language gets in with `ferris app install mi-app.wasm`, which creates the minimal
package in the global catalogue. In a `--standalone`, the directory is
`plugins/`:

```bash
# from an already compiled .wasm: minimal package in the global catalogue
ferris app install mi-app.wasm

# from the bench sources
ferris dev --app mi-app
ferris serve                            # production: roles from [server] roles
```

`ferris serve --all` also serves every role. With the bench's default
configuration there is nothing to edit: `[apps] wasm_dir = "apps"` and its
allowlist is empty, which means "publish every component it finds":

```toml
[apps]
wasm_dir = "apps"
enabled = []        # empty = all of them
```

`enabled` is an allowlist. Adding a name with no file is a startup error: the
host does not ignore an app it was asked to serve.

For a site, the package is copied and its version pinned:

```bash
ferris site install-app mi-app --site acme
```

## Step 8 — Check that it is alive

```bash
curl -s localhost:8000/plugins/mi-app | jq '{capabilities, routes, doctypes, methods}'
```

If it answers `404`, the host did not find the component or could not instantiate
it. If it returns the descriptor, the app is loaded and the surface is the one it
declared. Then try the declared route and the event:

```bash
# the scaffold declares /apps/<app>; a custom route uses the path you declared
curl -s localhost:8000/apps/mi-app

# the app's API, with the declared route policy or session by default
curl -s localhost:8000/api/plugins/mi-app/notas

curl -s -X POST localhost:8000/api/resource/Nota -H 'content-type: application/json' \
  -d '{"titulo": "Primera"}'
```

:::caution[`/plugins/<app>/*` only in development]
The direct forward to the guest (`/plugins/mi-app/notas`) is a `ferris dev`
surface. In `serve` only the descriptor, the assets and the widgets are served
under `/plugins/<app>/…`; everything else answers `404`. The production entry
point is the declared route or `/api/plugins/<app>/*`.
:::

## Project structure, without choosing a language

| Language | Typical structure |
|---|---|
| Rust (bench) | `apps/<app>/{.cargo/config.toml,Cargo.toml,src/lib.rs,wit/ferris.wit}`, `config/ferris.toml`, `sites/` |
| Rust (`--standalone`) | `.cargo/config.toml`, `Cargo.toml`, `src/lib.rs`, `wit/ferris.wit`, `plugins/` |
| Python | `mi_app.py`, `wit/ferris.wit`, `app.wasm` |
| JS/TS | `package.json`, `src/`, `wit/`, `types/`, `dist/` |
| Go | `go.mod`, `main.go`, `wit/`, `main.wasm` |
| C/C++/C#/Zig | your build manifest, `wit/` and the final `.wasm` |

None of that is imposed by the host: only the component and the directory that
`[apps] wasm_dir` names matter. The [Languages](/apps/languages/) page compares
the toolchains.

## First-time errors

| Symptom | Usual cause |
|---|---|
| `404` at `/plugins/<app>` | the file is not in `wasm_dir` or the name does not match |
| `404` at `/plugins/<app>/something` under `serve` | the forward only exists in `ferris dev`; use the declared route or `/api/plugins` |
| failure to instantiate | it is a core module, not a component, or the world is not the contract |
| `403` with `permission-denied` | a specific capability is missing from `describe()` |
| the route answers `404` | there is no `Route` fixture row for it, or it clashes with a framework prefix |
| the event does not arrive | the DocType is not the one you declared, or the point is not emitted |

Continue in [Debugging](/apps/depuracion/) for the details of each one.
