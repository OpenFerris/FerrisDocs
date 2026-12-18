---
title: DocTypes
description: "The modeling unit of Ferris: what it declares, how it is compiled or registered and what it generates in the engine and in the Desk."
---

A **DocType** is a data declaration with its behavior. It defines a set of
fields, a module it belongs to, how its documents are named and which roles can
do what. That declaration produces the physical table, the validation, the form,
the list columns and the payload the browser consumes.

It is the equivalent of Frappe's DocType, and the comparison is intentional:
Ferris reproduces the model (metadata + engine + Desk) in Rust.

## Anatomy

A DocType has:

- **name** — unique identifier. It determines the table: `tab<name>` without
  spaces.
- **module** — grouping in the Desk (`core`, `Billing`, …). It does not affect
  storage.
- **fields** — ordered list of `FieldMeta`.
- **permissions** — list of `PermissionRule` (one `DocPerm` row each).
- **naming** — how the `name` is minted.
- **flags** — `is_submittable`, `is_single`, `is_child_table`, `is_tree`,
  `is_virtual`, `track_changes`, `allow_rename`, `allow_delete`, …
- **workflow** — name of the registered workflow, if there is one.

## Declaring it with `#[doctype]`

```rust
use ferris_macro::doctype;

#[doctype(
    name = "ToDo",
    module = "core",
    naming = "TODO-.#####",
    permissions = [
        { role = "System Manager", read = true, write = true, create = true, delete = true },
        { role = "User", read = true, write = true, create = true },
    ]
)]
#[derive(Debug, Clone, serde::Serialize, serde::Deserialize)]
pub struct ToDo {
    #[key]
    pub name: String,
    #[field(type = "Data", label = "Title", reqd = true)]
    pub title: String,
    #[field(type = "Select", label = "Status", options = "open\nclosed")]
    pub status: String,
    #[field(type = "Email", label = "Owner Email")]
    pub email: Option<String>,
    pub docstatus: ferris_core::DocStatus,
}
```

Rules the macro applies:

- The `struct` must have named fields.
- A `name` or a field marked `#[key]` is required.
- `#[field(type = "…")]` validates the fieldtype **at compile time**: an unknown
  name is an error, not a string nobody understands.
- Accepted field attributes: `type`, `label`, `options`, `default`, `reqd`,
  `read_only`, `hidden`, `depends_on`, `description`, `in_list_view`,
  `in_standard_filter`, `in_global_search`, `in_preview`, `bold`, `print_hide`,
  `report_hide`, `permlevel`, `unique`, `search_index`, `sort_options`,
  `allow_on_submit`, `no_copy`, `ignore_user_permissions`, `ignore_xss_filter`,
  and the presentation ones (`precision`, `max_length`, `placeholder`, …).
- If you do not declare `naming`, the default is
  `{first three letters in uppercase}-.#####`.

The expansion generates:

```text
struct limpio (sin los atributos #[field]/#[key])
fn __ferris_doctype_meta_ToDo() -> &'static DoctypeMeta   // OnceLock
impl ToDo { pub fn ferris_register_doctype() -> &'static DoctypeMeta }
impl Document for ToDo { … }        // CRUD, getters, setters, validate
impl ChildDocument for ToDo { … }   // parent/parentfield/parenttype/idx
```

The `OnceLock` is initialized on first use and calls
`ferris_schema::registry::register_doctype`. There is **no** need to call
anything in `main`: registration is lazy, and `Document::validate` or
`ToDo::naming_series()` force it.

## Compiled vs runtime-registered metadata

The three sources end in `ferris_schema::registry`:

| Source | When | How |
|---|---|---|
| `#[doctype]` | Compilation | Generates a literal `DoctypeMeta` and registers it on first use. |
| Builders | Startup or tests | `DoctypeMeta::new("Invoice", "Billing").field(..)` and `register_doctype`. |
| `doctypes/*.json` of a plugin | Load, install or `ferris migrate` | The host reads the world bundle, validates each `DoctypeMeta` and registers and applies it. |

`register_doctype` is idempotent: registering the same name twice stacks
nothing. A DocType **without** an entry in the registry can still be used by the
dynamic API (the engine accepts `ctx.meta = None`), but it loses declarative
validation, field permissions, virtuals and declared naming.

