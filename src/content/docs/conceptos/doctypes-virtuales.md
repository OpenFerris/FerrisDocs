---
title: Virtual DocTypes
description: DocTypes whose rows live outside the document tables, served by a registered provider.
---

A **virtual DocType** (`is_virtual = true`) is declared like any other —fields,
permissions, flags— but has no table. The engine passes every operation to a
registered provider, which is the real owner of the data. It is the way to expose
an external source (an API, a store of your own, an LDAP directory) with the same
metadata, the Desk form/list and the same permission system as a normal DocType.
It does not appear in the module grid or in global search: those two surfaces walk
DocTypes with a table, and a virtual one has none.

## Declaration

```rust
DoctypeMeta::new("GithubIssue", "Integrations")
    .description("Issues leídos de la API de GitHub.")
    .virtual_doctype()
    .field(FieldMeta::data("title").required().in_list_view())
    .field(FieldMeta::data("state").in_list_view())
    .permission(PermissionRule {
        role: "Desk User".to_string(),
        read: true,
        ..Default::default()
    })
```

With the macro: `#[doctype(name = "GithubIssue", module = "Integrations", is_virtual = true)]`.

`is_virtual` travels to the Desk in `DynMeta.is_virtual`; the frontend offers
neither create nor edit, and `offers_create` returns `false` without even looking
at the permissions.

## The provider

```rust
pub trait VirtualDoctypeProvider: Send + Sync {
    fn list(&self, ctx: &EngineContext<'_>, query: &ListQuery) -> Result<Vec<Value>>;
    fn get(&self, ctx: &EngineContext<'_>, name: &str) -> Result<Value>;
    fn create(&self, ctx: &EngineContext<'_>, data: Value) -> Result<Value>;
    fn update(&self, ctx: &EngineContext<'_>, name: &str, data: Value) -> Result<Value>;
    fn delete(&self, ctx: &EngineContext<'_>, name: &str) -> Result<()>;

    /// Total rows matching `query`, ignoring `limit`/`offset`.
    fn count(&self, ctx: &EngineContext<'_>, query: &ListQuery) -> Result<u64> {
        Ok(self.list(ctx, query)?.len() as u64)
    }
}
```

It is synchronous for the same reason as virtual fields: an async signature would
force `async_trait` or hand-written futures in every implementation. A provider
that does I/O blocks on its own runtime.

Registration, idempotent:

```rust
use std::sync::Arc;
use ferris_document::{register_virtual_doctype, VirtualDoctypeProvider};

register_virtual_doctype("GithubIssue", Arc::new(GithubProvider::new(token)));
```

Re-registering the same DocType **replaces** the provider. That is what a
dev-server needs to reload the app without leaking the previous one.

## Who decides what

The division is strict and worth keeping clear:

| Decision | Who |
|---|---|
| Can the caller perform this action? | The **engine**, before calling the provider. |
| Which rows exist, how are they filtered and sorted? | The **provider**. |
| How is the row named? | The **provider**. |
| Declarative validation and virtual fields | The **engine**, on what the provider returns. |

The engine authorizes with `Permission::{Read, Create, Write, Delete}` against the
DocType rules. If your backend has row-level access control finer than the
metadata, the provider applies it inside `list`/`get`.

`list` receives the same `ListQuery` as the SQL path and is responsible for
filtering, sorting and **paginating**: it returns the page requested by
`limit`/`offset`. `count` returns the total matching the query **ignoring** that
page, and it is what the engine reports as `total`.

The default `count` counts what `list` returned, which is only correct if your
`list` already ignores pagination. A provider that paginates **must** override
`count`; otherwise a 10-row list with `limit=2` would report `total = 2`.

## Naming: the provider sets it

The engine **does not mint** a name for a virtual DocType. A provider that returns
a document without `name` gets:

```text
ValidationError::Invalid("the provider for virtual DocType `X` returned a document without a `name`")
```

Inventing one here would create an identifier the provider would not know how to
resolve on the next read. `create_owned_by` is not supported either: the `owner`
belongs to the provider, and the operation returns an error explaining that it is
not supported.

## Path of each operation

