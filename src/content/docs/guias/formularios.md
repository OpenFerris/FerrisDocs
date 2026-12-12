---
title: Recipe — forms
description: Add a field, a custom control, a validation, a header action and a fully custom form.
---

This recipe assumes an existing DocType. If you do not have one yet, start with
[Your first DocType](/getting-started/primer-doctype/).

## 1. Add a field

A new field is **metadata**, not code. If the DocType is declared in Rust:

```rust
use ferris_schema::{DoctypeMeta, FieldMeta};

pub fn task_meta() -> DoctypeMeta {
    DoctypeMeta::new("Task", "Projects")
        .field(FieldMeta::data("title").label("Título").required().in_list_view())
        .field(
            FieldMeta::select("prioridad", "Baja\nMedia\nAlta")
                .label("Prioridad")
                .default_value("Media")
                .in_list_view(),
        )
}
```

Rules the form honours without touching the view:

- `required` → `reqd`, and the renderer paints the asterisk.
- `read_only` → the control is drawn locked.
- `default_value` → initial value, also in `new` mode.
- `depends_on` → conditional visibility.
- `in_list_view` → it appears in the list.
- `description` → help text under the control.

Conditions (`depends_on`, `mandatory_depends_on`, `read_only_depends_on`) use a
language of their own, not JavaScript: `===`, `.length`, `.includes(...)`,
`parent.<field>` and `__islocal` are supported, and what is not supported fails
instead of disabling the rule. See [metadata rules](/referencia/reglas/).

`__islocal` is true while the document has no stored row, so an app can show a
field only while creating a document (`depends_on = "__islocal"`) or only after
the first save (`depends_on = "!__islocal"`). The form supplies both that fact
and `__unsaved` (new or with unsaved changes); no JavaScript is involved.

:::tip
`ferris migrate` applies the metadata to the schema. Do not write SQL by hand to
add a column.
:::

For a change without touching code, the Desk has the customization editor
(`POST /api/customization/{doctype}/fields` and `/properties`). That
customization is exported to `<world>/customizations/` (in a bench,
`apps/<app>/customizations/`) and `ferris migrate` reapplies it on a new database.

## 2. A control the Desk does not have

The Solid Desk renders every field from its `fieldtype` in the metadata; there is
no per-field branch in a view you edit. A control that the catalogue does not
paint is one of these three things, in increasing order of cost:

1. **An existing type with different options.** A `Select` with a `Rating`-looking
   list, a `Data` field with a `description`, an `Int` with `min_value`. Most
   "custom controls" are metadata, not code.
2. **A declared `form.view`** for that DocType (section 5): the app replaces the
   form **body** and paints whatever control it needs, while the host keeps the
   chrome, the save and the permissions.
3. **A new field type in the framework.** A `fieldtype` is a contract: it lives in
   `ferris_schema::fieldtype::FIELDTYPES`, in the wire contract the Desk consumes
   and in the Desk renderer, with the TypeScript bindings generated from the Rust
   type. That is a change to Ferris, not an app extension.

An app that needs to react to the form without replacing it uses its own
JavaScript over the stable DOM hooks of the `form.view` gap
([UI extensions](/apps/ui-extensions/)); it does not patch a Desk component.

## 3. A validation

Three layers, and only one of them enforces anything.

**Metadata (no code).** `required`, `min_value`/`max_value`, `max_length`,
`precision`, `options` and the conditional rules (`depends_on`,
`mandatory_depends_on`, `read_only_depends_on`). The engine validates on save and
the Desk paints the same rules, so the two agree. See
[metadata rules](/referencia/reglas/).

**Server (authoritative).** A document event `Script` (Rhai) or a `Server Script`
runs on the server, inside the write, and can refuse it; that is where a rule
that must hold for every caller belongs
([scripts](/guias/scripts/), [controllers](/conceptos/controladores/)). The
client is never the enforcement point: a `POST` that skips the form still reaches
the same document event.

**Client Script (UX only).** A `Client Script` (section 6) can highlight, prefill
or warn in the form, but it is JavaScript in the browser: treat it as
presentation, never as a rule.

## 4. A button or an action

