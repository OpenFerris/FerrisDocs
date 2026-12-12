---
title: Controllers and hooks
description: How to hook business logic into a document's lifecycle and where the limits are.
---

In Ferris you do not write a "controller" as a separate class: you register a
function in the hook registry specifying **DocType + point + priority**. The
engine runs it in the order described by
[lifecycle](/arquitectura/ciclo-de-vida/), whether the write came from the API or
from the typed CRUD.

## The pieces

```rust
pub type HookFn = Box<
    dyn Fn(&mut HookContext, &mut dyn DocumentHook)
        -> Pin<Box<dyn Future<Output = Result<()>> + Send>>
        + Send + Sync,
>;

pub struct HookRegistry { /* ... */ }
```

- **`HookContext`** — who and where: `doctype`, `docname`, `user`, optional
  `request_id` and a free `metadata` (`HashMap<String, Value>`).
- **`DocumentHook`** — the document itself: `get_field`, `set_field`, `docstatus`,
  `owner`, `is_new`, …
- **`HookPoint`** — when.
- **`HookFn`** — the function.

`ferris_core::hooks::Hook` also exists as a trait, but the registry stores
closures: a hook is registered with a function, not by implementing a trait.

## Registering

```rust
use ferris_core::hooks::{HookPoint, HookRegistry};
use ferris_core::Value;

HookRegistry::register_global(
    "ToDo".to_string(),
    HookPoint::BeforeInsert,
    Box::new(|_ctx, doc| {
        if doc.get_field("title") == Some(&Value::from("hook-me")) {
            doc.set_field("status".to_string(), Value::from("hooked"));
        }
        Box::pin(async { Ok::<(), ferris_core::Error>(()) })
    }),
    0,      // priority
    None,   // optional condition
);
```

- `register_global` adds an entry.
- `replace_global(tag, …)` replaces the entry for the same
  `(tag, doctype, point)`. That is what plugins and the dev-server use: without
  the tag, every reload would stack a copy and the hook would run twice.
- The **condition** is an `Fn(&HookContext, &dyn DocumentHook) -> bool` evaluated
  before the call. If it returns `false`, the entry does not run.

The order is **descending priority**; at equal priority, insertion order.

:::tip[Idempotency]
If the registry can run more than once in the same process (tests, hot reload,
repeated startup), use `replace_global` with a stable tag. `register_global` is
append-only: it adds a new entry without touching the others.
:::

## What can be written in a hook

The document the hook receives is `&mut dyn DocumentHook`, and what you write is
persisted: when it finishes, the engine reconstructs the `Value` from that map.
That is why the `Before*` points are the ones useful for computing fields.

```rust
// Normalize before schema validation looks at the field.
HookRegistry::replace_global(
    "normalize-email",
    "Contact".to_string(),
    HookPoint::BeforeValidate,
    Box::new(|_ctx, doc| {
        if let Some(email) = doc.get_field("email").and_then(Value::as_str) {
            doc.set_field("email".to_string(), Value::from(email.trim().to_lowercase()));
        }
        Box::pin(async { Ok::<(), ferris_core::Error>(()) })
    }),
    0,
    None,
);
```

### `Validate`

This is where business invariants go: "if `status == Paid`, `paid_at` cannot be
null", "the total must be the sum of the lines". Return
`Error::Validation(ValidationError::…)` and the write is aborted with `400`.

`BeforeValidate` exists to **fill in** what validation will require; `Validate`
is for **checking**. Confusing them produces a 400 the author does not
understand, because the missing field was going to be computed by the hook
itself.

### `BeforeSave`, `OnSubmit` and submit

`BeforeSave` runs before writing an update (also in the amend to draft).
`OnSubmit` runs after the submit is persisted, so the document is already the
stored truth. A **submit is a save**: before the transition `BeforeValidate`/
`Validate` run (and then `BeforeSubmit`), and after persisting `OnSubmit`,
`OnUpdate` and `OnChange` are emitted. A **cancel** emits `OnChange` after
`OnCancel`, because `docstatus` changes too.

```rust
HookRegistry::replace_global(
    "invoice-stamp",
    "Invoice".to_string(),
    HookPoint::OnSubmit,
    Box::new(|ctx, doc| {
        // A hook can read the context (user, docname) and write the document.
        doc.set_field("submitted_by".to_string(), Value::from(ctx.user.clone()));
        Box::pin(async { Ok::<(), ferris_core::Error>(()) })
    }),
    0,
    None,
);
```

:::caution[A post-hook does not roll back]
An error in a point after the write does not undo the row: it is already
committed. If you need a failure to abort, the hook must be `Before*`.
:::

## `BeforeNaming` and rename

`BeforeNaming` runs before the engine mints the `name`. If the hook writes
`name`, the engine respects it and mints nothing:

```rust
Box::new(|_ctx, doc| {
    let slug = doc.get_field("slug").and_then(Value::as_str).unwrap_or("doc");
    doc.set_field("name".to_string(), Value::from(slug.to_string()));
    Box::pin(async { Ok::<(), ferris_core::Error>(()) })
})
```

For rename there are two points, not one:

| Point | Context |
|---|---|
| `BeforeRename` | `docname` = **old** name; metadata `old_name` and `new_name`. |
| `AfterRename` | `docname` = **new** name; the same metadata. |

The document can only carry one name at a time, which is why both travel in
`HookContext.metadata` and not in the fields.

## Global hooks and the ambient user

