---
title: Dashboards and widgets
description: The 12-column grid, the effective layout per app or per document, the drag-and-resize builder, and how each widget is mounted.
---

A dashboard is a **12-column** grid of widget instances. The same grid serves
what an app declares in `describe()`, a `Dashboard` document and a dashboard
that *is* a document. In the Solid Desk it is mounted by `/` (the default
dashboard or the index of the declared ones) and by
`/desk/:module/:doctype/:name` when the DocType metadata says it is a dashboard.

## The grid

The rules live in `src/components/dashboard/` and in
`ferris_schema::contract::layout`, shared with the server: what the user sees is
what the next load reproduces.

| Constant | Value |
|---|---|
| `COLUMN` | 48 fixed columns |
| `DECLARED_COLUMNS` | 12 columns: the unit apps declare in |
| `GRID_SCALE` | 4 subcells per declared column |
| `MAX_COLUMNS` | 48 columns |
| `MAX_ROWS` | 64 rows |
| Cell | square: the row height equals the column width |
| Size by type | `stat` → 12 cells, `table` → 48, the rest 24 |

The grid is **fixed**: always 48 columns of square cells, and the cell size is
derived from the board width (`(width - gaps) / 48`). Columns, spacing and row
height are no longer configurable: the board adapts to the screen and the widgets
adapt to the grid, never the other way round.

Apps and the host catalogue still **declare** their sizes in the historical
12-column unit (12 = full width). `GridSize::resolve` scales them by `GRID_SCALE`
(×4) before clipping them to the 48-column grid, so a widget keeps its
proportions without each app having to redeclare itself.

The board **never scrolls or grows past its box**: the visible rows are the ones
that fit in the height available at that cell size. That is why dragging, the
resize corner and the scroll buttons are limited to those rows: a widget cannot
be placed below the fold. A saved row that falls off screen is moved up so its
bottom edge stays in view.

The size of a reference is resolved against the catalogue (`resolveSizing`): the
builder never lets it shrink below `min`. `normalize` fills gaps, clips and
repositions overlaps, and `placementOf` translates an instance into its box. The
box is written as an inline style with pixel geometry —the exception to "never
`style=`"— because "starts at column 3 and measures 4×2" is not a class Tailwind
can purge.

## Effective layout: per app or per document

```text
App      →  GET|PUT|DELETE /api/dashboard-layout/{owner}/{dashboard}
Document →  GET|PUT         /api/dashboard-layout/doc/{doctype}/{name}
Global   →  GET|PUT         /api/dashboard-settings
```

- On an app dashboard, the server returns the **saved override** or, if there is
  none, the declared seed. It is saved with a `PUT` of the full list and the
  response —already normalised— is what gets drawn. A `DELETE` goes back to the
  seed.
- On a document dashboard there is no per-user override: the layout is the
  document's own fields and what one person saves everyone sees.
- The dashboard and widget catalogue has no `/api/dashboards`: it is the
  `dashboards` half of `GET /api/ui-extensions`.

The set is only editable if the server responds `editable` (edit right on the
dashboard or `Write` on the document). If not, the grid is painted read-only and
neither the palette nor the drag handle appears.

## Styling in three levels

Appearance is resolved in a single place (`components/dashboard/appearance.ts`):

1. Desk global style (`/api/dashboard-settings`);
2. style declared by the dashboard (app or `Dashboard` document);
3. override saved by the user.

Values are emitted as **custom properties** (`--ferris-board-*`,
`--ferris-tile-*`), not as classes: a semantic token becomes `var(--token)` and a
free colour becomes its own value, both validated before entering the `style`
attribute. A value such as `"red; background-image: url(…)"` is discarded. That
way a theme that repaints `--card` repaints every card that asked for `"card"`.

The card is the **only** frame: a widget that declares nothing is drawn as the
bare element, with no padding or surface added by the host.

## Builder: drag, resize, configure

- A `DashboardBoard` paints each instance once; in edit mode it adds the chrome
  (drag, settings, remove) and the resize corner. The gesture is confirmed on
  `pointerup` and in the meantime only moves the *preview*.
- The same movements are available with the keyboard (← / → and the menu), so
  organising does not require dragging.
- `WidgetPalette` lists the catalogue grouped by `category`; `WidgetSettings`
  splits the editor into tabs —**Design**, **Parameters** and
  **Customisation**— and, next to the sheet, mounts the **real widget** with the
  draft's title, parameters and style. Size is not typed: it is adjusted by
  dragging the corner or with the board buttons.
- `BoardSettings` edits only the board surface (background and full-screen title)
  with a preview of the real widgets; "Cancel" closes without touching what is
  saved.
- Full screen is a mode of the visit, not part of the style: it is not persisted.

## How a widget is mounted

`WidgetHost` resolves the reference against the feed catalogue (`owner.name`, or
`name` against the board owner) and decides the body:

| Owner | Body |
|---|---|
| `host` | native renderer: `host.stat`, `host.trend`, `host.table` |
| any other | `CodeWidget`: loads the app module and mounts its custom element |
| unresolved | placeholder that names the reference; the rest of the board goes on |

The three native bodies read data as the current session
(`POST /api/resource/{doctype}/list`) and never through `/plugins/*`. The host
paints the frame and the header (title and subtitle according to
`show_title`/`show_subtitle`); the widget body is content only.

An app widget is mounted from an effect, with `data-params`, `data-label` and
`data-widget`; its CSS is applied inside the element's shadow root. A `host.*`
without the required parameter (`doctype`) does not try to guess: it paints a
message saying what is missing.

## Parameters

`params` is a list of `(name, value)` pairs; the host transports strings and
each widget converts them according to its `value-type`. `param_or` resolves
"the instance value, otherwise the definition's `default`", and `number_param`
falls back to a default when the text is not a number.

The properties panel uses the **same** field system as a document
(`ParamField`): `depends_on`, `read_only`, `hidden`, `Link` with a search box and
`Attach` that uploads through `/api/files`.

:::caution
A badly declared catalogue must be visible, not fail silently: a widget with no
definition, a reference that does not resolve or a missing required parameter are
painted as an explicit notice.
:::

## Workspace pages

`/workspace/:name` is not a widget dashboard: it is a page saved as blocks.
`GET /api/workspace/{name}` returns flags, roles and a `blocks` object with
`links`, `shortcuts`, `charts`, `number_cards`, `quick_lists` and
`custom_blocks`. The `PUT` accepts that object or the flat tables with the same
names; the server moves them into `blocks` before writing. Each block paints what
its document declares:

- shortcuts → tiles that open `link_type`/`link_to`/`url`;
- links → cards grouped by their `Card Break`;
- charts → `Dashboard Chart` with a real aggregate over its filter;
- numbers → `Number Card` and its aggregate;
- quick lists → a bounded table from `/api/resource/{doctype}/list`;
- custom → sanitised `Custom HTML Block.html` (never a script).

Next: [Theming](/frontend/theming/) and the recipes for
[dashboards](/guias/dashboards/) and [widgets](/guias/widgets/).
