---
title: descriptor and describe()
description: The exact shape of the runtime descriptor, its `declarations`, the host's JSON projection and the rules validated when the app loads.
---

`describe()` is the first export the host calls and the only mandatory one. Its
result is the app's **runtime** surface: capabilities, locales, assets,
subscriptions, website routes, themes, config schemas and network policy. It is
returned as the typed `descriptor` record; the host does not decode guest JSON
for this.

Durable metadata — DocTypes, Workflow rows, hooks, reports, formats, actions,
scripts and the **definitions** of routes, methods, folders, workspaces, form
views, widgets and dashboards — is not declared here: it lives in files inside
the app's world (`plugins/<app>/`) and the host reads and applies it.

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
is a flat list: each entry declares one runtime thing and the host projects it
by its type. `version` is the app's version, when it has one.

Each `declaration` variant is optional. An app lists only what it uses and the
absence of a type is an empty section, never an invented default value.

```wit
variant declaration {
    theme(theme),                    // a palette of CSS variables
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

Routes, methods, folders, workspaces, form views, widgets and dashboards are
**fixtures**, not descriptor declarations. The app writes them under
`fixtures/*.json` targeting the framework DocTypes `Route`, `Method`, `Folder`,
`Workspace`, `UI Extension`, `Widget` and `Dashboard`; the fixture pipeline
applies them and the host builds its registries from those rows. The app's
owning name is stamped automatically on the definition rows that carry `app`.

The host calls `describe()` **once per app**, not once per request. With an
instance pool, the response is cached and applied to all of them; a reload is a
new instance and it is described again. A runtime declaration change requires
reloading the app; a fixture definition change is picked up by reapplying the
world's bundle.

## How it looks from outside

`GET /plugins/<app>` returns a stable projection: the host groups the
`declarations` by type, adds the fixture-defined routes and methods, and
**redacts** inline TLS material and the values of `config` (only their schema).
An `auth` you did not declare appears as `inherit` and a section with no entries
is omitted.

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
`locales`, `version` and `requires_apps`. It does not include `doctypes`. It
includes no section the app did not declare.

## Section by section

### `theme`, `website` and `config`

`theme` is a palette of CSS variables. `website` is one public route with a
`path`, `component` and `kind` (`page` or `bare`). `config` is a **schema**, never
a value: `value-type` is `string`, `number`, `bool` or `secret`. A `secret` key
belongs to the **operator**: the guest cannot read or write it, and its own
secrets go in `/world/secrets/`.

### `locale`, `asset` and `subscription`

`locale(string)` declares a language the app translates and must have its
`locales/<tag>.toml` in the package. `asset(string)` is a same-origin asset route
the Desk can load. `subscription(string)` is a pubsub channel: `events::publish`
rejects one you did not declare, so the `declaration` is the authorisation.

### Network policy and identity

`auth-mode` sets the default authentication of routes (`session` when absent).
`http-policy`, `tls-client` and `tls-server` declare the app-wide defaults.
`version` is the app's version in the projection. `requires-app("<app>")` names
app dependencies: the loader orders them and fails when one is missing or the
graph has a cycle.

## Fixture definitions

The app world's `fixtures/*.json` files use the normal fixture format (flat
array or grouped `{ "doctype", "mode", "records" }`); see
[apps on disk](/configuracion/apps/#metadata-en-archivos). The definition
DocTypes are:

| DocType | Purpose | Key fields |
|---|---|---|
| `Route` | HTTP or stream route mounted at the server root | `name` (route id), `method`, `path`, `kind`, `auth`, `body_limit`, `tls_server`, `listener` |
| `Method` | API method at `/api/method/<name>` or override | `name`, `params` (`[[name, type]]`), `returns`, `description`, `overrides` |
| `Folder` | Group of workspace icons in the Desk grid | `name`, `label`, `icon` |
| `Workspace` | Sidebar section and its links | `name`, `label`, `title`, `module`, `icon`, `folder`, `dashboard`, `links` child rows |
| `UI Extension` | Form body replacement (`form.view`) | `name`, `slot`, `target_doctype`, `component`, `label`, `props`, `requires` |
| `Widget` | Reusable widget definition | `name` (`app.widget`), `app`, `widget_name`, `component`, `kind`, `params` child rows, `span`/`rows`/`min_span`/`min_rows` and mobile equivalents, `visible_in_editor` |
| `Dashboard` | Board with desktop and mobile widget lists | `name`, `label`, `route`, `is_default`, `style`, `widgets`, `mobile_widgets` child rows (`Dashboard Widget`) |

A route is what makes `handle-request` reachable: each dispatch names the
matched `route-id` (API methods arrive as `method:<name>`), and the guest parses
`request.path` itself. `%stream` routes carry a `listener` instead, and their
connections arrive through `handle-stream` and `handle-stream-event`.

`overrides = true` does not create a method: it replaces the handler of the same
name. It requires the `overrides` capability — declared and approved — and an
existing method below it. A route or method definition is validated at load; a
reserved route id or an override without the capability aborts the load.

## What the host validates

| Situation | Result |
|---|---|
| `overrides` method without the `overrides` capability | the app **does not load** |
| `overrides` method with no method below | the error is logged and it is not published |
| route with a framework prefix (`api`, `desk`, `plugins`, …) | route rejected, with a log |
| route with `path = "/"` | rejected: it would claim the whole namespace |
| two routes with the same method and pattern | the second rejected |
| `%stream` route without `listener` | reported at startup, not mounted |
| malformed `Widget` or `UI Extension` definition | the fixture loader aborts naming the file |
| `requires-app` to an absent or disabled app | startup or installation **fails** |
| cycle in `requires-app` | startup or installation **fails**, with the cycle path |

No rejection is silent: there is always a log line with the app and the reason,
except for the `overrides` capability check, which is an instantiation error.

:::caution[A new route needs a restart]
The route table is built at startup. A hot reload re-applies fixture
definitions and handlers, but a **new** route is not mounted until a restart: it
answers the usual 404 instead of risking an inconsistent router.
:::

## Good practices

- Declare only what you serve. A declared route without a handler is a promise
  the app does not keep.
- Keep `describe()` deterministic: same `declarations` and same names on every
  call.
- Do not ask for specific capabilities "just in case"; each one requires the
  operator's approval, widens a host limit and stays visible at `/plugins/<app>`.
- DocTypes, routes, methods, folders, workspaces, widgets, dashboards and UI
  extensions are files/fixtures; a change to their shape is a file change
  followed by `ferris migrate`, not a new `describe()`.
