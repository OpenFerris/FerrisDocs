---
title: Documents
description: Read, write, list, count and aggregate documents from an app or over HTTP, with referenced batches, optimistic concurrency, idempotency, exact decimals and typed errors.
---

There are two paths to the same document store: the `data` WIT interface from the
app, and `/api/resource/<doctype>` over HTTP. Both authorise **as the acting
user**: the app's capability decides whether it can call, and the host then
decides which rows that user sees. The two checks are independent.

The examples show the WIT name and the arguments of each call. In the `0.5.0`
contract every imported function is `async func`: in a guest they are awaited
(`.await` in Rust).

:::note[An app is not an administrator]
Having `docstore-write` does not bypass permissions. A read the user cannot
perform returns `permission-denied` even if the app has the capability. If the
request carries no session, the app acts as an anonymous guest.
:::

## The document at the boundary

```wit
record document {
    name: string,
    doctype: string,
    owner: string,
    docstatus: string,   // "draft" | "submitted" | "cancelled"
    data: string,        // the body as JSON
}
```

`data` is JSON, not a type generated per DocType: the boundary is stable even if
the DocType adds fields. `Currency`/`Percent` keep their canonical form as a
string (see [exact decimals](#decimales-exactos)).

## Read: list and filter

A `query` carries `filters`, `or-groups`, `search`, `order-by`, `limit`, `offset`
and `fields`; a `filter` is a `field`, an `op` and a `value`.

Operators: `eq`, `ne`, `like` (substring, case-insensitive), `in` (`"a,b,c"`),
`gt`, `gte`, `lt`, `lte`, `between` (`"low,high"`). The filters in `filters` are
combined with **AND**.

`or-groups` adds the advanced query: each inner list is a conjunction (its filters
are combined with AND), the groups are combined with each other with OR and the
result is combined with AND with `filters`. That is,
`filters AND (g1 OR g2 OR …)`. `search` is the Desk's search term: a
case-insensitive substring over the document; empty does not filter.

```text
filas = data::list("Nota", {
    filters: [{ field: "estado", op: eq, value: "abierta" }],
    or-groups: [
        [{ field: "region", op: eq, value: "oeste" }],
        [{ field: "prioridad", op: eq, value: "alta" }],
    ],
    search: "informe",
    order-by: [{ field: "titulo", desc: false }],
    limit: 20,
    offset: 0,
    fields: ["name", "titulo"],
})
```

`eq` is resolved with the host index; the rest is applied in the query, so
pagination stays honest. `fields` projects the JSON; the system fields (`name`,
`owner`, `docstatus`) always come along. Exceeding the host's scan cap is
`validation-failed`, never a truncated total.

`ne` and `between` are resolved in Rust and cannot be combined with
`or-groups`/`search` in the typed call: for that combination, or for the Desk's
full filter grammar, use `list-json`.

### Advanced query: OR, search and the Desk envelope

`data::list-json(doctype, request)` receives the **same JSON** as
`POST /api/resource/<doctype>/list` (`ListRequest`) and returns that route's
response as is, without re-serialising each row:

```text
json = data::list-json("Nota", `{
  "limit_start": 0,
  "limit_page_length": 20,
  "filters": "[[\"titulo\",\"like\",\"informe\",false],[\"estado\",\"equals\",\"urgente\",true]]",
  "order_by": "modificacion desc",
  "search": "cliente",
  "fields": ["name", "titulo", "estado"]
}`)
```

```json
{
  "data": [ { "name": "N-1", "titulo": "Informe urgente", "estado": "urgente" } ],
  "total": 1,
  "page": 1,
  "page_size": 20,
  "limit": 20,
  "offset": 0,
  "next_cursor": null
}
```

`filters` is the **string** with the `[field, operator, value, or?]` array that
the Desk uses: a row with `or: true` starts a new group, and the groups are
combined with OR. `search` is the case-insensitive substring; `order_by`,
`fields`, `limit_start`, `limit_page_length` and `only_liked` work as in HTTP.

It is not a second engine: the call goes through `DocStore::list_requested`, the
same runner and the same permission policy as the REST route. `total` counts what
the user can read (not the page) and a row they cannot read does not appear. A
`request` that is not `ListRequest` JSON is `validation-failed`.

### Cursor pagination

`ListRequest.cursor` accepts the opaque `next_cursor` returned by the previous
page. The engine translates it into a keyset predicate `(key, name) > (?, ?)`, so
a table that changes while it is being walked neither skips nor repeats rows. It
is the path of `list-json`, of export and of data jobs; the typed `query` still
uses `limit`/`offset`. A cursor from another DocType, field or direction is
`validation-failed`: the engine identifies it before paginating.

### By name, in a batch

```text
docs = data::get("Nota", ["N-1", "N-2"])
```

The result is **positional**: entry *i* is the document `names[i]`, or `none` if
that row does not exist. A missing row **is not an error**; if you need strictness,
turn the `none` into `not-found` yourself. There is no individual `get`: this is
both.

## Count and aggregate without fetching rows

```text
total = data::count("Nota", { filters: [...] })
```

`count` pushes predicates down and counts in the database when the fields are
indexed; `limit`, `offset` and `fields` are ignored.

An `aggregate-spec` is `fn` (`count`, `sum`, `avg`, `min`, `max`), `field` and an
optional `alias`.

```text
filas = data::aggregate("Nota", query, ["estado"], [
    { fn: count, field: "", alias: "total" },
])
```

An empty `group-by` returns **one** grand-total row. Numbers arrive in canonical
decimal form and each value is named with `alias` or with `"<fn>_<field>"`
(`count` if there is no field).

## Write

```wit
record write-op {
    kind: op-kind,
    doctype: string,
    name: option<string>,
    ref: option<string>,
    data: option<string>,
    expected-version: option<string>,
    disposition: write-disposition,
}
```

| `kind` | Behaviour |
|---|---|
| `create` | inserts; an existing name is `conflict` |
| `update` | updates; a missing name is `not-found` |
| `upsert` | creates or updates by the body's `name`, idempotent |
| `delete` | deletes and returns `none` |
| `submit` | draft → submitted, in the same transaction; already submitted is `conflict` |
| `cancel` | submitted → cancelled, in the same transaction; a draft cannot be cancelled |

`create` and `upsert` take the name from the body. Operations on an existing row
(`update`, `delete`, `submit`, `cancel`) carry **exactly one** of `name` and
`ref`. `data` is ignored in `delete`, and `submit`/`cancel` require it to be
absent.

### Optimistic concurrency {#concurrencia-optimista}

`expected-version` is the `modified` you read before writing. `update`, `submit`,
`cancel` and `delete` compare it with the stored value **before** touching the
row; if it does not match, the write is `conflict` and the message names the
current `modified` so you reload instead of overwriting a newer edit.

- `create` ignores it; `upsert` checks it only when it updates an existing row.
- `none` disables the check and keeps the last-write-wins behaviour.
- The Desk form sends the loaded document's `modified` on every save, submit,
  cancel and delete; on a `409` it reloads the form before retrying.
- Over HTTP it travels as the query `?expected_version=<modified>`,
  percent-encoded, in `PUT`/`DELETE /api/resource/<doctype>/<name>`, in
  `POST …/<name>/submit` and `…/cancel`, and in `PUT /api/single/<doctype>`.
  `POST` (create) and `PATCH` (partial) do not accept it.

```text
actualizado = data::write({
    kind: update,
    doctype: "Nota",
    name: "N-1",
    ref: none,
    data: "{\"titulo\":\"Editada\"}",
    expected-version: "2026-12-03T10:15:42+00:00",
    disposition: emit-events,
})
```

```text
creado = data::write({
    kind: create,
    doctype: "Nota",
    name: none,
    ref: none,
    data: "{\"titulo\":\"Primera\"}",
    expected-version: none,
    disposition: emit-events,
})
```

The write validates the document's **Links** before saving: a `Link`,
`Dynamic Link` or `Table MultiSelect` that names a nonexistent row is
`validation-failed` (HTTP 422) with the source DocType, the field, the target
DocType and the value. A virtual target is skipped because only its provider can
decide whether it exists; an empty value is not a reference. The same validation
runs inside a batch and sees the rows created earlier in the same transaction.

### Batches as one transaction

```text
resultados = data::apply([create, update, submit], none)
```

It applies the batch as **one transaction**: if one operation fails (validation,
authorisation, conflict, missing row, invalid `$ref`), the whole batch rolls back.
The result is positional and `none` for a `delete`. It is the only batch
primitive: a bulk insert is a batch of `create`.

A batch can mix DocTypes and dispositions, and can create a document and submit
or cancel it in the same call. The `after-*` events of all operations are
delivered **once, after the commit**: a reverted batch does not emit events for
rows that do not exist.

### Batch idempotency {#idempotencia-del-lote}

`apply`'s second argument is an optional **idempotency key**, `option<string>`;
`none` keeps the normal behaviour, without deduplication. With a key, the host
records `(app, key)`, a hash of the whole batch and its result in the
`app_command` table, inside the **same transaction** as the writes.

- A retry with the same key and the same batch returns the stored result without
  writing again or re-running hooks.
- Reusing the key with a different batch is `conflict` (409), never a silent
  replay of the wrong documents. The hash also covers each `expected-version`.
- The key is unique **per app**: two apps can use the same one without clashing.
  It cannot be empty or exceed 255 bytes.
- The record keeps a seven-day expiry, configurable with
  `FERRIS_APP_COMMAND_TTL_SECS`; purging expired rows is explicit
  (`purge_expired_app_commands`), not an automatic engine job.

```text
resultados = data::apply(ops, "factura-2026-0001")
```

It is the way to make a network retry or a job that can be delivered twice safe.
It does not replace `upsert` or a natural key: it deduplicates **the batch**, not
each write separately.

### Batch references

`ref` is a **local handle of the batch**. A `create`/`upsert` that declares it
records the name it actually wrote, including the one minted by a naming series;
a later operation of the same `apply` can pass that handle instead of `name`.
Handles are unique per batch and only resolve to earlier operations.

In the JSON body, any value can be `{"$ref": "<handle>"}`; the engine replaces it
with the resolved name before validating and writing, recursively through objects
and arrays (child table rows included). Only that exact object as a member is a
reference: a loose string is never interpreted as one. An unknown handle, a
forward reference, a duplicate handle or a `$ref` with extra or non-string members
is `validation-failed`.

```text
data::apply([
    { kind: create, doctype: "Factura", ref: "factura",
      data: "{\"cliente\":\"ACME\"}", expected-version: none,
      disposition: emit-events, name: none },
    { kind: create, doctype: "Linea Factura", name: none, ref: none,
      data: "{\"factura\":{\"$ref\":\"factura\"},\"importe\":\"10.00\"}",
      expected-version: none, disposition: emit-events },
    { kind: submit, doctype: "Factura", ref: "factura", name: none,
      data: none, expected-version: none, disposition: emit-events },
], none)
```

### Naming

```text
nombre = data::next-name("NOTA-.-YYYY-MM-####")
```

It requires `docstore-write`: a series **assigns**, it does not read. Do not write
series by hand; two concurrent requests would produce the same name. Inside
`apply` you do not need to reserve it beforehand: the `ref` handle resolves the
name minted in the transaction.

The host's path on create (`data::write` with `kind: create` and every
`create`/`upsert` of `data::apply`) **respects the DocType declaration** just like
`/api/resource`: it copies `naming_type`, `naming_field` and the declared
`naming_series` into the engine context. A DocType with `naming_type: field` mints
the name with its `naming_field`'s value, not with an implicit series or a UUID.
Do not pass a `name` to "fix it": let the engine apply the declared rule, or the
explicit `name` will be rejected if the method does not allow it.

### Write without a loop

`disposition: silent` persists and stamps the row without re-entering **this**
app's handlers, without disabling other apps' or the host's. It applies to every
operation of `write` and `apply`. It is the way to react to your own document
without calling yourself. See [lifecycle](/apps/ciclo-de-vida/).

## Exact decimals {#decimales-exactos}

`Currency` and `Percent` are exact scalars (`rust_decimal`), not `f64`:

- in JSON they travel as a **canonical string**: `"0.1"`, `"100"`, never `1E-1`
  or a number; a generic reader returns them as `String` and only the typed layer
  parses them;
- the DDL is `NUMERIC(21,9)` in PostgreSQL, `DECIMAL(21,9)` in MySQL and `TEXT` in
  SQLite; the bind writes decimal text and the read uses native `BigDecimal` or
  text, never floating point;
- `aggregate`, the reports and the CSV/JSON export sum and serialise in
  `Decimal`. SQLite does not order `TEXT` numerically, so the planner leaves
  ranges and decimal order as a residual and evaluates them in Rust (`"10" < "9"`
  in text);
- validation checks scale, range and `non_negative` exactly: a value with more
  decimals than `precision` is rejected, not rounded silently.

The Desk stores the value as decimal text and paints the declared scale
(`precision = 2` → `100.00`); only the display rounding is the client's. A `Float`
is still an approximate number.

## Metadata

`data::meta("<doctype>")` returns, in JSON, the **effective** metadata: the
registry definition with the site's custom fields and property setters and the
`Custom DocPerm` overrides applied, plus the actions, links, permission types and
every field property (layout, `virtual`, `mask`, `allow-on-submit`, `permlevel`,
naming, views and form and list settings). It is the same shape served by
`GET /api/doctype/meta/{doctype}`.

`data::doctypes()` lists every DocType in the registry and
`data::field-types()` the canonical fieldtype vocabulary. They require
`docstore-read`. Use them to build forms or validate options without duplicating
the schema in your code.

## Rename and change state

```text
doc = data::rename("Nota", "N-1", "N-1-bis")
doc = data::set-status("Nota", "N-1", submit)
```

`rename` moves the primary key (provided the DocType allows `allow-rename`): the
engine runs `before-rename`/`after-rename` and moves the versions and shares in
the same transaction. It returns the renamed document.

`set-status` moves the document through its cycle (`draft → submitted →
cancelled`) or amends it: `submit` and `cancel` return the updated document and
`amend` clones the document into a new draft (`NAME-1`, `NAME-2`, …). The legality
of the transition, the workflow, the permissions and `allow-on-submit` apply just
as in `POST /api/resource/.../{action}`. For an atomic batch use `apply` with
`submit`/`cancel`; `amend` remains a `set-status` operation.

## Replacing a published method

If your app declares a method with `overrides: true` (and the `overrides`
capability approved), it does not create a new one: it replaces the handler of the
method with that name. From yours, `data::call(name, params)` runs the next one in
the chain — the framework base or the app that was below —, with JSON in and out.

```text
respuesta = data::call("metodo.publicado", params)
```

The call only reaches your app's position: a method you do not override is
`permission-denied` and you cannot re-enter your own entry. The host's base
methods and their payload are in [base methods](/apps/metodos-base/); the
namespace and the authorisation of `/api/method`, in
[world, routes and methods](/apps/mundo-y-rutas/).

## Permissions, `Select` and Links

The app calls with its capability, but each row is authorised with the user. Two
nuances that confuse when migrating from Frappe:

- `select` is the **normal right** to see a DocType in a list or picker. It is not
  the marker that replaces rules. The marker is
  `Custom DocPerm.replace_standard`: a row with that flag replaces **all** the
  standard rules of the same role, not only those of the same permlevel, so it can
  revoke at once.
- A `Link` field can declare `link_filters`, the `[[field, operator, value, or?]]`
  array the Desk sends when searching in the picker. The server canonicalises it
  against the target DocType's metadata (`equals`, `like`, `in`, …) and rejects a
  filter that names a field the target does not store. It narrows the search; it
  does not widen the permission or skip the existence validation when writing.

The engine validates every Link of the document before saving
(`Link`/`Dynamic Link`/`Table MultiSelect`), one query per target DocType and over
the batch's connection. A nonexistent row is `validation-failed` (422); a virtual
target is skipped because only its provider decides whether it exists. The same
validation sees the rows created earlier in an `apply`.

## Bulk export and import {#exportación-e-importación-masivas}

```http
POST /api/data/export/Nota
{ "format": "csv", "filters": "[[\"estado\",\"equals\",\"abierta\"]]" }

POST /api/data/import/Nota
{ "rows": [ { "titulo": "Primera" } ], "mode": "insert", "as_job": true }
```

`GET /api/data/export/{doctype}` exports up to 10 000 rows in the request; `POST`
enqueues a job that walks the filtered set with a cursor and saves the result page
by page. The synchronous import accepts 1 000 rows; with `as_job: true` it accepts
up to 100 000 and advances with a resumable checkpoint. The job runs as the
account that requested it and re-checks `Export`/`Import`; if that account loses
the role, it fails instead of continuing to read or write.

| Route | Effect |
|---|---|
| `POST /api/data/export/{doctype}` | enqueues the export; `202` with `job_id` |
| `GET /api/data/jobs/{job_id}` | status, progress and processed rows |
| `GET /api/data/jobs/{job_id}/download` | downloads the finished result |
| `POST /api/data/jobs/{job_id}/cancel` | cancels; the checkpoint is kept |
| `POST /api/data/jobs/{job_id}/retry` | re-enqueues without touching the checkpoint |

## Over HTTP

```http
POST /api/resource/Nota
Content-Type: application/json

{ "titulo": "Primera", "cuerpo": "hola" }
```

```http
POST /api/resource/Nota/list
Content-Type: application/json

{
  "limit_start": 0,
  "limit_page_length": 20,
  "filters": "[[\"titulo\",\"like\",\"informe\"]]",
  "order_by": "titulo asc",
  "fields": ["name", "titulo"]
}
```

`filters` is a **string** with the array's JSON (that is how the Desk sends it).
The response is the common envelope with `data`, `total`, `page`, `page_size` and
`next_cursor`. `total` comes from a real `count`, not from the page.
`only_liked: true` filters by the documents the caller has marked, resolved
before paginating so that `total` stays correct.

| Route | Effect |
|---|---|
| `GET /api/resource/<doctype>/<name>` | reads a document |
| `PUT` / `DELETE` on the same | updates / deletes |
| `POST …/<name>/submit` | draft → submitted |
| `POST …/<name>/cancel` | submitted → cancelled |
| `POST …/<name>/amend` | cancelled → draft |
| `POST …/<name>/rename` | renames |
| `GET …/<name>/neighbors` | previous and next in list order |
| `GET` / `PUT /api/single/<doctype>` | `is-single` DocType |

Routes that modify an existing row also accept `?expected_version=<modified>`:
`PUT` and `DELETE` on `/api/resource/<doctype>/<name>`, `POST …/<name>/submit`,
`POST …/<name>/cancel` and `PUT /api/single/<doctype>`. A stale value answers
`409` with the current `modified`. Create (`POST`) and partial `PATCH` do not carry
the precondition.

```http
PUT /api/resource/Nota/N-1?expected_version=2026-12-03T10%3A15%3A42%2B00%3A00
Content-Type: application/json

{ "titulo": "Editada" }
```

## Errors

| Situation | Variant | HTTP |
|---|---|---|
| nonexistent row | `not-found` | 404 |
| no permission (user or capability) | `permission-denied` | 403 |
| field validation | `validation-failed` | 422 |
| Link to a nonexistent row | `validation-failed` (`LinkNotFound`) | 422 |
| stale `expected-version` | `conflict` (`VersionConflict`) | 409 |
| idempotency key reused with another batch | `conflict` (`IdempotencyConflict`) | 409 |
| duplicate name | `conflict` | 409 |
| too many requests | `rate-limited(s)` | 429 |
| deadline exhausted | `timeout` | 504 |
| host failure | `internal` | 500 |

:::caution[Do not parse messages]
Branch on the variant. The text is for the operator, not for logic: a validation
message can change without the contract changing.
:::

## Good practices

- Filter in the query, not in memory: `count` and `aggregate` exist so you do not
  fetch N rows.
- For large walks, use the cursor or a job; `offset` serves the Desk pager, not a
  migration.
- Use `apply` when several rows must exist or fail together, and `ref`/`$ref`
  instead of guessing a name the series has not minted yet.
- In an interactive write, send `expected-version` with the `modified` you loaded;
  in an `apply` that can be retried, an idempotency key.
- For chained reactions, `silent` in your own write and a job for the long work.
- Do not read a whole DocType to check whether a row exists: `get` with one name
  and a `none` is enough.
