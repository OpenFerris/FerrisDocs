---
title: DocStatus
description: The three states of a document, their legal transitions and how they are stored in the database and in JSON.
---

`docstatus` expresses where a document is in its lifecycle. It is Ferris's
representation of the same Frappe concept, with the same numeric values.

## The three states

```rust
pub enum DocStatus {
    Draft = 0,
    Submitted = 1,
    Cancelled = 2,
}
```

`ferris_core::hooks::DocStatus` serializes in lowercase (`"draft"`,
`"submitted"`, `"cancelled"`) and exposes `as_i64()` / `from_i64()`.

`from_i64` returns `Option<Self>`: a value other than 0, 1 or 2 is `None`, it is
not mapped to the closest state. A corrupted `docstatus` must be noticed.

## Valid transitions

`can_transition_to` defines exactly three edges:

```text
Draft ──submit──▶ Submitted ──cancel──▶ Cancelled
  ▲                                        │
  └──────────────amend─────────────────────┘
```

In code:

```rust
matches!(
    (self, target),
    (Draft, Submitted) | (Submitted, Cancelled) | (Cancelled, Draft)
)
```

There is no `Draft → Cancelled`, no direct `Submitted → Draft`, and no
`Cancelled → Submitted`. Any other combination is
`ValidationError::Invalid("invalid transition …")`.

## What "submitted" means

A DocType only has a lifecycle if it declares `is_submittable`. In one that does
not, the `docstatus` column exists anyway, but the transitions are not part of the
business model and the `Submit`/`Cancel` permissions are not granted (the
`DocPerm` translation removes them when the DocType is not submittable). The
engine does not check the flag on its own: the permission grant is what enforces
it, and `System Manager` bypasses that.

A submitted document is the recorded truth of a transaction: it cannot be
deleted, and it can only be edited in fields marked `allow_on_submit`. A
cancelled one is blocked entirely.

## Submit and cancel

`DocumentEngine::set_docstatus` is a single transaction:

```text
read row
  → can_transition_to(target)
  → enforce_workflow (si el DocType tiene workflow registrado)
  → permiso Submit | Cancel | Amend
  → hook BeforeSubmit | BeforeCancel | BeforeSave
  → persist (data + docstatus + modified + modified_by)
  → record_version(Submit | Cancel | Update)
  → hook OnSubmit | OnCancel | AfterSave
```

Details that matter:

- The permission is checked **after** the transition and the workflow, so a
  workflow that does not allow the action wins over a role that would allow it.
- `modified` is stamped just like in any other save, so a transition does not
  leave the mark stale.
- The read and the write happen in the **same** transaction, so a concurrent
  write is not lost between them.
- The version is recorded inside the same transaction, with the same `WriteSink`.

## Amend

Amend is not an in-place transition: it is a **copy** that is born as a draft.

```text
get_for(source, Permission::Amend)
  → copiar el documento
  → borrar name y SYSTEM_FIELDS (owner, creation, modified, modified_by)
  → docstatus = 0
  → name = NAME-1 (o el siguiente libre)
  → amended_from = NAME, si el DocType declara ese campo
  → create(...)   // vuelve a pasar por naming, validación y hooks
```

Consequences:

- The owner of the copy is whoever performs the amend, not the original owner.
- The chain stays readable: `INV-0001 → INV-0001-1 → INV-0001-1-1`.
- A deleted amend number is **not** reused.
- `Permission::Amend` is required on the source document, not just `Read`.

## Post-submit lock {#bloqueo-post-submit}

`guard_update_after_submit` runs on every update, before authorizing:

```text
cancelled  → cualquier campo no interno modificado = 400
submitted  → solo campos con allow_on_submit = true pueden cambiar
draft      → sin restricciones
```

The fields the engine stamps (`owner`, `creation`, `modified`, `modified_by`,
`name`, `docstatus`) never count as a "user change", so a save that only updates
`modified` does not trigger the lock.

If no metadata is available, it cannot be proven that a field is
`allow_on_submit`, and the conservative result is to **reject** every change on a
post-submit document.

## `docstatus` is not a payload field

On insert, the body can only carry `docstatus` if it is `0` or `"draft"`. Any
other value is:

```text
400 `docstatus` transitions are a workflow action, not a payload field (got …)
```

The reason is security: accepting `"submitted"` in the body would create an
already submitted row without going through any permission check or
`can_transition_to`.

On update, the body's `docstatus` is compared with the stored one and rejected if
it differs. Sending the same value is the no-op it is.

## Representation on disk and in JSON

There are two representations of the same value:

| Place | Form |
|---|---|
| `docstatus` column | `SMALLINT` (`0`, `1`, `2`), `NOT NULL DEFAULT 0` |
| Document in JSON (API, hooks and plugins) | Word: `"draft"`, `"submitted"`, `"cancelled"` |

```sql
-- en disco
SELECT name, docstatus FROM tabInvoice WHERE docstatus = 1;
```

Both come from the same value: the document reconstructed from columns exposes
the word to the outside. Filtering by the column is the right thing for lists and
counts: it has an index (`idx_docstatus`).

## Permissions per action

The three lifecycle actions have their own permission in `DocPerm`, and none is
implied by another:

| Action | Permission | Note |
|---|---|---|
| Submit | `submit` | Only if the DocType is submittable. |
| Cancel | `cancel` | Only if the DocType is submittable. |
| Amend | `amend` | Checked on the **source** document. |

`Permission::Manage` in a `DocPerm` row means `read && write && delete` (in the
row), not "all rights". In an installed policy, by contrast, `Manage` expands to
every action. The difference is fixed by a test, because confusing them would turn
a three-right rule into a thirteen-right one.

The owner shortcut grants `Read`, `Write` and `Amend` on one's own document, but
**never** `Submit`, `Cancel`, `Delete`, `Import` or `Export`.

## Typical errors

| Situation | Error |
|---|---|
| `Draft → Cancelled` | `ValidationError::Invalid("invalid transition …")` |
| Deleting a submitted document | `"Submitted Record cannot be deleted. You must Cancel it first."` |
| Editing a locked field | `"`x` cannot be changed on a submitted document (allow_on_submit = false)"` |
| Editing a cancelled document | `"`x` cannot be changed on a cancelled document"` |
| Submitting without permission or outside the workflow | `AuthzError::PermissionDenied`, `WorkflowError::InvalidTransition` or `ConditionNotMet` |

## Interaction with workflows

If the DocType has a `Workflow`, `set_docstatus` is not enough: the
workflow decides whether the action is legal for the caller's roles and the
current state must advertise the matching capability (`submit`, `cancel` or
`amend`). The resulting state must declare exactly the requested `doc_status`.
If the workflow says the transition lands in draft, it cannot be used to reach
submitted. Detail in [Workflows](/conceptos/workflows).
