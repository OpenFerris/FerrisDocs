---
title: Apps
description: WASM components in the apps/ catalogue or in plugins/, their world, the routes the host publishes and the customizations.
---

A Ferris **app** is a WebAssembly component that declares its runtime surface
—capabilities, locales, assets, subscriptions, website routes, themes, config
schemas and network policy— in `describe()`, and its durable metadata —DocTypes,
workflows, fixtures, hooks, reports and scripts— in files inside its world.
Routes, methods, folders, workspaces, form views, widgets and dashboards are
fixtures of their framework DocTypes. The app implements the host's
`ferris:framework@<version>` contract (see [The WIT contract](/apps/wit/)). The
server discovers it on disk, publishes it and isolates it in its own directory,
called the **world**.

```toml
[apps]
wasm_dir = "apps"        # bench; a --standalone uses "plugins"
enabled = []
```

| Key | Default | What it does |
|---|---|---|
| `wasm_dir` | `"./plugins"` | Directory the components are read from. The bench scaffold writes `"apps"`. |
| `enabled` | `[]` | App allowlist; empty means "all in the directory". |
| `plugin_tls_port` | undefined | Port for an app's `tls-server` routes. |
| `plugin_tls_ports` | `{}` | Port per app, taking priority over the previous one. |

An app listed in `enabled` without a component is a **boot error**. An app the
operator asked for and that disappears silently is worse than a server that
refuses to start.

A relative `wasm_dir` is resolved against the bench root (or against the app
directory in a `--standalone`). `FERRIS_PLUGINS_DIR` can move the worlds outside
the project; the components directory is still `wasm_dir`. `world/` in the app
source is the durable metadata source; the runtime world is a projection of it
(`ferris dev` mirrors it into `<wasm_dir>/<app>/`, and in a bench uses
`<bench>/plugins/<app>/` so the source `apps/<app>/world/` is never duplicated).

## Two catalogues, two layouts

A bench's **global catalogue** is `apps/`; each subdirectory is a package ready to
install into a site:

```text
apps/
└── facturacion/
    ├── facturacion.wasm    # the component
    ├── plugin.toml         # name + version + [config] (+ service_roles)
    ├── world/              # template: customizations, data, files, secrets and metadata
    └── assets/
```

The **flat** layout still works, and it is the one of a `--standalone`:

```text
plugins/
├── facturacion.wasm          # flat layout: wins if both exist
└── facturacion/
    ├── facturacion.wasm      # component inside its world
    ├── customizations/
    ├── data/
    ├── files/
    └── secrets/
```

- `plugins/<app>.wasm` is what `ferris build` writes and it takes priority. A copy
  inside the world never shadows a freshly built component.
- `plugins/<app>/<app>.wasm` lets you publish the whole world as a unit.
- Nothing deeper is scanned: `customizations/`, `files/` or `secrets/` are not
  mistaken for apps.

With `wasm_dir = "apps"`, discovery finds `apps/<app>/<app>.wasm`: the catalogue
package. The app is published in the host just like in the flat layout, but it can
also be copied into a site with its version pinned. See
[Sites](/configuracion/sites/).

```bash
ferris build --app billing             # apps/billing/billing.wasm + plugin.toml + world/
ferris app install path/to/package     # publishes into the global catalogue
ferris site install-app billing --site acme
ferris app list                        # what the catalogue holds and in which sites
```

The name must be a crate identifier: ASCII letters, digits, `-` and `_`, up to 64
characters. A name with `/`, `.` or `..` is rejected before it becomes a route
component.

## The component target

`ferris new` writes `target = "wasm32-wasip3"` in `.cargo/config.toml` and pins
the `wasm32-wasip3` and `wasm32-wasip2` targets in `rust-toolchain.toml`. The app
thus declares its target: `ferris build` and `ferris dev` respect it and do not
move an existing app.

- an app created before `0.4.0` that declares `wasm32-wasip2` still builds there;
  the host links the preview 2 and preview 3 surfaces at the same time. To load it
  into a `0.5.0` host it has to be rebuilt against the `0.5.0` contract (new WIT,
  `async` exports and imports and `stream<u8>` bodies): the target does not
  change, the contract does;
