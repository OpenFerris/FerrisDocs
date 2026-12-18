---
title: The 25 crates
description: What each crate of the two workspaces does, what it depends on, and why the graph is split into two speeds.
---

Ferris is distributed as **two workspaces** that share `resolver = "2"`,
edition 2024 and version `0.5.0`:

| Repository | Crates | Role |
|---|---:|---|
| **FerrisCore** | 9 | Minimal base: core, DB, schema, documents, API, auth and the shared Desk layer. No verticals and no wasm host. |
| **FerrisFramework** | 16 | Public facade: pure Desk, CMS, verticals, wasm host, server and CLI. Depends on FerrisCore by `path`. |

In total there are 25 crates. `FerrisDocs` is the third repository
(Astro/Starlight) and is not a Rust workspace.

## Table

The **depends on** column lists only internal crates of the two workspaces.

| Crate | Responsibility | Depends on |
|---|---|---|
| `ferris-core` | Error taxonomy, config, hooks, permission primitives, tenant, workspaces, themes, `Value` and the `QueuePort`/`MailerPort`/`ServiceHandles` ports. Almost everything is pure. | — |
| `ferris-macro` | Proc-macros `#[doctype]`, `#[workflow]`, `#[permission]`, `#[job]`. | — |
| `ferris-db` | Pool, `Dialect`, SQL builders, migrations and the **only** classification of `sqlx::Error`. | `core` |
| `ferris-schema` | DocType registry, `DoctypeMeta`/`FieldMeta`, wire contract, customization and migration runner. | `core`, `db` |
| `ferris-document` | Document engine: `engine/`, `crud.rs`, `document/`, `naming/`, `validation/`, `workflow/`, `versioning`. | `core`, `db`, `schema` |
| `ferris-api` | REST facade, `Module` contract for native modules, `authz/`, `doc_meta.rs`, `custom_docperm.rs`, `store::DocStore`. | `core`, `db`, `auth`, `schema`, `document` |
| `ferris-auth` | Sessions, OAuth2/PKCE, MFA, password hashing, CSRF. | `core`, `db`, `document`, `schema` |
| `ferris-web-shared` | Wire contract, metadata helpers, dates, countries and locale tables. **No Leptos, no `web-sys`.** | `schema` |
| `ferris-web-ui` | Leptos component library of the retired Desk: ~90 primitives, hooks and class catalogue. No routing or fetching. | `web-shared` |
| `ferris-desk-core` | Pure state machine of the Solid Desk: metadata rules, form and list reducers, and the effects the adapter executes. No UI, no I/O, no runtime. | `schema`, `web-shared` |
| `ferris-desk-ports` | Infrastructure traits implemented by the Desk adapter: HTTP, local store, realtime, clock and message catalogue. No runtime, no `Send`. | `desk-core` |
| `ferris-desk-wasm` | wasm-bindgen facade over `ferris-desk-core`, with one artifact per feature (`rules`, `form`, `list`). | `desk-core` |
| `ferris-website` | CMS/public-site surface: `Website*` DocTypes, `Web Page`/`Web Form`, their workspace, Markdown and page rendering. No Leptos. | `core`, `db`, `schema`, `api`, `document`, `web-shared` |
| `ferris-realtime` | socket.io server, events and document notifications. | `core`, `auth` |
| `ferris-jobs` | Job queue on Redis, with dead-letter and the `QueuePort` adapter. | `core`, `db` |
| `ferris-scheduler` | Cron on top of `ferris-jobs`. | `core`, `db`, `jobs` |
| `ferris-files` | S3-compatible object storage, signed downloads and `FilesModule` (feature `http`: Desk API, public route and lifecycle). | `core`, `db`, `schema` (+ `api` with `http`) |
| `ferris-email` | SMTP delivery and email account DocTypes. | `core`, `schema`, `api`, `db`, `document`, `jobs` |
| `ferris-print` | Editable print formats (MiniJinja + Typst) to PDF/SVG/PNG/HTML and `PrintModule` with the `http` feature. | `core`, `schema`, `api`, `auth`, `document` (+ `http`) |
| `ferris-report` | Stored Query Reports and Script Reports, execution, export and `ReportModule` with the `http` feature. | `core`, `db`, `api`, `auth`, `document`, `script` |
| `ferris-script` | Rhai sandbox (`sync`, `serde`): document-event mutations, Script Report `query(sql)` and value scripts. No network, files or runtime. | `core` |
| `ferris-integrations` | OAuth/Google/LDAP/webhook: DocTypes and adapters. | `core`, `schema`, `api`, `auth`, `db`, `document`, `jobs` |
| `ferris-wasm` | wasmtime host, `wit/ferris.wit`, capabilities, declared routes. | `core`, `db`, `schema`, `auth`, `document`, `jobs`, `scheduler` |
| `ferris-server` | axum router builder, roles, global layers, startup and module composition. | every Framework crate except `cli` and `desk-*` |
| `ferris-cli` | `ferris new/dev/serve/run/build/app/migrate/generate/deploy/tenant/shell/benchmark/info/doctor/config/role-permissions`. | `core`, `db`, `auth`, `schema`, `document`, `jobs`, `server`, `wasm`; `print` is optional |

`ferris-api` does not depend on any vertical: each feature implements
`ferris_api::Module` and `ferris-server` composes it. The details are in
[Native modules](/arquitectura/modulos-nativos/).

`ferris-desk-web/` lives in FerrisFramework but **is not a crate**: it is the
SolidJS SPA served as a static bundle (see below).

## The Desk is an SPA over a pure core

The product Desk is not a Rust UI crate. It is `ferris-desk-web/`
(SolidJS 2 + Vite, CSR) mounted on a pure Rust core, a wasm facade and the ports
the TypeScript adapter implements:

