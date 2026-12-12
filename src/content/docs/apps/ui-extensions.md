---
title: UI extensions
description: How an app adds pages, dashboards, widgets and its own document view to the Solid Desk, with the stable DOM hooks and the trust boundary.
---

The Desk defines the **frame**: the grid, the chrome, the top bar and the form's
save. The app contributes definitions from `describe()` and the meeting point is a
single feed. There are no named mount points: the Desk is an SPA and an app that
wants to touch a view does so from its own JavaScript over the DOM, with the
stable hooks below. Actions are not a mount point: they are declared as metadata
(`DocType Action`) and the Desk paints them in the gap each row chooses.

## The feed

```http
GET /api/ui-extensions
```

```json
{
  "revision": "9c1f0a7be2d34c55",
  "apps": [{
    "owner": "mi-app",
    "extensions": [
      { "slot": "form.view", "doctype": "Nota", "component": "nota-vista",
        "label": "Note view", "props": [["$titulo", "titulo"]] }
    ],
    "dashboards": [],
    "widgets": [],
    "assets": ["assets/nota.js", "assets/nota.css"]
  }]
}
```

`revision` is a fingerprint of the payload: the Desk can skip the refetch while it
does not change and detect a reload, a saved dashboard or an edited widget when it
does.

Widgets are seeded into the `Widget` DocType and saved dashboards are added
separately; a read failure is logged and the rest keeps serving.

The `form-view` `declaration` carries no slot name: it is the only **slot** the
contract defines and the feed publishes it with `slot: "form.view"`. There is no
catalogue of anchors or per-slot asset loader. Actions — a document, selection,
row or global button — do not travel in this feed: they are `DocType Action` rows
in the DocType metadata or in `GET /api/actions`, and are declared in
`actions/*.json`. For a visual change the metadata does not cover, the app uses
its JavaScript over the DOM hooks, not a slot the Desk does not paint.

## What an app can extend

| Surface | What it provides | Who draws |
|---|---|---|
| App page (`website`) | Its own route with its element, with or without chrome | The Desk mounts the component on the route |
| Dashboard | A grid page with widget instances | The Desk paints the frame; the widget draws its body |
| Code widget | A `ferris-*` with script and CSS stored in the `Widget` DocType | The app, inside the host card |
| `form-view` | Replaces the **body** of a DocType's form | The app; the chrome and the save remain the host's |
| Action (`DocType Action`) | A document, collection, row or global button, with rules, parameters and confirmation | The Desk, in the gap `placement` declares |

Everything else — a column in the list, a panel in the form, a control that is
not an action — has no reserved gap: the app inserts it from its JavaScript over
the Desk DOM. There is no `UiSlot`, no per-DocType anchor contract and no per-slot
asset loader.

## Actions

