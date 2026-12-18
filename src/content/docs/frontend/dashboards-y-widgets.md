---
title: Dashboards and widgets
description: The fixed 16:9 and 9:16 dashboard stages, the effective layout per app or per document, the drag-and-resize builder, and how each widget is mounted.
---

A dashboard is a fixed **stage** of widget instances: **64 × 36** square cells on
desktop (16:9) and **36 × 64** on mobile (9:16). The same stage serves
fixture `Dashboard` rows, a `Dashboard` document and a dashboard that *is* a
document. In the Solid Desk it is mounted by `/` (the default
dashboard or the index of the declared ones), by `/desk/:module/:doctype/:name`
when the DocType metadata says it is a dashboard, and by
`/desk/workspace/:workspace`, where the workspace paints its native dashboard
(`Workspace.dashboard`).

## The grid

The rules live in `src/components/dashboard/` and in
`ferris_schema::contract::layout`, shared with the server: what the user sees is
what the next load reproduces.

| | Desktop / landscape | Móvil / portrait |
|---|---|---|
| Stage | **1280 × 720** (16:9) | **360 × 640** (9:16) |
| `COLUMN` | **64** | **36** |
| `ROWS` | **36** | **64** |
| Cell pitch | 20 × 20 px | 10 × 10 px |
| Gap | 4 px | 2 px |
| `stat` | 16 × 9 | 9 × 16 |
| `table` | 64 × 9 | 36 × 16 |
| Rest | 32 × 9 | 18 × 16 |

The stage is **logical and fixed**. The landscape stage (1280 × 720) scales to
the board's width (`viewWidth / 1280`): a wider screen shows a bigger dashboard
instead of shrinking it to fit the height, and if it is taller than the view the
board **scrolls vertically**. The portrait stage (360 × 640) fits **both** axes
(`min(viewWidth / 360, viewHeight / 640)`) so the mobile preview on a desktop is
never blown up 4–5×; on a phone it fills the width. When the stage fits, it is
centred and the board background fills the rest. The stage never grows past its
own grid, and a widget that does not fit is not rendered.

All footprints and coordinates are expressed **directly in stage cells**: 64 × 36
on desktop and 36 × 64 on mobile. There is no intermediate 12-unit grid and no
scaling on the server or the Desk. A widget definition declares a desktop
`size`/`min` and may declare `mobile_size`/`mobile_min`; a dashboard's
`widgets` and `mobile_widgets` lists each use their own stage's exact cells.

A widget that does not fit the stage — `col + span > columns` or
`row + rows > rows` — is **not rendered**. The stage is never moved, expanded or
shrunk to make it fit; the editor does not allow creating that placement. The
old 48-column saved layouts are ignored in favour of the new seed.

## Widget visibility in the editor

Every `Widget` definition carries `visible_in_editor` (the `Widget` DocType
check, default `true`; the wire field is `visible_in_editor`). The visual
editor's palette (`catalogByCategory`) omits definitions where it is `false`,
so a private widget does not appear globally when someone opens **Add widget**.
The definition still reaches the feed and still resolves by reference: an
explicit `Dashboard` document/`Dashboard Widget` row, an app seed, a fixture or
a saved layout that names it renders normally and normalizes like any other
widget. Set the flag on the `Widget` DocType row (or seed the row from a
`fixtures/*.json` file); a seed update with no explicit value leaves the
administrator's choice untouched. This is a palette filter, not access control:
permissions stay on the server and the dashboard edit gate unchanged.

The **mobile arrangement is its own layout**: each dashboard stores a desktop
list (64 × 36) and a mobile list (36 × 64). The fixture `Dashboard` rows use
`widgets` for desktop and `mobile_widgets` for mobile, with container children
flattened through `parent_widget` inside each list. The editor has a
Desktop/Mobile switch; on a phone the dashboard is read-only. If a dashboard has
no mobile layout (`mobile_widgets` empty), the Desk derives one proportionally
from the desktop seed.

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
dashboard or `Write` on the document). If not, the grid is painted read-only:
neither the palette nor the editing gestures (drag, resize, inspector) appear.

## Styling in three levels

Appearance is resolved in a single place (`components/dashboard/appearance.ts`):

1. Desk global style (`/api/dashboard-settings`, edited in **Settings → General → Dashboards**);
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

- A `DashboardBoard` paints each instance once. In edit mode there is **no tile
  chrome**: press and drag anywhere on the widget to move it, and the resize
  corner resizes it. A click without movement selects the widget; the gesture is
  confirmed on `pointerup` and only the *preview* follows the pointer. The
  destination is validated on drop: a placement that overlaps another widget or
  leaves the stage is rejected, so the tile returns to its original cell without
  modifying or reordering the board; a free in-grid drop commits in place.
