---
title: Methods, JSON-RPC and GraphQL
description: Call registered methods, use JSON-RPC 2.0 and batch, and query DocTypes with the GraphQL subset Ferris implements.
---

Besides the generic CRUD, a DocType or an app can publish **methods**. There are
five entry points and it is worth knowing which one to use before writing code.

## `POST /api/method/{method}`

The direct form: the JSON body is passed as `params` and the response is the value
returned by the handler, with no wrapper.

```bash
curl -s -b cookies.txt -X POST http://localhost:8000/api/method/files.list \
  -H 'Content-Type: application/json' -H "X-CSRF-Token: $CSRF" \
  -d '{"limit":20,"search":"invoice"}'
```

The response is an array of files (`id`, `name`, `content_type`, `size`,
`created_at`, `url`). The default page size is 100 if you do not send
`limit`, and `search` filters by substring of the name.

An unknown name responds `404` with `document not found: method/<name>`,
because the registry reuses the typed document error.

### What methods exist

The registry is a **chain ordered by name**: a framework base and, on top,
one entry per app that overrides it. Resolution is *last wins* and the
order among apps is their name order, so it is deterministic.

- **Framework bases:** today only `files.list` (mounted when the `files`
  feature is compiled and the `api` role is active). It is the one that adapts
  `GET /api/files` and the one an app can override.
- **WASM apps:** every `method` `declaration` is registered when the plugin loads. A method with `overrides: true` requires that the name already exists and that the
  app has the `overrides` capability.

There is no universal `ping` or `version`. To discover what is mounted in
your process:

```bash
curl -s -b cookies.txt http://localhost:8000/api/openapi.json \
  | jq -r '.info.version, .["x-ferris-methods"][]'
```

`x-ferris-methods` is the ordered list of registered names; the
document also generates a `/api/method/<name>` entry for each one.

:::note[Do not invent a method]
There is no method registry declared in configuration nor a static catalogue
in the documentation: the real list comes from the compiled binary and the
loaded plugins. If a method does not appear in `x-ferris-methods`, it is not there.
:::

### Explicit inheritance

An app that overrides `files.list` can call the implementation below it
with `data::call` (the explicit `super`). The registry exposes
`call_next(name, caller, params)`: if `caller` has no entry in that chain, the
call is rejected with `PermissionDenied`. **There is no automatic fallback on
error**: if the override fails, the call fails. Falling back to the base would turn
a broken app into a silently different API.

## `POST /api/method/run_doc_method`

A controller method in Frappe is invoked on a document
(`doc.run_method("recalculate")`). Ferris has no controller class: the
equivalent is loading a document with the caller's permissions and dispatching a
registered method with `doc`/`doctype`/`name`/`args` as `params`.

```bash
curl -s -b cookies.txt -X POST http://localhost:8000/api/method/run_doc_method \
  -H 'Content-Type: application/json' -H "X-CSRF-Token: $CSRF" \
  -d '{"doctype":"Invoice","name":"INV-00001","method":"recalculate",
       "args":{"round":2}}'
```

| Field | Required | Notes |
|---|---|---|
| `doctype` | yes | Document DocType |
| `name` | yes | Document primary key |
| `method` | yes | Short name (`recalculate`) or full registered name (`Invoice.recalculate`) |
| `args` | no | Delivered as is; absent is equivalent to `null` |

Resolution tries `"{doctype}.{method}"` first and, if it does not exist, the exact
name; that is how a per-DocType method and a shared one (`files.list`) coexist. The
document is read with `DocStore::get`, so the same policy as
`GET /api/resource` decides: a nonexistent document is `404`, one the
caller cannot read is `403` and an unregistered method is `404` (before
running anything). The handler receives:

```json
{ "doc": { "name": "INV-00001", "...": "..." },
  "doctype": "Invoice", "name": "INV-00001", "args": { "round": 2 } }
```

The response is the JSON value the method returns, with no wrapper. A document
method for a WASM/Rust app or an API `Server Script` is registered the same
way as any other; there are no Python controllers.

