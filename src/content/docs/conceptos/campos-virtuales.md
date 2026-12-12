---
title: Virtual fields
description: Fields that are not persisted, are computed on read and are read-only by construction.
---

A **virtual field** (Virtual DocField in Frappe) exists in the metadata but not in
storage. Its value is computed every time the document is read. It is the way to
expose a derived piece of data —a total, a computed state, a row from another
source— without duplicating it in a column or keeping it in sync by hand.

## The declaration

```rust
FieldMeta::data("full_name")
    .label("Nombre completo")
    .virtual_field()
```

The flag is `virtual` in the metadata and travels to the Desk as
`DynField.r#virtual` (serialized as `"virtual"`, because `virtual` is a reserved
word in Rust). The form paints it read-only; it is not a UI suggestion, the engine
enforces it.

## What the engine does

On every read (`get`, `list`, `get_single`, and the end of a write) it calls
`virtual_read`/`virtual_read_many`:

```text
1. redact_read(documento)          // quita Password/Secret y campos de permlevel alto
2. selecciona los campos virtuales:
     - en `list`, solo los que aparecen en `ListQuery::fields`
     - en detalle, todos
3. por cada campo (y por página, no por fila):
     - si el llamante no puede leer ese permlevel → se elimina
     - si falta el proveedor → VirtualFieldProviderMissing
     - computed = provider.compute_many(&documentos_redactados)
     - documento[campo] = computed
4. redact_read(documento) otra vez // un virtual Password o restringido no filtra
```

The provider receives the documents **already redacted**: it never sees a password
hash or a field the caller cannot read. And the second redaction exists because a
provider could return a sensitive value under a name that is readable.

## The provider

```rust
pub type VirtualFieldProvider = fn(&Value) -> Result<Value>;
```

It is a synchronous, pure function on purpose. An `async` signature would need
`async_trait` or `Pin<Box<dyn Future>>`, which makes every implementation noisier
than the data it computes. A provider that needs I/O has its own bridge: block on
its runtime, or precompute in memory and return that.

Registration, idempotent (re-registering the same pair replaces it):

```rust
use ferris_document::register_virtual_field;
use ferris_core::{Result, Value};

fn full_name(doc: &Value) -> Result<Value> {
    let first = doc.get("first_name").and_then(Value::as_str).unwrap_or("");
    let last = doc.get("last_name").and_then(Value::as_str).unwrap_or("");
    Ok(Value::from(format!("{first} {last}").trim().to_string()))
}

register_virtual_field("Contact", "full_name", full_name);
```

`register_virtual_field` and `register_virtual_doctype` are re-exported from the
root of `ferris_document`.

### Provider with context

The `fn(&Value)` signature does not know which `DocType` or which field it is
dealing with. A host that needs to route each declaration to a different instance
—the WASM host, for example— registers a provider with context:

```rust
use std::sync::Arc;
use ferris_document::{
    EngineContext, VirtualFieldContextProvider, register_virtual_field_with_context,
};
use ferris_core::{Result, Value};

struct Upper;

impl VirtualFieldContextProvider for Upper {
    fn compute(&self, ctx: &EngineContext<'_>, field: &str, doc: &Value) -> Result<Value> {
        // `ctx.doctype`, `field` and `ctx.user` are available; `doc` is already
        // redacted by the engine.
        Ok(Value::from(field.to_uppercase()))
    }
}

register_virtual_field_with_context("ProbeField", "upper", Arc::new(Upper));
```

Both forms share the same registry and the same idempotency: re-registering the
`(doctype, field)` pair replaces the previous one, which is what allows reloading
an app without stacking providers. `register_virtual_field` remains valid and
adapts internally to the context form.

### Per-field batch

The trait has a second method the engine calls **once per field and page**, not
once per row:

```rust
fn compute_many(
    &self,
    ctx: &EngineContext<'_>,
    field: &str,
    documents: &[Value],
) -> Result<Vec<Value>> {
    documents.iter().map(|doc| self.compute(ctx, field, doc)).collect()
}
```

The `default` keeps the historical behavior; a remote provider overrides it to
make a single call. The vector is positional: entry *i* is the value of
`documents[i]`, and its length must match the page's.

### Per-DocType batch