- The widget body is **view-only** while editing (`pointer-events: none` plus
  `inert`): its buttons, links and actions do not run, so a click on the widget
  selects or drags it instead of leaving the board.
- The inspector is **always docked** while editing: it shows the selected
  widget's settings, or the board settings when nothing is selected. It is not a
  modal — no backdrop, no focus trap — so the board beside it stays clickable.
  On desktop, entering edit turns the app's full-screen mode on; the
  full-screen toggle stays hidden until **Cancel** or **Save**, which are also
  the two ways out. Entering edit slides the navigation rail out to the left
  while the inspector slides in from the right at the same speed; Cancel/Save
  mirrors it (the panel leaves right and the rail returns). The inspector's
  tabs fade in, and `prefers-reduced-motion` disables the motion.
- The bar has **one stage toggle** (the icon names the other canvas) and no
  separate settings button: the inspector is always there. Widget reads are
  cached per heartbeat, so switching stage or selecting a widget during an edit
  session does not refetch the KPI, table or trend; the data refreshes again
  once the heartbeat resumes after saving or cancelling.
- The keyboard still moves with ← / → / ↑ / ↓ and resizes with Shift+arrows.
- `WidgetPalette` lists the catalogue grouped by `category`; `WidgetSettings`
  splits the editor into tabs —**Design**, **Parameters** and
  **Customisation**— and every edit is live: the real widget on the board
  repaints as you type or toggle, with no local Apply/Cancel. Size is not
  typed: it is adjusted by dragging the corner or the keyboard. An invalid
  parameter shows its validation error and keeps its last valid value on the
  board until corrected.
- `BoardSettings` edits only the board surface (background, whether the board
  is **expandable** — shows the full-screen button in the top bar — and the
  full-screen title flag), also live: each change repaints the board
  immediately. With **Allow full screen** off, the expand button is not
  rendered; the board stays in the page. There is no local Apply/Cancel; the
  edit session's **Cancel**/**Save** discard or persist all live changes. The
  install-wide base is not editable from a dashboard: it lives in **Settings →
  General → Dashboards**, where users with the `Dashboard Settings` write
  grant can edit, save or restore it.

## How a widget is mounted

`WidgetHost` resolves the reference against the feed catalogue (`owner.name`, or
`name` against the board owner) and decides the body:

| Owner | Body |
|---|---|
| `host` | native renderer: `host.stat`, `host.trend`, `host.table`, `host.links`, `host.action`, `host.container` |
| any other | `CodeWidget`: loads the app module and mounts its custom element |
| unresolved | placeholder that names the reference; the rest of the board goes on |

`host.stat` and `host.trend` read data through the session-authorized
`POST /api/resource/{doctype}/aggregate` (count/sum/avg/min/max over a numeric
field, with optional structural filters); `host.table` reads
`POST /api/resource/{doctype}/list` with the same filters. None of them goes
through `/plugins/*`.

