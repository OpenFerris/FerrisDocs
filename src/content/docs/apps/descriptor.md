---
title: descriptor and describe()
description: The exact shape of the runtime descriptor, its `declarations`, the host's JSON projection and the rules validated when the app loads.
---

`describe()` is the first export the host calls and the only mandatory one. Its
result is the app's **runtime** surface: which routes it mounts, which methods it
registers, which widgets it provides and which capabilities it asks for. It is
returned as the typed `descriptor` record; the host does not decode guest JSON for
this.

Durable metadata — DocTypes, Workflow rows (as fixtures), hooks, reports, formats, actions and
scripts — is not declared here: it lives in files inside the app's world
(`plugins/<app>/`) and the host reads and applies it. `describe()` has no
`doctype` variant and the `schema` interface does not exist.

## The shape

```wit
record descriptor {
    capabilities: list<capability>,
    declarations: list<declaration>,
    version: option<string>,
}
```

`capabilities` are the **specific** capabilities the app asks for (the primordial
ones are already granted; see [capabilities](/apps/capacidades/)). `declarations`
is a flat list: each entry declares one thing and the host projects it by its
type. `version` is the app's version, when it has one.

Each `declaration` variant is optional. An app lists only what it uses and the
absence of a type is an empty section, never an invented default value.

```wit
variant declaration {
    route(route),                    // an HTTP endpoint or a listener
    theme(theme),                    // a palette of CSS variables
    folder(folder),                  // a group of grid icons
    workspace(workspace),            // a sidebar section
    method(method),                  // a method of /api/method
    form-view(form-view),            // the body of a DocType's form
    widget(widget-def),              // a definition of the widget catalogue
    dashboard(dashboard),            // a board
    website(website-route),          // a route of the public site
    config(config-item),             // a configuration key
    locale(string),                  // a language the app translates
    asset(string),                   // a same-origin asset route
    subscription(string),            // a pubsub channel
    auth-mode(route-auth),           // default auth for routes
    http-policy(http-policy),        // the app's outbound HTTP policy
    tls-client(tls-client),          // default outbound TLS
    tls-server(tls-server),          // default inbound TLS
    requires-app(string),            // an app that must load first
}
```

The host calls `describe()` **once per app**, not once per request. With an
instance pool, the response is cached and applied to all of them; a reload is a
new instance and it is described again. A declaration change requires reloading
the app.

## How it looks from outside

`GET /plugins/<app>` returns a stable projection: the host groups the
`declarations` by type and **redacts** inline TLS material and the values of
`config` (only their schema). An `auth` you did not declare appears as `inherit`
and a section with no entries is omitted.

```json
{
  "capabilities": ["tls-client", "overrides"],
  "routes": [
    { "id": "api", "method": "*", "path": "/notas", "kind": "http",
      "auth": "session", "body_limit": 262144, "tls_server": false, "listener": null }
  ],
  "auth_mode": "session",
  "themes": [],
  "folders": [],
  "workspaces": [],
  "methods": [
    { "name": "notas.resumen", "params": [], "returns": "object",
      "description": "Counts the notes", "overrides": false }
  ],
  "version": "0.1.0"
}
```

The projection uses the names `routes`, `auth_mode`, `http_policy`, `tls_client`,
`tls_server`, `themes`, `folders`, `workspaces`, `methods`, `form_views`,
`dashboards`, `widgets`, `website`, `assets`, `subscriptions`, `config`,
`locales`, `version` and `requires_apps`. It does not include `doctypes`: that
list comes from the metadata in files and from the registry
(`GET /api/doctype`). It includes no section the app did not declare.

## Section by section

### `route`

```wit
record route {
    id: string,
    method: string,          // GET, POST, … or "*"
    path: string,            // prefix, e.g. "/notas"
    kind: route-kind,        // http | %stream
    auth: option<route-auth>,
    body-limit: option<u32>,
    tls-server: option<tls-server>,
    listener: option<stream-listen>,
}
```

`path` is a prefix compared segment by segment; the longest match wins. The host
does not interpret placeholders: it hands you the `route-id` and the remaining
`path`. A route with no `auth` inherits the `auth-mode` `declaration` (absent =
`session`).

| `route-auth` | Behaviour |
|---|---|
| `none` | dispatched as an anonymous guest; the app decides |
| `session` | requires a Desk session; the host answers `401` before dispatching |
| `capability("<name>")` | requires `x-ferris-capability` against the secret key `route.<name>.token` |

A `%stream` route carries a `listener` and its connections arrive through
`handle-stream` and `handle-stream-event`.

