---
title: Document lifecycle
description: The 20 hook points, their exact order in each operation and how they are forwarded to a WASM plugin.
---

The engine has **a single write path** for typed and dynamic CRUD, so the hook
order lives in `ferris-document/src/engine/support/hooks.rs` and not in each
caller: two copies would disagree the first time someone added a point.

## The 20 `HookPoint` variants

`ferris_core::hooks::HookPoint` declares 20 variants. `as_str()` returns the
snake_case spelling, exactly the one serde produces (there is a test that keeps
them equal).

| Point | When |
|---|---|
| `BeforeNaming` | Before the engine mints the `name`; a controller can set it. Insert only. |
| `BeforeValidate` | Before schema validation; can fill fields the validator would require. |
| `Validate` | Business validation, after schema validation. |
| `BeforeInsert` | After `BeforeValidate` and **before** schema validation; whatever it writes is what gets validated and stored. |
| `AfterInsert` | After the `INSERT`, on the already persisted document. |
| `BeforeSave` | Before writing an update (and before an amend to draft). |
| `AfterSave` | After writing the update. |
| `OnUpdate` | After any row write; it is emitted on insert, update and submit. |
| `BeforeSubmit` | Before moving to `docstatus = 1`. |
| `OnSubmit` | After persisting the submit. |
| `BeforeCancel` | Before moving to `docstatus = 2`. |
| `OnCancel` | After persisting the cancel. |
| `BeforeDelete` | Before the `DELETE`. |
| `OnTrash` | After the deletion is committed, with the document removed in memory. |
| `AfterDelete` | After `OnTrash`; Frappe's `after_delete`. |
| `BeforeUpdateAfterSubmit` | Editing an already submitted document, before writing. |
| `OnUpdateAfterSubmit` | That same edit, after writing. |
| `OnChange` | Some non-internal field changed; at most once per save. |
| `BeforeRename` | Before moving the primary key. |
| `AfterRename` | After moving it. |

## Order on insert

```text
Create (permiso)  →  permisos de campo  →  rechazo de campos virtuales
  →  BeforeNaming  →  acuñar name  →  docstatus = draft  →  owner de sesión
  →  BeforeValidate  →  BeforeInsert  →  validate(esquema)  →  Validate
  →  INSERT  →  AfterInsert  →  OnUpdate
```

Two details of the order deserve an explanation. **Authorization comes first**:
`Permission::Create` is a DocType-level permission, it needs neither the body nor
the owner, and checking it before any hook prevents a caller without permission
from running a `BeforeNaming` (hooks have effects) or from telling a 400 from a
403 based on the shape of the payload. **The field check comes after**:
`apply_field_permissions_write` removes the fields the caller cannot write and
hashes `Password` fields before naming, hooks or the `INSERT` see them.

`BeforeInsert` runs before schema validation, like Frappe's `before_insert`: a
controller can fill or fix a field that the validator would otherwise reject.
`Validate` comes after the schema, so that a business hook cannot hide an
undeclared or mistyped field.

`docstatus` is not a payload field: a new document always enters as `draft`.
Sending `"submitted"` is a `400`; sending `0` or `"draft"` is accepted as the
no-op it is (the amend copy uses it).

An insert **does not** emit `OnChange`: there is no previous state to compare
against. It is a deliberate divergence from Frappe, which fires the change when
the first value is assigned; the persisted state is the truth and the other write
hooks do see it.

## Order on update

```text
leer fila (owner y creation del stored)  →  rechazar system fields  →  permisos de campo
  →  merge  →  guard_update_after_submit  →  Write (permiso)
  →  BeforeValidate  →  validate  →  sello modified/modified_by
  →  Validate  →  BeforeSave
  →  [BeforeUpdateAfterSubmit]  →  UPDATE  →  versión
  →  AfterSave  →  OnUpdate  →  [OnUpdateAfterSubmit]  →  [OnChange]
```

The brackets are conditional: `BeforeUpdateAfterSubmit` and
`OnUpdateAfterSubmit` only run if the document **was already** submitted and
some non-internal field actually changed; `OnChange` runs once if anything
changed, because today there is no per-field `on_change` metadata. The "was
already submitted" state is read from the stored document, never from the merged
map: a body cannot choose whether it participates in the post-submit lifecycle.
`owner`, `creation` and `docstatus` are rejected if the body tries to move them:
they are not overwritten silently, because an explicit `400` prevents the caller
from believing it transferred ownership.

## Submit, cancel and amend

`set_docstatus` is a single transaction: it reads the row, checks the
transition, applies the workflow, authorizes, runs the `Before*` hooks, writes
with the `modified` stamp, records the version and runs the later hooks.

```text
read  →  can_transition_to  →  enforce_workflow  →  Submit|Cancel|Amend (permiso)
submit:  BeforeValidate  →  validate  →  Validate  →  BeforeSubmit
cancel:  BeforeCancel
  →  persist + modified + versión
submit:  OnSubmit  →  OnUpdate  →  OnChange
cancel:  OnCancel  →  OnChange
```

A submit is a save: it validates again before the transition, so a document a
`save` would reject cannot be submitted either, and the `OnUpdate`/`OnChange`
listeners see the submission in addition to the edits. A cancel changes
`docstatus`, so it also emits `OnChange`.

