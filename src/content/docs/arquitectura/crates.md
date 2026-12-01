---
title: Las 25 crates
description: Qué hace cada crate de los dos workspaces, de qué depende y por qué el grafo está partido en dos velocidades.
---

Ferris se distribuye en **dos workspaces** que comparten `resolver = "2"`,
edición 2024 y versión `0.5.0`:

| Repositorio | Crates | Papel |
|---|---:|---|
| **FerrisCore** | 9 | Base mínima: núcleo, DB, schema, documentos, API, auth y la capa compartida del Desk. Sin verticales ni host wasm. |
| **FerrisFramework** | 16 | Fachada pública: Desk puro, CMS, verticales, host wasm, servidor y CLI. Depende de FerrisCore por `path`. |

En total son 25 crates. `FerrisDocs` es el tercer repositorio (Astro/Starlight)
y no es un workspace de Rust.

## Tabla

La columna **depende de** lista solo crates internos de los dos workspaces.

| Crate | Responsabilidad | Depende de |
|---|---|---|
| `ferris-core` | Taxonomía de errores, config, hooks, primitivas de permisos, tenant, workspaces, temas, `Value` y los puertos `QueuePort`/`MailerPort`/`ServiceHandles`. Casi todo puro. | — |
| `ferris-macro` | Proc-macros `#[doctype]`, `#[workflow]`, `#[permission]`, `#[job]`. | — |
| `ferris-db` | Pool, `Dialect`, builders SQL, migraciones y la **única** clasificación de `sqlx::Error`. | `core` |
| `ferris-schema` | Registro de DocTypes, `DoctypeMeta`/`FieldMeta`, contrato de cable, personalización y runner de migraciones. | `core`, `db` |
| `ferris-document` | Motor de documentos: `engine/`, `crud.rs`, `document/`, `naming/`, `validation/`, `workflow/`, `versioning`. | `core`, `db`, `schema` |
| `ferris-api` | Fachada REST, contrato `Module` de módulos nativos, `authz/`, `doc_meta.rs`, `custom_docperm.rs`, `store::DocStore`. | `core`, `db`, `auth`, `schema`, `document` |
| `ferris-auth` | Sesiones, OAuth2/PKCE, MFA, hashing de contraseñas, CSRF. | `core`, `db`, `document`, `schema` |
| `ferris-web-shared` | Contrato de cable, helpers de metadata, fechas, países y tablas de locales. **Sin Leptos, sin `web-sys`.** | `schema` |
| `ferris-web-ui` | Biblioteca de componentes Leptos del Desk retirado: ~90 primitivas, hooks y catálogo de clases. Sin routing ni fetching. | `web-shared` |
| `ferris-desk-core` | Máquina de estados pura del Desk Solid: reglas de metadata, reducers de formulario y lista, y los efectos que el adaptador ejecuta. Sin UI, sin I/O, sin runtime. | `schema`, `web-shared` |
| `ferris-desk-ports` | Traits de infraestructura que implementa el adaptador del Desk: HTTP, almacén local, realtime, reloj y catálogo de mensajes. Sin runtime ni `Send`. | `desk-core` |
| `ferris-desk-wasm` | Fachada wasm-bindgen sobre `ferris-desk-core`, con un artefacto por feature (`rules`, `form`, `list`). | `desk-core` |
| `ferris-website` | Superficie CMS/sitio público: DocTypes `Website*`, `Web Page`/`Web Form`, su workspace, Markdown y render de páginas. Sin Leptos. | `core`, `db`, `schema`, `api`, `document`, `web-shared` |
| `ferris-realtime` | Servidor socket.io, eventos y notificaciones de documento. | `core`, `auth` |
| `ferris-jobs` | Cola de trabajos sobre Redis, con dead-letter y el adaptador `QueuePort`. | `core`, `db` |
| `ferris-scheduler` | Cron sobre `ferris-jobs`. | `core`, `db`, `jobs` |
| `ferris-files` | Object storage S3-compatible, descargas firmadas y `FilesModule` (feature `http`: API del Desk, ruta pública y ciclo de vida). | `core`, `db`, `schema` (+ `api` con `http`) |
| `ferris-email` | Envío SMTP y DocTypes de cuenta de correo. | `core`, `schema`, `api`, `db`, `document`, `jobs` |
| `ferris-print` | Formatos de impresión editables (MiniJinja + Typst) a PDF/SVG/PNG/HTML y `PrintModule` con la feature `http`. | `core`, `schema`, `api`, `auth`, `document` (+ `http`) |
| `ferris-report` | Query Reports y Script Reports guardados, ejecución, exportación y `ReportModule` con la feature `http`. | `core`, `db`, `api`, `auth`, `document`, `script` |
| `ferris-script` | Sandbox Rhai (`sync`, `serde`): mutaciones de eventos de documento, `query(sql)` de Script Report y scripts de valor. Sin red, ficheros ni runtime. | `core` |
| `ferris-integrations` | OAuth/Google/LDAP/webhook: DocTypes y adaptadores. | `core`, `schema`, `api`, `auth`, `db`, `document`, `jobs` |
| `ferris-wasm` | Host wasmtime, `wit/ferris.wit`, capacidades, rutas declaradas. | `core`, `db`, `schema`, `auth`, `document`, `jobs`, `scheduler` |
| `ferris-server` | Constructor del router axum, roles, capas globales, arranque y composición de módulos. | todas las de Framework salvo `cli` y `desk-*` |
| `ferris-cli` | `ferris new/dev/serve/run/build/app/migrate/generate/deploy/tenant/shell/benchmark/info/doctor/config/role-permissions`. | `core`, `db`, `auth`, `schema`, `document`, `jobs`, `server`, `wasm`; `print` es opcional |

