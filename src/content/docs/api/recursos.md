---
title: Resources
description: Document CRUD, filtered lists and pagination, neighbors, lifecycle and Singles.
---

The document engine is exposed generically per DocType: the same route
serves `Task`, `User` or any DocType an app declares. There is no
route per table.

```text
GET/POST       /api/resource/{doctype}
POST           /api/resource/{doctype}/list
GET/PUT/DELETE /api/resource/{doctype}/{name}
PATCH          /api/resource/{doctype}/{name}
GET            /api/resource/{doctype}/{name}/neighbors
POST           …/{name}/submit | /cancel | /amend | /rename
GET/PUT        /api/single/{doctype}
```

The write examples assume you have already extracted the CSRF token:

```bash
CSRF=$(awk 'tolower($1)=="x-csrf-token:"{print $2}' headers.txt | tr -d '\r')
```

## Create

```bash
curl -s -b cookies.txt -X POST http://localhost:8000/api/resource/Task \
  -H 'Content-Type: application/json' -H "X-CSRF-Token: $CSRF" \
  -d '{"subject":"Revisar el README","status":"Open"}'
```

It responds `201` with the document, including `name`, `owner`, `creation`,
`modified` and `docstatus`. With a naming series do not send `name`; with
`naming_type = prompt` it is mandatory.

## Read one

```bash
curl -s -b cookies.txt http://localhost:8000/api/resource/Task/TASK.00001
```

Nonexistent is `404`; without read permission, `403` (it is not masked as
`404`, just like Frappe).

## Update and delete

```bash
curl -s -b cookies.txt -X PUT http://localhost:8000/api/resource/Task/TASK.00001 \
  -H 'Content-Type: application/json' -H "X-CSRF-Token: $CSRF" \
  -d '{"status":"Done"}'

curl -s -o /dev/null -w '%{http_code}\n' -b cookies.txt -X DELETE \
  http://localhost:8000/api/resource/Task/TASK.00001 -H "X-CSRF-Token: $CSRF"
```

`PUT` responds `200` with the document; `DELETE`, `204`. A submitted document
(`docstatus = 1`) is neither edited nor deleted: it responds `400` (`bad_request`) with the
engine's real message, `` `x` cannot be changed on a submitted document
(allow_on_submit = false) `` when editing or `Submitted Record cannot be deleted. You
must Cancel it first.` when deleting. A cancelled one is fully locked. To
change it, `cancel` and `amend`; there is no lifecycle `409`.

### `PATCH`: partial write (`db_set`)

`PATCH /api/resource/{doctype}/{name}` is the REST equivalent of `doc.db_set`:
it changes **only** the fields sent and leaves the rest of the document intact. It goes
through the same engine as `PUT` (validation, field permissions, hooks and `OnChange`),
so it is not an escape hatch.

```bash
curl -s -b cookies.txt -X PATCH http://localhost:8000/api/resource/Task/TASK.00001 \
  -H 'Content-Type: application/json' -H "X-CSRF-Token: $CSRF" \
  -d '{"status":"Done"}'
```

`name`, `owner` and `docstatus` **cannot** be changed this way: they have their
own operation (`rename`, creation with an owner, `submit`/`cancel`). Sending them
responds `400` even if the value matches the stored one, because a `PATCH` is a
field patch, not a read-modify-write cycle. `PUT` keeps its
merge semantics and tolerates repeating the whole document.

### `run_doc_method`: a method on the document

`POST /api/method/run_doc_method` is the equivalent of `doc.run_method`: it loads the
document with the caller's permissions and runs a registered method on it.

```json
{
  "doctype": "Task",
  "name": "TASK.00001",
  "method": "recalculate",
  "args": { "force": true }
}
```

The document is read first with `DocStore::get`, so a nonexistent document
is `404` and one without `Read` is `403` **before** running anything. `method` is
resolved first as `{doctype}.{method}` (for example `Task.recalculate`) and, if
it does not exist, as the exact name (`files.list`). The method receives
`{ "doc", "doctype", "name", "args" }` in `params`. An unknown method is
`404`; there is no Python controller, only entries in the method registry.

## List

### `GET /api/resource/{doctype}` (simple query)

The query form accepts these parameters (simple equality); the `POST` form is the
one the Desk uses.

| Parameter | Type | Effect |
|---|---|---|
| `filters` | map | Equality per field, encoded in the query; for real filters use `POST …/list` |
| `fields` | list | Field projection |
| `limit` | integer | Page size; 20 by default, clamped to `1..=1000` |
| `offset` | integer | Offset |
| `order_by` | text | Field and optional direction: `modified desc` |
| `order` | `asc`/`desc` | Direction when `order_by` does not bring one |
| `search` | text | Case-insensitive substring over the text values |

```bash
curl -s -b cookies.txt \
  'http://localhost:8000/api/resource/Task?limit=10&order_by=due_date%20asc'
```

`order_by` accepts any field of the document. The aliases `created_at` and
`updated_at` are translated to `creation` and `modified`; a value with no column is sorted
in Rust.

### `POST /api/resource/{doctype}/list` (Desk list)

It is the route the interface uses and the only one with structural filters and
`only_liked`.