## JSON-RPC 2.0

```bash
curl -s -b cookies.txt -X POST http://localhost:8000/api/jsonrpc \
  -H 'Content-Type: application/json' -H "X-CSRF-Token: $CSRF" \
  -d '{"jsonrpc":"2.0","method":"files.list","params":{"limit":5},"id":1}'
```

```json
{ "jsonrpc": "2.0", "result": [{ "id": "…", "name": "factura.pdf" }], "id": 1 }
```

Request shape (`JsonRpcRequest`):

| Field | Required | Notes |
|---|---|---|
| `method` | yes | Registered name |
| `params` | no | Passed as is; absent is equivalent to `null` |
| `id` | no | Returned without interpretation; can be a number, string or null |
| `jsonrpc` | no | Ignored on input; the response always says `"2.0"` |

Error codes:

| Code | Meaning | Origin |
|---|---|---|
| `-32601` | Method not found | `DocumentError::NotFound` |
| `-32602` | Invalid params | `ValidationError` |
| `-32603` | Internal error | Any other failure |

The endpoint always responds `200`: the failure goes in the `error` object.

## Batch

```bash
curl -s -b cookies.txt -X POST http://localhost:8000/api/batch \
  -H 'Content-Type: application/json' -H "X-CSRF-Token: $CSRF" \
  -d '[
    {"jsonrpc":"2.0","method":"files.list","params":{},"id":"a"},
    {"jsonrpc":"2.0","method":"no.existe","params":null,"id":"b"}
  ]'
```

The body is an **array** of requests and the response is an array with **one
response per entry**, in the same order. One failure neither cancels the rest nor
changes the HTTP status. It is not a transaction: each method runs separately.

## GraphQL

```bash
curl -s -b cookies.txt -X POST http://localhost:8000/api/graphql \
  -H 'Content-Type: application/json' -H "X-CSRF-Token: $CSRF" \
  -d '{
    "query": "query ($n: Int) { Task(limit: $n) { name subject status } }",
    "variables": { "n": 5 }
  }'
```

Ferris implements a **subset** of GraphQL, not the full language:

- Each root field is the **name of a DocType** (`Task`; `SalesOrder` without
  spaces no; the name is the DocType's and may contain spaces).
- Supported arguments: `name` (returns a single document), `limit`, `offset`.
- Field aliases and `__typename` work.
- `__schema` returns a minimal introspection: `queryType`, `mutationType:
  null`, `subscriptionType: null` and the list of DocTypes with `kind: OBJECT`.
- `variables` must be a JSON object; anything else is treated as "no
  variables".
- The `operation_name` field is accepted but **not used**: one operation per
  request.

What **is not** there: mutations, subscriptions, fragments with `... on`, argument
filters, directives or full introspection. To write, use REST.

The response is always `200`. If the whole document does not parse, only
`errors` arrives; if a root field fails, `data` carries `null` under that key and `errors`
the reason with its `path`:

```json
{
  "data": { "Task": null },
  "errors": [{ "message": "permission denied: read on Task", "path": ["Task"] }]
}
```

Reads go through `DocStore`, that is, through the same permission
checks as REST.

## When to use each one

| Need | Use |
|---|---|
| Read or write a document | [Resources](/api/recursos/) (`/api/resource/…`) |
| Invoke a published business action | `/api/method/{method}` |
| Invoke a method on a specific document | `/api/method/run_doc_method` |
| Partial field write | `PATCH /api/resource/{doctype}/{name}` |
| Several calls in a single round trip | `/api/batch` (no transaction) |
| A client that already speaks JSON-RPC | `/api/jsonrpc` |
| Fetch a document with a specific shape | `/api/graphql` for simple reads |
| Aggregates or rich filters | `POST /api/resource/{doctype}/list` |

:::caution[Batch is not transactional]
`/api/batch` is a loop over `dispatch`. If the second entry fails, the
first one was already applied. For real atomicity, the app must expose **one** method that
does the work inside a transaction (`data::apply` in the guest).
:::
