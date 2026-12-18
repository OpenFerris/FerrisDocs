---
title: Lists and tables
description: The list over the wasm core, metadata-driven columns and filters, the virtual table, multi-select and the collection views.
---

The list is the index view of a DocType (`/desk/:module/:doctype`). Everything it
shows comes from the metadata: columns, quick filters, advanced filter fields and
view modes. The page does not filter or sort in memory: it sends the commands to
the core and paints the `ListView` that comes back.

## Composition

```text
ListPage (pages/ListPage.tsx)
  ├── use-list-view        core handle: list_open, commands, effects, saved view
  ├── ListToolbar          quick filters, columns, order, import/export
  ├── ListTable            sticky header + virtualised body
  └── ListBanners          error, batch in progress, batch failure
```

The core (`ferris-desk-core`) owns the state machine: `list_open` receives the
metadata and the first page; `list_dispatch` receives the commands (`SetFilters`,
`SetQuickFilters`, `SetOrder`, `Select`, `LoadMore`, …) and returns `ListView`
plus the effects. The executor (`lib/effects.ts`) makes the requests and returns
the result as the command the reducer expects.

## Metadata-driven columns

`list_columns(meta)` proposes the columns and the saved list decides which ones
are visible. With nothing saved, the `in_list_view` ones are used.

- The **Columns** menu (`ColumnPicker`) is the only writer: it materialises the
  implicit "all" before hiding one and never leaves the table without columns.
- The default order is `creation desc`; the order travels to the server in the
  request, it is not applied over the page already loaded.
- Each column's width is measured once and turned into a
  `minmax(<measured>px, 1fr)` template. Header and rows receive **the same**
  template: with `max-content` each grid would resolve on its own and the table
  would misalign on a phone. The first column is capped on mobile so the title
  stays visible.

## Filters

| Source | Where it is edited | What saves it |
|---|---|---|
| Quick filters | row above the table (`QuickFilters`) | the saved view |
| Advanced filter | panel with a draft and "Apply filters" (`FilterBuilder`) | the saved view |
| Order | column menu (`OrderBy`) | the saved view |
| Favourites only | heart in the header | session state |

Quick and advanced filters are **different** states on purpose: applying one does
not clear the other. The advanced draft exists so that a half-written row does not
reach the core; it is only sent on apply. The operators are the seven from the
contract: `equals`, `like`, `in`, `gt`, `gte`, `lt` and `lte`, with the `or` flag
to start a new group.

A filter change starts the result set over: the loaded prefix belongs to the
previous query, so the list reloads from its first row and returns the viewport
to the top.

The saved view (order, columns and filters) is persisted in local storage with
the key `ferris.view.<module>.<doctype>.<view>`, synchronized to the account's
`view_preferences`, and restored on open. The last opened collection view of
each DocType is stored beside it (`ferris.view.last_view.<doctype>`): the
DocType index opens it while that view is still enabled, otherwise the declared
`default_view`, otherwise the list. Explicit view routes do not redirect.

## Virtual scroll

- The table virtualises the body (`lib/virtual.ts`): it only builds the rows
  around the viewport and, as it approaches the end of the loaded set, asks the
  core for the next page and appends it. There is no pager and no page size
  control: the list is one continuous scroll.
- A page shorter than the viewport is topped up until the list scrolls or the
  server's total is reached (`has_more` / `loading_more` come from the core).
- The header is sticky and stays **outside** the virtual window.
- The total is read from the response (`rows`, `total`). Rows are not counted on
  the client.

## Selection and bulk operations

The selection is a set of names. With rows marked, the bar offers:

- **reload** the list (a new query, not a `location.reload()`);
- **export** the loaded rows or the selection with the visible columns (client),
  or the **filtered** set as CSV/JSON through `GET /api/data/export/{doctype}`
  (server);
  both require `allow_export` and `Export`;
- **import** from CSV or JSON (`DataImportDialog`), if it declares `allow_import`
  and the role has `Import`;
- **bulk update** (`BulkUpdateDialog`, `POST /api/data/bulk-update/{doctype}`);
- **delete** the selection with `POST /api/data/bulk-delete/{doctype}` and a
  confirmation; the server requires `Delete` per document.

Import and update are **server** operations: the UI sends the batch and the
server authorizes row by row and returns a report with the failures. The UI does
not write in a loop or retry on its own. The dialogs are loaded with `lazy()` so
their editors do not go into the list chunk.

## Engagement

Likes and comments are requested **once per page** from
`POST /api/engagement/{doctype}` with the names just loaded; an append requests
only the suffix. Requesting them per row would be an N+1 over the whole table.
The heart only reflects the result the server returns.

## States

Every list paints three states and does not confuse them:

1. **loading** — `ListSkeleton`, with `role="status"` and text for screen
   readers;
2. **empty** — distinguishes "there are no documents" from "the filter returns
   nothing";
3. **error** — banner with the server message and a real retry.

`loading` starts as `true`: a list that starts as "empty" and jumps to rows
flickers and, on a route with `restore`, overwrites the restored selection.

## Other collection views

The same DocType and the same module, one URL per mode; the bar switcher only
offers the modes the definition turns on and always links to the explicit mode
(including `…/list` or `?view=list`), so choosing a view is never bounced back
to the remembered one.

- **Kanban** (`/kanban/:doctype` or `/desk/:module/:doctype/kanban`): groups by a
  `Select` field; moving a card waits for the write and only then reloads. A
  `docstatus` is not moved by `update`, so that group becomes read-only.
- **Calendar** (`/calendar[/:doctype]`): groups by the declared date field, with
  `creation` as fallback and a notice when that happens.
- **Tree** (`/tree/:doctype`): requires `is_tree` and a `tree_parent_field` that
  is a `Link` to the same DocType; without that configuration it says so, it does
  not draw an empty tree.
- **Gantt** (`/gantt/:doctype`): bars over the declared dates.
- **Report** (`/report/:name` and the `report` mode): declared filters and a
  results table; script reports run on the server with Rhai.

None of them encodes a DocType: the route's `:doctype` and its metadata decide
everything.

Next: [Dashboards and widgets](/frontend/dashboards-y-widgets/) and the
[lists recipe](/guias/listas-y-vistas/).