### `method` {#method}

```wit
record method {
    name: string,
    params: list<tuple<string, string>>,
    returns: string,
    description: string,
    overrides: bool,
}
```

They are published at `POST /api/method/<name>` and dispatched to
`handle-request` with the reserved route id `method:<name>`, authorised as the
caller. The request body is the params JSON.

`overrides = true` does not create a method: it replaces the handler of the same
name. It requires the `overrides` capability — declared and approved — and an
existing method below it. If there is none, the host logs the error and does
**not** publish the handler.

### `form-view`, `widget`, `dashboard` and `website`

They feed the `/api/ui-extensions` feed. `form-view` is the only UI slot the Desk
mounts; the `name` of a `widget-def` is kebab-case and `component` becomes the
custom element `<ferris-…>`. Details and examples in
[UI extensions](/apps/ui-extensions/).

### `config`

Schema, never values. `value-type` is `string`, `number`, `bool` or `secret`. A
`secret` key belongs to the **operator**: the guest cannot read or write it, and
its own secrets go in `/world/secrets/`.

### `locale`, `asset` and `subscription`

`locale(string)` declares a language the app translates and must have its
`locales/<tag>.toml` in the package. `asset(string)` is a same-origin asset route
the Desk can load. `subscription(string)` is a pubsub channel: `events::publish`
rejects one you did not declare, so the `declaration` is the authorisation.

### `version` and `requires-app`

`version` is the app's version, the one you see in the projection and the one
that helps diagnose an installation.

`requires-app("<app>")` are **dependencies between apps**, by name. The loader
resolves them before publishing: it validates that every required app is
installed and enabled, loads the dependencies before the app that asks for them
and fails startup if one is missing or if the graph has a cycle.
`ferris site install-app` performs the same check at install time. Apps without
dependencies keep their order; duplicates are ignored.

## Where the metadata is

The file bundle the host reads from the app's world:

```text
plugins/<app>/
  doctypes/*.json
  fixtures/*.json
  hooks.json
  reports/*.json
  print_formats/*.json
  actions/*.json
  server_scripts/*.json
  client_scripts/*.json
```

A `doctypes/*.json` is the full JSON that `DoctypeMeta` accepts (fields,
permissions, `is_submittable`, `is_child_table`, `is_single`, `is_virtual`,
naming, indexes…). A `Workflow` is a DocType: its rows live in
`fixtures/*.json` in grouped form (`{ "doctype": "Workflow", "records": [ … ] }`),
because each row carries its own `doctype` (the governed DocType). A
`fixtures/*.json` is otherwise a flat array or
`{ "doctype", "mode", "records" }`; `mode` is `create` (default) or `upsert`.
`hooks.json` declares `doc_events`, `scheduler` and `patch`. The other folders are
rows of the homonymous DocType; `actions/` additionally reconciles its `managed`
rows. The application order, the validation and the examples are in
[apps on disk](/configuracion/apps/#metadata-en-archivos).

## What the host validates

| Situation | Result |
|---|---|
| `overrides` without the `overrides` capability | the app **does not load** |
| `overrides` with no method below | the error is logged and it is not published |
| route with a framework prefix (`api`, `desk`, `plugins`, …) | route rejected, with a log |
| route with `path = "/"` | rejected: it would claim the whole namespace |
| two routes with the same method and pattern | the second rejected |
| `%stream` route without `listener` | reported at startup, not mounted |
| widget or `form-view` with a malformed name | discarded with a warning |
| `requires-app` to an absent or disabled app | startup or installation **fails** |
| cycle in `requires-app` | startup or installation **fails**, with the cycle path |

No rejection is silent: there is always a log line with the app and the reason.
The app keeps loading except in the `overrides` case, which is an instantiation
error.

:::caution[A new route needs a restart]
The route table is built at startup. A hot reload replaces the descriptor, the
capabilities and the handlers, and reapplies the world's file bundle, but a
**new** route is not mounted until a restart: it answers the usual 404 instead of
risking an inconsistent router.
:::

## Good practices

- Declare only what you serve. A declared route without a handler is a promise
  the app does not keep.
- Keep `describe()` deterministic: same `declarations` and same names on every
  call.
- Do not ask for specific capabilities "just in case"; each one requires the
  operator's approval, widens a host limit and stays visible at `/plugins/<app>`.
- A DocType is declared in `doctypes/*.json`, not in the descriptor; if you change
  its shape, the path is the file and `ferris migrate`, not a new `describe()`.