`ferris-api` no depende de ninguna vertical: cada feature implementa
`ferris_api::Module` y `ferris-server` la compone. Los detalles están en
[Módulos nativos](/arquitectura/modulos-nativos/).

`ferris-desk-web/` está en FerrisFramework pero **no es un crate**: es el SPA
SolidJS que se sirve como estático (ver más abajo).

## El Desk es un SPA sobre un núcleo puro

El Desk de producto no es un crate Rust de UI. Es `ferris-desk-web/`
(SolidJS 2 + Vite, CSR) montado sobre un núcleo Rust puro, una fachada wasm y
los puertos que el adaptador TypeScript implementa:

```text
ferris-desk-web (SolidJS, CSR)
        │  importa pkg/*.wasm
        ▼
ferris-desk-wasm ──▶ ferris-desk-core ──▶ ferris-web-shared / ferris-schema
        (bindings)      reglas + reducers        contrato puro
        ▲
        └── ferris-desk-ports  (traits que implementa el adaptador del SPA)
```

- `ferris-desk-core` decide: evalúa `depends_on`, valida el formulario y
  convierte un comando en el siguiente estado más una lista de `Effect`. No
  hace I/O y no decide permisos: el servidor sigue siendo la autoridad.
- `ferris-desk-wasm` expone esa API a JavaScript con wasm-bindgen. Se compila
  **por feature** (`--no-default-features --features form`), de modo que un
  bundle de formulario no arrastra el motor de listas. Los artefactos viven en
  `pkg/` y el build los copia a `dist/pkg/`.
- `ferris-desk-ports` declara las operaciones que el SPA ejecuta (HTTP, almacén
  local, realtime, reloj, mensajes); el adaptador TypeScript las implementa.
- El servidor **no renderiza** el Desk: la feature `web` sirve `index.html`, los
  assets con hash y `pkg/*.wasm`. El navegador resuelve la ruta y llama a
  `/api`. El CMS público lo sirve `ferris-website`, con o sin Desk.

`ferris-web-ui` y `ferris-web-shared` siguen en FerrisCore como capa compartida
del Desk retirado, no como Desk de producto: `ferris-web-shared` es el contrato
de cable y los helpers sin Leptos, y `ferris-web-ui` es la biblioteca de
componentes Leptos que sirvió de referencia para la paridad. El Desk Solid no
los usa.

## `default-members` y las dos velocidades

En **FerrisCore** los 9 crates son `default-members`: `cargo check` compila toda
la base. En **FerrisFramework** el default es deliberadamente barato e incluye
**6 crates**:

- `ferris-desk-core`, `ferris-desk-ports`, `ferris-realtime`, `ferris-jobs`,
  `ferris-scheduler`, `ferris-integrations`.

