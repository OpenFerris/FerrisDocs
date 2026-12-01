---
title: Rust
description: Scaffold, wit-bindgen 0.62, build para wasm32-wasip3 y ejemplos async de describe y doctype-event, con los errores más comunes.
---

Rust produce el componente más pequeño y con menos runtime: el compilador conoce
el WIT y no hay intérprete embebido.

## Scaffold

```bash
ferris new mi-app
ferris dev --app mi-app      # desde la raíz del bench
```

El scaffold crea el bench y la app:

```text
bench/
  config/ferris.toml       # [apps] wasm_dir = "apps"
  apps/mi-app/
    .cargo/config.toml     # target = wasm32-wasip3
    Cargo.toml             # cdylib + wit-bindgen 0.62 + [profile.dev]
    rust-toolchain.toml    # canal y targets wasip3/wasip2 fijados
    wit/ferris.wit         # copia del contrato
    src/lib.rs             # describe + exports async del world
```

El scaffold fija `[profile.dev] opt-level = 1`, para que el perfil de desarrollo
no compile el componente sin optimizar. Una app creada antes de `0.5.0` conserva
`target = "wasm32-wasip2"` y sigue compilando ahí; la declaración de la app
manda.

Con `ferris new --standalone mi-app` obtienes el layout antiguo
(`mi-app/config/ferris.toml`, `wasm_dir = "plugins"`).

`ferris new` es opcional: puedes montar el proyecto a mano. Lo que no es
opcional es el WIT exacto.

## Cargo

```toml
[lib]
crate-type = ["cdylib"]

[dependencies]
wit-bindgen = "0.62"
serde_json = "1"        # solo si analizas el JSON de `doc.data`
```

```toml
# .cargo/config.toml
[build]
target = "wasm32-wasip3"
```

El target `wasm32-wasip3` produce un componente directamente; no hace falta
`wasm-tools`. La superficie p3 de `wasmtime-wasi` 49 es experimental e
incompleta (el host enlaza relojes, aleatoriedad, consola y sistema de ficheros,
nunca sockets); ver [asincronía e hilos](/apps/async-y-hilos/).

## Bindings

```rust
wit_bindgen::generate!({
    world: "ferris-app",
    path: "wit/ferris.wit",
});

use ferris::framework::{descriptor, descriptor_data, descriptor_network, descriptor_ui, types};
```

La macro genera los tipos del contrato (`descriptor::Descriptor`,
`types::Error`, `data::Document`, los records de cada `descriptor-*`, …) y un
trait `Guest` con los nueve exports, declarados **`async fn`** desde `0.5.0`. El
`impl Guest` debe escribirlos como `async fn` y no se pasa `async: true` a la
macro: el WIT ya fija el lift asíncrono y la opción forzaría también los imports
a asíncrono.

## `describe()` mínimo

```rust
struct App;

impl Guest for App {
    async fn describe() -> Result<descriptor::Descriptor, types::Error> {
        Ok(descriptor::Descriptor {
            // Solo las específicas: las primordiales ya están concedidas.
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
                descriptor::Declaration::Doctype(descriptor_data::Doctype {
                    name: "Nota".to_string(),
                    is_submittable: false,
                    is_single: false,
                    allow_submit: false,
                    allow_cancel: false,
                    allow_amend: false,
                    allow_delete: true,
                    allow_copy: true,
                    allow_print: true,
                    allow_rename: false,
                    in_calendar: false,
                    in_kanban: false,
                    in_gantt: false,
                    in_tree_view: false,
                    in_report_view: false,
                    view: descriptor_ui::DocView::Form,
                    fields: vec![
                        descriptor_data::Field::Name("titulo".to_string()),
                        descriptor_data::Field::Name("cuerpo".to_string()),
                    ],
                    indexes: vec![],
                    list_default_order: Some("titulo asc".to_string()),
                }),
            ],
            version: Some("0.1.0".to_string()),
        })
    }

    // Aquí van los otros ocho exports del trait (handle-request, …, ui-widget).
}
```

Los records generados no implementan `Default`: cada campo se escribe.

## Un `doctype-event` en el mismo `impl`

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
            // 422 y la fila no se escribe.
            return Err(types::Error::ValidationFailed(
                "el título es obligatorio".to_string(),
            ));
        }
    }
    Ok(())
}
```

En un punto `before-*`, devolver `Err` aborta; en el resto, el documento ya está
persistido. La tabla completa está en [ciclo de vida](/apps/ciclo-de-vida/).

## Un `handle-request` en el mismo `impl`

```rust
async fn handle_request(
    route_id: String,
    req: HttpRequest,
) -> Result<Response, Error> {
    if route_id != "api" {
        return Err(types::Error::NotFound(route_id));
    }
    if req.method != "GET" {
        return Ok(Response {
            status: 405,
            headers: vec![("allow".to_string(), "GET".to_string())],
            body: b"method not allowed".to_vec(),
        });
    }
    Ok(Response {
        status: 200,
        headers: vec![("content-type".to_string(), "application/json".to_string())],
        body: br#"{"ok":true}"#.to_vec(),
    })
}
```

`req.path` es lo que sigue al prefijo; `req.query` llega sin `?`. El host filtra
las cabeceras que no debe devolver el guest.

## Build

```bash
cargo build --target wasm32-wasip3 --release
```

Salida: `target/wasm32-wasip3/release/<nombre_del_crate>.wasm`. El crate usa
guiones bajos (`mi-app` → `mi_app.wasm`); la app se llama como el paquete que
publiques. Una app legacy que declara `wasm32-wasip2` mantiene la ruta
`target/wasm32-wasip2/…`.

```bash
ferris dev --app mi-app    # desarrolla: compila, carga y recarga al cambiar
ferris build --app mi-app  # paquete de catálogo en apps/mi-app/
```

No necesitas `ferris build` antes de `ferris dev`: el servidor de desarrollo
compila el componente que carga.

## Errores comunes

| Error | Causa | Arreglo |
|---|---|---|
| `can't find crate for core` | falta el target | `rustup target add wasm32-wasip3` (o el declarado) |
| el `.wasm` no es un componente | compilaste sin el target de componente | usa `wasm32-wasip3`/`wasm32-wasip2` o `ferris build` |
| `not a cdylib` / no hay `.wasm` | falta `crate-type` | añade `crate-type = ["cdylib"]` |
| falta un export | el trait `Guest` no está completo | implementa los nueve o devuelve error en los que no uses |
| una firma `fn` no compila | los exports son `async fn` | escribe los nueve como `async fn`; no pongas `async: true` |
| el host no instancia | `wit/ferris.wit` no es el contrato | cópialo de nuevo, sin editar |
| `permission-denied` | capacidad específica sin declarar | añádela a `capabilities` |

:::caution[No implementes `Guest` a medias]
El trait tiene un método por export. Si falta uno, el crate no compila; si tu
editor solo te muestra dos, es que el resto está en otra parte del `impl`. Los
que no uses deben devolver un error tipado, no quedar vacíos.
:::

## Comprobarlo

```bash
wasm-tools validate target/wasm32-wasip3/release/mi_app.wasm
wasm-tools component wit target/wasm32-wasip3/release/mi_app.wasm | head -20
curl -s localhost:8000/plugins/mi-app | jq '.routes, .doctypes'
```