An app declares its actions in `plugins/<app>/actions/*.json`, not in
`describe()`: they are durable metadata and the host reconciles them when applying
the bundle. `action` can be an app method, an app route or `app/widget`; the server
only runs `Server Action`, because `Route` and `Widget` are client-side. The
practical guide, with the selection, row and `Button` recipes, is in
[Actions](/apps/acciones/); the field contract and the response envelope, in
[Actions, Links and Customize](/conceptos/actions-links-customize/#doctype-action).

## `form-view`: the declared document view

It is the only extension declaration the Desk consumes today. It replaces the
form's body, not the route: the top bar, the save, the history and the
permissions remain the host's.

- It must name its `doctype`; without `doctype` it never matches.
- `component` is the name of the custom element the app defines: `nota-vista` is
  mounted as `<ferris-nota-vista>`, inside an open shadow root, with the app's CSS
  adopted and without escaping to the rest of the Desk.
- `component: "iframe"` mounts an `<iframe>` from the **same origin**; its `props`
  carry `src` (or `url`) and only a root-relative path is accepted, without `..`.
- The props travel as `data-props` (pairs in JSON); a value starting with `$` is
  projected from the document (`"$titulo"` → `titulo` field).
- The gap carries `data-slot="form.view"` and `data-doctype`; the mounted element
  also receives `data-doctype`, `data-name`, `data-module`, `data-owner`,
  `data-component`, `data-label`, `data-props`, the whole document as `data-doc`
  (JSON) and its `data-docstatus`.
- After mounting it, the host emits `ferris-document` on the element with
  `{ doctype, name, module, document }`; it is the event the app listens to in
  order to paint. A same-origin `iframe` does not receive events from the parent:
  it reads the same payload from `window.frameElement` (`data-doc`/`data-props`).

A `form-view` the app does not define leaves a visible, labelled error node, never
a silent gap. `requires` limits who sees it, but it is not a security boundary: the
data still goes through the server's permissions.

## Widgets

A widget has two levels:

1. **definition** (`widget-def`): published to the global catalogue under
   `owner.name` and any dashboard can instantiate it;
2. **instance** (`widget-instance`): a placement with parameters and size in the
   `grid-12` grid.

```wit
record widget-def {
    name: string,
    label: string,
    component: string,
    code-path: option<string>,
    script: option<string>,
    stylesheet: option<string>,
    ssr: option<string>,
    renderer: option<string>,
    kind: string,
    params: list<widget-param>,
    events: list<string>,
    size: option<grid-size>,
    min: option<grid-size>,
    style: option<style-spec>,
    // …
}
```

`name` is kebab-case (lowercase, digits and hyphens). The definition owns the
custom element: N instances mount N independent copies. `events` lists the events
the definition declares, and the gap publishes `data-widget` and `data-instance`
to correlate each copy with its placement.

```wit
record widget-instance {
    id: string,
    widget: string,               // "mi-app.tareas" or "tareas"
    label: option<string>,
    params: list<tuple<string, string>>,
    span: option<u8>,             // 1..=12
    col: option<u8>,
    row: option<u16>,             // 0 = first free cell
    rows: option<u8>,             // 1..=64 rows of 72 px
    style: option<style-spec>,
}
```

### What the host does with a widget

The host owns the card: the title, the subtitle and the frame are its own. If the
reference does not resolve, it paints an explicit placeholder that names the
widget; if it resolves, it leaves the gap with `aria-busy` while loading and then
mounts the body, which depends on the definition:

- **Native widget** (`host.stat`, `host.trend`, `host.table`): the Desk draws it
  with real data from the list endpoint, as the signed-in user. There is no module
  to load (`renderer` in the row).
- **Code widget**: the Desk loads the `code_url` module and mounts the
  `ferris-<component>` in the gap's shadow root, with `data-widget`,
  `data-component`, `data-label` and `data-params`. The module and the stylesheet
  come from the `Widget` DocType row, not from the app manifest.
- An empty `component`, a URL outside `/api/widgets/…` or `/plugins/…`, or an
  element the app never defines leave a visible error with a retry button. An
  `iframe` is never mounted pretending to be a widget.

### Where the bytes come from

| URL | What it serves |
|---|---|
| `/plugins/<app>/asset/<path>` | `ui-asset(path)` |
| `/api/widgets/<app>/<name>/script.js` | the `script` stored in the `Widget` row |
| `/api/widgets/<app>/<name>/style.css` | the stored `stylesheet` |
| `/plugins/<app>/widget/<widget>?params=…` | `ui-widget(...)`: the HTML the app returns |

If `code-path` is declared, the module is served at that original route
(`/plugins/<app>/asset/…`) so that its relative `import`s resolve; without
`code-path`, the module is served from `/api/widgets/…/script.js` and must be
self-contained. On the `ui-widget` route, the parameters travel as a JSON array of
pairs in the query; in a card, the instance passes those same pairs to the element
in `data-params`, with its reference in `data-widget`.

The `ui-widget` export is still in the contract and the host publishes it at
`/plugins/<app>/widget/<widget>`: it is full HTML, not a fragment for the grid. A
`DocType Action` with `action_type = Widget` navigates to that route. Dashboard
cards, on the other hand, mount the custom element; they do not consume that HTML.

## Workspaces and folders

`folder` groups icons in the Desk grid and `workspace` is a sidebar section. Their
`items` are flat rows with `id` and an optional `parent` (the group must appear
first); the host rebuilds the tree. `icon` is a **Lucide id from the full
catalogue** —not a closed list, so any icon from <https://lucide.dev/icons> is
valid—, an inline SVG or an image URL; the Desk resolves the id directly and
sanitises the SVG before mounting it. Grid folders and buttons accept the three
forms, and the folder editor has a "Custom icon" field to paste the id, the SVG or
the URL. In a link, `doctype` wins over `href`.

## Assets

The `asset` `declaration` lists the scripts and stylesheets the Desk loads to
define your custom elements. They are served at `/plugins/<app>/asset/<path>` with
the content type deduced from the extension (`js`, `css`, `json`, `html`, `svg`,
`png`, `jpg`, `webp`, `woff2`, `wasm`; the rest falls back to
`application/octet-stream`).

```wit
asset("assets/nota.js"),
asset("assets/nota.css"),
```

A `.js` asset that matches a widget's `code-path` can be served from the edited
`Widget` DocType row, so that a Desk edit wins over the embedded copy and the
relative imports keep resolving.

**The app's build is the app's responsibility.** The server does not compile
`.ts`/`.vue`/`.scss`, does not run a bundler or watch the assets: `ui-asset`
returns the bytes the guest has under `assets/`. What the host does guarantee is
the browser cache:

- Every response carries a weak `ETag` (SHA-256 of the bytes), so a `GET` with
  `If-None-Match` is answered `304` with no body.
- A name with a hash (`app.3f2a1b9c.js`, `app-3f2a1b9c.js`) or a
  `?v=`/`?hash=`/`?version=`/`?digest=` query with a digest is served
  `Cache-Control: public, max-age=31536000, immutable`.
- A name without a hash is served `public, max-age=300, must-revalidate`: the
  browser revalidates cheaply instead of keeping a stale copy.

The current `plugin.toml` brings no per-asset hashes, so the host computes them
from the bytes; if your pipeline already emits hashed names, use them and the
response will be immutable with no extra configuration.

## Dashboards

```wit
record dashboard {
    id: string,
    label: string,
    route: string,
    default: bool,
    style: option<dashboard-style>,
    widgets: list<widget-instance>,
}
```

`route` cannot be `/` or start with a reserved Desk prefix (`/api`, `/plugins`,
`/desk`, `/dashboard`, `/app`, `/settings`, …). The dashboard marked `default` is
the one shown at the dashboard root. An invalid or duplicate route is discarded
with a warning in the log.

## Website

```wit
record website-route {
    path: string,
    component: string,
    kind: string,      // "page" (with chrome) | "bare" (without chrome)
}
```

```json
{
  "website": {
    "routes": [
      { "path": "/mi-app/blog/:slug", "component": "pagina-post", "type": "page" }
    ]
  }
}
```

In the JSON projection the `kind` field is called **`type`**. The `path` accepts
`:param` for a segment and `*rest` for the rest, and is served as a Desk page.
`bare` renders without a sidebar or header.

## Stable DOM hooks {#ganchos-dom-estables}

The Desk offers no extension slots, but it does offer a de facto API over the DOM
for the scripts of an installed app. These are the selectors and IDs that are
maintained (they are not product CSS):

- `#root`, `#desk-main`, `#desk-search-results`, `#form-tabs`.
- `[data-slot="sidebar"]`, `[data-slot="sidebar-trigger"]`, `[data-slot="button"]`,
  `[data-slot="dialog-content"]`, `[data-slot="sheet-content"]`,
  `[data-slot="table"]`.
- `[data-name="FormField"]`, `#field-<fieldname>`, `[data-name="ListRow"]`,
  `[data-name="DesktopIcons"]`, `[data-name="DocPicker"]`.
- The host's own events: `ferris-document` on the custom view and a widget's
  `data-*` channel (`data-widget`, `data-component`, `data-label`,
  `data-params`).

A breaking change to these hooks is a contract change and is announced in
`CHANGELOG.md`.

## The trust boundary

:::danger[Assets are trusted code, not a sandboxed guest]
The scripts at `/plugins/<app>/asset/…` are served **on the same origin** as the
Desk. They can read the DOM, use the session cookie and call `/api/*` as the user.
The sandbox covers the WASM component's imports, **not** the JavaScript the app
asks the browser to run. Installing an app means trusting its UI; the host warns
about it in the log at startup.
:::

- Icon **SVG** is sanitised before rendering;
- `style-spec` **colours** name a semantic token (`card`, `muted`, `accent`, …),
  never a class or a raw value; `*-custom` is injected as a custom property;
- **`requires`** limits visibility, not access: the data goes through the host's
  permissions.

## Debug the feed

```bash
curl -s localhost:8000/api/ui-extensions | jq '.revision, [.apps[].owner]'
curl -s localhost:8000/plugins/mi-app | jq '.widgets, .dashboards, .assets'
```

If a widget does not appear: check that the app is loaded, that the definition has
a kebab-case name, that the `Widget` DocType row is enabled and that `revision`
changed after the reload. If it does not mount, check that `code_url` points to
`/api/widgets/…` or `/plugins/…` and that the app really defines the custom
element.