A button that acts on a document is **metadata**, not a callback in a view: a
`DocType Action` row appears in the document, collection or global position its
`context` names, and the server authorizes the request it triggers
([actions](/conceptos/actions-links-customize/#doctype-action)).

```json
{
  "doctype": "DocType Action",
  "name": "Task-close",
  "ref_doctype": "Task",
  "action_name": "close-task",
  "label": "Close task",
  "action_type": "Server Action",
  "context": "Document",
  "method": "task.close"
}
```

For a control that belongs to a bespoke view rather than to the document life
cycle, paint it inside the app's `form.view` and have it call a published method
or an app route; the host's top bar is the Desk's own surface and an app does not
publish into it.

## 5. A fully custom form

If the metadata form is not enough, an app can replace it by declaring
`form.view` for **that** DocType. The element receives the document already
loaded:

```html
<app-task-editor
  data-owner="projects"
  data-component="task-editor"
  data-doctype="Task"
  data-name="TASK-0001"
  data-module="Projects"
  data-docstatus="0"
  data-doc='{"name":"TASK-0001","title":"Revisar","prioridad":"Alta"}'
  data-props='{"modo":"compacto"}'>
</app-task-editor>
```

Inside, reuse the catalogue components instead of inventing inputs:
`Button` with `variants!`, `Card`, `Field`, `Input`, `Select`, `Dialog`, `Badge`,
`Feedback` for the states.

:::caution
`form.view` without `doctype` never matches: it is the protection so that a plugin
does not replace every form by accident. And if the app fails to mount, the Desk
does not fall back to the metadata form —that is why `form.view` is an explicit
replacement, not a patch.
:::

## 6. Client Script

A `Client Script` is JavaScript that the Desk runs **once per opening** of the
form, after `form_open`, the effects and the prefill from `?field=value`. It is
declared as a row with `dt` (the DocType), `enabled` and `script`; only
`System Manager` creates or edits it.

The server does not run it: `GET /api/scripts/client/{doctype}` returns the
enabled rows as `{ "scripts": [{ "name", "script" }] }`. The Desk wraps each
source in `export default async function (ferris) { … }` and imports it as a blob
module with `import()`; it uses neither `eval` nor `new Function`. A script that
fails is logged with its name and skipped: the document is still usable.

The `ferris` API is small and stable:

| Member | What it does |
|---|---|
| `doc` | read-only snapshot of the document |
| `get_value(field)` | field text, or the flag of a `Check` |
| `set_value(field, value)` | writes through the core commands |
| `refresh()` | re-reads the document |
| `call(method, params)` | `POST /api/method/{method}`; `null` on failure |
| `on(event, handler)` | subscribes to `validate`, `before_save`, `after_save` or `refresh` |
| `off(event, handler)` | unsubscribes a handler |
| `abort(message)` | stops the save from `validate`/`before_save` |
| `notify(level, message)` | toast: `info`, `success`, `warning` or `error` |
| `log(message)` | console, tagged with the script |

```js
// Client Script on the Task DocType
const prioridad = ferris.get_value("prioridad");
if (prioridad === "Alta" && !ferris.get_value("responsable")) {
  ferris.notify("warning", "Una tarea alta necesita responsable.");
}
```

The script body is its `onload`; for the save life cycle register `validate`,
`before_save`, `after_save` or `refresh` with `ferris.on`. A `false`, a
`ferris.abort("…")` or an error in a guard stops the request; a failure in
`after_save`/`refresh` is logged. There are no per-field events: to mutate the
document on the server use a `Server Script`. Its `/api` calls are authorized with
the user's session, so hiding a control is not a security measure. The full guide
—events, methods, Script Report, limits and errors— is in
[Scripts](/guias/scripts/).

## 7. Email from the document

The form menu opens a minimal email dialog. It is not a mailbox: it collects
recipients, subject, body and the attachments the document already has, and calls
`POST /api/email/send` with `reference_doctype`/`reference_name`. The server
requires `Email` on the document, queues the message and files the `Communication`
under that document; the form timeline shows it next to comments, versions and
activity. There is no inbox, folders, threads or composer for loose messages; that
would be another app on the same API. See [email](/guias/email/).

## 8. Complete example

A `Task` DocType with an editable priority and a close action, without code:

```rust
// 1. metadata: `prioridad` (section 1) with `.in_list_view()`
// 2. a `DocType Action` row (section 4) named `Task-close`
```

The action is a document, so the Desk offers it in the form menu, and the method
it names is what the server authorizes and runs. The form itself still comes from
the metadata: fields, defaults, mandatory flags and conditions.

Save with `Ctrl+S` or the life-cycle button; the bar turns the result into a
toast.

## Manual check

1. `/desk/{module}/Task/new`: the field appears, with its default value.
2. Leave a mandatory field empty and save: the error is marked next to the control
   and no request goes out.
3. Put the field under a false condition: it disappears and no longer blocks
   saving.
4. Save, submit and cancel: each transition leaves its own message.

See [Forms](/frontend/formularios/) for the internal model and
[Lists and views](/guias/listas-y-vistas/) for the DocType index.
