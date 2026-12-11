---
title: Your first DocType
description: Declare a DocType, register it, migrate, do CRUD through the API and open it in the Desk with minimal permissions.
---

A **DocType** is the modeling unit of Ferris: a name, a module, a list of fields,
permissions and a handful of flags (`is_submittable`, `is_single`,
`is_child_table`, …). The document engine and the Desk work on that declaration;
there are no hand-written forms or SQL.

There are two ways to declare it:

1. **Metadata in Rust** with `DoctypeMeta`/`FieldMeta` (or the `#[doctype]`
   macro), for the code of a native crate.
2. **Files of a WASM app**, `plugins/<app>/doctypes/*.json`, for the project that
   `ferris new` creates.

## Path 1: metadata in Rust

```rust
use ferris_schema::builders::RolePermission;
use ferris_schema::{DoctypeMeta, FieldMeta};

pub fn task_meta() -> DoctypeMeta {
    DoctypeMeta::new("Task", "Projects")
        .description("Una tarea asignable a una persona.")
        .title_field("subject")
        .naming_series("TASK-.#####")
        .allow_delete()
        .field(
            FieldMeta::data("subject")
                .label("Asunto")
                .required()
                .in_list_view(),
        )
        .field(FieldMeta::select("status", "Open\nWorking\nDone"))
        .field(FieldMeta::date("due_date").label("Vence"))
        .field(FieldMeta::link("project", "Project").label("Proyecto"))
        .permission(
            RolePermission::new("Projects User")
                .read()
                .write()
                .create(),
        )
        .permission(
            RolePermission::new("System Manager")
                .read()
                .write()
                .create()
                .delete(),
        )
}
```

Registering it is idempotent and safe on every boot or reload:

```rust
pub fn register() {
    ferris_schema::registry::register_doctype(task_meta());
}
```

It overwrites the same key if it already exists. The physical table is not
created here: the engine materializes it the first time the DocType is touched.

:::note[`#[doctype]` macro]
You can annotate a struct with `#[doctype(name = "Task", module = "Projects", …)]`
and `#[field(...)]` per field. The macro emits the same `DoctypeMeta` and
validates the fieldtype at compile time: `type = "Dat"` does not compile.
:::

## Path 2: metadata of an app

`ferris new` does not declare DocTypes in `describe()`: it writes
`plugins/<app>/doctypes/Task.json` and lets the host read it and apply it. The
file is the complete `DoctypeMeta` JSON:

```json
{
  "name": "Task",
  "description": "Una tarea asignable a una persona.",
  "title_field": "subject",
  "allow_rename": true,
  "allow_import": true,
  "allow_export": true,
  "fields": [
    { "fieldname": "subject", "fieldtype": "Data", "reqd": true, "in_list_view": true },
    { "fieldname": "status", "fieldtype": "Select",
      "options": "Open\nWorking\nDone", "default": "Open", "in_list_view": true },
    { "fieldname": "due_date", "fieldtype": "Date", "in_list_view": true }
  ]
}
```

The folder is applied with `ferris migrate`, `ferris app install` or `ferris site
install-app`; `serve` validates it at boot and `ferris dev` reapplies it on every
reload. The file name is informative: the `name` is what counts. An unknown
`fieldtype`, a duplicate or reserved DocType, or invalid JSON aborts the whole
bundle before registering anything.

`DoctypeMeta`'s `impl Default` leaves the `allow_*` flags closed and the naming
at `TASK.#####` except for `is_single`. To control permissions, naming or flags,
add the corresponding fields to the JSON; the complete format is in
[apps on disk](/configuracion/apps/#metadata-en-archivos).

## Migrate

```bash
ferris migrate
```

It applies schema migrations and the customizations exported by each app. A new
DocType does not need a hand-written migration —its table is created lazily on
first access— but migrating leaves the rest of the schema ready.

## CRUD through the API

Log in and save the cookie and the CSRF token:

```bash
curl -s -c cookies.txt -D headers.txt -X POST \
  http://localhost:8000/api/auth/login \
  -H 'Content-Type: application/json' \
  -d '{"username":"admin@local","password":"ferrisAdmin123"}'

CSRF=$(awk 'tolower($1)=="x-csrf-token:"{print $2}' headers.txt | tr -d '\r')
```

Create:

```bash
curl -s -b cookies.txt -X POST http://localhost:8000/api/resource/Task \
  -H 'Content-Type: application/json' -H "X-CSRF-Token: $CSRF" \
  -d '{"subject":"Revisar el README","status":"Open","due_date":"2026-12-01"}'
```

Read and list:

```bash
curl -s -b cookies.txt http://localhost:8000/api/resource/Task/TASK.00001

curl -s -b cookies.txt -X POST \
  http://localhost:8000/api/resource/Task/list \
  -H "Content-Type: application/json" \
  -H "X-CSRF-Token: $CSRF" \
  -d '{"limit_page_length":20,"order_by":"modified desc"}'
```

Update and delete:

```bash
curl -s -b cookies.txt -X PUT \
  http://localhost:8000/api/resource/Task/TASK.00001 \
  -H "Content-Type: application/json" \
  -H "X-CSRF-Token: $CSRF" \
  -d '{"status":"Done"}'

curl -s -o /dev/null -w '%{http_code}\n' -b cookies.txt -X DELETE \
  http://localhost:8000/api/resource/Task/TASK.00001 \
  -H "X-CSRF-Token: $CSRF"
```

A `POST` answers `201` with the created document; the `DELETE` answers `204`. The
details of filters and pagination are in [resources](/api/recursos/).

## See it in the Desk

The list lives at `/desk/{module}/{doctype}` and the document one segment below:

- `http://localhost:8000/desk/Projects/Task`
- `http://localhost:8000/desk/Projects/Task/TASK.00001`

If the module does not appear in the grid, check that the DocType is registered
and that you have `Read`; the Desk only offers what the metadata and the
permissions allow.

## Minimal permissions

With no rule declared, the base policy only grants `System Manager`
(`Policy::default_document_permissions`): **a DocType without permissions is not
public**, it is invisible to the rest of the roles.

- In Rust metadata, add `.permission(RolePermission::new(...))` per role.
- In a WASM app, the `doctypes/*.json` JSON accepts the `permissions` list; the
  Desk builder (`PUT /api/doctype/permissions/{doctype}/manage` or
  `/api/authz/role-permissions`) writes `DocPerm` rows and reinstalls the policy
  without a restart.
- `if_owner()` restricts to the documents whose `owner` is the caller.
- `permlevel(n)` protects specific fields; level 0 is the document.

:::caution[Check with a real user]
An `admin@local` with `System Manager` can do everything and proves nothing. Test
with an account of the role you declared; a `403` means the rule is missing.
:::

Next: [permissions](/conceptos/permisos/) and
[API errors and permissions](/api/errores-y-permisos/).
