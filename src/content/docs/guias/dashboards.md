---
title: Recipe — dashboards
description: Declare a dashboard as a document or from an app, seed its widgets, style it, edit it and check it.
---

A dashboard is a route and an ordered list of widget instances. It can be
declared in two ways and the Desk treats them the same: a `Dashboard` document
or an app's `describe().dashboards`.

## Option A: `Dashboard` document

The path without recompiling. The document's `name` **is** the dashboard id.

| Field | What it is for |
|---|---|
| `label` | header title (if missing, the id is used) |
| `route` | Desk URL, e.g. `/proyectos` |
| `is_default` | show it on `/` (the first one wins) |
| `style` | `DashboardStyle` object (`background`, `gap_px`, `padding_px`, `border_radius`, `title_full_screen`) |
| `widgets` | child `Dashboard Widget` table with the placements |

Each `Dashboard Widget` row is a `WidgetInstance`:

| Field | Meaning |
|---|---|
| `widget_id` | unique id inside the dashboard (if missing, `row-{idx}`) |
| `widget` | `owner.name` reference, e.g. `host.stat` |
| `label` | this instance's own title |
| `params` | values as `[[name, value], …]` |
| `style` | the instance's `StyleSpec` |
| `span`, `col`, `row`, `rows` | box in the 12-column grid |

## Option B: from the app

```json
// the app's describe()
{
  "dashboards": [{
    "id": "ops-overview",
    "label": "Operations",
    "route": "/ops-overview",
    "default": false,
    "style": { "gap_px": 16, "padding_px": 24 },
    "widgets": [
      { "id": "borradores", "widget": "host.stat",
        "params": [["doctype", "Task"], ["docstatus", "0"], ["title", "Drafts"]],
        "span": 3, "rows": 2 },
      { "id": "tendencia", "widget": "host.trend",
        "params": [["doctype", "Task"], ["days", "30"]], "span": 6, "rows": 4 }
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

- `span` goes from 1 to 12; `rows` from 1 to 64; each row is 72 px.
- A `size`/`min` declared in the widget definition sets the starting size and
  the minimum the builder lets it shrink to.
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
3. adjust title, subtitle, size and parameters in the properties panel;
4. save: the full list and the dashboard configuration are sent.

"Cancel" restores the snapshot from when edit mode was entered, not the original
seed.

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