- without a declaration, the CLI uses a single component target from
  `rust-toolchain.toml`, then an artifact that already exists in `target/`, and
  finally `wasm32-wasip3`;
- the scaffold sets `[profile.dev] opt-level = 1`, so the development profile
  compiles the component with minimal optimisation.

The p3 surface of `wasmtime-wasi` 49 is experimental and incomplete. In the
`0.5.0` contract the nine exports and the 62 imported functions are `async func`;
the bodies of `request`/`response` are `stream<u8>` and outbound HTTP stays at
`list<u8>`. The detail is in [asynchrony and threads](/apps/async-y-hilos/).

## The world

Durable metadata lives in the app's `world/` directory, which is the single
source of truth and the package template. The runtime world is a projection of
that tree:

| Entry | Content |
|---|---|
| `plugin.toml` | The app manifest: name, version, `[config]` defaults and `service_roles`. `ferris build` generates the package-root copy from this file. |
| `customizations/` | Exported Custom Fields and Property Setters, one JSON per DocType. |
| `doctypes/` | One `DoctypeMeta` JSON per file. |
| `fixtures/` | Reference rows and app definitions (`Route`, `Method`, `Folder`, `Workspace`, `Widget`, `Dashboard`, `UI Extension`), `create` by default and `upsert` opt-in per file. `Workflow` rows (the DocType) go here, in grouped form. |
| `hooks.json` | `doc_events`, `scheduler` and `patch`. |
| `reports/`, `print_formats/`, `actions/`, `server_scripts/`, `client_scripts/` | One row of the same-named DocType per file; `actions/` reconciles the app's `managed` rows. |
| `locales/` | `locales/<tag>.toml` translation catalogues; validated against `descriptor.locales`. |
| `docperm.toml` | Access rules applied by `ferris site install-app`. |
| `grants.toml` | The operator's grant approval. In development it lives in the source world; `ferris app install` writes the approved copy. |
| `data/`, `files/`, `secrets/` | Runtime-only directories: app data, blobs and sensitive material; never shipped from the source template and never served over HTTP. |

In a bench the source is `apps/<app>/world/`; in a `--standalone`, `world/`. The
runtime world the guest sees mounted at `/world` is a copy/mirror:
`plugins/<app>/` in flat and standalone dev, `apps/<app>/` in the catalogue and
`sites/<site>/plugins/<app>/` in a site. `ferris dev` watches `world/` and mirrors
the durable metadata entries into that runtime world before applying them, so
editing `world/` is all it takes; runtime `data/`, `files/` and `secrets/` stay
in the runtime world. The CLI creates the four runtime folders when `serve`, `run`
and `dev` start. The guest sees the runtime world mounted, read/write, at
`/world` (absolute paths: WASI has no global working directory).

The mount **is** the sandbox: wasmtime rejects `..`, paths that leave the root and
a root that is a symlink. The mount is per instance, so an app does not see
another's world. The `filesystem` capability is primordial and is decided at
instantiation, before `describe()` can declare anything.

## Customizations

The Desk editor writes the same properties as the API. The payload that is
exported has this shape:

```json
{
  "doctype": "Invoice",
  "fields": [
    { "fieldname": "centro_costes", "fieldtype": "Data", "insert_after": "customer" }
  ],
  "properties": [
    { "property": "title_field", "value": "customer" }
  ]
}
```

```bash
# Exports the current state of the DocType to the app's world
curl -X POST http://localhost:8000/api/customization/Invoice/export \
  -H 'Content-Type: application/json' \
  -b cookies.txt \
  -d '{"app": "facturacion"}'
```

The route writes `<world>/customizations/<doctype>.json`. The file name is
sanitised, which is why the JSON carries the explicit `doctype`: the stem cannot
be reversed.

`ferris migrate` reads `world/customizations/*.json` from each enabled world and
upserts into `tab_custom_field` / `tab_property_setter`. It is Frappe's fixtures
model: the app owns the payload and the database is a projection. `ferris build`
packages `world/` as the template, so the customizations travel in the package;
a site receives them when its instance is installed.

