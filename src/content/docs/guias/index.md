---
title: Guides
description: Practical Ferris 0.5.0 recipes — presentation, scripts, public site, jobs, realtime, files, email, reports, integrations and multi-tenant.
---

Each guide solves a concrete problem with the real code and configuration of
Ferris `0.5.0`. They are not Rust tutorials: they assume you can read a
`Cargo.toml` and that the project already boots. Ferris has 25 crates split
across two workspaces and compiles with Rust `1.100.0`; the plugin contract is
`ferris:framework@0.5.0`.

## Desk and presentation

| Guide | When to open it |
|---|---|
| [Forms](/guias/formularios/) | fields, controls, validations and actions |
| [Scripts](/guias/scripts/) | Client Script, Server Script and Script Report |
| [Lists and views](/guias/listas-y-vistas/) | columns, filters and collection and row actions |
| [Dashboards](/guias/dashboards/) | declaring, seeding and styling a board |
| [Widgets](/guias/widgets/) | definition, parameters and mounting |
| [Themes and UI](/guias/temas-y-ui/) | tokens, plugin CSS and contrast |

## Apps and extensibility

The full life cycle of a WASM app lives in its own portal:
[plugins and WASM apps](/apps/). There you will find the scaffold, the CRUD, the WIT contract and
the app world.

| Guide | When to open it |
|---|---|
| [UI extensions](/apps/ui-extensions/) | replace the form, add widgets or pages to the Desk |
| [World, routes and methods](/apps/mundo-y-rutas/) | `/world`, namespaces and overrides |

## Background processing

| Guide | When to open it |
|---|---|
| [Jobs and scheduler](/guias/trabajos-y-scheduler/) | cron, Redis queues, retries and DLQ |
| [Realtime](/guias/realtime/) | WebSocket, events and pubsub |
| [Email](/guias/email/) | minimal API over DocTypes, SMTP and IMAP |

## Data and output

| Guide | When to open it |
|---|---|
| [Files](/guias/archivos/) | uploads, backends and the plugin world |
| [Public site](/guias/sitio-publico/) | raw Web Page/Web Form, CSP and forms |
| [Reports and printing](/guias/informes-e-impresion/) | Query, List and Script Reports; PDF/SVG/PNG/HTML |
| [Integrations](/guias/integraciones/) | OAuth, Google, LDAP and webhooks |

## Infrastructure

| Guide | When to open it |
|---|---|
| [Multi-tenant](/guias/multi-tenant/) | several sites in one installation |

## Before you start

Three questions that affect almost every guide:

1. **Which role serves this?** `api`, `web`, `realtime`, `worker`, `scheduler`. A
   binary without the role does not start the subsystem, and a config that asks
   for it fails at boot with the name of the feature that must be compiled.
2. **Compilation or configuration?** A Cargo feature decides whether the code
   exists; `[features]` in `ferris.toml` decides whether the role is turned on.
   They are not interchangeable.
3. **Where does the data live?** The document store is for data with a DocType
   and permissions; `/world` is for what the app owns; the file service is for
   Desk attachments and blobs. Choosing badly forces you to duplicate
   permissions.

:::note[Everything runs in the dev container]
`cargo`, `ferris`, `npm` and `tailwindcss` run inside the development container
(`docker compose run --rm ferris …`). The shell examples in these guides assume
you are already there.
:::

## Guide conventions

- Real routes and fields go in `backticks`, as do WIT types.
- Guest examples use the generated modules
  (`ferris::framework::{data, http, platform, descriptor, types}`).
- Configuration examples are fragments of `config/ferris.toml`.
- When something is not implemented, the guide says so and shows the real
  response (for example, the `404` from `/api/report/{name}/prepare`, which is
  not mounted).

## Base errors worth knowing

| Symptom | Usual cause |
|---|---|
| 403 with a name in parentheses | that specific capability is missing |
| 404 on a newly added route | you must restart to mount it |
| 422 when writing from a hook | `before-*` cannot re-enter; use `silent` |
| 501 | the function does not exist, and the contract says so |
| `unsupported` / `unimplemented` | the host did not compile that vertical |

The rest, in [debugging](/apps/depuracion/).