A runtime that owns **all** the virtual fields of a DocType —the WASM host, whose
app declares them together— also registers a `VirtualFieldBatchProvider`. The
engine hands it the fields it covers in a single call:

```rust
use std::sync::Arc;
use ferris_document::{
    EngineContext, VirtualFieldBatchProvider, register_virtual_field_batch,
};
use ferris_core::{Result, Value};

struct Batch;

impl VirtualFieldBatchProvider for Batch {
    fn covers(&self, field: &str) -> bool {
        matches!(field, "full_name" | "initials")
    }

    fn enrich(
        &self,
        _ctx: &EngineContext<'_>,
        documents: &mut [Value],
        fields: &[&str],
    ) -> Result<()> {
        // One remote call for the whole page; assign each field.
        for document in documents {
            for field in fields {
                document.set((*field).to_string(), Value::from("…"));
            }
        }
        Ok(())
    }
}

register_virtual_field_batch("Contact", Arc::new(Batch));
```

The per-DocType registry **complements** the per-`(doctype, field)` registry:
fields the batch does not cover still go through the per-field path. Re-registering
the same DocType replaces the previous batch, like the rest of the registries.

### Per-request memo

`cacheable()` (by default `false`) declares that the value is a pure function of
the redacted document. The engine memoizes those values during **one request**,
with a key that includes DocType, field, user and a stable key of the document
(`name` + `modified`, or a canonical hash when they do not exist). Thus the list
fills the memo and the detail of the same row does not repeat the computation. A
provider that reads a clock, a remote service or any state outside the document
must leave it at `false`: the memo does not replace the batch, it only avoids
repeating a pure answer.

## From a WASM app

An app declares the field with `"virtual": true` in its DocType inside
`plugins/<app>/doctypes/*.json` and answers in `handle-request` on one of the two
reserved routes: `virtual-field` (one document) or `virtual-fields` (one page and
several fields). The host registers both providers when wiring the app; there is
no Rust registry or new WIT export, just like `virtual-call` for virtual DocTypes.

The detail request is `POST /virtual-field`:

```json
{"doctype": "ProbeField", "field": "upper", "doc": { "title": "ada" }}
```

| Part | Contract |
|---|---|
| `doc` | Document **already authorized and redacted**: `Password`/`Secret` masked, fields above the caller's `permlevel` absent. |
| `2xx` response | The JSON value of the field, as is (an array if it is a virtual child table). |
| `404` | The field is declared but the app does not serve a provider → `VirtualFieldProviderMissing`. |
| `403`/`401` | `PermissionDenied` from the app's own rule. |
| `400`/`422` | `ValidationFailed` with the body's message. |
| Other status, trap or deadline | `VirtualFieldProviderFailed`, never a persisted value. |

### Batch: `POST /virtual-fields`

A list resolves the whole page in **one** call to the reserved `virtual-fields`
`route-id`:

```json
{
  "doctype": "ProbeField",
  "fields": ["upper", "lower"],
  "docs": [{ "title": "Ada" }, { "title": "Grace" }]
}
```

`docs` are the already authorized and redacted documents, in page order. The `2xx`
response is an array of the same length: entry *i* is an object with every
requested field for `docs[i]`. Each field must be present.

| Part | Contract |
|---|---|
| `fields` | The fields the host already authorized for this page. |
| `docs` | Redacted documents, in order; the host validates the response length. |
| `2xx` response | `[{"upper":"ADA","lower":"ada"}, …]`, one object per document. |
| `404` | The app only implements `virtual-field`; the host falls back to one call per field (it keeps working, with more round trips). |
| `403`, `400`/`422`, `5xx`, trap or deadline | Same as in `virtual-field`; no partial value is persisted. |

A `route-id` declared equal to `virtual-field`, `virtual-fields` or `virtual-call`
is rejected when the app loads: the host owns those identifiers. The call takes
the instance lock; re-entering the same app from `handle-request` returns a typed
error instead of blocking. On hot reload the host re-registers the providers with
a weak reference to the new instance, so a replaced instance is not retained and
does not keep computing fields.

The full contract is documented in `handle-request` of
`ferris-wasm/wit/ferris.wit`.

## Writing: rejected, not ignored

