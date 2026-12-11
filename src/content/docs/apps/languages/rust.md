---
title: Rust
description: Scaffold, wit-bindgen 0.62, build for wasm32-wasip3 and async examples of describe and doctype-event, with the most common errors.
---

Rust produces the smallest component with the least runtime: the compiler knows
the WIT and there is no embedded interpreter.

## Scaffold

```bash
ferris new mi-app
ferris dev --app mi-app      # from the bench root
```

The scaffold creates the bench and the app:

```text
bench/
  config/ferris.toml       # [apps] wasm_dir = "apps"
  apps/mi-app/
    .cargo/config.toml     # target = wasm32-wasip3
    Cargo.toml             # cdylib + wit-bindgen 0.62 + [profile.dev]
    rust-toolchain.toml    # pinned channel and wasip3/wasip2 targets
    wit/ferris.wit         # copy of the contract
    src/lib.rs             # describe + async exports of the world
```

The scaffold sets `[profile.dev] opt-level = 1`, so the development profile does
not compile the component unoptimised. It also enables `async-spawn` in
`wit-bindgen` and brings a response helper that creates the `stream<u8>` with
`wit_stream::new` and writes it from `spawn_local`. An app created before `0.4.0`
keeps `target = "wasm32-wasip2"` and keeps compiling there; the app's declaration
rules.

With `ferris new --standalone mi-app` you get the old layout
(`mi-app/config/ferris.toml`, `wasm_dir = "plugins"`).

`ferris new` is optional: you can assemble the project by hand. What is not
optional is the exact WIT.

## Cargo

```toml
[lib]
crate-type = ["cdylib"]

[dependencies]
wit-bindgen = { version = "0.62", features = ["async-spawn"] }
serde_json = "1"        # only if you parse the JSON of `doc.data`
```

`async-spawn` enables `wit_bindgen::spawn_local`: the response is written in a
child task because the writer cannot be drained before returning the export.
Without that feature, a response `stream<u8>` cannot be built without blocking.

```toml
# .cargo/config.toml
[build]
target = "wasm32-wasip3"
```

The `wasm32-wasip3` target produces a component directly; `wasm-tools` is not
needed. The p3 surface of `wasmtime-wasi` 49 is experimental and incomplete (the
host links clocks, randomness, console and the filesystem, never sockets); see
[asynchrony and threads](/apps/async-y-hilos/).

## Bindings

```rust
wit_bindgen::generate!({
    world: "ferris-app",
    path: "wit/ferris.wit",
});

use ferris::framework::{descriptor, descriptor_network, types};
```

The macro generates the contract's types (`descriptor::Descriptor`,
`types::Error`, `data::Document`, the records of each `descriptor-*`, …) and a
`Guest` trait with the nine exports, declared **`async fn`**. It also generates
the 62 imported functions as `async fn`: every call is awaited with `.await`. The
`impl Guest` must write the exports as `async fn` and `async: true` is not passed
to the macro: the WIT already fixes the asynchronous lift of exports and imports.

## Minimal `describe()`

```rust
struct App;

impl Guest for App {
    async fn describe() -> Result<descriptor::Descriptor, types::Error> {
        Ok(descriptor::Descriptor {
            // Only the specific ones: the primordial ones are already granted.
            capabilities: vec![],
            declarations: vec![
                descriptor::Declaration::Route(descriptor_network::Route {
                    id: "api".to_string(),
                    method: "*".to_string(),
                    path: "/notas".to_string(),
                    kind: descriptor_network::RouteKind::Http,
                    auth: Some(types::RouteAuth::Session),
                    body_limit: Some(256 * 1024),
                    tls_server: None,
                    listener: None,
                }),
            ],
            version: Some("0.1.0".to_string()),
        })
    }

    // The other eight exports of the trait go here (handle-request, …, ui-widget).
}
```

The generated records do not implement `Default`: every field is written. A
DocType is **not** a `declaration`: it lives in `plugins/<app>/doctypes/*.json`
and the host applies it from the world. Each `declaration` variant is optional; if
you do not use it, it does not appear.

## A `doctype-event` in the same `impl`

```rust
async fn doctype_event(
    event: String,
    doctype: String,
    name: String,
    data: String,
) -> Result<(), Error> {
    if event == "validate" && doctype == "Nota" {
        let doc: serde_json::Value = serde_json::from_str(&data)
            .map_err(|e| types::Error::ValidationFailed(e.to_string()))?;
        let titulo = doc["titulo"].as_str().unwrap_or_default();
        if titulo.trim().is_empty() {
            // 422 and the row is not written.
            return Err(types::Error::ValidationFailed(
                "the title is required".to_string(),
            ));
        }
    }
    Ok(())
}
```