```text
get(name)     → authorize(Read)   → provider.get(name)   → virtual_read(...)
list(query)   → authorize(Read)   → provider.list(query) → virtual_read por fila
create(data)  → authorize(Create) → provider.create(data) → finish_virtual_write
update(name)  → authorize(Write)  → provider.update(...)  → finish_virtual_write
delete(name)  → authorize(Delete) → provider.delete(name)
```

`finish_virtual_write` requires the result to have a `name` and applies
`virtual_read` to it, so a virtual field also works on a virtual DocType.
`count(query)` is called together with `list(query)` and its result is the
`total`.

None of these paths touches a `tab<DocType>` table, nor the version, nor the
naming counter.

## Why `apply` rejects them

`DocumentEngine::apply` promises **batch atomicity**: all operations in one
transaction, or none. A virtual DocType does not share that transaction —its
provider owns the storage and may not be reentrant—, so delegating operation by
operation would silently lose the guarantee. That is why the engine rejects it up
front:

```text
400 `X` is a Virtual DocType; `apply` cannot batch it because its provider owns storage
```

The alternative would be to fake atomicity, which is worse. If you need a batch
over a virtual, the provider must expose its own batch operation.

`create_bulk` has a different, documented behavior: for a virtual DocType it
delegates each body to `create` sequentially and does **not** promise atomicity.

## From a WASM app

An app declares the DocType with `"is_virtual": true` in
`plugins/<app>/doctypes/*.json` and answers its operations on the reserved
`route-id` **`virtual-call`** of `handle-request`. The host registers the app as a
provider when wiring the metadata; no Rust registration is needed.

The synthetic request is `POST /virtual-call` with this body:

```json
{"op": "list", "doctype": "GithubIssue", "name": null, "payload": { }}
```

- `op`: `list`, `count`, `get`, `create`, `update` or `delete`.
- `name`: the document name in `get`/`update`/`delete`; `null` otherwise.
- `payload`: `""` in `get`/`delete`, the document in `create`/`update` and the
  query in `list`/`count`.

The `list`/`count` query is the JSON form of `ListQuery`:

```json
{
  "filters": {"status": "open"},
  "filter_ops": [["amount", "gt", 10, false]],
  "only_names": ["A", "B"],
  "search": "texto",
  "order_by": "creation desc",
  "fields": ["name", "status"],
  "limit": 20,
  "offset": 0
}
```

A `200` response carries the JSON of the operation as its body —object in
`get`/`create`/`update`, array in `list`, number in `count`, `null` in `delete`—.
Any other status is converted into the corresponding typed error (404 →
`not-found`, 403 → `permission-denied`, 422 → `validation-failed`, 409 →
`conflict`, 504 → timeout); returning a WIT `error` is equivalent and keeps its
variant. A provider that fails or returns invalid JSON is `502`, and a missed
deadline is `504`.

The host authorizes the operation **before** calling the app and passes it the
same user as ambient identity, so the app's `data`/`platform` imports do not see a
different identity. The call is serialized per instance and takes the instance
lock: requesting the same virtual DocType from inside that app's `handle-request`
fails with a typed error instead of blocking, and a trap or a missed deadline is a
typed timeout (the server stays alive).

### Virtual fields

**Virtual fields** (`virtual` in a DocField) are resolved the same way: a Rust
provider per `(doctype, field)` or a WASM app answering on the reserved
`virtual-field` route. The host registers the app's provider when wiring it and
passes the DocType and the field name in the synthetic request; there is no
restriction forcing it to be computed inside the virtual DocType. The read still
goes through `virtual_read` and the permission redaction, so a restricted or
`Password` virtual field does not leak its value. See
[Virtual fields](/conceptos/campos-virtuales/).

## When to use it

- Data that already lives in another system and you do not want to copy (issues,
  directory contacts, metrics).
- A read-only source you want in the Desk with search, list and permissions
  without writing a custom endpoint.
- A DocType whose storage needs a transaction or a protocol `ferris-db` does not
  cover.

## When not to

- If you need the document to participate in an atomic `apply` with others.
- If you need automatic history (`tab_version`): a virtual does not have it.
- If the volume forces pagination in SQL: the provider will have to paginate on
  its own, and the engine cannot help you with indexes.

:::note[Field permissions and virtuals]
The virtual fields of a virtual DocType are computed on what the provider returns,
and redaction by `permlevel` applies the same way. A provider cannot bypass the
permission level by returning the field already computed: the engine removes it
afterwards.
:::
