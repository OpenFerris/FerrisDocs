---
title: Naming
description: How a document name is minted, which method wins and how the transactional counter works.
---

A document's `name` is its primary key, its identifier in the URL and the value
that appears in `data.name`. Minting it is the engine's responsibility, and the
strategy is declared in the DocType, not improvised in the caller: that way two
clients cannot invent different formats for the same DocType.

## The nine methods (plus one)

`ferris_schema::contract::NamingType` reproduces the nine methods Frappe
documents and adds `Series`, which is Ferris's own:

| `NamingType` | Frappe option | What it does |
|---|---|---|
| `Prompt` | **Set by user** | The caller must send `name`; the engine does not mint. If missing: `NameRequired`. |
| `AutoIncrement` | **Autoincrement** | Pure numeric counter (`1`, `2`, …), with its own key per DocType. |
| `Field` | **By fieldname** | The name is the value of the field declared in `naming_field`. |
| `NamingSeries` | **By Naming Series field** | Formats the pattern the **document** carries in its `naming_series` field. |
| `Expression` | **Expression** | Dot-separated template: `EXAMPLE-.MM.-test-.{campo}.-.#####`. |
| `ExpressionOldStyle` | **Expression (old style)** | A template with braces: `EXAMPLE-{MM}-{campo}-{#####}`. |
| `Random` | **Random** | Random 10-character name, not sequential. |
| `Uuid` | **UUID** | Opaque UUID v4. |
| `Script` | **Script** | A registered Rust provider, not a Python script. |
| `Series` | *(Ferris's own)* | Static pattern of the DocType, e.g. `TASK-.#####`. |

`Series` is not the same as `NamingSeries`: in `Series` the pattern lives in the
DocType metadata; in `NamingSeries` it lives in a field of each document, so that
two documents of the same DocType can follow different series (`SINV-` and
`CINV-`).

## Resolution

```rust
NamingType::resolve(explicit, &naming_series)
```

If the DocType declares `naming_type`, that one always wins. If it declares
nothing and `naming_series` is not empty → `Series`; if there is no series →
`Uuid`. That rule is applied in a single place, so the engine and the Desk cannot
disagree about what a DocType without a declaration does. The Desk uses it to
decide whether the id field is editable:

```rust
pub fn is_engine_owned(self) -> bool {
    !matches!(self, Self::Prompt | Self::Field)
}
```

Written as a list of exceptions on purpose: a new method is read-only by default,
which is the safe side for an identifier.

## `Field`: one identifier, not two

`NamingType::Field` makes `name` equal to the value of `naming_field` **when the
engine mints it at insert**. The field is not a second identifier next to the
primary key; it is the source the engine copies into it. (A trusted importer may
still supply an explicit `name`, exactly as with the other strategies that accept
one.) Once the two coincide, Ferris keeps them in step:

- The Desk does not paint a synthetic `ID` on a new form for `Field`: the source
  field is the identifier the user fills.
- A list hides the implicit `name` column when the naming field is already a
  visible column, so the same value is not painted twice.
- Once `name == naming_field`, an update that changes the field is refused with
  a validation error; rename the document instead. `rename` moves `name` and the
  field in the same transaction, and an amended copy (`NAME-1`) moves its field
  with the new key.
- A legacy row whose `name` is not the field value (for example a UUID minted
  before the DocType declared `Field`) keeps its field as ordinary data and
  remains editable; only the coincident pair is locked.
- To freeze the value at the schema level as well, mark the field
  `set_only_once`; the engine then rejects any later change even if the row is
  not the current naming pair.

## Real priority on insert

```text
1. BeforeNaming (puede fijar `name` directamente)
2. Document Naming Rule que case (salvo en un Child DocType)
3. ctx.naming_type
```

If after `BeforeNaming` the `name` is still empty, it is minted. In a **Single**
nothing is minted: the name is the DocType's (`DoctypeMeta::single_name`), because
a series would mint a second name and the read by fixed name would not find it.

## Document Naming Rule

It is optional metadata (table `tabDocumentNamingRule`). If the table does not
exist, there are zero rules: that is not an error.

Selection:

- rules with a true `disabled` and those of another `document_type` are discarded;
- they are sorted by **descending** `priority`, with the row name as tiebreaker
  (two rules with the same priority cannot be applied in a different order between
  processes);
- the first one that **matches** the document wins.

Conditions, in their two forms:

```json
// condition list, all AND
{ "conditions": [ { "field": "company", "condition": "=", "value": "ACME" } ] }

// apply_if form
{ "apply_if": "Fieldname", "fieldname": "company" }
{ "apply_if": "Condition", "condition": "qty > 10" }
```

Accepted operators: `=`, `==`, `!=`, `<>`, `>`, `<`, `>=`, `<=`. It compares
number against number when both are numbers, and text otherwise. An unknown
operator is a `400`, not a "no match": evaluating arbitrary code is exactly what
this project does not do.

Name format:

```text
{prefix}{counter:0{prefix_digits}$}
```

- `prefix` is literal.
- `prefix_digits` (or `digits`) is the width; `5` by default.
- `counter` is incremented and persisted on the **same `WriteSink`** as the
  write: inside an `apply` or `create_bulk` it participates in their transaction,
  so a batch rollback does not burn a number.

## The counter: `tab_series`

`NamingSeriesStore` implements the counter on a two-column table:

```rust
Column::new("name", "VARCHAR(255)").not_null().primary_key(),
Column::new("current", "BIGINT").not_null().default("0"),
```

Each mint does, inside a transaction:

```sql
INSERT ... ON CONFLICT DO NOTHING   -- ensures the row without overwriting it
UPDATE tab_series SET current = current + 1 WHERE name = ?
SELECT current FROM tab_series WHERE name = ?
```

And rejects a negative counter with `DocumentError::NamingSeriesExhausted`.

Different keys per strategy, so they do not collide with each other:

| Strategy | Key |
|---|---|
| Series | the pattern (`TASK-.#####`) |
| Autoincrement | `autoincrement:<DocType>` |
| Expression | `expression:<DocType>:<pattern>` |
| Expression old style | `expression_old_style:<DocType>:<pattern>` |

`next_via` accepts a `WriteSink`, so the counter can be minted inside the
transaction of an `apply` or a `create_bulk`. A new transaction there would open a
second connection (deadlock with a single-connection pool) and escape the batch
rollback. The table is ensured **before** opening the transaction: DDL inside a
transaction is exactly what this design avoids.

## Template formats

**`Series`** (`TASK-.#####`) understands, after a dot: a run of `#`, `YY`,
`YYYY`, `MM` and `DD`. Everything else is literal. The dot that introduces a
token is **not** emitted: `PT-2026-0001` is `PT-.YYYY-.####`, not
`PT-.YYYY.-.####` (the latter prints a dot after the year).

**`Expression`** splits by `.` and concatenates without a separator, so the
pattern brings its own hyphens. Each part can be: a run of `#` → the counter,
once per pattern; a date token (`YYYY`, `YY`, `MM`, `DD`, `WW`, `HH`, `mm`, `ss`,
`timestamp`), with surrounding hyphens allowed; a field name without braces
(`{campo}` also works); or literal text.

**`ExpressionOldStyle`** is a single string with braces: `{#####}` is the counter,
`{YYYY}`/`{MM}`/… are dates, `{campo}` is a document value. An unknown token is
left as is so that a write error shows up in the generated name. **`Random`**
produces 10 characters from the `0-9a-v` alphabet (base32hex, no padding), the
same as Frappe, from the bytes of a UUID v4.

## `Script`: a Rust provider

There is no embedded interpreter. A DocType that declares `Script` needs a
registered provider:

```rust
use ferris_document::{register_naming_provider, EngineContext};
use ferris_core::{Result, Value};

fn next_ticket(doc: &Value, _ctx: &EngineContext<'_>) -> Result<String> {
    let area = doc.get("area").and_then(Value::as_str).unwrap_or("GEN");
    let seq = doc.get("seq").and_then(Value::as_i64).unwrap_or(0);
    Ok(format!("{area}-{seq}"))
}

register_naming_provider("Ticket", next_ticket);
```

`NamingProvider` is `fn(&Value, &EngineContext<'_>) -> Result<String>`. It receives
the document as it was left after `BeforeNaming` and the context (DocType, user).
Re-registering the same DocType **replaces** the provider, so a dev-server reload
is idempotent. If there is no provider:
`DocumentError::NamingScriptUndeclared`; if it returns an empty string:
`ValidationError::Invalid`.

## Amend suffix

An amended copy is named `NAME-1`, `NAME-2`, … (`naming::next_amend_name`). The
search is a `LIKE 'NAME-%'` limited to the amendments of that document, with
`ESCAPE '!'` to be portable (MySQL treats the backslash inside a literal), and
then it explicitly checks that the candidate does not exist. A released number is
not reused.

## Naming errors

| Error | When |
|---|---|
| `NameRequired` | `Prompt` without `name`. |
| `NamingFieldUndeclared` | `Field` without `naming_field`. |
| `NamingFieldEmpty` | `Field` with an empty field. |
| `NamingSeriesMissing` | `NamingSeries` without a value or a default pattern. |
| `NamingScriptUndeclared` | `Script` without a registered provider. |
| `NamingSeriesExhausted` | Negative counter. |
