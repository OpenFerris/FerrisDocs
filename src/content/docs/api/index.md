---
title: HTTP API
description: Base URL, conventions, authentication, CSRF, endpoint groups and the shape of Ferris API errors.
---

The API is served by the process's `api` role (`[server] roles` or `ferris serve --api`).
Most data routes live under `/api`, but the server also mounts
`/health`, `/login`, `/socket.io`, `/events` and the routes/pages of the
plugins. Resource routes are generic per DocType: a new DocType is
served without writing an endpoint, and the rules live in its metadata, not in the
router.

## Base URL

```text
http://localhost:8000
```

The port comes from `[server] port` in `config/ferris.toml`, or from `--port` in
`ferris serve`/`ferris dev` (8000 by default). Behind a reverse proxy, the public
URL is the one you configure in `[server] external_url`.

## Versioning

There is no version in the path: `/api/v1/…` does not exist. The version number appears
only in the OpenAPI document:

```bash
curl -s http://localhost:8000/api/openapi.json | jq '.info'
```

`info.version` is the package version (`0.4.0`). A breaking change is
communicated with the package version and with the WIT contract, not with a URL
prefix.

## Conventions

| Aspect | Convention |
|---|---|
| Body | JSON (`application/json`), object or array depending on the endpoint |
| Identifiers | `{doctype}` is the DocType name as is (`"Task"`, `"Sales Order"`) |
| `{name}` | The document's primary key, not a numeric id |
| Casing | Field names are the metadata ones (`due_date`, `docstatus`) |
| Lists | Return `data`, `total`, `limit`, `offset`, `page`, `page_size` |
| Create | `POST` responds `201` with the document |
| Delete | `DELETE` responds `204` with no body |
| Security | Session cookie + `X-CSRF-Token` on mutating methods |

A real listing:

```json
{
  "data": [{ "name": "TASK.00001", "subject": "Revisar el README" }],
  "total": 1,
  "limit": 20,
  "offset": 0,
  "page": 1,
  "page_size": 20
}
```

## Authentication

Three different credentials, resolved by the middleware:

1. `ferris_session` session cookie, the one the login opens.
2. `Authorization: token <key>:<secret>` — Frappe API key.
3. Client certificate in the TLS handshake, **only** for `/api/method`:
   the server requires a client CA (`[server.tls] client_ca_path`) and attaches
   it to the request as the client identity.

Login over HTTP opens a **cookie session** and returns the CSRF token in the
`X-CSRF-Token` header. All the details, including MFA and OAuth, are in
[authentication](/api/autenticacion/).

:::danger[CSRF on mutating methods]
If you authenticate with a cookie, `POST`, `PUT`, `PATCH` and `DELETE` require the
`X-CSRF-Token` header with **that** session's token. Without it the response is `403`
with the text `CSRF token missing or invalid`. `GET`/`HEAD`/`OPTIONS` are
exempt, as are calls with an API key.
:::

## Endpoint groups

| Group | Routes |
|---|---|
| Session | `POST /api/auth/login`, `POST /api/auth/logout`, `GET /api/auth/session`, `POST /api/auth/mfa/verify` |
| MFA | `POST /api/auth/mfa/enable`, `/activate`, `/disable` |
| OAuth | `GET /api/oauth/providers`, `/api/oauth/{provider}/login`, `/callback` |
| Resources | `GET/POST /api/resource/{doctype}`, `POST /api/resource/{doctype}/list`, `GET/PUT/PATCH/DELETE /api/resource/{doctype}/{name}` |
| Lifecycle | `POST …/{name}/submit`, `/cancel`, `/amend`, `/rename`, `GET …/{name}/neighbors` |
| Singles | `GET/PUT /api/single/{doctype}` |
| Metadata | `GET /api/doctype/meta/{doctype}`, `/api/doctype/actions/{doctype}`, `/connections`, `/permissions` |
| Actions | `POST /api/action/{doctype}/{action}`, `POST /api/action/global/{action}`, `GET /api/actions` |
| Permissions | `GET/PUT /api/doctype/permissions/{doctype}/manage`, `GET/POST/DELETE /api/authz/role-permissions` |
| Methods | `POST /api/method/{method}`, `POST /api/method/run_doc_method`, `/api/jsonrpc`, `/api/batch`, `/api/graphql` |
| Schema | `GET /api/openapi.json` |
| Desk | `GET /api/modules`, `/api/site-settings`, `/api/themes`, `/api/ui-extensions` |
| Panels | `GET /api/notifications`, `…/stream`, `POST …/read`, `…/{name}/read`, `…/dismiss`, `GET /api/events`, `/api/notification-settings`, `/api/desk-layout` |
| Dashboards | `GET/PUT/DELETE /api/dashboard-layout/{owner}/{dashboard}`, `GET/PUT /api/dashboard-layout/doc/{doctype}/{name}`, `GET/PUT /api/dashboard-settings` |
| Search | `GET /api/search?q=…` (only if `[features] search`) |
| Engagement | `/api/engagement/{doctype}/{name}/…` (like, comments, assignments, attachments, shares) |
| Activity | `GET /api/activity/{doctype}/{name}` |
| Customization | `/api/customization/{doctype}/…` |
| Desired state | `GET /api/desired-state`, `GET/PUT/DELETE /api/desired-state/{entity}` |
| Print | `/api/print/…` (only with `print`) |
| Reports | `/api/report/…` (only with `report`) |

The routes of a disabled feature **do not exist**: the server responds `404`, which
is different from "no results".

## Useful headers

| Header | Use |
|---|---|
| `Content-Type: application/json` | Required on JSON bodies |
| `Cookie: ferris_session=…` | Session opened by the login |
| `X-CSRF-Token` | Session token, required when mutating with a cookie |
| `If-None-Match` | Conditional pull of `/api/desired-state/{entity}` (responds `304`) |

The IP the lockout records is the TCP peer; `X-Forwarded-For` and `X-Real-IP`
are not consulted.

## Errors

The error body is always the same object:

```json
{ "error": "not_found", "message": "document not found: Task/TASK.99999" }
```

- `error` is a stable label derived from the HTTP status (`not_found`,
  `bad_request`, `conflict`, `unauthorized`, `forbidden`, `internal_error`, …).
- `message` describes the failure in a `4xx` and is **always** `"internal error"` in
  a `5xx`; the detail is written to the log, not leaked to the client.
- A `401` adds `Cache-Control: no-store`.

The full mapping table is in
[errors and permissions](/api/errores-y-permisos/); the internal taxonomy, in
[errors reference](/referencia/errores/).