```bash
curl -s -b cookies.txt -X POST \
  http://localhost:8000/api/resource/Task/list \
  -H 'Content-Type: application/json' -H "X-CSRF-Token: $CSRF" \
  -d '{"limit_start":0,"limit_page_length":20,
       "filters":"[[\"status\",\"equals\",\"Open\",false]]",
       "order_by":"modified desc","search":"readme"}'
```

| Field | Type | Notes |
|---|---|---|
| `limit_start` | integer | Offset; values outside `u32` saturate |
| `limit_page_length` | integer | **20** by default, clamped to `1..=1000` |
| `filters` | JSON **string** | Rows `[field, op, value, or?]` |
| `order_by` | text | Same as on the GET route |
| `search` | text | Substring search |
| `fields` | list | Projection; absent = the DocType's default fields |
| `only_liked` | boolean | Only documents the caller has liked |

`filters` is a string containing JSON, not a nested array: the engine parses it
with `parse_list_filters`. The operators are `like`, `equals`, `in`, `gt`, `gte`,
`lt` and `lte`; an unknown one falls back to `equals`. The fourth element, `or: true`,
**opens a new OR group**: within a group the rows are combined with AND and the
groups with OR. An `or` on the first row has no group to close and is ignored.

```json
[["status","equals","Open",false],["subject","like","readme",true]]
```

:::note[`filter_ops` is not an HTTP parameter]
`filter_ops` is the internal type of already parsed filters. In the API only
`filters` (string) or the GET equality object exist; sending it does nothing.
:::

### Pagination

Both routes return the same envelope:

```json
{ "data": [], "total": 137, "limit": 20, "offset": 0, "page": 1, "page_size": 20 }
```

`page` is 1-based (`offset / limit + 1`). `total` counts the documents **that the
caller can read**: the list applies `Permission::Read` and discards rows, so
it does not reveal records belonging to others.

## Neighbors

```bash
curl -s -b cookies.txt http://localhost:8000/api/resource/Task/TASK.00002/neighbors
```

```json
{ "prev": "TASK.00001", "next": "TASK.00003" }
```

The ends omit their key in order to disable the button instead of offering a
broken link. They are resolved by `name` and go through the same filter as the list.

## Lifecycle

```bash
# Submit (Draft -> Submitted)
curl -s -b cookies.txt -X POST \
  http://localhost:8000/api/resource/Task/TASK.00001/submit \
  -H "X-CSRF-Token: $CSRF"

# Cancel (Submitted -> Cancelled)
curl -s -b cookies.txt -X POST \
  http://localhost:8000/api/resource/Task/TASK.00001/cancel \
  -H "X-CSRF-Token: $CSRF"

# Amend (creates a copy in Draft, docstatus 0)
curl -s -b cookies.txt -X POST \
  http://localhost:8000/api/resource/Task/TASK.00001/amend \
  -H "X-CSRF-Token: $CSRF"

# Rename the primary key
curl -s -b cookies.txt -X POST \
  http://localhost:8000/api/resource/Task/TASK.00001/rename \
  -H 'Content-Type: application/json' -H "X-CSRF-Token: $CSRF" \
  -d '{"new_name":"TASK.00042"}'
```

`submit`/`cancel` require the DocType to be `is_submittable`; on one
that is not, the transition fails. `rename` requires `allow_rename` in the
metadata (`RenameNotAllowed`), and `new_name` travels in the body: if missing, an
empty string is used and name validation rejects it.

## Singles

An `is_single` DocType has a single document, named like the DocType.

```bash
curl -s -b cookies.txt http://localhost:8000/api/single/System%20Settings

curl -s -b cookies.txt -X PUT http://localhost:8000/api/single/System%20Settings \
  -H 'Content-Type: application/json' -H "X-CSRF-Token: $CSRF" \
  -d '{"language":"es"}'
```

`POST /api/resource/{single}` and `DELETE /api/resource/{single}/{name}` respond
`405`: there is no second document to create nor one to delete. Always use
`/api/single/…`.

## Common errors on this surface

Nonexistent DocType or document → `404`. Without `read`/`write` → `403`. Invalid
name or malformed body → `400`. Already exists on create → `409`. A submitted
or cancelled document that is edited/deleted → `400` (engine message), not
`409`. A malformed `filters` is **not** an error: rows that do not parse are
discarded, so the result is broader, not empty.

## Bulk data permissions

The data routes do not settle for `read`/`write`:

| Route | Permission it requires |
|---|---|
| `GET /api/data/export/{doctype}` | `Export` on the DocType (in addition to being able to read the rows) |
| `POST /api/data/import/{doctype}` | `Import` on the DocType |
| `POST /api/data/bulk-update/{doctype}` | `Import` on the DocType; each document write still requires `Write` |
| `POST /api/data/bulk-delete/{doctype}` | `Delete` on each document |
| `POST /api/email/send` | `Email` on the reference document, or `System Manager` without a reference |

**Both** are required: the DocType's `allow_import`/`allow_export` (the
affordance the Desk paints too) and the role permission. A role with `read`
but `export = false`, or a DocType with `allow_export = false`, receives `403` when
exporting.