- `host.stat` takes `doctype`, `title`, `docstatus` (`all`/`draft`/`submitted`/
  `cancelled`, with legacy `0`/`1`/`2` still mapped to the engine's words),
  `filters` (JSON: `[[field, operator, value, or?], …]` or `{field: value}`),
  `aggregate` (`count`/`sum`/`avg`/`min`/`max`) and `field` (the numeric field
  for non-count aggregates). It renders the aggregate with the signed-in
  account's locale: Spanish `12345.5` at precision 2 is `12.345,50`, English
  `12,345.50`; count/integer values are grouped and decimals keep the field's
  `precision`.
- `host.table` takes `doctype`, `title`, `limit`, `order`, `filters` (same
  JSON filter shapes) and `columns`, so a board can show e.g. Work Parts waiting
  for approval (`{"workflow_state": "Submitted"}`) or pending payslips.
  `columns` declares the visible columns and their order as a JSON array of
  field names (`["name", "creation", "total_hours"]`) or `{field, label}`
  objects (`[{"field": "total_hours", "label": "Hours"}]`); empty keeps the
  default **Name / Created / Status** columns (Status only for submittable
  DocTypes). The declaration drives the list request's field projection, so
  custom fields arrive in the rows; labels fall back to the DocType metadata,
  numeric/currency/percent cells use the account locale and field precision,
  `Check` values render as check/dash, and `status`/`docstatus` render the
  lifecycle badge. Invalid JSON shows an explicit configuration error.
- `host.trend` takes `doctype`, `title`, `days`, `date_field` (default
  `creation`), `aggregate`, `field` and `filters`. A `Date` field (e.g. Work
  Part's `date`) is grouped per day by the server aggregate; a `Datetime`
  field (like `creation`) is bucketed into days on the Desk client. `sum` over
  `total_hours` or `billable_amount` gives hours or billable-amount trends
  instead of only document counts. Values and axes use the same locale-aware
  number formatting.
- `host.links` reads `/api/modules`: it paints the workspace navigation as a
  card of grouped links (the derived **Dashboard** first, then DocTypes with
  their routes and fixed filters, internal routes and URLs). Its parameters are
  `workspace` (required) and `title` (optional).
- `host.action` is one button that fills its tile: `action` is `navigate` (Desk
  route, SPA), `url` (external) or `method` (`POST /api/method/{name}`), and the
  other parameters are `label`, `title`, `route`, `href`, `method`, `args`
  (JSON), `icon`, `variant`, `disabled` and `conditions`. `variant` accepts
  `default`/`primary`, `outline`, `secondary`, `ghost`, `destructive`/`danger`,
  `accent`, `warning`, `success`, `info`, `muted`, `bordered` and `link`;
  `disabled` is the static boolean. `label` may be literal text or a catalogue
  key; when it is a key, `title` supplies `{title}` (the builtin seeds store
  `views.widget.action.new` / `views.widget.action.open` and translate them to
  the request locale, so the buttons read Spanish in the Spanish UI). The label
  and icon size with the tile (`cqh` units), so a wide or tall button stays
  legible. The host paints the frame and the header (title and subtitle
  according to `show_title`/`show_subtitle`); the widget body is content only.
- `host.action.conditions` (JSON) evaluates named DocType queries and can drive
  `disabled_when`, `hidden_when` and `variant_when`. A query takes any
  `doctype`, `filters` (same JSON shapes as the widgets), `order_by` (default
  `creation desc`), `limit` (default 1), `fields` (condition-referenced fields
  are added automatically), or a numeric `operation`/`field` aggregate. A list
  query exposes `count`, `exists`, the latest row (`field: "workflow_state"` or
  `latest.<field>`), and an aggregate query exposes `value`, `count`, `total`
  and `exists`. Conditions combine `all`, `any`, `not` and comparison leaves
  `{query, field?, op?, value?}` with `equals`, `not_equals`, `contains`,
  `not_contains`, `in`, `not_in`, `gt`, `gte`, `lt`, `lte`, `exists`, `empty`
  and `matches`. Example: disable while the newest Work Part is `Submitted` or
  Paid, or while payslips are pending:
  ```json
  {
    "queries": {
      "latest": {"doctype": "Work Part", "order_by": "creation desc", "limit": 1},
      "pending": {"doctype": "Payslip", "filters": {"status": "Draft"}, "operation": "count"}
    },
    "disabled_when": {
      "any": [
        {"query": "latest", "field": "workflow_state", "op": "in", "value": ["Approved", "Paid"]},
        {"query": "pending", "field": "value", "op": "gt", "value": 0}
      ]
    },
    "variant_when": [
      {"when": {"query": "pending", "field": "value", "op": "gt", "value": 0}, "variant": "danger"}
    ]
  }
  ```
  A malformed condition or a failed query fails open, leaving the button usable
  while the server still authorizes the action.
- `host.container` is a wrapper widget whose body is a **mini grid of ordinary
  widget instances**. The container is itself a normal tile (selectable,
  draggable, resizable, removable, with its own title/subtitle, parameters and
  independent `StyleSpec`: background, border, radius, padding, shadow, all
  edited in **Customization**); its children are full widget instances with
  their own definitions, parameters, styles, bodies and actions. Select the
  container in edit mode and use **Add widget** — the palette says it is adding
  inside the container — to place a widget in its inner grid; nested containers
  are allowed up to eight levels. Children are normalized on the container's
  inner stage (`columns = container.span`, `rows = container.rows`, same cell
  pitch and gap), recursively by the same rules as the outer board: dragging a
  child validates against its own siblings and snaps back when it overlaps,
  leaves the inner grid or goes below the widget minimum; resizing the container
  re-places or drops children that no longer fit. The children travel in
  `WidgetInstance.children` in each stage's saved layout, while a non-container
  widget discards any children. Default declared size is `32 × 12` desktop and `18 × 21` mobile
  (`11 × 6` / `6 × 11` minimum); its default style keeps the host's surface-less
  look with 8 px of padding, and the default container title can be hidden like any widget's.
  In edit mode the inner grid shows a light dotted pattern so the cells are
  visible; editing keeps each tile's border radius and border intact, and a
  container's style never leaks into its children.

## Base visibility conditions (every widget)

Every widget instance accepts a reserved `visible_when` parameter, edited from
the **Advanced** tab of the widget settings panel. It is a JSON condition tree;
empty means always visible. The condition is evaluated per tile, including
widgets inside a container:

```json
{"doc": "status", "op": "equals", "value": "Open"}
```

```json
{
  "all": [
    {"doc": "assignee", "op": "exists"},
    {"method": "myapp.can_see", "args": {"team": "ops"}, "field": "allowed", "op": "equals", "value": true}
  ]
}
```

- `all` / `any` / `not` compose nested conditions; `true`/`false` are literals.
- `doc` reads a (possibly dotted) field from the current dashboard document.
  Document dashboards (`/api/dashboard-layout/doc/{doctype}/{name}`) and
  `Dashboard` records expose their loaded document; on boards without a
  document the field is absent. With no `op`, a leaf without `value` tests
  `exists` and one with `value` tests `equals`.
- `method` calls `POST /api/method/{name}` as the signed-in user with `args`
  (an object, default `{}`). Without `op` it is true when the method returns
  `true`; `field` reads a dotted path from the returned value before comparing.
  `op` and `value` use the same comparison vocabulary as action conditions.
- `query` uses a named DocType query declared in the wrapper form
  `{"queries": {…}, "visible_when": {…}}`, with the same query specification as
  `host.action.conditions`; a list query exposes `count`, `exists` and its
  latest row, an aggregate query exposes `value`, `count`, `total` and `exists`.
- Operators are `equals`, `not_equals`, `contains`, `not_contains`, `in`,
  `not_in`, `gt`, `gte`, `lt`, `lte`, `exists`, `empty` and `matches`.

A hidden widget **always keeps its grid cell and footprint**: in view mode the
tile is painted with `visibility: hidden` (content stays mounted and the stage
geometry is unchanged), so other widgets never reflow. In edit mode the tile
stays visible so it can be selected, moved, resized and its condition edited.
Malformed conditions and failed methods/queries fail open (the widget stays
visible); an evaluated `false` hides it.

Widget instance labels (the tile heading stored in the layout) are resolved as
catalogue keys too when they match one, both in the seed and in a saved layout,
with `title` supplying `{title}`. The 15-second widget heartbeat keeps the last
rendered state visible while it revalidates in the background, so a refresh
does not flash a loading placeholder over a KPI, chart or table.

The host defaults are expressed in exact stage cells: desktop `host.stat`
16 × 3, `host.trend` 32 × 6, `host.table` 64 × 6, `host.links` 64 × 6,
`host.action` 16 × 3 and `host.container` 32 × 12 (minimum 11 × 6); mobile
defaults are 9 × 5, 18 × 11, 36 × 11, 36 × 11, 9 × 5 and 18 × 21 (minimum
6 × 11). The action
has a **2 × 2 stage-cell minimum on both desktop and mobile**, so neither its
width nor its height can shrink below two cells, while it can be resized taller
like any other widget (including inside a container); at the smallest size the
icon and label stay compact and the label drops when the tile is too narrow. The KPI has a **3 × 3 stage-cell minimum on both desktop and mobile** and
shows only its value — it
has no icon — with the number scaling with the tile height (container queries)
instead of a fixed text size. They declare **no surface** — only a 6 px
inner padding — so the widget paints on the dashboard instead of drawing a
card; the builtin workspace dashboards declare a transparent board background
too. The builtin seed chooses a template from the number of DocType links: one
link gets a full-width KPI and a wide action, two links get the split layout
(two stats, two actions, trend + table), and three or more get the rich layout
with two actions and a trend/table pair or a full-width table. On the mobile
stage a `host.table`, `host.trend` or `host.action` takes the full 36 columns
so the table dates, the chart labels and the button text do not clip. Their internal links are ordinary
anchors: the router intercepts the click, so following one navigates inside the
SPA instead of reloading the page.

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

## Workspaces and their dashboard

`/desk/workspace/:workspace` is not a block page any more: a workspace keeps its
identity, roles and navigation `links`, and paints its native dashboard
(`Workspace.dashboard`) on the same fixed stage as any other dashboard. That id
may point to a dashboard declared by an app or to a `Dashboard` document, and the
host generates one for every builtin workspace (id = the workspace name, route
`/board/<name>`) with stats of its first DocTypes and a table of recent items.

`GET /api/workspace/{name}` returns flags, roles and the `links` collection (no
`blocks` object). `Workspace Link` rows of type `DocType` generate
`/desk/workspace/<ws>/<doctype>` and accept `filters` (fixed JSON) that travel in
`?filters=` as base, visible, non-removable filters combined with `AND` with the
user's. `link_type=URL` with a `url` column replaces the old `Workspace Shortcut`
tile. `PUT` saves, `DELETE` removes a non-standard page and
`POST /api/workspace/{name}/reset` reapplies the app's declaration.

Next: [Theming](/frontend/theming/) and the recipes for
[dashboards](/guias/dashboards/) and [widgets](/guias/widgets/).
