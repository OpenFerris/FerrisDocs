---
title: Fields and fieldtypes
description: The properties of a field, the 47 canonical fieldtypes and what the engine really validates.
---

A field is declared as `ferris_schema::FieldMeta` and travels to the browser as
`ferris_schema::contract::DynField`. The second is a subset: the Desk only
receives what it needs to render. The `fieldtype` is not a presentation label: it
decides what is validated on write and which control the Desk draws.

## `FieldMeta` properties

### Identity and value

| Property | Type | For what |
|---|---|---|
| `fieldname` | `String` | Name inside the document and of its column or key in the child table. |
| `label` | `Option<String>` | Visible label; if missing, the `fieldname` is used. |
| `fieldtype` | `String` | One of the 47 canonical names. |
| `options` | `Option<String>` | List of a `Select`, target DocType of a `Link`/`Table`, field of an `Image`, name of the `DocType Action` of a `Button`. |
| `default` | `Option<String>` | Initial value; it is seeded when a Single is materialized. |

### Behavior

| Property | Real effect |
|---|---|
| `reqd` | The engine rejects the document if the value is null. |
| `read_only` | The Desk offers no editing; the engine does not enforce it on its own. |
| `hidden` | Out of the form. |
| `unique` | Declared uniqueness; it is materialized when the index is created. |
| `allow_on_submit` | The only case where a field can change with `docstatus = 1`. |
| `no_copy` | Excluded when duplicating. |
| `depends_on` | Expression that decides whether the field is shown. |
| `mandatory_depends_on` | Makes the field required **according to the expression**, in the form. |
| `read_only_depends_on` | Makes it read-only according to the expression, in the form. |
| `fetch_from` | `"link_field.source_field"`: when the `Link` changes, copies the value. |
| `fetch_if_empty` | Only applies `fetch_from` if the field is empty. |

:::caution[`depends_on` is not a server rule]
`depends_on`, `mandatory_depends_on` and `read_only_depends_on` are evaluated by
the Desk. The engine only applies `reqd`, the limits and the type. If the rule is
a business invariant, it goes in a `Validate` hook, not in presentation metadata.
:::

### Presentation and permissions

| Property | Effect |
|---|---|
| `in_list_view` | Column available in the list. |
| `in_standard_filter` | Standard list filter. |
| `in_global_search` | Included in global search. |
| `in_preview` | Visible in the list preview. |
| `bold` | Label in bold. |
| `columns` | Width in grid columns (1–12). |
| `permlevel` | Field permission level. `0` is the document; `> 0` requires a `DocPerm` rule with that level and the right. |
| `precision`, `min_value`, `max_value`, `non_negative` | Numeric constraints. |
| `length`, `max_length` | Length (in **characters**, not bytes). |
| `read_only_on_load` | Editable on create, locked when opening an existing one. |
| `collapsible`, `collapsible_depends_on`, `hide_border` | Visual grouping of a section. |
| `print_hide`, `report_hide`, `print_width`, `width` | Print output and reports. |
| `remember_last_selected_value`, `in_filter` | Selection convenience. |
| `ignore_user_permissions`, `ignore_xss_filter`, `convert_to_user_timezone` | Fine-grained security and timezone settings. |
| `virtual` | Computed field: not persisted and read-only. |
| `mask` | Masks the value on reads unless the role has the `mask` permission at the field's `permlevel`. |

`DynField` mirrors the subset with `#[serde(default)]` on everything optional, so
a payload without that property still parses. Adding a property is safe; renaming
an existing one breaks deployed Desks.

## The 47 fieldtypes

The canonical list lives in `ferris_schema::fieldtype::FIELDTYPES` and is the
same one used by the Desk renderer, the validation dispatch and the generators. A
name outside it is rejected on strict routes (customization, WASM descriptor,
stored DocType load).

### Text and content (13)

`Data`, `Text`, `Small Text`, `Long Text`, `Text Editor`, `Markdown Editor`,
`Code`, `HTML`, `HTML Editor`, `JSON`, `Read Only`, `Heading`, `Button`.

`Data` is one line; `Text`/`Small Text`/`Long Text` are multi-line with different
capacity; `Text Editor`, `Markdown Editor`, `HTML Editor` and `Code` are editors;
`HTML` is not an input (it renders `options` as HTML from the metadata); `JSON`
validates that the value is JSON; `Read Only` carries a value the caller does not
edit; `Heading` is a label and `Button` a button that opens the `DocType Action`
named by its `options`.

### Numeric (6)

`Int`, `Float`, `Currency`, `Percent`, `Rating`, `Duration`.