:::note
The import of `customizations/` happens in **migrate**, not on every boot. An edit
made in the Desk after the last export is not reverted on restart. The upserts are
idempotent: running `ferris migrate` twice duplicates nothing. Deleting a field
from the JSON does **not** delete the row; that is an explicit action in the Desk.
:::

## Metadata in files {#metadata-en-archivos}

`describe()` is runtime: it does not declare DocTypes. Durable metadata lives in
`world/`, one file per record:

```text
world/
  plugin.toml
  doctypes/Factura.json
  fixtures/workflows.json
  fixtures/divisas.json
  hooks.json
  reports/ventas.json
  print_formats/carta.json
  actions/acciones.json
  server_scripts/valida.json
  client_scripts/aviso.json
  locales/en.toml
  docperm.toml
```

Editable source vs runtime copy: the files above live in the app's `world/`
(`apps/<app>/world/` in a bench); the runtime world the host reads is a projection
of it (`plugins/<app>/` or `sites/<site>/plugins/<app>/`). There is no metadata
root next to `plugin.toml` and no generator/sync step.

| File | Content |
|---|---|
| `doctypes/*.json` | The complete JSON `DoctypeMeta` accepts: `name`, `fields`, `permissions`, `is_submittable`, `is_child_table`, `is_single`, `is_virtual`, naming, indexes. |
| `fixtures/*.json` | An array `[{ "doctype", "name", … }]` or `{ "doctype", "mode", "records": [ … ] }`; identity by `name`, `create` by default and `upsert` opt-in. `Workflow` rows must use the grouped form `{ "doctype": "Workflow", "records": [ … ] }`, because each row carries its own `doctype` (the governed DocType). |
| `Workflow` (DocType) | Declared through `fixtures/*.json` rows of `doctype: "Workflow"`; there is no `workflows` folder. |
| Definition DocTypes | `Route`, `Method`, `Folder`, `Workspace`, `UI Extension`, `Widget` and `Dashboard` rows seed the runtime registries and UI feed. The fixture pipeline stamps the app name on these rows automatically. |
| `hooks.json` | `{ "doc_events": { "<DocType>": { "<event>": ["app.mod.fn"] } }, "scheduler": { "daily": ["app.mod.fn"] }, "patch": { "<DocType>": ["app.mod.fn"] } }`. |
| `reports/*.json` and the rest | One row of the same-named DocType (`Report`, `Print Format`, `DocType Action`, `Server Script`, `Client Script`). |

The application order is fixed: `doctypes/`, `customizations/`,
`fixtures/` (including `Workflow` rows), `reports/`, `print_formats/`, `actions/`,
`server_scripts/`, `client_scripts/` and `hooks.json`. The whole bundle is parsed and validated
**before** anything is applied; an invalid JSON, a duplicated, reserved or foreign
DocType, a workflow for an unknown DocType, or a nonexistent `server_script:`
aborts and names the file and the field. Reapplying
is idempotent and removing a file stops managing the row without deleting it; the
exception is `actions/`, which reconciles its `managed` rows and deletes the ones
the app no longer declares. The `scheduler` entries of `hooks.json` are registered
as `schedules` rows with a deterministic id per `(app, handler, cadence)`;
removing them from the file prunes them.

