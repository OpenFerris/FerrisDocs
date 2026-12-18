---
title: Metadata and doctypes
description: Endpoints that describe the schema, the permissions, the customization and the Desk presentation configuration.
---

The Desk asks the server for DocTypes: these routes are the contract between the
metadata and the interface, and they serve an external app just as well.

## `GET /api/doctype/meta/{doctype}`

Returns the **effective** metadata: the compiled declaration, with
customizations (`Custom Field`, `Property Setter`) and `Custom DocPerm`
applied.

```bash
curl -s -b cookies.txt http://localhost:8000/api/doctype/meta/Task | jq
```

An unknown DocType is `404`, never `200 null`.

Payload shape (`DynMeta`):

| Field | Type | What for |
|---|---|---|
| `name` | string | DocType name |
| `module` | string | Desk section it belongs to |
| `title_field`, `search_fields`, `date_field` | string / string[] / string? | Title, link picker fields and calendar date |
| `naming_series` | string | Declared series (`TASK-.#####`) |
| `naming_type` | string? | `series`, `naming_series`, `uuid`, `auto_increment`, `field`, `prompt`, `expression`, `expression_old_style`, `random` or `script` |
| `naming_field` | string? | Field the name is read from |
| `fields` | object[] | Fields: `fieldname`, `label`, `fieldtype`, `options`, `reqd`, `permlevel`, … |
| `is_submittable` | bool | Accepts `submit`/`cancel` |
| `is_single` | bool | Has a single document |
| `is_child_table` | bool | Is a child table of another DocType |
| `is_virtual` | bool | Served by a data provider |
| `hidden` | bool | Does not appear as a workspace link |
| `read_only` | bool | Is not edited |
| `allow_submit` / `allow_cancel` / `allow_amend` | bool | Form affordances |
| `allow_delete` / `allow_copy` / `allow_print` | bool | Same |
| `allow_rename` | bool | Enables `POST …/rename` |
| `in_list_view` / `in_calendar` / `in_kanban` / `in_gantt` / `in_tree_view` / `in_report_view` | bool | Views the top bar offers |
| `default_view` | string? | Collection view that opens `/desk/{module}/{doctype}` (`list`, `kanban`, `calendar`, `tree`, `gantt`, `report`; default `list`) unless the account already has a remembered last view |
| `kanban_group_field` | string? | Board grouping field: `Select` with several options or `Link` |
| `kanban_card_fields` | string[] | Fields visible on each card |
| `calendar_end_field` / `calendar_title_field` | string? | Event end and calendar card title (`date_field` is the start) |
| `tree_parent_field` / `tree_label_field` | string? | `Link` to the same DocType that nests the tree, and label field |
| `tree_expanded_levels` | number? | Levels open the first time (0–10) |
| `gantt_start_field` / `gantt_end_field` | string? | Dates that draw the bar |
| `gantt_dependency_field` / `gantt_progress_field` | string? | Predecessor (`Link` to the same DocType) and progress 0–100 |
| `view` / `dashboard` | object | Default view and associated dashboard |
| `indexes` | object[] | Indexes; the Desk uses their fields as columns |
| `permissions` | object[] | Rules per role (`role`, `permlevel`, `if_owner`, …) |
| `actions` | `DynDocAction[]` | `DocType Action` rows, with `params`, rules and presentation |
| `links` | object[] | `DocType Link` rows (Connections panel) |
| `custom_permissions` | object[] | Permission types declared in `Permission Type` |

:::tip[`permissions` is a hint, not the authorization]
The payload lets the Desk decide which buttons to **offer**; the real decision is
made by the engine on every read/write. Hiding a button grants nothing.
:::

## Actions, connections and permission types {#acciones-conexiones-y-tipos-de-permiso}

```bash
# Actions declared for a DocType
curl -s -b cookies.txt http://localhost:8000/api/doctype/actions/Task

# Global actions (context = Global)
curl -s -b cookies.txt http://localhost:8000/api/actions

# Connections panel of a specific document
curl -s -b cookies.txt \
  http://localhost:8000/api/doctype/connections/Project/PROJ-0001
```

`GET /api/doctype/actions/{doctype}` returns `{ "actions": [...] }` and
`GET /api/actions` does the same with the global ones; each entry is a
`DynDocAction`, ordered by `group`, `order` and `label`:

| Field | Content |
|---|---|
| `name`, `label`, `description` | Row identity and text |
| `document_type`, `context`, `target` | Destination: `Document`, `Collection`, `Document + Collection` or `Global`; `Document`, `Selection`, `Query` or `None` |
| `action_type`, `action` | `Server Action`, `Route` or `Widget` and the method, the route or `app/widget` |
| `placement`, `group`, `order`, `icon`, `variant` | Presentation: `Menu`, `Toolbar`, `Primary` or `Button` |
| `requires`, `visible_if`, `enabled_if`, `show_disabled` | Rules and their policy |
| `confirm`, `confirm_message`, `success_message`, `refresh`, `result_view`, `row_action`, `hidden` | Confirmation, result and reload |
| `params` | `WidgetParam[]`: `name`, `label`, `value-type`, `default`, `options`, `required`, `description`, `group`, `placeholder`, `depends_on`, `read_only`, `hidden` |
| `app`, `managed` | Owning app and row reconciled by `actions/` |

