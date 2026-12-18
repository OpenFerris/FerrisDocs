---
title: Overview
description: What Ferris is, which principles underpin its design, and where to start depending on what you are going to do.
---

Ferris is a full-stack web framework written in Rust, metadata-driven and
modeled on Frappe Framework. A **DocType** describes the data (fields, types,
permissions, naming); the document engine applies validation, lifecycle,
permissions and change tracking; and the **Desk** generates forms, lists and
dashboards from that same description. External apps run as sandboxed **WASM**
components that declare their own DocTypes, routes, methods, widgets and hooks.

Version details for this documentation:

| Item | Value |
|---|---|
| Ferris | `0.5.0` (pre-1.0) |
| Toolchain | Rust `1.100.0`, edition 2024 |
| Crates | 25 (9 in FerrisCore + 16 in FerrisFramework) |
| WIT contract | `ferris:framework@0.5.0` |
| License | MIT |

## Principles

### Metadata is the single source

A DocType exists once, as `ferris_schema::DoctypeMeta`. That declaration
produces the physical table, the validation, the form, the list columns, the
filters and the payload the browser consumes. None of that is written by hand in
a view: if a field is not in the metadata, it is not rendered.

There are three ways to produce that metadata and all three end in the same type:

- the `#[doctype]` proc-macro compiles a `struct` into a `DoctypeMeta` and
  registers it;
- the `ferris_schema` builders (`DoctypeMeta::new(..).field(..)`) build the same
  thing in code;
- the `doctypes/*.json` of a WASM plugin world: the host reads the bundle,
  validates it and registers it when the app is loaded or migrated. `describe()`
  is runtime only.

Runtime customizations (`Custom Field`, `Property Setter`, `Custom DocPerm`) do
not replace that metadata: they are **applied on top** to produce the
*effective* metadata each request uses.

### The host composes; the feature declares

`ferris-api` defines the `Module` contract and the generic API, but it does not
know `print`, `report` or any other vertical. Each feature implements the trait
in its crate and `ferris-server` mounts it under `/api` with the same auth and
CSRF layers. The API does not depend on the feature; the feature depends on the
API. See [Native modules](/arquitectura/modulos-nativos/).

### One engine for typed and dynamic

`ferris_document::crud` (the path of a typed `#[doctype]`) and the dynamic REST
route (`/api/resource/...`) are not two implementations. Both serialize to
`ferris_core::Value` and call the same `DocumentEngine`. That is why they share
table, naming, validation, hooks and permissions: a rule added in one place
appears in the other with no extra work, and there is no chance of either
becoming stale.

### Explicit seams

The framework abstracts only where something really varies:

- `ferris_schema::contract` — the wire contract between server and browser;
- `effects.ts` (`ferris-desk-web/src/lib/effects.ts`) — the only `fetch`
  surface of the Solid Desk: a component dispatches a command and the effect
  talks to `/api`;
- `DocStore` (`ferris-api/src/store/`) — the server facade over
  `effective_meta` and `DocumentEngine`, used by the REST API and the native
  modules;
- `Dialect` (`ferris-db/src/dialect.rs`) — PostgreSQL, MySQL or SQLite;
- `VirtualDoctypeProvider` / `VirtualFieldProvider` — data sources and computed
  fields;
- `ferris_core::hooks` — lifecycle extension points.

There are no "just in case" traits with a single implementation.

### Fail-closed

The engine denies by default. With no user in the `EngineContext`, a write fails
with an authorization error unless the context explicitly enables
`allow_anonymous`. A `DocPerm` that grants nothing grants nothing. A value
outside the canonical fieldtype list is rejected on strict routes instead of
degrading to text. A submitted document only accepts changes to
`allow_on_submit` fields; a cancelled one is blocked entirely.

### `ferris-core` without I/O (with one documented exception)

`ferris-core` is the base of the graph and contains types, errors, permissions,
hooks, values, themes and configuration. Everything is pure except two startup
reads that no higher layer can do for it: loading `ferris.toml`/`ferris.yaml`
plus `FERRIS_*` variables, and the tenant registry (`<root>/<id>.json`). Both are
synchronous `std::fs`, so they must not run from an async request path.

## System map

```text
   ferris-desk-web (SPA Solid, CSR) ──/api──┐
   ferris-website (CMS, HTML servido) ──────┤
                                            ▼
                    ┌──────────────────────────────────────────┐
                    │  ferris-server  (axum, roles, features)   │
                    └───────────────┬──────────────────────────┘
                                    │
              ┌─────────────────────┼─────────────────────┐
              ▼                     ▼                     ▼
       ferris-api (REST)     ferris-realtime          ferris-wasm
       authz, rutas          socket.io                host wasmtime
              │
              ▼
        DocStore / DocumentEngine          ◀── ferris-document
              │
   ┌──────────┼───────────────┬─────────────────┐
   ▼          ▼               ▼                 ▼
ferris-schema ferris-core   ferris-db        ferris-script
registry,     errores,      pool, SQL,       sandbox Rhai
contrato,     permisos,     migraciones      (Server Script,
migraciones   hooks, valores                  Script Report)
```

The SPA is not server-rendered: `ferris-desk-web` imports the `pkg/*.wasm`
artifacts from `ferris-desk-wasm` (pure core `ferris-desk-core`) and calls
`/api` from the browser. The public CMS comes from `ferris-website` and is
served as HTML; neither surface goes through Leptos or SSR.

Around the core live the verticals: `ferris-auth`, `ferris-jobs`,
`ferris-scheduler`, `ferris-files`, `ferris-email`, `ferris-print`,
`ferris-report`, `ferris-integrations` and `ferris-script`. `ferris-cli`
orchestrates everything from outside the server process, and `ferris-macro`
generates the metadata the registry publishes.

The decisions that underpin this map (columns, not blob; extracting the Desk;
SolidJS 2; DocType-first; Rhai scripts; minimal surfaces) are summarized in
[Architecture decisions](/arquitectura/decisiones/); the detail of each crate is
in [the 25 crates](/arquitectura/crates/).

## Where to start

**If you are going to model data** — read [DocTypes](/conceptos/doctypes/), then
[fields and fieldtypes](/conceptos/campos-y-fieldtypes/) and
[naming](/conceptos/naming/). The [data model](/arquitectura/modelo-de-datos/)
explains what ends up in the database.

**If you are going to write business logic** — start with
[controllers and hooks](/conceptos/controladores/) and
[DocStatus](/conceptos/docstatus/); then [workflows](/conceptos/workflows/) if
the document has states.

**If you are going to build a screen** — the Desk is fed by
`GET /api/doctype/meta/{doctype}`; check
[Actions, Links and Customize](/conceptos/actions-links-customize/) to know what
arrives in that payload.

**If you are going to contribute to the framework** — [the 25 crates](/arquitectura/crates/)
first, then the [lifecycle](/arquitectura/ciclo-de-vida/) and
[the journey of an HTTP request](/arquitectura/peticion-http/), which are the two
paths where a change usually breaks something.

**If you are going to operate a deployment** — the compile-time feature matrix
matters: a feature decides whether a subsystem exists in the binary, and
`[features]` configuration can only turn it off, never add it.

:::caution[Pre-1.0 status]
Until `1.0.0` a minor release may change the public API or the WIT contract. Pin
a commit or a tag for any lasting deployment; the exact rule is in
[Versioning](/referencia/versionado/).
:::
