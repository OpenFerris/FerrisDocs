---
title: Errors and permissions
description: Shape of the API error, mapping of the Ferris taxonomy to HTTP codes and how a permission is decided.
---

## Error shape

Every error produced by an API handler is the same JSON object:

```json
{ "error": "forbidden", "message": "permission denied: read on Task" }
```

| Field | Origin |
|---|---|
| `error` | Label derived from the HTTP status: `not_found`, `bad_request`, `conflict`, `unauthorized`, `forbidden`, `method_not_allowed`, `gateway_timeout`, `internal_error`, … |
| `message` | Error text in `4xx`; `"internal error"` in `5xx` |

The `5xx` is redacted: the real text may contain SQL, paths, table
names or a cause stack. It is written to the server log at `error`
level, and all the client receives is that something failed.

## Mapping the taxonomy to HTTP

The translation lives in a single place (`ferris-api/src/router/error.rs`):

| Error from `ferris-core` | HTTP |
|---|---|
| `DocumentError::NotFound`, `SchemaError::DocTypeNotFound`, `AuthError::NotFound`, `FileError::NotFound`, `JobError::NotFound`/`QueueNotFound`, `SearchError::IndexNotFound`, `WorkflowError::NotFound`, `EmailError::NotFound`, `TenantError::NotFound` | `404` |
| `ValidationError`, `AuthzError::InvalidPolicy` | `400` |
| `DocumentError::AlreadyExists`, `WorkflowError::AlreadyExists`, `TenantError::AlreadyExists`, `SchemaError::DuplicateField` | `409` |
| `AuthError::TooManySessions` | `429` |
| Any other `AuthError` | `401` |
| Any other `AuthzError` | `403` |
| `SecretError::NotRecoverable`, `SecretError::UnknownKeyId` | `409` |
| `DocumentError::SingleNotCreatable`, `SingleNotDeletable` | `405` |
| `JobError::Busy` | `503` |
| `JobError::Timeout` | `504` |
| Everything else | `500` |

A `503` from `JobError::Busy` is retryable: it describes a busy plugin
instance, not an invalid request or a downed service. Retry when the
work in progress finishes; do not treat it as a `500`.

`401`s add `Cache-Control: no-store` (there is no `WWW-Authenticate` challenge: the credential is the session cookie or the API key). The
login and MFA have their own path and add `Cache-Control: no-store` to their
`401`/`429`.

:::note[CSRF does not return JSON]
The CSRF middleware cuts the request with `403` and a **plain text** body:
`CSRF token missing or invalid`. It is not an `ApiError`. If your client only parses
JSON, it will fail in this specific case; check the `Content-Type` first.
:::

## Permissions: where they come from

A permission is evaluated in the **document engine**, not in the handler. There are three
sources that combine:

1. **Rules declared** in the DocType (`RolePermission` in Rust). They are translated into
   a policy installed at boot.
2. **Persisted `DocPerm` rows** (`Custom DocPerm`), applied on top of
   the declared ones for the same `(doctype, role, permlevel)`.
3. **The base policy**: `System Manager` can do everything. Without any declared
   rule, a DocType is left to `System Manager` alone.

The rights evaluated are Frappe's: `read`, `write`, `create`, `delete`,
`submit`, `cancel`, `amend`, `print`, `email`, `share`, `report`, `import`,
`export`.

### `if_owner`

```rust
RolePermission::new("Projects User").read().write().if_owner()
```

The rule is only satisfied if the document belongs to the caller (`owner`). It is the
usual way to give a user access to "their" documents without opening the whole table.

### Field-level permissions (`permlevel`)

A field with `permlevel > 0` is neither read nor written unless the caller has
a rule with that same level for the action. Level 0 is the whole document and
`System Manager` always passes. On read, the restricted field is **removed** from the
response; on write, it is **discarded** from the body and the stored value stays
intact (it is not an error, it is a field that does not exist for you).