**Amend** is not an in-place transition: `DocStore::amend` reads the original
with `Permission::Amend`, deletes `name` and the `SYSTEM_FIELDS`, computes the
next name `NAME-1`, `NAME-2`, … and performs a normal `create`. It goes through
the whole insert path again (explicit naming, validation, hooks) and is born as a
draft.

## Delete

```text
read  →  rechazo si docstatus == 1  →  Delete (permiso)  →  BeforeDelete
  →  DELETE + cascada (share, version, comment, like)  →  tombstone de versión
  →  commit  →  OnTrash  →  AfterDelete
```

A submitted document is not deleted: it must be cancelled first, with the same
message as Frappe (*"Submitted Record cannot be deleted. You must Cancel it
first."*). `OnTrash` and `AfterDelete` run **after** the commit, with the document
in memory; everything else happens inside the transaction and is rolled back if
anything fails. Bulk deletion (`data::apply` / `DocumentEngine::apply`) runs
those same two points when the batch is confirmed: there is no silent delete
through the batch door.

## Hooks that do not exist (on purpose)

Frappe has `autoname`, `db_insert` and `db_update` as controller methods. Ferris
does not declare them: naming is metadata (`NamingType`: series, field,
expression, UUID…) and the physical `INSERT`/`UPDATE` belongs to the engine. An
external data source hooks in through `VirtualDoctypeProvider`, whose
`create`/`update` methods are the ones that write to its store; in that case the
provider is the authority, not an empty engine hook.

## Rename

```text
read  →  Write (permiso)  →  comprobar que el destino no existe
  →  BeforeRename(old_name, new_name)  →  UPDATE name + data + modified
  →  mover tab_version y tab_share  →  AfterRename(old_name, new_name)
```

Everything in one transaction. `tab_version` and `tab_share` move with the key;
comments and likes do **not** move: it is a visible limitation instead of leaving
a dangling reference silently. Both names travel in `HookContext.metadata`
(`old_name`, `new_name`), because the document can only carry one:
`run_hooks_with_metadata` is the form that allows it and `run_hooks` remains the
usual one.

## Registry and priority

`HookRegistry` keeps a `HashMap<String, Vec<HookEntry>>` per DocType. `execute`
runs the local entries; `execute_global` runs the process-wide registry
(`HookRegistry::global()`), which is the one used by the engine, the API and the
plugins. The order is **descending priority** and, at equal priority, insertion
order. `register_tagged`/`replace_global` replace the entry for the same
`(tag, doctype, point)` instead of stacking another copy: that is what the
dev-server needs when reloading a plugin. The registry guard is released
**before** awaiting the hook future, so execution is `Send` and no lock is held
across an `.await`.

## `DocumentHook`

Hooks do not receive the typed `struct`, but a trait:

```rust
pub trait DocumentHook: Send + Sync {
    fn doctype(&self) -> &str;
    fn name(&self) -> &str;
    fn get_field(&self, field: &str) -> Option<&Value>;
    fn set_field(&mut self, field: String, value: Value);
    fn get_fields(&self) -> &HashMap<String, Value>;
    fn is_new(&self) -> bool;
    fn docstatus(&self) -> DocStatus;
    fn set_docstatus(&mut self, status: DocStatus);
    fn owner(&self) -> &str;
    fn set_owner(&mut self, owner: String);
    fn modified_by(&self) -> &str;
    fn set_modified_by(&mut self, user: String);
}
```

The engine implements it with `MapDocument`, a map of fields. A hook can read and
write the document, and whatever it writes is persisted because the engine
reconstructs the `Value` from that map when it finishes.

## How it is forwarded to WASM {#cómo-se-reenvía-a-wasm}

`ferris-wasm/src/store/hooks.rs` registers **one global hook per
`(doctype, point)`** with the tag `ferris-plugin`, which translates the point
into a kebab-case event and calls the guest's `doctype-event`:

| Operation | Events, in order |
|---|---|
| insert | `before-naming`, `before-validate`, `before-insert`, `validate`, `created`, `on-update` |
| update | `before-validate`, `validate`, `before-save`, `before-update-after-submit`, `after-save`, `on-update`, `on-update-after-submit`, `on-change` |
| submit | `before-validate`, `validate`, `before-submit`, `submitted`, `on-update`, `on-change` |
| cancel | `before-cancel`, `cancelled`, `on-change` |
| trash | `before-delete`, `trashed`, `after-delete` |
| rename | `before-rename`, `after-rename` |
| amend (to a draft) | `before-save`, `after-save` |

The **pre-write** points (`BeforeNaming`, `BeforeValidate`, `Validate`,
`BeforeInsert`, `BeforeSave`, `BeforeSubmit`, `BeforeCancel`,
`BeforeUpdateAfterSubmit`, `BeforeDelete`, `BeforeRename`) are delivered
synchronously: if the guest returns an `error`, the write is aborted and the
error is translated to its framework type (422 validation, 403 permission,
409 conflict, …). The rest only observe; an error from them does not revert the
already written row and becomes `JobError::Failed`.

**Anti-reentrancy.** `EngineContext::suppress_events` marks the context and the
plugin hook skips the dispatch. It is enabled by `docstore::write-no-events` on
the Rust host and, from the guest, by the explicit
`data::write-disposition.silent` disposition in `create`, `update`, `upsert` and
`delete` (WIT 16); the other global hooks (tags, integrations) keep running.