```text
ferris-desk-web (SolidJS, CSR)
        │  importa pkg/*.wasm
        ▼
ferris-desk-wasm ──▶ ferris-desk-core ──▶ ferris-web-shared / ferris-schema
        (bindings)      reglas + reducers        contrato puro
        ▲
        └── ferris-desk-ports  (traits que implementa el adaptador del SPA)
```

- `ferris-desk-core` decides: it evaluates `depends_on`, validates the form and
  turns a command into the next state plus a list of `Effect`. It does no I/O and
  does not decide permissions: the server remains the authority.
- `ferris-desk-wasm` exposes that API to JavaScript with wasm-bindgen. It is
  compiled **per feature** (`--no-default-features --features form`), so a form
  bundle does not drag in the list engine. The artifacts live in `pkg/` and the
  build copies them to `dist/pkg/`.
- `ferris-desk-ports` declares the operations the SPA executes (HTTP, local
  store, realtime, clock, messages); the TypeScript adapter implements them.
- The server **does not render** the Desk: the `web` feature serves `index.html`,
  the hashed assets and `pkg/*.wasm`. The browser resolves the route and calls
  `/api`. The public CMS is served by `ferris-website`, with or without the Desk.

`ferris-web-ui` and `ferris-web-shared` remain in FerrisCore as the shared layer
of the retired Desk, not as the product Desk: `ferris-web-shared` is the wire
contract and the helpers without Leptos, and `ferris-web-ui` is the Leptos
component library that served as reference for parity. The Solid Desk does not
use them.

## `default-members` and the two speeds

In **FerrisCore** the 9 crates are `default-members`: `cargo check` compiles the
whole base. In **FerrisFramework** the default is deliberately cheap and includes
**6 crates**:

- `ferris-desk-core`, `ferris-desk-ports`, `ferris-realtime`, `ferris-jobs`,
  `ferris-scheduler`, `ferris-integrations`.

`ferris-desk-wasm`, `ferris-website`, `ferris-files`, `ferris-email`,
`ferris-print`, `ferris-report`, `ferris-script`, `ferris-wasm`, `ferris-server`
and `ferris-cli` stay out of the default. The reason is compile time: wasmtime
with cranelift, the Rhai engine and the wasm-bindgen tree pull in dozens of
crates and are not needed to touch the document engine. When you touch
server/CLI/wasm or a heavy vertical, use the Framework workspace alias:

```bash
cargo check-cli   # -p ferris-cli -p ferris-server -p ferris-wasm --all-targets
```

Framework crates reference Core with relative paths
(`../../FerrisCore/ferris-*`), so the two repositories must sit next to each
other in the development checkout.

:::tip
If a change touches `ferris-cli/src/features.rs` or a `[features]` table, you
must also check the minimal matrix:
`cargo check -p ferris-cli --no-default-features --features api` and
`cargo check -p ferris-cli --features full`.
:::

## Macro vs schema

They are two crates with different responsibilities and no dependency on each
other:

- `ferris-macro` only depends on `syn`, `quote` and `proc-macro2`. It does not
  know the framework: it emits code that **names** `ferris_schema::DoctypeMeta`,
  `ferris_core::PermissionRule` and `ferris_document::Document` by absolute path,
  and the crate that uses the macro resolves those paths.
- `ferris-schema` owns the data: it defines `DoctypeMeta`, `FieldMeta`,
  `IndexMeta`, the `contract::*` contract, the global registry and the migrations.

The expansion of `#[doctype]` creates a `OnceLock<DoctypeMeta>` that is
initialized on first use and calls
`ferris_schema::registry::register_doctype`. In other words: the macro generates
the *literal*, the schema defines the *type* and the registry publishes it.

## Vertical crates

Each vertical is optional and contributes a Cargo feature with its name in
`ferris-server` and `ferris-cli`: `email`, `files`, `print`, `report`,
`integrations`, `wasm` (plus `api`, `web`, `cms`, `realtime`, `jobs`, `scheduler`
and the `full` alias). A binary without the feature has neither the role nor the
routes, and a `[features]` gate on a binary without that feature fails at startup
with a message asking for a rebuild.

`search` and `webhooks` are not Cargo features: they are runtime flags of
`[features]` whose code is always linked. `search = false` unmounts
`/api/search` at runtime; there is no `--features search` to compile. The full
matrix is in [features](/configuracion/features/) and
[host features](/referencia/host-features/).

`ferris-scheduler` and `ferris-email` imply `jobs`, because both run on the
queue. `ferris-report` and `ferris-server` also imply `ferris-script`, which is
only compiled where a host runs scripts.

## Two cases worth a closer look

**`ferris-integrations`** mixes DocTypes (credentials, webhooks) with runtime
adapters, which is why it depends on `auth`, `db`, `document` and `jobs` at the
same time. It is the vertical with the most edges in the workspace.

**`test/`** is neither a member nor a submodule: it is in `exclude = ["test"]`
and in `.gitignore`, and it is the scaffold `ferris new` generates (a WIT guest).
Its `test/wit/ferris.wit` must stay byte-identical to
`ferris-wasm/wit/ferris.wit`; they are compared with `cmp` when the contract
changes.

## How to read the graph

If a crate needs something from another crate above it, the answer is almost
never to add the edge: move the type to the right seam. `ferris-core` cannot
depend on `ferris-auth`, which is why `check_permission` lives in `core` next to
the engine it governs. `ferris-document` cannot depend on `ferris-auth`, which
is why the user arrives as `ferris_core::User` in the `EngineContext`. The same
rule holds for the Desk: the pure core does not import the UI, and Framework
depends on Core, never the other way around.