`Int` is the only integer: `Long Int` does not exist and the registry rejects it.
`Currency`, `Float` and `Percent` are validated as numbers, and `Percent` does
**not** clamp to 0–100 on its own: `min_value`/`max_value` must be declared.
`Rating` brings a default range of 0 to 5 (a declared bound replaces it, it does
not narrow it). `Duration` stores integer seconds and does not accept negatives;
the Desk composes `HH:MM:SS` before writing.

### Date and time (4)

`Date`, `Datetime`, `Time`, `Week`.

`Date` is `YYYY-MM-DD`; `Datetime` accepts RFC 3339 or `YYYY-MM-DD HH:MM:SS`;
`Time` accepts `HH:MM` or `HH:MM:SS`. `Week` (`YYYY-Www`) has **no** rule of its
own: it falls into the case with no type validation.

### Selection and relations (6)

`Select`, `Check`, `Link`, `Dynamic Link`, `Table`, `Table MultiSelect`.

`Select` validates against the newline-separated options. `Link` and
`Dynamic Link` are validated as text (the existence of the target document is not
checked in the engine). `Table` and `Table MultiSelect` point to a child DocType
and their value is an array of objects.

### Files and media (8)

`Attach`, `Attach Image`, `Attachment Gallery`, `Image`, `File`, `Signature`,
`Barcode`, `Geolocation`.

`Attach`/`Attach Image` require a string (file path or URL). `Image` does not
store a value of its own: it shows the file of the field named by `options` and is
read-only. `Signature` requires a base64 data URL (`data:<mime>;base64,…`).
`Geolocation` expects a GeoJSON geometry or *feature collection*, and also accepts
`"lat,lon"`. `Attachment Gallery` is not an input: the files live in the file
manager.

### Credentials (2)

`Password`, `Secret`.

`Password` is one-way: it is hashed on write and every read returns
`PASSWORD_MASK`, including for System Manager; only the authentication store opts
into seeing the hash. `Secret` is recoverable: it is encrypted with AES-256-GCM
and every read returns `SECRET_MASK`; the plaintext is only obtained through
`DocumentEngine::read_secret`, in a trusted server context. Writing an
already-encrypted envelope is rejected.

### String validators (4)

`Email`, `Phone`, `URL`, `Color`.

They are Ferris extras: Frappe models them as `Data` with validation in
`Options`. Here the type implies the rule, and the engine applies it.

### Layout (3)

`Tab Break`, `Section Break`, `Column Break`.

They carry no value: they only order the form. `fieldtype::is_layout` recognizes
them.

### Widget (1)

`Widget` hosts a Desk widget inside the form. `options` names `<app>/<widget>` and
the value does not travel in the payload, just like a break: the control
(`WidgetField`) resolves the reference against the feed catalogue and paints the
element the app declares.

## Canonical name

`fieldtype::canonical(name)` returns the wire spelling or `None`. The comparison
is case-sensitive, like Frappe, and only trims surrounding spaces because the
customization dialog sends raw input.

An unknown name (`Dat`, `Long Int`, `Icon`, `datetime`) returns `None` and **is
rejected**; lowercase `"small text"` is not valid either. There are no camelCase
aliases: always write `Small Text`, `Dynamic Link`, `Table MultiSelect`…

:::note[Why there is a single list]
A single normalizer prevents the macro, the builders and the Desk from disagreeing
about the name of a type. If each layer accepted its own spelling, a field
declared with the macro could degrade to a text input without warning.
:::

## What the engine validates

`ferris_document::validation::validate_field` applies, in this order:

1. `reqd` if the value is null.
2. The fieldtype rule: `Link`, `Select`, `Email`, `Phone`, `URL`,
   `Currency`/`Float`, `Int`, `Percent`, `Rating`, `Duration`, `Date`/`Datetime`/
   `Time`, `Check`, `JSON`, `Geolocation`, `Signature`, `Attach`/`Attach Image`.
3. `max_length` counting characters.
4. `min_value` and `max_value`.

Types without a rule of their own (`Text`, `Heading`, the breaks) only go through
1, 3 and 4. A misspelled `Integer`, a `Percent` with `"abc"` or a `Signature`
with an object are rejected: they do not fall into `_ => {}`.

## Adding a fieldtype

It cannot be done from outside the workspace. The list is a constant and there is
a test (`every_documented_frappe_fieldtype_is_known`) that fixes the 38 fieldtypes
documented by Frappe. Adding one means touching the list, the Desk renderer, the
validation dispatch and that test, in the same change.
