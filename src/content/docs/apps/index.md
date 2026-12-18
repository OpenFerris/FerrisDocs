---
title: WASM apps
description: What a Ferris app is, what the component declares, where it lives on the host and which surface it gets without writing Rust.
---

A Ferris **app** (also *plugin*) is a **WebAssembly component** that implements
the `ferris-app` world. The host loads it, instantiates it in a sandbox and hands
it exactly the services the app declared. The app does not link the framework,
open sockets, speak SQL or read certificates: it asks, and the host executes on
its behalf.

:::tip[You don't need Rust]
The contract is WIT, not a language. You can write the app in Python,
JavaScript/TypeScript, Go, C/C++, C#, Zig or any toolchain that produces a
component of the `ferris-app` world. Rust is one option among others, with its
own page under [languages](/apps/languages/).
:::

## The contract in one sentence

The `ferris:framework@0.5.0` package defines fifteen interfaces; the world
imports fourteen (`types`, `data`, `http`, `streams`, `datagrams`, `dns`,
`platform`, `config`, `cache`, `jobs`, `pki`, `process`, `events` and
`descriptor`) and exports nine **`async func`** functions. The 62 imported
functions are also `async func`: the guest awaits every call. Everything the app
can do goes through them, and everything the host asks of it comes back through
them; the `request`/`response` bodies are `stream<u8>`. The details are in
[asynchrony and threads](/apps/async-y-hilos/).

| Export | When the host calls it |
|---|---|
| `describe` | when loading the app, to learn its surface |
| `handle-request` | an HTTP request for one of the app's routes |
| `doctype-event` | an event in a DocType's lifecycle |
| `handle-stream` | a chunk of an open stream |
| `handle-stream-event` | opening, closing or error of a stream |
| `handle-datagram` | a UDP, raw or ICMP datagram, with the peer that sent it |
| `handle-job` | a background job |
| `ui-asset` | the Desk asks for one of the app's assets |
| `ui-widget` | the host asks for the HTML of a widget for `/plugins/<app>/widget/<name>` |

## What an app declares

`describe()` returns a typed `descriptor`. It is not JSON that the host
interprets blindly: it is the contract's record, so a misspelled field does not
compile in your language. With it the app declares its **runtime** surface:

| `declaration` | Effect |
|---|---|
| `theme`, `website` | Desk palette and public-site routes |
| `config` | schema of the settings the Desk renders |
| `subscription` | pubsub channels the app publishes to |
| `locale`, `asset` | languages it translates and files served by `ui-asset` |
| `auth-mode`, `http-policy`, `tls-client`, `tls-server` | network policy and defaults |
| `requires-app` | apps that must load first |
| `capabilities` | **specific** capabilities the app asks for (outside `declarations`) |
| `version` | the app's version |

**DocTypes and app definitions are not declared here.** Durable metadata lives in
the app's `world/`: `world/doctypes/*.json`; routes, methods, folders,
workspaces, form views, widgets and dashboards are `world/fixtures/*.json` rows
of their framework DocTypes, next to `Workflow` rows, `world/hooks.json`,
`world/reports/`, `world/print_formats/`, `world/actions/`, `world/server_scripts/`,
`world/client_scripts/`, `world/locales/`, `world/docperm.toml`,
`world/grants.toml` and `world/plugin.toml`. `ferris dev` mirrors that tree into
the runtime world (`plugins/<app>/` or `apps/<app>/`); the host reads the runtime
world, validates it in full and applies it; `describe()` is runtime only. The
details, field by field, are in [descriptor and describe()](/apps/descriptor/)
and in [apps on disk](/configuracion/apps/#metadata-en-archivos).

## Where it lives

In a bench, the **global catalogue** is `apps/`: `ferris build` leaves the
package there (`<app>.wasm`, `plugin.toml`, `world/` and `assets/`) and `ferris
site install-app` copies it into a site. The host reads components from
`[apps] wasm_dir`, which in a bench is `"apps"`.

A `--standalone` keeps the flat layout, and the host accepts both arrangements.
The flat one wins when both exist:

```text
plugins/
  mi-app.wasm          # loose component — takes precedence
  mi-app/              # runtime world (mirrored from world/)
    mi-app.wasm        # optional: the component inside its own world
    customizations/
    data/
    files/
    secrets/
    doctypes/          # durable metadata: DocTypes, fixtures, hooks, locales, …
    hooks.json
```

The **app name** is the file name without `.wasm`. It is published at
`/plugins/<app>`, names its own URL spaces and its world. A name with dots,
slashes or spaces is not valid: it is not sanitised, it is rejected.

## What it gets

A loaded app gets, without configuring anything:

- **DocTypes** from `world/doctypes/*.json` (mirrored into the runtime world),
  with list and form in the Desk and their API at `/api/resource/<doctype>`;
- its own **routes** at the root, at the `path` it declares, plus
  `/api/plugins/<app>/*` and `/desk/<app>/*`;
- **methods** at `/api/method/<name>`;
- **lifecycle** over its DocTypes and the hooks it declares in `hooks.json`;
- **a world** on disk, `<wasm_dir>/<app>/`, mounted at `/world` with read and
  write access;
- **capabilities**: the primordial ones (routes, outbound HTTP, document store,
  config, scheduler, notifications, pubsub, world) and the specific ones it
  declares and the operator approves — `threads` is specific and cannot be
  published today, see
  [threads](/apps/async-y-hilos/#hilos-opt-in-y-decidido-por-el-artefacto);
- **widgets, dashboards, workspaces and pages** inside the Desk, defined by
  fixtures of their DocTypes;
- **its own document view** (`UI Extension`) that replaces the body of the form
  without touching its chrome or its save path.

`/plugins/<app>/*` (the direct forward to the guest) only exists in `ferris dev`;
in production the descriptor, the assets and the widgets are served. The entry
point is the declared route or `/api/plugins/<app>/*`.

## The visual surface has no slots

The Desk is a Solid SPA, so there are no host-declared extension anchors. An app
extends the product through five paths:

| Path | What it gets |
|---|---|
| App page (`website`) | Its own route with its element, with or without chrome. |
| Dashboard | A grid page with widgets. |
| Code widget | A `ferris-*` with script and CSS stored in the `Widget` DocType. |
| `form-view` | Replaces the **body** of a DocType's form; the bar, the save and the permissions remain the host's. |
| Action (`DocType Action`) | A document, collection, row or global button, with rules, parameters and confirmation. |

For a visual change that is neither an action nor `form-view` — a column, a
panel — the app writes its own JavaScript over the Desk DOM, with the stable
hooks (`#root`, `[data-slot="…"]`, `[data-name="…"]`, `ferris-document`) that
[UI extensions](/apps/ui-extensions/#ganchos-dom-estables) documents. There is no
`UiSlot` or mount point the host must maintain. Actions are not injected: they
are declared in `actions/*.json` and the Desk paints them; see
[Actions](/apps/acciones/).

## The journey of a request

```text
client
  │  GET /api/plugins/mi-app/informes/2026
  ▼
host ── resolves the app ── applies the policy ── limits the body
  │
  └─ handle-request("api", { path: "/informes/2026", … })
        │
        └─ the app replies { status, headers, body }
```

The host does not interpret your routes: it hands you the `route-id` it
resolved and the `path` that follows the prefix. Parsing the rest is your job.
If the route is a `Route` fixture row, the `route-id` is its `name` and the host
mounts it at the root, with its `auth` and its limit.

## Assets are trusted code

`ui-asset` returns bytes that the browser executes **on the same origin** as the
Desk. That JavaScript can read the DOM, use the session cookie and call
`/api/*` as the user. The sandbox covers the component's imports, **not** the
JavaScript the app asks the browser to run.

:::caution[Installing an app means trusting its UI]
Serve your own scripts only from an app you control. The host warns about it in
the log at startup and serves the assets with the Desk origin on purpose.
:::

## Map of this section

| Page | What it covers |
|---|---|
| [Getting started](/apps/getting-started/) | from the WIT to a loaded component |
| [The WIT contract](/apps/wit/) | world, interfaces, types and compatibility |
| [Asynchronous execution and threads](/apps/async-y-hilos/) | `async` imports and exports, stream bodies, experimental WASIp3 and the thread policy |
| [descriptor](/apps/descriptor/) | what `describe()` declares, field by field |
| [Capabilities](/apps/capacidades/) | primordial, specific and `permission-denied` |
| [Lifecycle](/apps/ciclo-de-vida/) | events, order, aborts and `write-disposition` |
| [World, routes and methods](/apps/mundo-y-rutas/) | `/world`, namespaces and the method chain |
| [Documents](/apps/data/) | read, write, list, count and aggregate |
| [Base methods](/apps/metodos-base/) | the `/api/method` methods and their `data.call` |
| [Actions](/apps/acciones/) | document, selection, row and global buttons from `actions/` |
| [UI extensions](/apps/ui-extensions/) | pages, dashboards, widgets, `form-view` and DOM hooks |
| [Building](/apps/building/) | exact commands per toolchain |
| [Distributing](/apps/distribution/) | packaging, version, upgrade and rollback |
| [Languages](/apps/languages/) | comparison and guide per language |
| [Debugging](/apps/depuracion/) | logs, endpoints and isolation checklist |
