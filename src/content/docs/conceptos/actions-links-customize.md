---
title: Actions, Links and Customize
description: Document, collection and global actions, links of the Connections panel, live customization and what the server executes.
---

A DocType is not just fields. Ferris also models **actions** —a form button, an
operation over a list selection, a global command—, the **links** of the
Connections panel and the site **customizations**. They are all data that travels
in the metadata: the Desk paints them and the server reauthorizes them.

## `DocType Action` {#doctype-action}

A row declares an action and the server reads it from `tabDocTypeAction`. Those of
a DocType are published in `DynMeta.actions` and in
`GET /api/doctype/actions/{doctype}`; global ones, in `GET /api/actions`.

| Field | Type | Default | Use |
|---|---|---|---|
| `name` | Data (row) | | Identifies the row; the editor deletes exactly that action. |
| `document_type` | Link `DocType` | | DocType it belongs to; required unless `Global`. |
| `label` | Data | | Visible text; required. |
| `action_type` | Select | `Server Action` | `Server Action`, `Route` or `Widget`. |
| `action` | Data | | Method (`alertas.reconocer`), route (absolute or Desk) or `app/widget`; required. |
| `context` | Select | `Document` | `Document`, `Collection`, `Document + Collection` or `Global`. |
| `target` | Select | derived | `Document`, `Selection`, `Query` or `None`. |
| `placement` | Select | `Menu` | `Menu`, `Toolbar`, `Primary` or `Button`. |
| `group` | Data | | Menu group. |
| `order` | Int | `0` | Ascending order within the group; then `label`. |
| `icon` | Data | | Lucide name; an unknown one leaves the icon empty, never fails. |
| `variant` | Select | `Default` | `Default`, `Primary` or `Danger`. |
| `description` | Small Text | | Tooltip or menu subtitle. |
| `requires` | Data | | Rule expression; action gate. |
| `visible_if` | Data | | Visibility expression. |
| `enabled_if` | Data | | Enabling expression. |
| `show_disabled` | Check | `0` | With `1`, a false `enabled_if` paints it disabled. |
| `confirm` | Check | `0` | Asks for confirmation before running. |
| `confirm_message` | Small Text | | Dialog text; empty uses the Desk's default message. |
| `params` | Table `Widget Param` | | Argument schema the user fills in. |
| `success_message` | Data | `label` | Result message if the method does not return one. |
| `refresh` | Select | `Auto` | `Auto`, `Document`, `List` or `None`. |
| `result_view` | Select | `Toast` | `Toast`, `Dialog` or `None`. |
| `row_action` | Check | `0` | Also offers the action on each list row. |
| `hidden` | Check | `0` | Statically hides the action. |
| `app` | Data | | Owning app; empty means an operator row. |
| `managed` | Check | `0` | Set by `actions/` on apply and reconciled. |

`document_type` is **not** required at DocType level: the `actions/` validator
enforces "required unless `Global`". The order is `group` (empty first), ascending
`order` and `label`. To declare them from an app, see
[Actions](/apps/acciones/).

### Context, target and placement

`context` decides the surface: `Document` (form), `Collection` (list bar),
`Document + Collection` (both) or `Global` (outside any DocType). `target` is what
receives the action; if you do not set it, it is derived to `Document`,
`Selection` or `None`, and `Query` works on the active filter instead of the
checked rows. In `Document + Collection` the stored `target` does not command: the
form delivers the document and the collection delivers the selection or the
filter. `placement` chooses `Menu`, `Toolbar`, `Primary` or `Button`, but
**`Button` is only drawn by a form field**. `row_action` adds the action to each
row's menu (`Document` only); the table is virtualized, so it must be cheap.

### Parameters

`params` reuses the `Widget Param` child table: the same schema serves a widget and
an action, and `parenttype` separates them. A row declares `param_name`, `label`,
`value_type` (`string`, `number`, `bool`, `doctype` or `json`), `default`,
`options` (JSON array for a `Select`), `required`, `description`, `group`,
`placeholder`, `depends_on`, `read_only` and `hidden`. The Desk asks for them
before running and the server validates `args`: `required` unless `depends_on`
hides it, membership in `options`, number or boolean parsing and rejection of
undeclared keys.

### Rules and authority {#reglas-y-autoridad}

`requires`, `visible_if` and `enabled_if` share the `depends_on` grammar
([metadata rules](/referencia/reglas/)), with their own facts: `roles` and
`custom_permissions` (comma-separated text, with `.includes(...)`), `can_read`,
`can_write`, `can_create`, `can_delete`, `can_submit`, `can_cancel`, `can_amend`,
`is_new`, `is_dirty`, `selection_count`, `page` (`form`, `list` or `global`),
`user` and the document fields by name or `doc.<field>`.

```text
doc.status == 'active' && can_write
doc.roles.includes('System Manager')
```

`requires` is a gate (`403`); `visible_if` hides and `enabled_if` disables (`409`).
The Desk **fails open** when painting and the server **fails closed**. `requires`
does not replace document permissions: the engine keeps authorizing every read and
write. `show_disabled` decides whether a false `enabled_if` hides it (`0`, the
default) or paints it disabled (`1`).

### Confirmation, result and refresh

`confirm` opens a dialog before running and `confirm_message` is its text.
`success_message` is announced if the method does not return a message; empty uses
`label`. `result_view` chooses `Toast` (default), `Dialog` for a structured `data`
or `None`. `refresh` decides what the Desk reloads; the response repeats it in
lowercase (`auto`, `document`, `list`, `none`).

### A `Button` points to an action

