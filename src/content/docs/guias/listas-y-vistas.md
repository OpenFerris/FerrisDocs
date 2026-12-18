---
title: Recipe — lists and views
description: How a collection view comes out of the metadata, how to link it from the Desk and how to add filters, columns and collection and row actions without hardcoding DocTypes.
---

A collection view is not written: it is **declared**. The route brings the
DocType and the metadata brings columns, filters and modes. This recipe covers how
to take advantage of that and where you really do have to touch code.

## The rule: nothing hardcoded

```rust
// wrong
let rows = store.list("Sales Invoice", &params).await;

// right
let doctype = params.with(|p| p.get("doctype").unwrap_or_default());
let rows = store.list(&doctype, &params).await;
```

The `:module` and `:doctype` of the URL are the only source. A DocType written by
hand in a view is a defect: it does not change with the metadata, it does not
respect renames and it breaks the app as soon as the DocType does not exist in
that installation.

:::tip
If you need a view for a specific DocType, declare its fields and its modes in
the metadata. The generic view already knows how to draw them; what it does not
know is how to invent a DocType that does not exist.
:::

## 1. Columns

```rust
use ferris_schema::{DoctypeMeta, FieldMeta};

DoctypeMeta::new("Proyecto", "Projects")
    .field(FieldMeta::data("titulo").label("Título").in_list_view())
    .field(FieldMeta::select("estado", "Abierto\nEn curso\nCerrado")
        .label("Estado")
        .in_list_view())
    .field(FieldMeta::date("inicio").label("Inicio").in_list_view())
```

`in_list_view` decides which columns the user sees by default. The default order
is `creation desc`; the user can change it and their choice is saved in that
DocType's `SavedView`. The **Columns** picker in the list bar shows or hides any
column from the metadata (including system ones, such as `Created`); the choice is
saved in the same `SavedView` and "Reset columns" goes back to the declared set.
The last column can never be hidden.

For columns that are not fields, declare a virtual field (`virtual`) or let the
composite view compute the presentation: do not add a "fake" column to the
metadata.

## 2. Filters

Two sets, without clashing:

- **quick**: the `in_standard_filter` fields plus the `Select`/`Check` ones;
- **advanced**: all of `filter_fields(meta)`.

```rust
DoctypeMeta::new("Proyecto", "Projects")
    .field(FieldMeta::link("cliente", "Customer").label("Cliente").in_standard_filter())
    .field(FieldMeta::check("archivado").label("Archivado").in_standard_filter())
```

A new filter is declared once and appears in both surfaces. Filtering starts
the result set over: the rows loaded for the previous query no longer belong to
the new one, so the list reloads from its first row.

## 2.1 Search and virtual scroll

The list has its own search box: the term travels as `search` and the server
applies it with the same `Permission::Read` filter as the rest of the query, so it
does not reveal other people's rows.

The table is virtualised and works as one continuous scroll: when the viewport
approaches the end of the loaded prefix it requests the next page and appends it,
and a page shorter than the viewport is topped up until the list scrolls. `total`
is the authority for "there is more"; there is no pager and no page size control.
Changing the filter, the search term or the order starts the result set over and
returns the viewport to the top. The HTTP contract keeps the `limit_start` /
`limit_page_length` offsets, which is how each appended page is asked for.

The Desk's **global search** (the palette) is not the list's search: it queries
`GET /api/search`, groups the results into pages, reports and documents, and adds
local commands (Desk, Settings, Console) filtered by role. A `404` from that route
means `[features] search = false`, not "no results".

## 3. Linking the view

From the sidebar, a workspace declares the item:

```rust
WorkspaceSpec::new("projects", "Proyectos")
    .module("Projects")
    .item(Item::doctype("Proyecto"))
```

`Item::doctype` lets the Desk feed resolve the module and the DocType's `href`. If
you write the URL by hand, a DocType moved between modules leaves the link broken.

For a specific view, the URL is explicit and lives under the DocType itself:

| View | Route |
|---|---|
| List | `/desk/{module}/{doctype}` or `/desk/{module}/{doctype}/list` |
| Kanban | `/desk/{module}/{doctype}/kanban` |
| Calendar | `/desk/{module}/{doctype}/calendar` |
| Tree | `/desk/{module}/{doctype}/tree` |
| Gantt | `/desk/{module}/{doctype}/gantt` |
| Report | `/desk/{module}/{doctype}/report` |

The short forms (`/kanban/:doctype`, `/calendar/:doctype`, `/tree/:doctype`,
`/gantt/:doctype`, `/report/:doctype`) still exist for external links and saved
bookmarks; the view picker in the top bar always navigates to the canonical form.

The index `/desk/{module}/{doctype}` opens the view the account last opened for
that DocType, if the DocType still enables it. Otherwise it opens the DocType's
`default_view`, which defaults to `list`. Once a view loads, the Desk remembers
it per account and DocType in `User.view_preferences`; switching to another view
updates what the next visit opens. Explicit routes (`…/list`, `…/calendar`, …,
and `?view=list` inside a workspace) never redirect and also become the
remembered view.

## 4. Per-view settings

Views read their configuration from the metadata. It is edited in **DocType
settings** (the `⋯` menu of the design editor), tab by tab, and each value is
saved as a `Property Setter`. The server validates the field and its type on save:
a nonexistent name or a type the renderer does not know how to use is rejected
with an error, not saved only to be ignored later.

| View | Settings |
|---|---|
| List | `sort_field`, `sort_order`, `search_fields` |
| Kanban | `kanban_group_field`, `kanban_card_fields` |
| Calendar | `date_field`, `calendar_end_field`, `calendar_title_field` |
| Tree | `tree_parent_field`, `tree_label_field`, `tree_expanded_levels` |
| Gantt | `gantt_start_field`, `gantt_end_field`, `gantt_dependency_field`, `gantt_progress_field` |
| General | `default_view` |

## 5. Kanban

The board groups by `kanban_group_field`: a **multi-value** `Select` (the columns
are its options, in the declared order) or a `Link` (the columns are the values
present in the documents). If the DocType declares neither, the historical rule is
kept —the first `Select` with several options— and, if there is none either, the
groups come out read-only over `docstatus`: a `docstatus` is changed with
submit/cancel, never with an `update`.

```rust
DoctypeMeta::new("Tarea", "Projects")
    .in_kanban()
    .kanban_group_field("estado")
    .kanban_card_fields(["prioridad", "due_date"])
    .field(FieldMeta::select("estado", "Pendiente\nEn curso\nHecha\nCancelada")
        .label("Estado"))
```

Moving a card is a real write: it is applied optimistically, the response is
awaited and, if the server rejects it, the card goes back to its column and the
error is shown. The card's arrows are the keyboard alternative to dragging.

## 6. Calendar

`date_field` is the document's day; `calendar_end_field` (optional) turns it into a
multi-day event and `calendar_title_field` changes the card's text. Without
`date_field`, `creation` is used and the view **says so**. Navigation is by month
or by week, with "Today" and creation by day.

## 7. Tree

`tree_parent_field` must be a `Link` to this same DocType. The view nests the
documents, expands the levels from `tree_expanded_levels` on first opening, saves
the expansion per DocType and filters by search, showing the path to each match.
An unknown parent or a cycle does not make rows disappear: the document is painted
as a root. Without a parent field, the view explains what is missing and links to
the settings.

Each row's menu allows **moving** the document to another parent or to the top
level (`write` permission) and **deleting** it (`delete` permission). It is not a
tree API: the move is `PATCH /api/resource/{doctype}/{name}` with the parent field
and nothing else, and the delete is
`DELETE /api/resource/{doctype}/{name}`. The move asks for confirmation with a
picker that excludes the document itself and its whole subtree, and the local
hierarchy only changes **after** the server accepts the write; if it rejects it,
the tree stays where it was. Deletion does not cascade: children keep the broken
link and are painted as roots, so the branch is never hidden. The server still
authorizes every write.

## 8. Gantt

A grid of days with one bar per document between `gantt_start_field` and
`gantt_end_field`. `gantt_progress_field` (Percent, Int or Float) fills the bar and
`gantt_dependency_field` shows "after …". It does not draw dependency arrows.