At a `before-*` point, returning `Err` aborts; everywhere else, the document is
already persisted. If the handler calls the host — `data`, `platform`, `events` —
the call is also asynchronous and awaited: `data::get(doctype, vec![name]).await?`.
The full table is in [lifecycle](/apps/ciclo-de-vida/).

## Bodies are streams {#los-cuerpos-son-streams}

`types.request.body` and `types.response.body` are `stream<u8>`. To answer, create
a pair with `wit_stream::new::<u8>()`, keep the writer and return the reader; the
write goes in a child task:

```rust
fn response(status: u16, headers: Vec<(String, String)>, body: Vec<u8>) -> Response {
    let (mut writer, reader) = wit_stream::new::<u8>();
    wit_bindgen::spawn_local(async move {
        // A cut is a host cancellation; the rest is discarded.
        let _leftover = writer.write_all(body).await;
        drop(writer);
    });
    Response { status, headers, body: reader }
}
```

The writer **cannot** write everything and then return: `write_all` only makes
progress when the host reads, and the host does not receive the stream until the
export returns. That is the deadlock `spawn_local` avoids; `drop(writer)` closes
the stream. If the guest returns the reader without writing or releasing the
writer, the host waits forever: wasmtime does not run the epoch timer while the
guest is suspended on a stream.

## A `handle-request` in the same `impl`

```rust
async fn handle_request(
    route_id: String,
    req: Request,
) -> Result<Response, Error> {
    if route_id != "api" {
        return Err(Error::NotFound(route_id));
    }
    // The incoming body is also a stream: it has to be consumed.
    let _body = req.body.collect().await;
    if req.method != "GET" {
        return Ok(response(
            405,
            vec![("allow".to_string(), "GET".to_string())],
            Vec::new(),
        ));
    }
    // Any import is asynchronous: it is awaited with `.await`.
    let user = platform::current_user().await?;
    Ok(response(
        200,
        vec![("content-type".to_string(), "application/json".to_string())],
        format!(r#"{{"ok":true,"user":"{}"}}"#, user.name).into_bytes(),
    ))
}
```

`req.path` is what follows the prefix; `req.query` arrives without `?`. The host
filters the headers the guest must not return.

Streaming does not reach end to end: the server buffers the request before
crossing the boundary and the host drains the response to `Vec<u8>` inside the
instance lock before handing it to axum. The streams are in the contract, but they
are not zero-copy or a live forward. Details in
[asynchrony and threads](/apps/async-y-hilos/#el-límite-del-host).

## Build

```bash
cargo build --target wasm32-wasip3 --release
```

Output: `target/wasm32-wasip3/release/<nombre_del_crate>.wasm`. The crate uses
underscores (`mi-app` → `mi_app.wasm`); the app is named like the package you
publish. A legacy app that declares `wasm32-wasip2` keeps the
`target/wasm32-wasip2/…` path.

```bash
ferris dev --app mi-app    # develop: builds, loads and reloads on change
ferris build --app mi-app  # catalogue package in apps/mi-app/
```

You do not need `ferris build` before `ferris dev`: the development server builds
the component it loads.

## Common errors

| Error | Cause | Fix |
|---|---|---|
| `can't find crate for core` | missing target | `rustup target add wasm32-wasip3` (or the declared one) |
| the `.wasm` is not a component | you built without the component target | use `wasm32-wasip3`/`wasm32-wasip2` or `ferris build` |
| `not a cdylib` / no `.wasm` | missing `crate-type` | add `crate-type = ["cdylib"]` |
| a missing export | the `Guest` trait is incomplete | implement all nine or return an error for the ones you do not use |
| an `fn` signature does not compile | the exports are `async fn` | write all nine as `async fn`; do not set `async: true` |
| a host call does not compile | the imports are `async fn` | await the call with `.await` |
| the export hangs | the response body was not closed or the incoming one was not read | use `wit_stream` + `spawn_local` and consume `req.body` |
| the host does not instantiate | `wit/ferris.wit` is not the contract | copy it again, unedited |
| `permission-denied` | a specific capability not declared | add it to `capabilities` |

:::caution[Do not implement `Guest` halfway]
The trait has one method per export. If one is missing, the crate does not
compile; if your editor only shows two, the rest are elsewhere in the `impl`. The
ones you do not use must return a typed error, not be left empty.
:::

## Check it

```bash
wasm-tools validate target/wasm32-wasip3/release/mi_app.wasm
wasm-tools component wit target/wasm32-wasip3/release/mi_app.wasm | head -20
curl -s localhost:8000/plugins/mi-app | jq '.routes, .methods'
curl -s localhost:8000/api/doctype | jq -r '.data[].name'
```