`ferris app install` **validates** the package's `world/` bundle; `ferris site
install-app` and `ferris migrate` apply it, `serve` applies it at boot (and fails
if it does not validate) and `ferris dev` watches `world/`, mirrors it into the
runtime world and reapplies it on every reload. The `hooks.json` handlers
are wired after the component is published, because the host needs the descriptor
to distinguish a real method from a typo. The detail is in
[lifecycle](/apps/ciclo-de-vida/#hooks-de-documento).

### Fixtures: `create` by default {#fixtures-create-por-defecto}

A fixture is a reference row; its identity is `name`. In the grouped form, the
file declares what to do with a row that already exists:

```json
{
  "doctype": "Currency",
  "mode": "upsert",
  "records": [
    { "name": "EUR", "currency_name": "Euro", "currency_symbol": "€", "fraction_units": 100 }
  ]
}
```

| `mode` | If the row exists |
|---|---|
| `create` (default) | Leaves it alone. It is what keeps `serve` from overwriting live data when it reapplies the bundle. |
| `upsert` | Updates it only when the file differs; it is the opt-in for currencies, units and statuses. |

The flat form (`[{ "doctype", "name", … }]`) has no header where `mode` can be
declared, so it always creates. A value other than `create`/`upsert` aborts the
load naming the file. System fields are ignored: the engine sets them. Definition fixtures
(`Route`, `Method`, `Folder`, `Workspace`, `UI Extension`, `Widget`, `Dashboard`)
also receive the owning app automatically in their `app` field.

## Routes and methods

With the `wasm` feature, the server publishes:

| Route | Function | Production? |
|---|---|---|
| `Route` fixtures (`path`) | `handle-request` with the route's `name` as `route-id`. | Yes. |
| `/plugins/{app}` | Projected descriptor of the app. | Yes. |
| `/plugins/{app}/asset/{*path}` | Static assets, same-origin. | Yes. |
| `/plugins/{app}/widget/{widget}` | HTML of a widget rendered by the guest. | Yes. |
| `/api/plugins/{app}/{*rest}` | API surface declared by the app. | Yes. |
| `/plugins/{app}/{*rest}` | Direct forward to the guest. | **Only in `ferris dev`.** |
| `/api/method/{method}` | Method from the registry; an app can replace a base one. | Yes. |

The `Route` fixture rows are mounted at the **root** of the router and each one
carries its method, its `auth` and its body limit. `/` is rejected: it would
claim the whole namespace. The scaffold ships `world/fixtures/route.json` for
`/apps/<app>`. `/plugins/<app>/*` is a development surface with optional
session: in production it would expose the guest without the per-route policy
that the fixture routes and `/api/plugins` do apply, so `serve` responds `404`
there. The production entry point is the fixture route (for example
`/apps/<app>`) or `/api/plugins/<app>/*`.

The detail of authorization, reserved prefixes and `%stream` is in
[World, routes and methods](/apps/mundo-y-rutas/).

Specific capabilities (egress extending a limit, TLS, streams, PKI and
`overrides`) are **requested** by declaring them in `describe()` and the operator
**approves** them in `grants.toml` with `ferris app install --grant <capability>`
or `--yes`; the host rejects the call if either is missing. Primordial ones need no
approval. See [signing and grants](/guias/firma-de-apps/).

```toml
# Two apps with TLS routes need one port each:
# a port cannot carry two certificates.
[apps]
enabled = ["portal", "kiosco"]
plugin_tls_port = 8443

[apps.plugin_tls_ports]
kiosco = 8444
```

## Instance pool

The runtime **does not expose the pool size**: there is no
`[wasm] instances_per_app` or `[wasm.app_instances]`. The host store **keeps no
idle instances**: a metadata-only app is projected and released; an app with
handlers runs in `ferris-appd` and the host also releases its metadata/UI copy as
soon as the worker starts. The only exception is virtual DocTypes/fields, which
need a live provider. The automatic floor of two instances for `doc_events` no
longer applies, because those events are run by the worker. For more concurrency
the process is scaled with replicas, which still need shared sessions and a single
scheduler. `site_config.json` ignores an inherited
`plugins.<app>.instances`.

## Process isolation (automatic)

The host decides whether an app needs its own POSIX process. **There is nothing to
configure**:

- An app that declares **handlers** — routes, methods, widgets, dashboards,
  website, a TLS listener, or `hooks.json`/virtual DocTypes in its world — runs in
  `ferris-appd`. The declared `assets/*` are static files and do not start a
  worker; only a dynamic asset served by `ui-asset` needs one.
- An app that declares only **metadata or fixtures** — themes, folders,
  workspaces, form views, config, locales, normal DocTypes, fixtures, reports,
  print formats — is projected from `describe()` and released: it does not start
  `ferris-appd` and keeps no live instance.

The host keeps the database, the network and the permissions: the worker loads the
component and serves `describe`/`handle-request`, but every import (`data`, `http`,
`config`, `cache`, `schema`, `scheduler`, `process`, `pki`, …) travels over a Unix
socket to the host's `RealHostApi` with the request's user. The server registers
the methods at `/api/method/<name>` and mounts the declared routes with their auth
(`none`/`session`/`capability`), reusing the session, CSRF and identity layers.

`[wasm.apps.<app>]` no longer selects the mode; it only fine-tunes the supervisor
of the apps the host detects as handlers:

```toml
[wasm.apps.facturacion]
# optional: nice, call_timeout_ms, cgroup_root
```

- `nice` lowers the worker's priority; the host keeps its own.
- `call_timeout_ms` is the liveness watchdog: a call that does not answer kills
  and restarts that app only.
- `cgroup_root` creates a cgroup v2 per app (`cpu.weight`, `memory.max`, …).

### Authorization and supervisor

The worker receives the request's user and calls the host's `RealHostApi` over RPC;
its DocTypes and metadata are applied to the host database at boot. The declared
routes are mounted with their auth (`none`/`session`/`capability`) and the session,
CSRF and identity layers are the host's, not the worker's. The supervisor is
`ferris-appd`, resolved next to the current binary or through `FERRIS_APPD_BIN`; it
starts one process per app with a FIFO queue and restarts only that app if it fails
or hangs.

### Limits and surfaces outside this phase

The process **WebSocket** `%stream` routes are covered: the host opens the stream,
forwards chunks to `handle-stream` and closes with `handle-stream-event`; datagrams
are tunnelled too. The outbound connectors (`streams.connect/listen/send/close`,
`udp_*`, `raw_*`, `dns_*`) are forwarded by RPC to the host's `RealHostApi`, and the
host transport delivers the chunks to the app's worker.

An app's UI in process mode does not travel through the host's copy: `ui-asset`,
`ui-widget` and `handle-job` are requested from the worker over RPC. The `assets/*`
that are files are served statically; embedded/dynamic ones are returned by the
worker.

Process hooks are installed for the `DocType`s the app registers in its module. An
`EmitEvents` write made **by the app itself** does not redeliver its document
events to the worker: the worker is inside the call and the host skips the
reentrant event with a warning, instead of queueing it behind and blocking both
sides. Writes originated by the host (Desk, API, another worker) do reach the
worker. The declared metadata/UI (themes, workspaces, config) is projected before
releasing the instance; assets, widgets and jobs are requested from the worker over
RPC.

`ferris dev` starts the process app in its worker and keeps the store only as
metadata/UI. When the component changes, the watcher rebuilds, reloads the
metadata/UI and starts a new worker, replacing the app's queue without restarting
the host. Methods or routes declared only by the new component still need a
`ferris dev` restart, because the router table is built once at boot.

### Operational requirements

- `ferris-appd` must resolve (next to the current executable or through
  `FERRIS_APPD_BIN`); otherwise the boot fails when there are apps with handlers.
  `make build` compiles both binaries.
- `cgroup_root` must exist and be writable; otherwise cgroups are disabled
  (warning).
- `ferris dev`, `ferris run` and `ferris serve` start apps with handlers in their
  worker; there is no command change needed for development.
- `ferris doctor` reports these requirements along with the rest of the checks.

## Boot and diagnosis

Order matters: the CLI builds the `PluginStore` **before** `Server::run`, because
`build_router` mounts `/plugins` and registers one handler per declared method. A
store created later would publish nothing until the next restart. The wasmtime
epoch clock starts before `describe()` runs, so that even boot work is bounded.

```bash
ferris serve
ferris doctor      # layout, config, WIT and wasm target
ferris info
```

`doctor` checks, inside an app, that `wit/ferris.wit` declares the host version,
that a WASM target is installed (`wasm32-wasip3`, `wasm32-wasip2`, `wasm32-wasip1`
or `wasm32-unknown-unknown`) and accepts both the bench layout (`apps/` + `sites/`)
and the app layout (`src/` + `wit/`). If a component does not show up:

1. check that the file is in `wasm_dir` and ends in `.wasm`;
2. check `[apps] enabled` (an entry without a file fails at boot);
3. run `ferris build` and look again at the package name, not the binary's;
4. review the `plugin_boot` log: it names the directory and the app it did not
   find.
