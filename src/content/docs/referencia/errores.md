---
title: Errors
description: ferris-core error taxonomy by domain, variants that matter and how they reach HTTP.
---

Every framework error is a `ferris_core::Error`: an enum with one variant per
domain and one `thiserror` per domain. `Result<T>` is `Result<T, Error>`. Library
crates return this type; `anyhow` is left for the binaries and
orchestration (CLI, server, wasmtime host, `ssr.rs`).

## The top-level enum

```rust
pub enum Error {
    Config(ConfigError),
    Database(DatabaseError),
    Tenant(TenantError),
    Auth(AuthError),
    Authz(AuthzError),
    Validation(ValidationError),
    Document(DocumentError),
    Schema(SchemaError),
    Migration(MigrationError),
    Job(JobError),
    Realtime(RealtimeError),
    Email(EmailError),
    File(FileError),
    Search(SearchError),
    Workflow(WorkflowError),
    Serialization(SerializationError),
    Secret(SecretError),
}
```

Each variant has `#[from]`, so a `?` on the domain error converts it
without ceremony.

Two external conversions, classified **once**:

- `serde_json::Error` → `SerializationError::Json`.
- `std::io::Error` → `FileError::NotFound` if it is `NotFound`, and
  `FileError::Storage` in any other case. The class is preserved so the
  caller can branch without parsing the message.

## Config

| Variant | When |
|---|---|
| `Missing(String)` | A required key or environment variable is missing |
| `Invalid { key, msg }` | The value exists and is not valid (a feature without its binary, an impossible role) |
| `NotFound(String)` | The configuration directory does not exist |
| `Parse(figment::Error)` | The merged TOML/YAML does not describe a valid configuration |

## Database

| Variant | When |
|---|---|
| `Connection`, `Query`, `Transaction`, `Migration` | Driver failure, already classified in `ferris-db/src/error.rs` |
| `Constraint(String)` | Constraint violation (unique, FK) |
| `PoolExhausted` | No connection available |
| `NotFound` | A query that required a row returned none |

`ferris-db` is the **only** point that translates driver errors into these
variants. A caller reacts to `Constraint`, not to a text.

## Auth and Authz

| Variant | When |
|---|---|
| `AuthError::InvalidCredentials` | Incorrect user or password |
| `AuthError::TokenInvalid` | Malformed session credential or API key |
| `AuthError::AccountDisabled` | The account exists and is disabled |
| `AuthError::MfaRequired` | The account must complete the second factor |
| `AuthError::RateLimited` | Too many attempts |
| `AuthError::TooManySessions(u32)` | The concurrent session cap was reached |
| `AuthError::OAuthStateMismatch` / `OAuthCodeExchange` | OAuth flow failure |
| `AuthzError::PermissionDenied { action, resource }` | The normal case of a `403` |
| `AuthzError::InsufficientRole { required, actual }` | A specific role is missing |
| `AuthzError::TenantAccessDenied` | Cross-tenant access |
| `AuthzError::InvalidPolicy(String)` | A policy document does not parse |

## Validation

| Variant | When |
|---|---|
| `Field { field, message }` | A specific field does not comply |
| `Required(String)` | A required field is missing |
| `InvalidValue { field, message }` | Value out of range, format or `options` |
| `Constraint(String)` | Business rule violated |
| `LinkNotFound { doctype, field, target, value }` | A `Link`/`Dynamic Link`/`Table MultiSelect` names a nonexistent row; the API responds `422` |
| `Invalid(String)` | Malformed input with no associated field |

## Document

It is the richest domain, because it covers writing, naming, child tables and singles.