With `write` permission, the dates are edited from the view itself: dragging the
bar moves it, dragging an edge changes the start or the end, and clicking the bar
opens a dialog with the two dates (the keyboard path). Each gesture writes
`PATCH /api/resource/{doctype}/{name}` with the two date fields; a `Datetime` keeps
its time. The bar moves immediately and, if the server rejects the write, it goes
back to the previous dates and the view explains why. The range is never
inverted: the edge being dragged stops at the opposite one. Zoom and the 120-day
window are kept; a bar clipped by the window writes its real date, not the clipped
one.

## 9. Collection actions

The collection bar belongs to the host: reload, export loaded rows, export
selection and delete. There is no `list.toolbar.bulk` slot, so an app does not inject a button:
it declares a `DocType Action` row with `context = Collection` or
`Document + Collection` in `actions/*.json` and the Desk paints it according to
its `placement`. The recipe is in
[Actions](/apps/acciones/#acción-de-selección).

The `target` decides what the action receives:

- `Selection` requires a non-empty selection; the Desk sends `selection` in **one**
  request to `POST /api/action/{doctype}/{action}` and the server limits it to
  **500** names; the method authorizes each document;
- `Query` receives `filters` and the method must paginate the filtered set; it
  does not depend on checked rows.

`placement` is also honoured in the collection bar: `Menu` goes to the "⋯",
`Toolbar` is painted as a labelled button and `Primary` takes the primary slot
only if the page does not already have its own ("New" or the selection menu); if
it does, it falls back to `Toolbar`. In the list the selection and the active
filters are sent; in report and calendar, their own filters. Kanban, tree and Gantt
do not expose a list filter model or multi-selection, so there a `Selection`
action is not offered and a `Query` receives empty `filters` until that view
publishes them.

While there are checked rows, the top bar's selection menu appears; without a
selection, the same button is not drawn. Rules:

- a collection action is one request to the server, not N writes from the browser;
  the native delete still goes to `POST /api/data/bulk-delete/{doctype}` with
  `{ "names": [...] }` and the server authorizes `Delete` per document;
- the delete option only appears with `canDelete`; a `403` from the server is
  still the authority, just like `requires`/`visible_if`/`enabled_if`;
- confirm before destroying and announce the result in a toast; `refresh: "List"`
  reloads the collection when done.

There are two exports and the dialog distinguishes them. **Loaded rows/selection**
is generated in the browser with the visible columns and is deliberately small.
**Filtered** respects the active filter, search and order, not just the visible
page: CSV or JSON come out of `GET /api/data/export/{doctype}` with those same
parameters, paginate the whole set and require `Export` and `allow_export`. The
server authorizes each row; the export does not bypass `User Permission`.

## 10. Row actions

A document action with `row_action: true` appears in each row's menu. It is still
a document action: the Desk calls `POST /api/action/{doctype}/{action}` with
`context: "document"` and the `name` of that row, and it shares rules, parameters
and confirmation with the form action. The table is virtualized: only the rows in
the viewport exist, so the action must be cheap.

There is no `list.row.actions` slot. An app that needs a control other than the
menu —its own column, a panel— does it on its page or from its JavaScript over the
DOM hooks, not by injecting an arbitrary control into the row; for an action, use
`row_action`.

## 11. States and honesty

Every collection paints **loading**, **empty** and **error**, and distinguishes
them:

- empty for lack of documents ≠ empty for a filter that returns nothing;
- error with the server's message and a retry button;
- truncated when the page is cut off, instead of showing an incomplete list as if
  it were everything.

`loading` starts at `true`: the SPA paints the loading state before the first
`fetch` and does not show an empty table as if it had already responded.

## Manual check

1. Open `/desk/{module}/{doctype}` with two different DocTypes: columns and
   filters change, there is no residual state from the previous one.
2. Sort by a column, reload: the order persists.
3. Check three rows, export the selection and delete: the total drops by three.
4. Filter down to zero results: the message says the filter returns nothing.
5. Go in through `/kanban/{doctype}` and move a card to a state without write
   permission: the move must fail visibly, not "snap back on its own".

See [Lists and tables](/frontend/listas/) for the internal model.