`Custom DocPerm` rows with `permlevel > 0` are merged into the effective
metadata and into the runtime policy just like level 0 ones, with
`(doctype, role, permlevel)` as the natural key. The Role Permission Manager
allows creating and editing any level, and the restricted field is read/written
with the rule of **that** level. A higher-level row does not replace the level 0
one: they are different permissions of the same role.

### Custom permission types

A DocType can declare types such as `approve` (`Permission Type` rows) and
assign them to roles. The API exposes them in:

```text
GET /api/doctype/permissions/{doctype}          → types and whether YOU have them
GET /api/doctype/permissions/{doctype}/manage   → role × type matrix
PUT /api/doctype/permissions/{doctype}/manage   → {role, perm_type, granted}
```

The `PUT` reinstalls the policy when it finishes, so the change is immediate.

## How each operation behaves without permission

| Operation | Without `read` | Without `write` |
|---|---|---|
| `GET /api/resource/{doctype}` (list) | The document **does not appear** and does not count in `total` | — |
| `GET /api/resource/{doctype}/{name}` | `403` | — |
| `POST /api/resource/{doctype}` | — | `403` without `create` |
| `PUT /api/resource/{doctype}/{name}` | — | `403` |
| `DELETE /api/resource/{doctype}/{name}` | — | `403` without `delete` |
| `submit`/`cancel`/`amend` | — | `403` without the corresponding right |
| `neighbors` | `403` if you cannot read the reference document | — |
| Engagement, activity, shares | `403` if you cannot read the document | `403` if you cannot write it (or share it, for shares) |

The list filters in SQL and counts over what survives, so `total` does not
reveal rows belonging to others. Single reads do distinguish: `403` (it exists but you
cannot) versus `404` (it does not exist). It is an existence oracle, just as in
Frappe.

`Import`, `Export` and `Email` are no longer decorative flags:

- `GET /api/data/export/{doctype}` requires `Export` and `allow_export`;
- `POST /api/data/import/{doctype}` and `bulk-update` require `Import`; the write
  per document still goes through `Write`;
- `POST /api/email/send` with `reference_doctype` requires `Email` on that
  document; without a reference, it requires `System Manager`.

`DocPerm.set_user_permissions` delegates the creation of `User Permission` without granting the
full role matrix.

## Diagnosis

```bash
# What rules does the server see for this DocType?
curl -s -b cookies.txt \
  http://localhost:8000/api/doctype/permissions/Task/manage | jq

# What DocPerm rows are there in the database?
ferris role-permissions list Task

# Create/overwrite a rule (applied on the next boot)
ferris role-permissions set Task "Projects User" --read --write --create
```

The `/api/authz/role-permissions` route reloads hot; the CLI command
writes the same table but the server reads it at boot. Do not confuse one with
the other.

## Useful validation errors

```json
{ "error": "bad_request", "message": "required field missing: subject" }
{ "error": "bad_request", "message": "field due_date: invalid value" }
{ "error": "conflict", "message": "document already exists: Task/TASK.00001" }
{ "error": "bad_request", "message": "`status` cannot be changed on a submitted document (allow_on_submit = false)" }
{ "error": "bad_request", "message": "Submitted Record cannot be deleted. You must Cancel it first." }
{ "error": "not_found", "message": "doctype not found: Tasj" }
```

A submitted or cancelled document is neither a `409` nor a permission: it is the
lifecycle and responds `400` with the engine's message. To edit it you must `cancel` and
`amend`, not escalate privileges. The `DocumentError::Submitted` and
`Cancelled` variants exist in the taxonomy but are **not emitted**; the engine uses
`ValidationError::Invalid`.

:::tip[The 500 is not debugged from the client]
If you see `{"error":"internal_error","message":"internal error"}`, the reason is in
the server log with the full error. Raise the log level
(`[logging] level`) and reproduce; guessing from the HTTP code leads nowhere.
:::
