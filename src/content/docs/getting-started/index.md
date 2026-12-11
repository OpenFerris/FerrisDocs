---
title: Getting started
description: "A three-step tour of Ferris: prepare the environment, start a project and define your first DocType."
---

Ferris is a metadata-driven full-stack web framework in Rust. You declare
**DocTypes** (the data model) and the document engine applies validation,
permissions, naming and lifecycle; the **Desk** generates forms, lists and
dashboards from that same declaration.

This section is the short path from an empty machine to a real document saved in
the database and visible in the browser.

## The three steps

### 1. Prepare the environment

You need Rust **1.100.0** (the pin in `rust-toolchain.toml`), the
`wasm32-unknown-unknown`, `wasm32-wasip3` and `wasm32-wasip2` targets, Bun
**1.4.5** for the Desk and a database. The repository ships a dev container with
all of that installed; outside it, the installation is the same as any Rust
project, plus Bun.

→ [Installation](/getting-started/instalacion/)

### 2. Create and start a project

`ferris new` builds a **bench**: the app in `apps/<name>/`, a single
`config/ferris.toml`, the app catalogue and `sites/` for deployments.
`ferris migrate` creates the schema and `ferris dev --app <name>` brings up the
API, the Desk SPA and realtime on a single port. `ferris dev` also seeds a
development operator so that login works without configuring anything.

→ [Quick start](/getting-started/inicio-rapido/)

### 3. Declare your first DocType

A DocType is declared in Rust (a struct with `#[doctype]` or a `DoctypeMeta` with
builders) or in `plugins/<app>/doctypes/*.json` for a WASM app. With the metadata
registered, `ferris migrate` creates the table and CRUD is available through the
API and through the Desk without writing HTML.

→ [Your first DocType](/getting-started/primer-doctype/)

## What you will have in front of you

| Piece | What it is | Where it is touched |
|---|---|---|
| Document engine | Validates, authorizes, names and runs hooks | `ferris-document` |
| Metadata | DocType registry and wire contract | `ferris-schema` |
| HTTP API | REST, JSON-RPC, batch and GraphQL | `/api/*` |
| Desk | Solid 2 SPA (`ferris-desk-web`, CSR) over the Rust core in wasm | `/desk`, `/login` |
| Plugins | WASM apps with declared capabilities | `apps/<app>/`, `sites/<site>/plugins/<app>/` |
| CLI | `new`, `dev`, `serve`, `migrate`, `doctor` | `ferris` |

The Desk is not rendered on the server: it is a SPA that the binary serves from
`ferris-desk-web/dist` (or `FERRIS_DESK_DIR`). Data and rules stay on the
server; the browser paints what `/api` answers.

:::tip[Read the code, not just the guide]
The source of truth is the repository. If a page and the code disagree, the code
wins: `ferris-server/src/router/` is the complete route table and
`ferris-schema/src/fieldtype.rs` the canonical list of fieldtypes.
:::

## After the three steps

- **Model more data** → [DocTypes](/conceptos/doctypes/) and
  [fields and fieldtypes](/conceptos/campos-y-fieldtypes/).
- **Consume the API from outside** → [HTTP API](/api/) and
  [authentication](/api/autenticacion/).
- **Build screens** → [Desk](/frontend/desk/) and
  [forms](/frontend/formularios/).
- **Write a WASM app** → [WASM apps](/apps/) and
  [the WIT contract](/apps/wit/).
- **Operate in production** → [operations](/operaciones/) and
  [host features](/referencia/host-features/).

:::caution[Status 0.4.0 (pre-1.0)]
Ferris is not 1.0 yet: until that version, a **minor** can change the HTTP API or
the app contract. For anything long-lived, pin a commit or a tag. The full
policy is in [Versioning](/referencia/versionado/).
:::

## Conventions of this documentation

- Routes, JSON field names and types go in `backticks`.
- The examples use `http://localhost:8000`, the default port of
  `[server] port` in `config/ferris.toml`.
- Internal links are absolute and end with a slash (`/api/recursos/`), because
  the site is published as static with directory routes.
- Everything stated about endpoints comes from the routes actually mounted in
  `ferris-server` and `ferris-api`; what does not exist is said explicitly.
- Frontend commands use **Bun** (`bun run build`, `bun run test`); there is no
  npm step in the Desk.
