---
title: Glossary
description: The terms Ferris uses with a meaning of its own, one sentence each.
---

## Data model

**DocType**
The unit of modeling: a name, a module, fields, permissions and flags. It is declared
in Rust or in `plugins/<app>/doctypes/*.json` for an app. It is both the schema
and the form.

**DocField**
A field of a DocType: `fieldname`, `fieldtype`, `label`, `options`, `reqd`,
`permlevel`, etc. In the database it is a row of the `DocField` table, child of
`DocType`.

**Fieldtype**
The type of a DocField (`Data`, `Select`, `Table`, `Secret`, …). There are 47 canonical
names; see [fieldtypes](/referencia/fieldtypes/).

**DocPerm**
The permission rule of a role on a DocType: `read`, `write`, `create`,
`delete`, `submit`, `select`, `if_owner`, `permlevel`. It lives in `tabDocPerm`. A
`Custom DocPerm` row can replace the role's rules with
`replace_standard`; `select` is the normal right to see the DocType in a list
or picker, not the replacement marker.

**DocStatus**
The lifecycle state: `0` draft, `1` submitted, `2` cancelled. A
submitted document is neither edited nor deleted; it is cancelled and amended.

**Single**
A DocType with exactly one document, named like the DocType. It is served
by `/api/single/{doctype}` and does not allow creating or deleting.

**Child table**
A DocType that only exists inside another (`Table`/`Table MultiSelect`). Its
rows carry `parent`, `parenttype`, `parentfield` and `idx`.

**Virtual (DocType or field)**
A DocType or field whose value is not stored, but served by a registered
provider. Writing it is rejected with `VirtualFieldReadOnly`: the value is computed
on read.

**Naming Series**
The pattern with which a document's `name` is generated (`TASK-.#####`). The naming
type (snake_case on the wire) can be `series`, `naming_series`, `uuid`,
`auto_increment`, `field`, `prompt`, `expression`, `expression_old_style`,
`random` or `script`.

**Module**
The Desk section a DocType belongs to (`Build`, `Users`, `Email`,
`Printing`, …). It groups, it does not authorize.

**Workspace**
A Desk navigation entry: links, shortcuts, charts and cards. It is
declared in code or in the `Workspace` DocType.

## Frontend

**Desk**
Ferris's administration application: forms, lists, kanban,
calendar, dashboards, permissions and customization. It is a **SolidJS 2 SPA**
(`ferris-desk-web`, CSR with Vite) over the Rust core compiled to wasm; the
server serves it at `/desk` and `/login`.

**Desk SPA / bundle**
The output of `bun run build` in `ferris-desk-web/dist`: `index.html`, hashed
`assets/` and `pkg/*.wasm`. The server resolves it from `FERRIS_DESK_DIR`,
`./desk` or the checkout (`ferris-desk-web/dist`).

**Desk core**
`ferris-desk-core`: state, commands, reducers, validation and view
projection, in pure Rust with no I/O. It is published to the browser as `pkg/desk_form.js` and
`pkg/desk_list.js` (+ their `.wasm`), generated with `wasm-bindgen`.

**Desk route**
A Desk route: `/desk/{module}/{doctype}` for the list and
`/desk/{module}/{doctype}/{name}` for the document. The third segment can also
be `layout`, `list`, `kanban`, `calendar`, `tree`, `gantt` or `report`.

**Effect**
The order the core emits so the host does the I/O (an HTTP request, a
toast, persisting a view). `ferris-desk-web/src/lib/effects.ts` is the only
executor and the only `fetch` in the frontend.

**Client Script**
A browser script written by an administrator. The server delivers it through
`GET /api/scripts/client/{doctype}` and the Desk loads it as a blob module (never
with `eval`), with a minimal API over the form and field and row events.

**App metadata**
The file bundle of an app's world: `doctypes/`, `fixtures/`,
`hooks.json`, `reports/`, `print_formats/`, `actions/`, `server_scripts/` and
`client_scripts/`. It is the source of truth for durable metadata; `describe()`
only declares the runtime surface.

**Fixture (`create` / `upsert`)**
A reference row that travels in `fixtures/*.json` and is identified by
`name`. `create` is the default and leaves an existing row intact; `upsert` is the
opt-in that updates the reference data when the file differs.

**DocStore**
The **server's** document repository (`ferris_api::DocStore`): it reads,
writes, validates and versions against the database. The browser does not have that facade;
it talks through effects to `/api`.

## Plugins and extensibility

**WIT**
WebAssembly Interface Types: the static contract between the host and a plugin.
Ferris publishes `ferris:framework@0.4.5` in `ferris-wasm/wit/ferris.wit`, with
sixteen interfaces: `types`, `data`, `http`, `streams`, `datagrams`, `dns`,
`platform`, `config`, `cache`, `jobs`, `pki`, `process`, `events`,
`descriptor-ui`, `descriptor-network` and `descriptor`. The `ferris-app` world
imports fourteen (62 `async` functions) and exports nine `async` functions.