Quedan fuera del default `ferris-desk-wasm`, `ferris-website`, `ferris-files`,
`ferris-email`, `ferris-print`, `ferris-report`, `ferris-script`, `ferris-wasm`,
`ferris-server` y `ferris-cli`. El motivo es tiempo de compilación: wasmtime con
cranelift, el motor Rhai y el árbol de wasm-bindgen arrastran decenas de crates y
no hacen falta para tocar el motor de documentos. Cuando toques server/CLI/wasm o
una vertical pesada, usa el alias del workspace de Framework:

```bash
cargo check-cli   # -p ferris-cli -p ferris-server -p ferris-wasm --all-targets
```

Los crates de Framework referencian Core con rutas relativas
(`../../FerrisCore/ferris-*`), así que los dos repositorios deben estar uno al
lado del otro en el checkout de desarrollo.

:::tip
Si un cambio toca `ferris-cli/src/features.rs` o una tabla `[features]`,
hay que comprobar además la matriz mínima:
`cargo check -p ferris-cli --no-default-features --features api` y
`cargo check -p ferris-cli --features full`.
:::

## Macro vs schema

Son dos crates con responsabilidades distintas y sin dependencia entre ellas:

- `ferris-macro` solo depende de `syn`, `quote` y `proc-macro2`. No conoce el
  framework: emite código que **nombra** `ferris_schema::DoctypeMeta`,
  `ferris_core::PermissionRule` y `ferris_document::Document` por ruta absoluta,
  y el crate que usa la macro es quien resuelve esas rutas.
- `ferris-schema` es el dueño del dato: define `DoctypeMeta`, `FieldMeta`,
  `IndexMeta`, el contrato `contract::*`, el registro global y las migraciones.

La expansión de `#[doctype]` crea un `OnceLock<DoctypeMeta>` que se inicializa en
el primer uso y llama a `ferris_schema::registry::register_doctype`. Es decir: la
macro genera el *literal*, el schema define el *tipo* y el registro lo publica.

## Crates de verticales

Cada vertical es opcional y aporta una feature Cargo con su nombre en
`ferris-server` y `ferris-cli`: `email`, `files`, `print`, `report`,
`integrations`, `wasm` (más `api`, `web`, `cms`, `realtime`, `jobs`, `scheduler` y
el alias `full`). Un binario sin la feature no tiene el rol ni las rutas, y un
gate de `[features]` sobre un binario sin esa feature falla en el arranque con un
mensaje que pide recompilar.

`search` y `webhooks` no son features de Cargo: son flags de ejecución de
`[features]` cuyo código siempre se enlaza. `search = false` desmonta
`/api/search` en runtime; no existe un `--features search` que compilar. La
matriz completa está en [features](/configuracion/features/) y
[features del host](/referencia/host-features/).

`ferris-scheduler` y `ferris-email` implican `jobs`, porque ambos corren sobre la
cola. `ferris-report` y `ferris-server` implican además `ferris-script`, que solo
se compila donde un host ejecuta scripts.

## Dos casos que conviene mirar de cerca

**`ferris-integrations`** mezcla DocTypes (credenciales, webhooks) con adaptadores
de runtime, por eso depende de `auth`, `db`, `document` y `jobs` a la vez. Es la
vertical con más aristas del workspace.

**`test/`** no es miembro ni submódulo: está en `exclude = ["test"]` y en
`.gitignore`, y es el scaffold que genera `ferris new` (un guest WIT). Su
`test/wit/ferris.wit` debe seguir siendo byte-idéntico a
`ferris-wasm/wit/ferris.wit`; se comparan con `cmp` cuando cambia el contrato.

## Cómo leer el grafo

Si una crate necesita algo de otra que está por encima, la respuesta casi nunca
es añadir la arista: se mueve el tipo al seam correcto. `ferris-core` no puede
depender de `ferris-auth`, y por eso `check_permission` vive en `core` junto al
motor que gobierna. `ferris-document` no puede depender de `ferris-auth`, y por
eso el usuario llega como `ferris_core::User` en el `EngineContext`. La misma
regla vale para el Desk: el núcleo puro no importa la UI, y Framework depende de
Core, nunca al revés.
