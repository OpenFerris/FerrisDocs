---
title: Recipe — dashboards
description: Declare a dashboard as a document or from an app, seed its widgets, style it, edit it and check it.
---

A dashboard is a route and an ordered list of widget instances. It can be
declared in two ways and the Desk treats them the same: a `Dashboard` document
or a `Dashboard` fixture in the app's `fixtures/*.json` (the fixture owns the
app's desktop and mobile lists).

## Option A: `Dashboard` document

The path without recompiling. The document's `name` **is** the dashboard id.

| Field | What it is for |
|---|---|
| `label` | header title (if missing, the id is used) |
| `route` | Desk URL, e.g. `/proyectos` |
| `is_default` | show it on `/` (the first one wins) |
| `style` | `DashboardStyle` object (`background`, `background_custom`, `gap_px`, `columns`, `row_height_px`, `max_rows`, `title_full_screen`, `expandable`) |
| `widgets` / `mobile_widgets` | child `Dashboard Widget` tables with the desktop (64 × 36) and mobile (36 × 64) placements |

Each `Dashboard Widget` row is a `WidgetInstance`:

| Field | Meaning |
|---|---|
| `widget_id` | unique id inside the dashboard (if missing, `row-{idx}`) |
| `parent_widget` | container id for flattened `host.container` children |
| `widget` | `owner.name` reference, e.g. `host.stat` |
| `label` | this instance's own title |
| `params` | values as `[[name, value], …]` |
| `style` | the instance's `StyleSpec` |
| `span`, `col`, `row`, `rows` | exact box in the list's stage cells: desktop 64 × 36, mobile 36 × 64 |

## Option B: from the app (fixture)

The app ships `fixtures/dashboards.json` with a `Dashboard` row. `widgets` uses
desktop 64 × 36 cells and `mobile_widgets` independent 36 × 64 cells:

```json
{
  "doctype": "Dashboard",
  "records": [{
    "name": "ops-overview",
    "label": "Operations",
    "route": "/ops-overview",
    "is_default": false,
    "style": { "gap_px": 16, "expandable": true },
    "widgets": [
      { "widget_id": "borradores", "widget": "host.stat",
        "params": [["doctype", "Task"], ["docstatus", "draft"], ["title", "Drafts"]],
        "span": 21, "rows": 9 },
      { "widget_id": "recientes", "widget": "host.table",
        "params": [["doctype", "Work Part"], ["filters", "[[\"workflow_state\",\"equals\",\"Submitted\"]]"],
                   ["columns", "[{\"field\":\"name\"},{\"field\":\"date\",\"label\":\"Fecha\"}]"]],
        "span": 64, "rows": 6 }
    ],
    "mobile_widgets": [
      { "widget_id": "borradores", "widget": "host.stat",
        "params": [["doctype", "Task"], ["docstatus", "draft"], ["title", "Drafts"]],
        "span": 36, "rows": 9 },
      { "widget_id": "recientes", "widget": "host.table",
        "params": [["doctype", "Work Part"], ["filters", "[[\"workflow_state\",\"equals\",\"Submitted\"]]"],
                   ["columns", "[{\"field\":\"name\"},{\"field\":\"date\",\"label\":\"Fecha\"}]"]],
        "span": 36, "rows": 11 }
    ]
  }]
}
```

The app declares; the Desk **seeds**. The shared override is saved on top of
that seed, and from then on the saved row wins.

## Route rules

- The route is mandatory and the server validates it against the Desk's reserved
  prefixes. An unusable route **discards** the dashboard from the feed and leaves
  a warning in the log; it is not half-rendered.
- Routes are unique across dashboards. A duplicate is discarded the same way.
- At most **one** is `default`: the first registered wins and the rest are
  rejected with a warning.
- The catch-all of the route table (`/*rest`) resolves the declared route on the
  client; the server registers only the routes that really exist, so an unknown
  URL gives a 404 on a direct load.

## Geometry and style

- `span` and `rows` are exact cells of the list's stage (desktop 64 × 36, mobile
  36 × 64); nothing is scaled.
- A `Widget` definition's `span`/`rows`/`min_span`/`min_rows` set the desktop
  starting size and minimum; `mobile_span`/`mobile_rows`/`mobile_min_span`/
  `mobile_min_rows` set the mobile ones.
- A widget without cells (missing `col`/`row`) is placed in the first free slot
  when normalizing. That is why a hand-written seed needs no coordinates.
- Style is resolved in three levels: Desk global → declared → saved override. The
  instance's own only competes with its definition's.

:::tip
If two widgets overlap, do not edit the JSON by hand: the server normalizes when
saving and returns the list already placed. That response is what you should
look at.
:::

## Editing it

Anyone with the edit right enters edit mode from the top bar:

1. drag to move and use the corner to resize (confirmed on release);
2. open the palette and add widgets from the catalogue, grouped by `category`;
3. select a `host.container` tile to make the palette add widgets **inside**
   its mini grid, where each child is a normal widget with its own drag, resize,
   parameters and style; the container itself has independent style properties
   (background, border, padding, radius, shadow) in **Customization**;
4. adjust title, subtitle, size and parameters in the properties panel;
5. save: the full list and the dashboard configuration are sent.

"Cancel" restores the snapshot from when edit mode was entered, not the original
seed.

A widget definition can be hidden from the visual palette by turning off
`visible_in_editor` on its `Widget` DocType row (or setting it in a
`fixtures/*.json` row). It stays resolvable for explicit dashboard documents,
seeds, fixtures and saved layouts, so private widgets are added by configuration
rather than offered globally in the editor.

## Permissions

Editing a dashboard means writing the shared `Dashboard Layout` row
(`{owner}:{dashboard}`). The right that governs it is the `create` of that
DocType, which by default belongs to the administrator role; granting that
permission to another role opens dashboard editing to that role. `delete` is
controlled the same way and makes it fall back to the seed.

On a dashboard that **is** a document (`document` binding), the gate is `Write`
on that document: there is no per-user override, what one person saves everyone
sees.

A widget can also declare `requires`; if the capability is not available, the
body is not mounted and the rest of the board carries on.

## Manual check

1. Create the `Dashboard` with two widgets and open its `route`: the grid
   appears.
2. Reload: the order and the cells are the same (stable normalization).
3. Move a widget, save and open the URL in another browser: the change is
   shared, because there is a single override.
4. Remove the `route` or duplicate it: the dashboard disappears from the feed and
   the log says why.
5. Sign in with a user without the edit right: there is no palette or handles,
   and the grid looks the same.
6. Set `is_default` on two documents: only one answers on `/`.

:::caution
A dashboard declared in an app and another one in a document with the same route
are not merged: one of the two is discarded. Check the routes before duplicating
a board "to try things out".
:::

See [Dashboards and widgets](/frontend/dashboards-y-widgets/) for the internal
model and [Widgets](/guias/widgets/) for the body of each card.