`HookContext.user` is the `id` of the user of the operation, or **empty** if the
write was anonymous. An anonymous context declares itself as such; it is not
filled with `"Administrator"`, because that would give any global hook a
privileged author for a request nobody made.

A hook that needs the full user (roles, email) can use
`ferris_document::current_user()`, which returns the `Option<User>` of the
`with_user` scope the request runs in.

## Limits

- **There is no per-request state in the registry**: the registry is process-wide.
  If a hook needs request data, it goes in `HookContext.metadata`.
- **The registry is locked for reading and released before the `await`**, so a
  slow hook does not block other readers, but it does block the current
  operation.
- **`OnChange` runs at most once per save**, at document level. There is no
  per-field `on_change` metadata yet. An insert does not emit it (there is no
  previous state to compare); an update, a submit and a cancel do.
- **There are no per-field hooks** beyond the document points.
- **A hook that does I/O blocks the write**: the trait is not async per document,
  even though the future is; use the runtime carefully and do not hold
  `std::sync` locks across an `.await`.

## Server Script: the same hooks, declared as data {#server-script-los-mismos-hooks-declarados-como-dato}

A Rust hook is registered at startup and requires a recompile. For behavior an
administrator needs to change without touching the binary, the `Server Script`
DocType stores a **Rhai** script and the host installs it in the engine hooks. The
script is not a plugin or a user hook: it is one more row of the catalogue, and
its events are dispatched through the same registry and the same priorities as
any other hook.

### Events and order

| `event_type` | Engine point | Note |
|---|---|---|
| `Before Insert` | `BeforeInsert` | Insert, after `BeforeValidate` and before schema validation. |
| `After Insert` | `AfterInsert` | The insert is already written. |
| `Before Save` | `BeforeSave` | Edit; it is also installed on `BeforeInsert`. |
| `After Save` | `AfterSave` | Edit; it is also installed on `AfterInsert`. |
| `Before Submit` | `BeforeSubmit` | Before submit. |
| `After Submit` | `OnSubmit` | The engine has no separate `AfterSubmit`. |
| `Before Cancel` | `BeforeCancel` | Before cancelling. |
| `After Cancel` | `OnCancel` | Cancellation applied. |
| `Before Delete` | `BeforeDelete` | Before deletion. |
| `After Delete` | `OnTrash` | First post-delete point. The engine also emits `AfterDelete`, available to Rust/WASM hooks. |

Frappe treats `Before Save`/`After Save` as the wrapper of **every** write,
including creation; this engine emits distinct insert points and does not emit
`BeforeSave`/`AfterSave` on an insert, so the same script is also installed on
`BeforeInsert`/`AfterInsert`. It does not run twice in the same write: they are
different points of the same insert.

Several rows of the same `reference_doctype` and `event_type` run in `name`
order, and the next one sees the fields the previous one changed. The catalogue
only loads `enabled` rows with a non-empty `script`, has a cap of 1 000 rows and is
reloaded when a row is saved or deleted; an inherited invalid row is skipped with
a warning in the log, it does not take down the rest.

### What the script can do

The script receives `doc` (the document as a map) and has `get_value(field)`,
`set_value(field, value)`, `log(value)` and `abort(message)`. Direct assignment
(`doc.status = "closed"`) is also honored: when it finishes, the engine compares
the final map with the input one and persists the fields that changed. The
`Before*` points are the useful ones for computing or validating; the `After*`
points only observe what is already stored.

There is no database, network, files, imports or runtime for the script. The
limits are those of the sandbox: 256 KiB of source, 1 000 000 operations, call
depth 32, 1 MiB of string, 2 s of wall clock and 1 000 log lines per execution.

### Aborting, failing and validating on save

- `abort("reason")` stops the write and returns `400`, just like an invalid
  result or an exhausted limit.
- An error in a `Before*` point aborts the operation; a failure after the write
  does not revert the row (it is already committed).
- The syntax is validated **when the row is saved**, with the same parser and the
  same list of forbidden symbols as execution: an error is a `400` on save, not on
  the next write of the document. A disabled row is not validated and an empty
  script is a required field.
- An unresolved function is still an execution error: the parser cannot prove
  that it exists.

### Permissions

Creating or editing a `Server Script` requires `System Manager`. An event script
mutates the document the engine hands it with the hook's authority: it does **not**
receive a user, does not check field permissions and cannot read anything that is
not in that document. That is why authorship is administrator-level.

The other `script_type`, `API`, is not a hook: it is published as
`/api/method/script.<script_name>` and goes through the normal `/api/method`
pipeline, with its authorization, its CSRF and its limits; the script receives
`params` and returns a JSON value.

The detail of events, limits, examples and the browser's `Client Script` is in
[scripts](/guias/scripts/).

## Forwarding to WASM

Plugins do not register `HookFn` in Rust: the host registers **one global hook
per `(doctype, point)`** with the tag `ferris-plugin`, which translates the point
into a kebab-case event and calls the guest's `doctype-event`. The `Before*`
points are synchronous: if the guest returns an error, the write is aborted. The
post-hooks only observe.

A plugin that writes to its own DocType can ask for the event not to be forwarded
to it (`docstore::write-no-events`), which enables
`HookContext::suppress_events` and avoids the reentrancy loop without silencing
the other global hooks.

The full point → event table is in
[lifecycle](/arquitectura/ciclo-de-vida/#cómo-se-reenvía-a-wasm).