A body that carries a virtual field is rejected with
`DocumentError::VirtualFieldReadOnly`, naming the field. Accepting it would be the
"silent success" the project forbids: the value would be stored and the next read
would overwrite it, leaving the caller believing it persisted something.

The rejection happens before the hooks, both on insert and on update, so no
controller can observe or transform the submitted value.

## Typed errors

| Error | When |
|---|---|
| `VirtualFieldProviderMissing { doctype, field }` | The metadata declares `virtual` but nobody registered the provider (or the WASM app does not serve `virtual-field` for that field). |
| `VirtualFieldProviderFailed { doctype, field, message }` | The provider failed: rejection, trap, deadline or a response that is not valid JSON. |
| `VirtualFieldReadOnly { doctype, field }` | A body tries to write the field. |

The first is an error and not a `Null`: a declared field that cannot be computed is
an incomplete configuration, and returning empty would hide it.

## Virtual child tables

There is no special case. If the virtual field declares `fieldtype = "Table"` and
its `options` points to a child DocType, the provider returns an **array of
objects** and the engine inserts it like any other computed value:

```rust
fn open_lines(doc: &Value) -> Result<Value> {
    let rows = doc.get("lines").and_then(Value::as_array).cloned().unwrap_or_default();
    Ok(Value::Array(rows))
}

register_virtual_field("Invoice", "pending_lines", open_lines);
```

The child DocType is still declared with `is_child_table`; the only difference is
that nobody persists it in the parent.

## Cost: projection, batch and memo

### Only what the list asks for

`ListQuery::fields` decides which virtuals are computed. A list that does not ask
for the field pays nothing for it; the detail (`get`) still computes all of them.
If the client omits `fields`, the engine keeps the historical contract and
computes them all: to take advantage of the saving, ask for a projection.

### One call per field and page

The engine groups the page by field and calls `compute_many` once per group. A
runtime that owns all the DocType fields (the WASM host) registers a
`VirtualFieldBatchProvider` and resolves the page with a single
`POST /virtual-fields` RPC. The cost stops being `rows × fields`.

### Per-request memo

A `cacheable()` provider is memoized during the request; two reads of the same row
(list and detail, for example) do not repeat the computation. It is not a
persistent cache and does not cross requests, and an impure provider must leave it
at `false`.

### SQL derives: `register_virtual_field_sql`

If the value derives **only from stored columns**, no provider is needed: register
it with an SQL expression and the engine projects it in the same `SELECT`.

```rust
use ferris_document::register_virtual_field_sql;

register_virtual_field_sql("Contact", "full_name", "first_name || ' ' || last_name");
```

- The field must be declared `virtual` in the metadata; the declared `fieldtype`
  decodes the result.
- The expression is **trusted Rust code**, never input from a guest or a client:
  it is inserted as is as `(expression) AS field`.
- It is only projected if the list asks for it or a filter/order needs it. A filter
  on a SQL virtual stays in Rust (the planner marks it `NotAColumn`), so the
  expression travels with the row and the filter is evaluated on the value.
- Write paths read the stored form, not the projection: a SQL virtual never enters
  `tab_version`, `Deleted Document` or a restore.
- The expression must be portable to the configured dialect. SQLite/PostgreSQL use
  `||` for concatenation; MySQL uses `CONCAT(...)`. If the site may use more than
  one backend, also register a Rust provider as a fallback.

:::caution[It does not replace an indexed column]
A SQL virtual is computed in the query, but it has no index of its own and cannot
be sorted in SQL. If the list filters or sorts by it often, store it in a real
column. A provider virtual cannot be filtered in SQL either: the filter stays in
Rust and the query must bring the page within the scan cap.
:::

## When to use it

- A value derived from other fields of the same document (`full_name`, `total`).
- A derive **from columns only** that you want to resolve in the same query
  (`register_virtual_field_sql`).
- A piece of data from another table that you want to show without duplicating it
  (the state of an integration).
- A read-only child table computed from existing data.

## When not to

- If you need to filter or sort by it **in the database** (without bringing the
  page to Rust) or index it.
- If the computation is expensive and the list has many rows: use
  `register_virtual_field_sql` if it derives from columns, or store the value.
- If the value must be recorded in `tab_version`: a virtual does not appear as a
  stored field, because it was never stored.