| Variant | When |
|---|---|
| `NotFound { doctype, name }` | The document does not exist |
| `AlreadyExists { doctype, name }` | The key is already taken |
| `Submitted` / `Cancelled` | **Reserved, not emitted**: the engine uses `ValidationError::Invalid` with the real message and the API responds `400` |
| `NamingSeriesExhausted(String)` | The series reached its maximum |
| `NameRequired { doctype }` | `prompt` naming with no name |
| `NamingFieldEmpty` / `NamingFieldUndeclared` | `field` naming badly declared |
| `NamingScriptUndeclared` | `script` naming with no provider |
| `NamingSeriesMissing` | Empty series field |
| `RenameNotAllowed { doctype }` | `allow_rename` turned off |
| `VirtualDoctypeProviderMissing` / `VirtualFieldProviderMissing` | The provider of a virtual DocType/field is missing |
| `VirtualFieldReadOnly { doctype, field }` | Attempt to write a virtual field |
| `LinkValidation { field, target }` | **Reserved**: the engine checks existence with `ValidationError::LinkNotFound` (422), not with this variant |
| `ChildTable(String)` | Error inside a child table |
| `SingleNotCreatable` / `SingleNotDeletable` | `POST`/`DELETE` on a Single (HTTP `405`) |
| `NotSingle { doctype }` | The Single route was used with a normal DocType |

## Schema

| Variant | When |
|---|---|
| `DocTypeNotFound(String)` | Unknown name (`404` in the API) |
| `FieldNotFound { doctype, field }` | The field is not declared |
| `InvalidFieldType(String)` | `fieldtype` outside the canonical list |
| `CircularReference(String)` | Circular dependency between DocTypes |
| `DuplicateField { doctype, field }` | Repeated field |
| `ReservedDocType(String)` | A plugin tries to declare a framework DocType |
| `DocTypeOwnedBy { name, owner }` | Another app already declares it |
| `DocTypeTableCollision { … }` | Two DocTypes share a physical table |

## Migration

`Failed { version, msg }`, `AlreadyApplied`, `NotFound`, `ChecksumMismatch` and
`DowngradeNotSupported`. A migration with a different checksum is not reapplied
silently: it fails, except for `--force`, which downgrades it to a warning.

## Job, Realtime, Email, File, Search, Workflow

| Domain | Variants that matter |
|---|---|
| `Job` | `NotFound`, `Failed`, `Timeout` (HTTP `504`), `Busy` (HTTP `503`, retryable), `MaxRetriesExceeded`, `DependencyFailed`, `QueueNotFound`, `Connection` |
| `Realtime` | `Connection`, `RoomNotFound`, `Subscription`, `Serialization`, `Delivery` |
| `Email` | `Smtp`, `NotFound`, `Template`, `Attachment` |
| `File` | `NotFound`, `Upload`, `Storage`, `InvalidType`, `TooLarge { size, limit }` |
| `Search` | `IndexNotFound`, `SearchFailed`, `IndexingFailed`, `Unsupported` |
| `Workflow` | `NotFound`, `InvalidTransition { from, to, action }`, `ConditionNotMet`, `RequiredField`, `ApprovalRequired`, `AlreadyExists` |

`SearchError::Unsupported` exists so that an unimplemented backend fails
instead of degrading silently.

## Secret

| Variant | When |
|---|---|
| `KeyMissing` | No key configured (`FERRIS_SECRETS__KEY` or `[secrets] key`) |
| `KeyInvalid(String)` | The key is not valid |
| `RevealNotPermitted` | The context cannot reveal the value |
| `NotSecretField { doctype, field }` | A reveal was requested for a field that is not `Secret` |
| `NotRecoverable { … }` | The value was stored without encryption or in another format |
| `UnknownKeyId { key_id, … }` | It was encrypted with a retired key |
| `AuthenticationFailed { … }` | The ciphertext does not authenticate (wrong key or tampering) |

## From error to HTTP

The mapping lives in a single place and is detailed in
[errors and permissions](/api/errores-y-permisos/). Summary: `NotFound` → `404`,
validation → `400`, conflict → `409`, auth → `401`, authz → `403`, single →
`405`, busy resource (`JobError::Busy`) → `503`, job timeout → `504`, the rest
→ `500` with a redacted message.

:::note[The logs see more than the client]
A `5xx` logs the full error with `tracing::error!`; the response says only
`internal error`. Debugging a `500` is done in the log, never by guessing from the
body.
:::