On top of that base, runtime customizations are applied **on top**:
`Custom Field` adds fields and `Property Setter` changes properties. The result
is the *effective* metadata, which is what each request sees and what is sent to
the Desk.

## Naming

The `name` is the primary key of the table. It is minted according to
`naming_type`, which is resolved once:

```rust
NamingType::resolve(explicit, &naming_series)
// explicit if present; otherwise: series if `naming_series` is not empty, UUID if it is
```

Before that, a matching **Document Naming Rule** takes priority over the DocType
declaration. And `BeforeNaming` can set the `name` directly, in which case the
engine only mints if the hook left it empty.

Full detail in [Naming](/conceptos/naming/).

## Permissions

`permissions = [ … ]` becomes `Vec<PermissionRule>`, and from there into the
engine's `PolicyStatement`s. Each rule is role × rights × DocType, with
`permlevel == 0` required to count as a document permission and `if_owner` as an
additional restriction.

A role that does not appear has no rights at all: **deny by default**. Detail in
[Permissions](/conceptos/permisos/).

## Flags that change behavior

| Flag | Effect |
|---|---|
| `is_submittable` | Enables `docstatus` 0→1→2 and the `Submit`/`Cancel`/`Amend` permissions. |
| `is_single` | A single document, named like the DocType, with no list. |
| `is_child_table` | Only embedded in a parent; no naming rules. The generated type exposes the `ChildDocument` accessors. |
| `is_tree` | Document with a hierarchy (nested set). |
| `is_virtual` | No table; the rows are served by a `VirtualDoctypeProvider`. |
| `track_changes` | Records every write in `tab_version`. Absent means `true`; `false` disables the history except on `is_submittable` DocTypes, which are always audited. See [History and retention](/operaciones/historial-y-retencion/). |
| `allow_rename` | Without this flag, `rename` returns `RenameNotAllowed`. |
| `allow_delete` | UI signal; the actual deletion is decided by the `Delete` permission. |
| `read_only` | The Desk offers neither create nor edit; the engine keeps serving the document. |
| `hidden` | Out of workspace lists and global search. |

## Submittable documents and `docstatus`

Each DocType table stores an integer `docstatus` column with three values:
`0` **Draft**, `1` **Submitted** and `2` **Cancelled**. That lifecycle only exists
in DocTypes that declare `is_submittable`; a document of a non-submittable
DocType always stays at `0` and should not show a status column or badge, nor
offer a filter by `docstatus`.

Submitting, cancelling and amending are **permissions** (`DocPerm`), not DocType
flags: without the `Submit`, `Cancel` or `Amend` permission the operation is
rejected. In addition, the engine rejects `submit` and `cancel` on a
non-submittable DocType even if the role has the permission.

A DocType's own `status` field is independent of `docstatus`: it describes the
business state (for example `Open`/`Closed`) and does not replace the submission
lifecycle. `amended_from` only makes sense on submittable DocTypes and points to
the cancelled document the amendment is born from.

The engine also validates the combination: neither an `is_single` DocType nor a
child table (`is_child_table`) can be submittable.

## Relationship with the table

```text
DocType "ToDo"  ──▶  tabToDo (name, owner, docstatus, creation, modified,
                            modified_by, amended_from, workflow_state,
                            <una columna por campo>)
                     └─ los campos `Table` van a su propia tabla hija
```

The table is created in two ways and both share a definition: `ferris migrate`
generates the migration, and the engine runs `ensure_table` on the first write.
Each declared field has its column (or its child table if it is `Table`); the
document is reconstructed from them, not from a JSON blob. The
[data model](/arquitectura/modelo-de-datos/) explains the schema and its
consequences for indexes and queries.

## How to check that it exists

Before using a DocType in code, it can be verified in the registry:

```rust
if let Some(meta) = ferris_schema::get_doctype("ToDo") {
    println!("{} campos, {} reglas", meta.fields.len(), meta.permissions.len());
}
```

And over HTTP, the payload the Desk consumes:

```bash
curl -s localhost:8000/api/doctype/meta/ToDo | jq '.fields[].fieldname'
```
