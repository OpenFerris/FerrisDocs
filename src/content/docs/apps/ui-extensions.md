---
title: UI extensions
description: How an app adds pages, dashboards, widgets and its own document view to the Solid Desk, with the stable DOM hooks and the trust boundary.
---

The Desk defines the **frame**: the grid, the chrome, the top bar and the form's
save. The app contributes **fixture definitions** of framework DocTypes
(`Dashboard`, `Widget`, `UI Extension`, `Workspace`, `Folder`) and the meeting
point is the feed. There are no named mount points: the Desk is an SPA and an
app that wants to touch a view does so from its own JavaScript over the DOM,
with the stable hooks below. Actions are not a mount point: they are declared as
metadata (`DocType Action`) and the Desk paints them in the gap each row chooses.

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

Widgets, dashboards, UI extensions and workspaces are applied as
`fixtures/*.json` rows of their DocTypes and read back from the database. A read
failure is logged and the rest keeps serving.

## What an app can extend

| Surface | Fixture DocType | What it provides | Who draws |
|---|---|---|---|
| App page (`website`) | descriptor `website` declaration | Its own route with its element, with or without chrome | The Desk mounts the component on the route |
| Dashboard | `Dashboard` | A grid page with desktop and mobile widget lists | The Desk paints the frame; the widget draws its body |
| Code widget | `Widget` | A `ferris-*` with script and CSS stored in the DocType | The app, inside the host card |
| `form-view` | `UI Extension` | Replaces the **body** of a DocType's form | The app; the chrome and the save remain the host's |
| Action (`DocType Action`) | `actions/*.json` | A document, collection, row or global button | The Desk, in the gap `placement` declares |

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

## `UI Extension`: the declared form view

A `UI Extension` fixture row replaces the form's body, not the route: the top bar,
the save, the history and the permissions remain the host's.

```json
{
  "doctype": "UI Extension",
  "records": [{
    "name": "nota-vista",
    "slot": "form.view",
    "target_doctype": "Nota",
    "component": "nota-vista",
    "label": "Note view",
    "props": [["$titulo", "titulo"]]
  }]
}
```

- It must name `target_doctype`; without it the view never matches a form.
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

A widget has two levels, both fixture rows:

1. **definition** (`Widget`): published to the global catalogue under
   `owner.name` and any dashboard can instantiate it;
2. **placement** (`Dashboard Widget`): a row inside a `Dashboard` with its
   parameters and box in **stage cells** (desktop 64 × 36, mobile 36 × 64).

```json
{
  "doctype": "Widget",
  "records": [{
    "name": "mi-app.tareas",
    "app": "mi-app",
    "widget_name": "tareas",
    "label": "Tareas",
    "component": "tareas",
    "kind": "chart",
    "span": 32, "rows": 6,
    "min_span": 16, "min_rows": 3,
    "mobile_span": 18, "mobile_rows": 11,
    "mobile_min_span": 9, "mobile_min_rows": 6,
    "code_path": "ui/widgets/tareas.js",
    "script": "export default class extends HTMLElement { … }"
  }]
}
```

`name` is the document name (`app.widget`), `widget_name` is kebab-case (lowercase
and hyphens). The definition owns the custom element: N instances mount N
independent copies. `span`/`rows` and `min_span`/`min_rows` are desktop 64 × 36
cells; `mobile_span`/`mobile_rows` and `mobile_min_span`/`mobile_min_rows` are
mobile 36 × 64 cells. No 12-unit scaling is applied. `events` lists the events
the definition declares, and the gap publishes `data-widget` and `data-instance`
to correlate each copy with its placement.

Container children (`host.container`) are flattened inside each dashboard list
with `parent_widget`: the container is a normal row and each child is a following
row with `parent_widget` naming its container's `widget_id` (the parent must
appear earlier; a dangling or forward reference is treated as a top-level row).
The host rebuilds nested children in declaration order up to 8 levels.

### Where the bytes come from

| URL | What it serves |
|---|---|
| `/plugins/<app>/asset/<path>` | `ui-asset(path)` |
| `/api/widgets/<app>/<name>/script.js` | the `script` stored in the `Widget` row |
| `/api/widgets/<app>/<name>/style.css` | the stored `stylesheet` |
| `/plugins/<app>/widget/<widget>?params=…` | `ui-widget(...)`: the HTML the app returns |

If `code_path` is declared, the module is served at that original route
(`/plugins/<app>/asset/…`) so that its relative `import`s resolve; without
`code_path`, the module is served from `/api/widgets/…/script.js` and must be
self-contained. On the `ui-widget` route, the parameters travel as a JSON array of
pairs in the query; in a card, the instance passes those same pairs to the element
in `data-params`, with its reference in `data-widget`.

## Dashboards

A dashboard is a `Dashboard` fixture row with its desktop and mobile widget
lists:

```json
{
  "doctype": "Dashboard",
  "records": [{
    "name": "sales-overview",
    "label": "Sales",
    "route": "/sales-overview",
    "widgets": [
      { "widget_id": "monthly", "widget": "mi-app.sales-chart",
        "span": 32, "col": 0, "row": 0, "rows": 6 }
    ],
    "mobile_widgets": [
      { "widget_id": "monthly", "widget": "mi-app.sales-chart",
        "span": 36, "col": 0, "row": 0, "rows": 11 }
    ]
  }]
}
```

`widgets` is the desktop 64 × 36 arrangement and `mobile_widgets` the independent
mobile 36 × 64 arrangement; coordinates and footprints are exact cells of their
stage. An empty `mobile_widgets` list derives a proportional mobile seed from the
desktop list. Container children use `parent_widget` within each list
independently.

`route` cannot be `/` or start with a reserved Desk prefix (`/api`, `/plugins`,
`/desk`, `/dashboard`, `/app`, `/settings`, …). The dashboard marked `is_default`
is the one shown at the dashboard root. An invalid or duplicate route is
discarded with a warning in the log.

## Workspaces and folders

`Folder` groups icons in the Desk grid and `Workspace` is a sidebar section:

```json
{
  "doctype": "Folder",
  "records": [{ "name": "apps", "label": "Apps", "icon": "package" }]
}
```

```json
{
  "doctype": "Workspace",
  "records": [{
    "name": "mi-app",
    "label": "Mi app",
    "title": "Mi app",
    "module": "mi-app",
    "icon": "package",
    "folder": "apps",
    "type": "Workspace",
    "standard": true,
    "public": true,
    "links": [
      { "type": "Link", "label": "Nota", "link_type": "DocType", "link_to": "Nota" }
    ]
  }]
}
```

`icon` is a **Lucide id from the full catalogue** —not a closed list, so any
icon from <https://lucide.dev/icons> is valid—, an inline SVG or an image URL;
the Desk resolves the id directly and sanitises the SVG before mounting it.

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