A `Button` field does not run a method: its `options` is the **name of a
`DocType Action` row** with `placement = Button`. The server resolves the row and
applies the same rules, parameters and confirmation. There is no path that accepts
a bare method: it is the same boundary that prevents the client from choosing the
method.

```text
campo:  { "fieldtype": "Button", "options": "cerrar-tarea" }
acción: { "name": "cerrar-tarea", "placement": "Button", … }
```

### Global actions

A global action declares `context = Global`, leaves `document_type` empty and uses
`target = None`. It is published in `GET /api/actions` and runs on
`POST /api/action/global/{action}`; it does not appear in a form or a row. It is
the slot for an installation-wide operation and is controlled with `requires`.

## Execution {#ejecución}

| Route | What it does |
|---|---|
| `POST /api/action/{doctype}/{action}` | Document or collection action. |
| `POST /api/action/global/{action}` | Global action. |
| `GET /api/doctype/actions/{doctype}` | Actions declared for a DocType. |
| `GET /api/actions` | Global actions; requires a session. |

The client **never** sends the method name: it sends the row name and the server
resolves it. The `context` field uses the capitalized spelling (`Document`); the
request uses `document`, `collection` or `global` in lowercase.

```json
{ "context": "document", "name": "ALERTA-0001",
  "args": { "nota": "Revisada" }, "expected_version": 3 }
```

A collection sends `selection` (names) or `filters`, depending on its `target`; a
global one only sends `args`.

```json
{ "context": "collection", "selection": ["A", "B"],
  "filters": [{ "field": "estado", "operator": "=", "value": "activo" }],
  "args": {} }
```

`expected_version` is optional: it is compared with the version of the loaded
document and a mismatch is `409`. The response is a stable envelope:

```json
{ "ok": true, "message": "Alerta reconocida", "refresh": "document",
  "redirect": null, "data": {}, "close": true }
```

`redirect` navigates before refreshing and `close` closes the dialog even if there
is `data`. A method that returns an object with `ok` keeps the envelope; any other
value is wrapped as `{ "ok": true, "data": <value> }`, and an `ok: false` becomes
`409` with the same body.

The server resolves the row and checks that `document_type` and `context` match; on
a document it reads with `Read` (`403`/`404`); on a collection it requires a
non-empty `selection` for `Selection` and limits it to **500** names, or uses
`filters` for `Query` and the method paginates; it evaluates `requires` (`403`),
then `visible_if`/`enabled_if` (`409`); validates `args`; dispatches the
`Server Action` through the method registry and normalizes the result. `Route` and
`Widget` are client-side: the endpoint responds `400`, a route navigates and a
widget opens `/plugins/<app>/widget/<widget>`; there is no server execution of
those types.

## `DocType Link`

A row declares a relationship for the **Connections** panel. It is read from
`tabDocTypeLink` and published in `DynMeta.links`:

| Field | Use |
|---|---|
| `link_doctype` | DocType on the other side. |
| `link_fieldname` | Field of **this** DocType that points to the current document. |
| `table_fieldname` | Child table that contains the field, when the link is not in the parent. |
| `group` | Grouping in the panel. |
| `hidden` | Declared but not offered. |

`GET /api/doctype/connections/{doctype}/{name}` returns
`{ "connections": [ { link_doctype, link_fieldname, group, count, documents } ] }`.
An external link is a list filtered by `link_fieldname`; an internal one
(`table_fieldname`) paginates the linked DocType with a hard cap of **100** rows
and scans in Rust. `hidden` or incomplete links and empty groups are omitted. If an
internal connection needs more than 100 rows, model the data as a real `Link` in
the parent.

## `Permission Type`

It declares a right of its own (`approve`, `verify`, …) in `tabPermissionType` and
publishes it in `DynMeta.custom_permissions`; the assignment to roles lives in
`Custom DocPerm.custom_permissions`. See
[Permissions](/conceptos/permisos/#permission-type-y-custom_permissions).

## The metadata payload

`GET /api/doctype/meta/{doctype}` comes from `effective_dyn_meta`, the same
function for the REST handler and the Desk:

```text
registro → CustomizationStore::apply → Custom DocPerm → DynMeta::from_serde_meta
         → + actions + links + custom_permissions
```

The three sets are **optional**: a database without those DocTypes returns empty
lists, not an error; a corrupt row does fail.

## Customize Form

The surface is `/api/customization/{doctype}`: `GET` reads, `POST …/fields` and
`DELETE …/fields/{fieldname}` manage custom fields, `POST …/properties` and
`DELETE …/properties/{property}` manage property setters, and `POST …/export`
writes `<world>/customizations/<doctype>.json` for `ferris migrate`. The detail is
in [Metadata](/api/metadatos/#personalización).

A custom field is only applied if the DocType does not already have that
`fieldname`; it does not overwrite a compiled field. A property setter overwrites
**one** property (or one of the DocType with `fieldname = None`); `insert_after`
also moves a compiled field and `__first__` puts it first. A property that `apply`
does not know is stored but has no effect: check the name in
[fields and fieldtypes](/conceptos/campos-y-fieldtypes/).

## Scripts

`Client Script` (browser JavaScript) is loaded by
`GET /api/scripts/client/{doctype}` as a blob module with `import()`, never with
`eval`; `Server Script` (Rhai) runs in the `DocType Event` hooks or is published at
`/api/method/script.<script_name>`. The limits are in
[lifecycle](/conceptos/controladores/#server-script-los-mismos-hooks-declarados-como-dato)
and in [scripts](/guias/scripts/); for a button, use `DocType Action`.
