---
title: Lifecycle
description: The contract's twenty points, which ones abort the write, the durable outbox of the after-* points, hooks.json and the installation hooks.
---

When a document changes, the engine walks its lifecycle points. There are two
ways to react: the `doctype-event` export of the app that **owns** the DocType and
an entry in `hooks.json`, which can subscribe to any DocType.

```wit
export doctype-event: async func(
    event: string,
    doctype: string,
    name: string,
    data: string,
) -> result<_, error>;
```

`data` is the document in canonical JSON (sorted keys), the same shape that
`data::get` returns. `name` can be the empty string at the points before naming.
The app receives the events of **its** DocTypes, not another app's.

## The twenty events

| `event` | Does it abort the write? | Does the host emit it? |
|---|---|---|
| `before-naming` | yes | yes |
| `before-validate` | yes | yes |
| `validate` | yes | yes |
| `before-insert` | yes | yes |
| `created` | no | yes |
| `before-save` | yes | yes |
| `after-save` | no | yes |
| `on-update` | no | yes |
| `before-submit` | yes | yes |
| `submitted` | no | yes |
| `before-cancel` | yes | yes |
| `cancelled` | no | yes |
| `before-update-after-submit` | yes | yes |
| `on-update-after-submit` | no | yes |
| `on-change` | no | yes |
| `before-delete` | yes | yes |
| `trashed` | no | yes |
| `after-delete` | no | yes |
| `before-rename` | yes | yes |
| `after-rename` | no | yes |

## Order per operation

```text
insert  before-naming → before-validate → before-insert → validate → created → on-update
update  before-validate → validate → before-save → before-update-after-submit
        → after-save → on-update → on-update-after-submit → on-change
submit  before-validate → validate → before-submit → submitted → on-update → on-change
cancel  before-cancel → cancelled → on-change
trash   before-delete → trashed → after-delete
rename  before-rename → after-rename
amend   before-save → after-save
```

Three consequences that often surprise:

- **A `create` does not emit `after-save`.** It walks its earlier points, then
  `created` and `on-update`; it does not emit `on-change` either, because there is
  no previous state to compare.
- **An `update` does not emit `created`.** It emits `after-save` and `on-update`,
  and if the document was submitted, also `before-update-after-submit` and
  `on-update-after-submit`.
- **A submit is a save.** It validates again before the transition and emits
  `on-update` and `on-change`; a cancel emits `on-change`.

## Synchronous and durable points {#puntos-síncronos-y-duraderos}

The ten points that abort (`before-naming`, `before-validate`, `validate`,
`before-insert`, `before-save`, `before-submit`, `before-cancel`,
`before-update-after-submit`, `before-delete`, `before-rename`) are delivered
**inline**: your app decides before the row is written. "Inline" describes the
order, not the signature: `doctype-event` is `async func` and the host awaits it;
a returned `error` aborts the write.

The rest observe a write that already happened. Each one is written as a row in
`app_event_outbox` **before** delivery is attempted, so it survives a restart, a
reload and a trap. The drain claims the row atomically (`pending → delivering`),
delivers it to an instance of the app and records the result:

| State | Meaning |
|---|---|
| `pending` | durable, waiting for its `next_attempt_at` |
| `delivering` | claimed by a drain |
| `delivered` | the guest accepted it |
| `dead` | attempts exhausted; it can be reprocessed |
| `failed` | unrecoverable: the identity stored in the row cannot be decoded |

Acceptance is **unlimited**: an enqueue never discards the event of an already
confirmed write. The limits are on delivery, not on admission: one batch per app
and pass, a maximum of `delivering` rows per app and a backlog warning. A failure
is retried with backoff and, after the maximum number of attempts, moves to `dead`
with its `last_error` queryable. It is not lost silently.

With an instance pool, a row is delivered **exactly once**, but two instances can
deliver events of the same app out of order. A guest that needs per-document order
must key its own rows; the outbox guarantees exactly-once, not per-app FIFO.

In `data::apply`, the `after-*` points of all operations are collected and
delivered **once, after the commit**. A reverted batch does not emit the event of
a row that does not exist.

## Aborting a write

At a point that aborts, returning an `error` cancels the operation and the host
propagates the variant's status:

| Returned variant | Status |
|---|---|
| `validation-failed` | 422 |
| `permission-denied` | 403 |
| `not-found` | 404 |
| `conflict` | 409 |
| `rate-limited(seconds)` | 429 |
| `timeout` | 504 |
| `internal` | 500 |

```text
func doctype-event(event, doctype, name, data):
    if event == "validate" and doctype == "Nota":
        doc = parse_json(data)
        if trim(doc["titulo"]) == "":
            return error.validation-failed("the title is required")
    return ok
```

A trap (uncaught exception, CPU deadline exhausted) is not an `error`: it is a
host failure and is reported as 500 without a guest message. Do not use
exceptions to validate.

A `validate` hook may read the same DocType (`data::list`) and return
`conflict` when a natural key already exists. It sees the document but cannot
rewrite it in flight; use `patch` if a field must be computed. A Client Script
can improve the form, but the server hook is the rule.

## `write-disposition`: write without re-entering

An app that reacts to its own DocType and writes to it would call itself.
`data::write` carries the explicit decision:

```wit
enum write-disposition {
    emit-events,  // validates and enqueues the later points
    silent,       // persists and stamps, without re-entering the app's handlers
}
```

`silent` does not disable other apps' events or the host's: it only stops **this**
app from re-entering its own event. It is honoured in `create`, `update`,
`upsert`, `delete`, `submit` and `cancel` of `data::write` and in every op of
`data::apply`.

## Document hooks {#hooks-de-documento}

An app can subscribe to events of DocTypes that are not its own — including the
framework's — with `hooks.json`, at the root of its world:

```json
{
  "doc_events": {
    "Sales Invoice": {
      "validate": ["mi-app.factura.validar"],
      "on_submit": ["server_script:Post Invoice"]
    }
  },
  "scheduler": {
    "daily": ["mi-app.tareas.limpiar"],
    "0 3 * * *": ["mi-app.tareas.noche"]
  },
  "patch": {
    "Sales Invoice": ["mi-app.factura.derivar"]
  }
}
```

- The event key is the `snake_case` name of the engine point (`before_insert`,
  `validate`, `before_save`, `after_save`, `before_submit`, `on_submit`,
  `before_cancel`, `on_cancel`, `on_trash`, `after_delete`, …). A DocType that
  does not exist or a key the engine does not emit is a load error, not a no-op.
- An `app.module.function` handler must be a **method published** by the app in
  `describe()`. The host invokes it with the same dispatcher as `/api/method` and
  passes `{event, doctype, name, user, is_new, docstatus, doc, request_id?,
  context?}`. A method error aborts the write. The method sees the document but
  **does not rewrite fields in flight**: to transform the row in the same write,
  use the `patch` table, which does receive the mutable document, or write the row
  yourself.
- A `server_script:<name>` handler is only **validated**: the row exists (in the
  bundle or already stored) and is wired from its own `doctype_event`. The host
  does not register a second hook, so the script does not run twice.