**World**
An app's own directory, `<wasm_dir>/<app>/`, mounted at `/world` inside
the sandbox. In a bench it is `apps/<app>/`; in a site,
`sites/<site>/plugins/<app>/`; in a `--standalone`, `plugins/<app>/`. It contains
`customizations/`, `data/`, `files/`, `secrets/` and the metadata bundle the
app declares. It is the only place on disk the guest can write to.

**Capability**
A permission the app **declares** in `describe()`. Primordial ones are granted
with the declaration; a specific one additionally requires the operator's approval in
`grants.toml`. A call outside the effective set fails with
`permission-denied`.

**Service identity** (service principal)
The identity an anonymous or cron job runs as: `User { id: "app:<name>",
roles: <approved service_roles> }`. The app requests the roles in `plugin.toml` and the
operator approves them in `grants.toml`; it cannot grant them to itself.

**Feature**
A subsystem compiled into the binary (`web`, `realtime`, `print`, …). It is different
from a capability: the feature says what the host **can** do; the capability,
what you have **granted** to an app. See
[host features](/referencia/host-features/).

**Descriptor / `describe()`**
The export with which an app declares its **runtime** surface: a record
with `capabilities`, a flat list of `declaration` (routes, methods, themes,
workspaces, widgets, channels…) and `version`. The DocTypes and the rest of the durable
metadata are not here: they live in files of the world. It is a typed WIT value,
not free JSON.

**Hook**
Code the engine runs at a point of the lifecycle (validation, before or
after saving, submit, cancel). In plugins, the export is
`doctype-event`; `hooks.json` also allows subscribing to any DocType with
a published method or a `server_script:`, and deriving fields with `patch`.

**`expected-version`**
The `modified` the client read before writing. `update`, `submit`, `cancel`
and `delete` compare it with the stored row and a mismatch is `conflict` (409)
with the current value; `none` keeps last write wins.

**Idempotency key**
Per-app key that `data::apply` records along with the batch hash and its result,
in the same transaction. An identical retry returns the stored result and
reusing it with another batch is `conflict`.

## Operation

**Site / tenant**
An installation with its own database, files and apps. `ferris tenant`
manages the tenant files; `TenantConfig` stores the host, database and
admin email.

**Feature matrix**
The comparison between what was compiled (`host_features`) and what is requested in
`[features]`. A mismatch is a boot error, not a warning.

**Audit Event**
The append-only DocType in which the host records every document write:
actor, app, DocType, name, action and correlation. The request body does not
choose those values; the row is neither edited nor deleted.

**Worker stack**
The stack of each runtime thread (`[runtime] worker_stack_mb`, 16 MiB by
default). It prevents the post-commit hooks of `data.apply` from overflowing tokio's
default stack; it is adjusted with `FERRIS_WORKER_STACK_MB`, not with `RUST_MIN_STACK`.

**Single writer (SQLite)**
The rule of a SQLite pool: a single connection, because the engine serializes
writes. The API, worker and scheduler of one process share that session; a
second process against the same file is not a supported deployment.

**bench**
In Frappe, the command-line tool that creates sites and starts
processes. In Ferris that role is covered by the `ferris` binary (`new`, `dev`,
`serve`, `migrate`, `doctor`); `ferris benchmark` is the measurement subcommand,
not a replacement for `bench`.

**Action (`DocType Action`)**
A row that declares a document, collection, row or global button. `context`
chooses the surface, `target` what receives it and `placement` the slot;
`requires`/`visible_if`/`enabled_if` decide whether it is offered and the server runs
`POST /api/action/...` resolving the row. A `Button` field references it through
`options`. See [Actions, Links and Customize](/conceptos/actions-links-customize/#doctype-action).

**Global action**
A `DocType Action` with `context = Global` and no `document_type`. It is listed in
`GET /api/actions` and runs on `POST /api/action/global/{action}`; it does not appear
in a form or in a row.

**DocType Link**
A row that adds a group to the Connections panel: `link_doctype`,
`link_fieldname` and, if the field lives in a child table, `table_fieldname`. It is not
code: it is site data.

**Customize / Property Setter**
The runtime customization layer: added fields (`Custom
Field`) and overwritten properties (`Property Setter`), including `insert_after`
to reorder effective fields.

:::tip[Where each term is defined]
Each entry points to a page that expands it. If a term does not appear
here, look in [Included DocTypes](/referencia/doctypes-incluidos/) or in the
[code map](/arquitectura/crates/).
:::
