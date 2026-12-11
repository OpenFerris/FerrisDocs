---
title: DocType builder (API)
description: Create and edit DocTypes at runtime from the Desk or an integration, with real columns and child tables.
---

Ferris can create a `DocType` without recompiling. The administration API
registers the metadata, creates the table with the real columns of each field
(child tables included) and stores the row in `tabDocType` with
`custom = true`.

## Create

```http
POST /api/doctype
Content-Type: application/json

{
  "name": "Customer",
  "module": "CRM",
  "fields": [
    { "fieldname": "customer_name", "fieldtype": "Data", "label": "Name", "reqd": true },
    { "fieldname": "credit_limit", "fieldtype": "Currency" },
    { "fieldname": "addresses", "fieldtype": "Table", "options": "Customer Address" }
  ]
}
```

It responds `201` with the effective metadata. Only a `System Manager` can
call it; any other role receives `403`.

Before creating the table it validates:

- the name produces a valid table (`document_table`: letters, digits, `_`;
  spaces are removed);
- it is not a framework name (`User`, `Role`, `DocType`, `Session`, …) nor
  does it start with `_`;
- the fields do not repeat and their `fieldtype` exists;
- a `Table` field names an already registered `DocType` in `options`;
- a child `DocType` (`is_child_table: true`) does not declare `parent`, `parenttype`,
  `parentfield` or `idx`.

## Edit

```http
PUT /api/doctype/Customer
```

Only `DocType`s with `custom = true` can be edited: the ones declared in
code would be overwritten on the next boot and are rejected.

Adding a field adds a **nullable** column (`ALTER TABLE ... ADD COLUMN`).
Removing a field stops serving it but **does not drop the column or its data**, so
that an editing mistake does not destroy rows. There is no delete endpoint.

## What is materialized

- Real columns for `Data`, `Select`, `Link`, `Int`, `Float`,
  `Currency`, `Percent`, `Check`, `Date`, `Datetime`, `Text`, `JSON`, etc.
- Real child tables for each `Table` field, with `parent`, `parenttype`,
  `parentfield` and `idx`.
- The metadata row in `tabDocType`, which the next boot reads again.

The types are native: `Date`/`Datetime` are `DATE`/`TIMESTAMP` or `DATETIME`
(`TEXT` in SQLite), `Currency`/`Percent` are `NUMERIC(21,9)` or `DECIMAL(21,9)`
(`NUMERIC` in SQLite), `Check` is `BOOLEAN` and `Float` is
`DOUBLE PRECISION`/`DOUBLE`/`REAL`. The Desk list still evaluates the filters that are not
column filters in Rust.

## Example with a child table

```json
POST /api/doctype        → { "name": "Customer Address", "is_child_table": true,
                             "fields": [
                               { "fieldname": "city", "fieldtype": "Data" },
                               { "fieldname": "country", "fieldtype": "Data" }
                             ] }

POST /api/doctype        → { "name": "Customer",
                             "fields": [
                               { "fieldname": "customer_name", "fieldtype": "Data", "reqd": true },
                               { "fieldname": "addresses", "fieldtype": "Table",
                                 "options": "Customer Address" }
                             ] }
```

Create the child first: the parent resolves it while building the table. The child
rows are written and read in the same transaction as the parent.
