---
title: OpenAPI
description: What /api/openapi.json describes, what is left out and how to consume it without being misled.
---

```bash
# The route is under `require_auth`: use the session cookie or an API token.
curl -s -b cookies.txt http://localhost:8000/api/openapi.json | jq
```

It is not a public endpoint: without a session or a valid token it returns 401. The document
is generated on every request from the package version and the
list of registered methods. It is OpenAPI **3.0.3**.

```json
{
  "openapi": "3.0.3",
  "info": {
    "title": "Ferris API",
    "version": "0.4.0",
    "description": "Ferris REST, JSON-RPC and batch API."
  },
  "x-ferris-methods": ["files.list"],
  "paths": { "…": {} },
  "components": { "schemas": { "…": {} } }
}
```

## What it covers

`paths` contains:

| Route | Operations |
|---|---|
| `/api/resource/{doctype}` | `get` (list), `post` (create) |
| `/api/resource/{doctype}/{name}` | `get`, `put`, `patch`, `delete` |
| `/api/method/{method}` | `post` |
| `/api/method/run_doc_method` | `post` |
| `/api/method/<nombre>` | One specific `post` per registered method |
| `/api/jsonrpc` | `post` |
| `/api/batch` | `post` |
| `/api/graphql` | `post` |
| `/api/openapi.json` | `get` |

`components.schemas` defines:

| Schema | Content |
|---|---|
| `Document` | `type: object`, `additionalProperties: true` — any document |
| `ListResponse` | `data`, `total`, `limit`, `offset` |
| `Error` | `error`, `message` |
| `JsonRpcRequest` | `jsonrpc`, `method` (required), `params`, `id` |
| `JsonRpcResponse` | `jsonrpc`, `result`, `error`, `id` |
| `GraphQlRequest` | `query` (required), `variables`, `operationName` |
| `GraphQlResponse` | `data`, `errors` |

`x-ferris-methods` is the vendor extension with the ordered names accepted by
`/api/method/{method}` in **this** process. It is the only thing that tells you what is
actually mounted.

## What it does NOT cover

It is generic out of necessity: DocTypes are dynamic. Left out of the
document are:

- **All the authentication routes**: `/api/auth/login`, `/session`,
  `/logout`, `/mfa/*`, `/api/oauth/*`.
- **`POST /api/resource/{doctype}/list`**, the Desk's real list: the spec only
  declares the generic `GET`. If you integrate against the spec, you will not see the structural
  filters or `only_liked`.
- Lifecycle (`submit`, `cancel`, `amend`, `rename`), `neighbors` and the
  Singles (`/api/single/{doctype}`).
- Metadata (`/api/doctype/*`), permissions (`/api/authz/*`), customization,
  engagement, activity, desired-state, notifications, dashboards, widgets,
  print and reports.
- **Security schemes**: there is no `components.securitySchemes` nor `security`
  requirements. The `ferris_session` cookie and the `X-CSRF-Token` header are not
  described.
- **Fields of each DocType**: a `Document` is an open object. The specific
  fields come from `GET /api/doctype/meta/{doctype}`.

:::caution[A known discrepancy]
The `GraphQlRequest` schema documents `operationName`, but the handler
deserializes `operation_name` (and ignores it). If you generate a client from the spec,
send `operation_name` or simply omit it.
:::

## How to consume it

### Generating a client

```bash
curl -s http://localhost:8000/api/openapi.json > openapi.json
npx @openapitools/openapi-generator-cli generate \
  -i openapi.json -g rust -o client/
```

Since the resources are generic, the resulting client will have methods with
`doctype` and `name` as parameters. To type per DocType, generate one client per
DocType from the metadata or write a wrapper.

### Validating against a server

```bash
curl -s -o /dev/null -w '%{http_code}\n' \
  http://localhost:8000/api/resource/Task
```

The spec does not include `servers`; add the base URL yourself (`http://localhost:8000`, or
the one from `[server] external_url` in production).

### Discovering methods

```bash
curl -s http://localhost:8000/api/openapi.json \
  | jq -r '.["x-ferris-methods"][]'
```

## GraphQL introspection

There is no standard introspection endpoint. The subset that Ferris
implements answers `__schema` inside a normal query:

```bash
curl -s -b cookies.txt -X POST http://localhost:8000/api/graphql \
  -H 'Content-Type: application/json' -H "X-CSRF-Token: $CSRF" \
  -d '{"query":"{ __schema { queryType { name } types { name kind } } }"}'
```

It returns `queryType.name = "Query"`, `mutationType: null`,
`subscriptionType: null` and the list of DocTypes with `kind: "OBJECT"`. It does not include
fields, arguments, input types or directives. For the real model of a
DocType, use `/api/doctype/meta/{doctype}`.

:::tip[The spec is the minimal contract, not the full documentation]
Use it to know whether an endpoint exists and with what basic shape, and this section of
[HTTP API](/api/) for what the spec does not say: session, CSRF, filters and
metadata routes.
:::