- `scheduler` accepts published methods, never `server_script:`. Each entry is
  registered as a `schedules` row with a deterministic id `(app, handler,
  cadence)`, the default queue and the app's tags; the tick enqueues a job that
  runs under `app:<name>`. Reinstalling does not duplicate and removing the entry
  prunes it. The details are in
  [jobs and scheduler](/guias/trabajos-y-scheduler/#scheduler-declarado-en-hooksjson).

### Handler identity

The handler runs with the **full user of the write** — the HTTP one or the
principal the worker resolved for a job (`created_by`) — with its roles, not with
a bare id or an anonymous default. An anonymous write runs the handler as a guest
and the engine applies its normal policy. A job principal that no longer exists
fails the job with a typed error; it does not degrade to guest. The host also
attributes the app and the `job_id` to the audit context.

### Minimum pool for hooks {#pool-mínimo-para-hooks}

A `doc_events` or `patch` handler runs **inside** a write and can re-enter the
app. Startup raises its pool to a minimum of **two instances** (without lowering a
larger override); if a re-entrant call finds none free, it answers `503
plugin-busy` instead of waiting for the busy store. The details are in
[asynchrony and threads](/apps/async-y-hilos/#pool-de-instancias-por-app).

### Write auditing

In a server process, the host installs a global observer that leaves one `Audit
Event` row per confirmed insert/update/submit/cancel/trash, with actor, app,
DocType, name, action and `request_id`/`job_id`. It writes it as the system, so the
request body does not choose those values; it is append-only and a `silent` write
also leaves a trace. The details are in
[security](/operaciones/seguridad/#auditoría-de-escrituras).

### Derived fields with `patch`

`patch` associates a DocType with published methods that compute fields before
validating. The host registers a hook in `before_validate` with priority 100: it
calls the method with the same parameters as a doc event (with `event: "patch"`)
and expects a JSON object `{field: value}`.

The object is validated **whole** before touching the document: no system fields
(`name`, `owner`, `docstatus`, `creation`, `modified`, `modified_by`,
`amended_from`) and no field the DocType does not declare. An invalid value or a
method error aborts the write with the typed error, without persisting a
half-patched document. Then the engine runs its normal validation, so the derived
value is still subject to `reqd`, types, Links and permissions.

It runs on every write that goes through the engine: the Desk's generic form,
`/api/resource`, the bulk import of `/api/data/*`, `data::apply` and the jobs
that write with `DocStore`. It does not run on a raw SQL import or on
`rename`/`delete`, which do not go through that point. A `server_script:` is not
valid as a patch: the script row is wired in its own event and cannot return an
object of fields.

Each hook is registered with a tag `(app, doctype, event, handler)`, so a restart,
a reinstall or a reload replaces its entry instead of stacking another copy. A
handler that disappears from `hooks.json` stops being installed on the next
startup; it is not unregistered live.

`hooks.json` is validated against the already published component: a method the
app does not declare aborts the load and leaves the app unpublished. In `ferris
dev` a reload reapplies the bundle and rewires the hooks against the live
registry.

## Fixtures: create by default

`fixtures/*.json` is applied when installing into a site, when migrating and when
`serve` starts. The grouped form accepts `"mode": "create" | "upsert"`:
**`create` is the default** and does not touch an existing row, while `upsert` is
the opt-in for reference data that must follow the file. The flat form (an array)
cannot declare a mode and always creates. An unknown `mode` is a load error. The
examples and the format are in
[apps on disk](/configuracion/apps/#fixtures-create-por-defecto).

## Installation hooks

Besides document events, the host calls `handle-request` with three reserved
route ids when the app is installed, migrated or uninstalled:

| Route id | When | Identity |
|---|---|---|
| `app-install` | after copying the world in `ferris app install` / `site install-app` | `site-operator` |
| `app-migrate` | in `ferris migrate` / `site migrate` | `site-operator` |
| `app-uninstall` | before `ferris app remove` / `site uninstall-app` (best effort) | `site-operator` |

The request is `POST /<id>` with `{"app","from_version","to_version"}`. `2xx`
means the hook ran; any other status makes install/migrate fail (with uninstall it
is only logged). An app that does not implement the id answers `404` and the host
continues. The principal is the operator who launched the command, not the
`app:<name>` service principal, and each action leaves an `AppLifecycle` event
with the app, the action and `site-operator`.

## When a `before-*` cannot run

If the write starts **inside** a call of your own app (for example, a
`data::write` during `handle-request`), the instance cannot re-enter. The host
**rejects** the write with a `validation-failed` (422) that names the point it
could not run and reminds you of the explicit way out: `write-disposition:
silent`.

The alternative — letting the write through without the validation the app
declared — would turn a block into silent corruption. That is why the failure is
explicit and names the opt-out.

That `422` is the `doctype-event` of the app's **own** DocType, which cannot run
from inside its own call. A `hooks.json` handler is another path: the host moves
it to a free instance in the pool and, if none is left, returns the `503
plugin-busy` described in [minimum pool](#pool-mínimo-para-hooks).

## What not to do

- Do not return success from a validator that does not validate: the host treats
  it as approval.
- Do not use `doctype-event` for long work. Enqueue a job with `jobs::enqueue` and
  answer: the CPU budget per call is finite.
- Do not assume an absent key arrives as `null`; absent means "it is not in the
  document".
- Do not write the same DocType from its own `after-save` with `emit-events`: use
  `silent` or enqueue the work.