Execution does not accept a method name from the client: the row name is sent
to `POST /api/action/{doctype}/{action}` (document or collection) or to
`POST /api/action/global/{action}`. The request, the response envelope and the order
of checks are in
[Actions, Links and Customize](/conceptos/actions-links-customize/#ejecución).

`connections` returns groups per `DocType Link`:

```json
{
  "connections": [
    {
      "link_doctype": "Task",
      "link_fieldname": "project",
      "group": null,
      "count": 3,
      "documents": [{ "name": "TASK.00001", "title": "Revisar el README" }]
    }
  ]
}
```

External links are resolved with a `WHERE` over `link_fieldname`; the ones that
live inside a child table (`table_fieldname`) are scanned as JSON with a
hard cap of **100 documents**, because the column is not indexable. Empty
groups are omitted.

Permission types are read separately:

```bash
curl -s -b cookies.txt http://localhost:8000/api/doctype/permissions/Task
# {"custom":[{"perm_type":"approve","granted":true}]}
```

`granted` is resolved for **your** user, not for the role.

## Permission matrix

```bash
# View the role × type matrix
curl -s -b cookies.txt \
  http://localhost:8000/api/doctype/permissions/Task/manage

# Grant or revoke a type
curl -s -b cookies.txt -X PUT \
  http://localhost:8000/api/doctype/permissions/Task/manage \
  -H 'Content-Type: application/json' -H "X-CSRF-Token: $CSRF" \
  -d '{"role":"Projects User","perm_type":"approve","granted":true}'
# {"ok":true}
```

The `PUT` writes the row and rebuilds the policy through the same path as a
boot: the change is effective without a restart and cannot contradict the engine.

For full document permissions there is the role builder:

```text
GET    /api/authz/role-permissions?doctype=Task
POST   /api/authz/role-permissions
DELETE /api/authz/role-permissions/{doctype}/{role}
```

They only answer `System Manager` or `Administrator`; everyone else receives `403`.

## Desk presentation

| Route | Returns |
|---|---|
| `GET /api/modules` | `DeskLayout`: grid icons and workspaces (`icons`, `workspaces`) |
| `GET /api/site-settings` | `title_prefix`, `home_page`, `announcement`, `help_link`, `logo`, `language` |
| `GET /api/themes` | List of `ThemeSpec` (`id`, `label`, `dark`, `vars`) |
| `GET /api/ui-extensions` | `UiFeed`: `revision` and `apps[]` with widgets, dashboards and extensions |
| `GET /api/search?q=…` | Global results; empty if there is no `q` |

`/api/site-settings` reads three Singles (`Website Settings`, `Navbar Settings`,
`System Settings`) **without** the read check, because they are public site
values; every missing field is projected as an empty string. `/api/search` respects
`Global Search Settings` (`enabled`, `max_results`) and only walks DocTypes that are not
hidden, not virtual, not child and not single.

`/api/themes` returns the built-in `light` and `dark` themes first, then the
ones an app registered; a registered theme with the same `id` replaces the
built-in one.

## Desired state

Durable per-entity state for agents that *pull*:

```bash
# List, conditional pull, publish and clean up
curl -s -b cookies.txt http://localhost:8000/api/desired-state
curl -s -b cookies.txt -H 'If-None-Match: "7"' \
  http://localhost:8000/api/desired-state/edge-01
curl -s -b cookies.txt -X PUT \
  http://localhost:8000/api/desired-state/edge-01 \
  -H 'Content-Type: application/json' -H "X-CSRF-Token: $CSRF" \
  -d '{"payload":{"sampling":30},"expected_version":7}'
curl -s -o /dev/null -w '%{http_code}\n' -b cookies.txt -X DELETE \
  http://localhost:8000/api/desired-state/edge-01 -H "X-CSRF-Token: $CSRF"
```

The pull returns `{"entity","version","payload","updated_at"}`; if the
`If-None-Match` matches, `304` with no body. Publishing responds `201` if the entity
is new and `200` if it already existed; a stale `expected_version` is `409` with
`current_version`. `GET` without an entity returns the array, most recent first.
Any authenticated user can read; writing belongs to `System Manager`.

:::caution[The compare-and-set is not atomic]
Reading the version and writing are two steps: two concurrent publishers with the
same expected version can both pass. With a single writer that is enough; with
several, serialize in the control plane.
:::

## Customization {#personalización}

```text
GET    /api/customization/{doctype}
POST   /api/customization/{doctype}/fields
DELETE /api/customization/{doctype}/fields/{fieldname}
POST   /api/customization/{doctype}/properties
DELETE /api/customization/{doctype}/properties/{property}
POST   /api/customization/{doctype}/export
```

`GET` returns the effective custom fields and property setters. `POST …/fields`
responds `201` with the saved field; deleting responds `204`. `export` writes
`<world>/customizations/<doctype>.json` (in a bench,
`apps/<app>/customizations/…`) so that `ferris migrate` reapplies it in another
database. It requires customization permission on the DocType.

## Widgets

```text
GET /api/widgets/{app}/{name}/script.js
GET /api/widgets/{app}/{name}/style.css
```

They serve the code stored in the `Widget` row when it does not declare `code_path`, with
`Cache-Control: no-store` (the row is editable). If the widget does not exist, is
disabled or has no script, they respond `404` in plain text.
