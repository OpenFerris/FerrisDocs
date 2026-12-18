---
title: Fieldtypes
description: The 47 canonical Ferris fieldtypes, their wire value and the extras that are not in Frappe.
---

The canonical list lives in `ferris_schema::fieldtype::FIELDTYPES`. The **wire name** is Frappe's, with the exact spaces and capitalization
(`Small Text`, not `SmallText`); there is no camelCase alias. `fieldtype::canonical(name)` resolves the name and returns `None`
for any other; the customization write path, the plugin
registry and the loading of stored DocTypes **reject** a `None`.

The `fieldtype` **does** decide the SQL column: every declared field has a real
column except the ones in `NON_STORED_FIELDTYPES` (the three breaks,
`Table` —which lives in its child table—, `HTML`, `Button`, `Image`, `Fold` and
`Heading`). The document is reconstructed from those columns, not from a JSON blob;
only a field declared `JSON` stores JSON as a value. Besides
storage, the type fixes the validation and the Desk control.

About twenty types carry their own rule: `Link`, `Select`, `Email`, `Phone`,
`URL`, `Currency`/`Float`, `Int`, `Percent`, `Rating`, `Duration`,
`Geolocation`, `Signature`, `Attach`, `Date`/`Datetime`/`Time`, `Check` and `JSON`,
plus `Password`/`Secret` on write. The rest only apply `reqd`,
`max_length` and the declared limits.

## Catalogue

| Fieldtype | Group | Notes |
|---|---|---|
| `Data` | text | Short string; the default type |
| `Text` | text | Multi-line text |
| `Small Text` | text | Medium text |
| `Long Text` | text | Long text |
| `Text Editor` | text | Rich editor (sanitized HTML) |
| `Markdown Editor` | text | Markdown; the Desk previews it |
| `Code` | text | `options` declares the language |
| `HTML` | text | Read-only HTML block |
| `HTML Editor` | text | Editable HTML — **Ferris extra** |
| `JSON` | text | Serialized object or array; validated on write |
| `Password` | secret | Hashed; reading returns a mask, not the value |
| `Secret` | secret | AES-256-GCM encryption, recoverable by a trusted context — **extra** |
| `Phone` | text | Validates phone format — **extra** |
| `Email` | text | Validates an email address — **extra** |
| `URL` | text | Validates a URL — **extra** |
| `Color` | text | Color with a picker; color string — **typed extra** |
| `Select` | choice | `options` separated by `\n` |
| `Link` | relation | `options` is the target DocType; the engine checks that the row exists on write (a broken reference is `422`, `LinkNotFound`; a virtual target is decided by its provider). The picker searches with `link_filters` if the field declares it |
| `Dynamic Link` | relation | The target is named by another field (`options`) |
| `Table` | table | Real child table; `options` is the child DocType |
| `Table MultiSelect` | multiple relation | Comma-separated list of names in a `VARCHAR` column; `options` is the linked DocType. It is not a child table |
| `Check` | boolean | `0`/`1` |
| `Int` | number | Integer |
| `Float` | number | Decimal; `precision` |
| `Currency` | number | Exact amount (`NUMERIC(21,9)`/`DECIMAL(21,9)`; `TEXT` in SQLite). Travels as a canonical decimal string, never as `f64`; `precision` is the scale and is validated, not rounded |
| `Percent` | number | Exact percentage, same path as `Currency`; `min_value`/`max_value` |
| `Rating` | number | Rating |
| `Duration` | number | Duration edited as `HH:MM:SS`; stored in seconds |
| `Date` | date | ISO date (`YYYY-MM-DD`) |
| `Datetime` | date | Date and time |
| `Time` | date | Time |
| `Week` | date | ISO week — **Ferris extra** |
| `Image` | media | Image of the field indicated by `options` (read-only) |
| `File` | media | File — **extra** (Frappe uses `Attach`) |
| `Attach` | media | Attachment (`File`) |
| `Attach Image` | media | Attachment restricted to an image |
| `Attachment Gallery` | media | Image gallery |
| `Signature` | media | Drawn signature |
| `Barcode` | media | Barcode |
| `Geolocation` | media | Coordinates |
| `Read Only` | presentation | Shows a computed value |
| `Button` | presentation | Opens the `DocType Action` of its `options`; stores no data |
| `Heading` | presentation | Section label only — **extra** |
| `Tab Break` | layout | Opens a tab; carries no value |
| `Section Break` | layout | Opens a section; carries no value |
| `Column Break` | layout | Opens a column; carries no value |
| `Widget` | widget | Desk widget rendered in the form; `options` is `<app>/<widget>` and it carries no value — **extra** |

`is_layout(name)` recognizes the three breaks in both spellings. The breaks,
`Widget`, `HTML`, `Button`, `Image` and `Heading` do not store a value in the
document; `Table` has no column of its own because its rows live in the child
table.

## The Ferris extras

Frappe documents 38 fieldtypes (a coverage test covers them). Ferris adds
nine:

| Extra | Why it exists |
|---|---|
| `Week` | ISO week as its own type |
| `File` | A file from the store, not just an attachment |
| `Heading` | Form element with only a label |
| `Secret` | **Recoverable** credential (OAuth client secret, webhook key), encrypted, not an irreversible hash like `Password` |
| `HTML Editor` | Editable HTML |
| `Phone` | Validates the format instead of leaving it to `Data` + `options` |
| `Email` | Same for email |
| `URL` | Same for URL |
| `Widget` | A Desk widget rendered in the form; `options` names `<app>/<widget>` and it does not travel in the payload |

`Secret` is the case that matters most: declaring a recoverable credential as `Password` stores it as a hash and returns it masked forever. `Secret`
encrypts it and allows `read_secret` to a trusted context.

## Exact decimals

`Currency` and `Percent` do not use `f64`. The value lives in `Value::Decimal` and is
serialized as a canonical string (`"0.1"`, `"100"`), the column is `NUMERIC(21,9)`
in PostgreSQL, `DECIMAL(21,9)` in MySQL and `TEXT` in SQLite, and the aggregates are
computed in decimal. A value with more decimals than `precision` is rejected. The
detail is in [documents](/apps/data/#decimales-exactos).

## Where the name is used

| Consumer | What it does |
|---|---|
| `#[field(type = "…")]` macro | Validates at compile time; emits the canonical name |
| Builders (`FieldMeta::data`, `::link`, …) | Emit the canonical one |
| A plugin's `describe()` | Does not declare fields: the host validates `doctypes/*.json` with `canonical` when loading the bundle |
| Loading of `doctypes/*.json` | Rejects an unknown `fieldtype` before registering the DocType |
| `POST /api/customization/{doctype}/fields` | Rejects an unknown type |
| Desk | Chooses the edit widget by `fieldtype` |
