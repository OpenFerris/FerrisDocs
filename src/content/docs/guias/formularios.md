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

:::tip
`ferris migrate` applies the metadata to the schema. Do not write SQL by hand to
add a column.
:::

For a change without touching code, the Desk has the customization editor
(`POST /api/customization/{doctype}/fields` and `/properties`). That
customization is exported to `<world>/customizations/` (in a bench,
`apps/<app>/customizations/`) and `ferris migrate` reapplies it on a new database.

## 2. A custom field control

Each `fieldtype` has its branch in `render_form_field`
(`components/views/form/field_renderer.rs`). The pattern is: an explicit branch
that names a real component from `field_types`, plus the shared chrome (label,
error, description).

```rust
// components/views/form/field_renderer.rs
"Rating" => view! {
    <RatingField id=id.clone() value=f.value read_only=read_only />
}.into_any(),
```

Adding a new type is three steps:

1. the component in `components/views/form/field_types.rs`;
2. the branch in `render_form_field` (not a generic `_`: each type is named);
3. its case in `validate_form` if it needs a rule of its own.

The final `_` exists only for a fieldtype the Desk does not know (a newer one
declared by a plugin): it falls back to a text input instead of breaking. It
should never be reached in the normal case.

## 3. A validation

Two levels, and it pays to know which one you are touching.

**In the metadata** (no code): `required`, `min_value`/`max_value`,
`max_length`, `precision` and `depends_on`. `validate_form` already applies them.

**On the client** (a form rule, not a data rule): add the case to `validate_form`.
It receives `&[FormField]`, writes to `f.error` and returns `bool`.

```rust
// views/services/form_service/layout.rs, inside the validate_form loop
if f.fieldname == "fecha_fin" {
    let inicio = fields
        .iter()
        .find(|c| c.fieldname == "fecha_inicio")
        .map(|c| c.value.get_untracked())
        .unwrap_or_default();
    let fin = f.value.get_untracked();
    // ISO dates sort the same as time, so comparing them as text works.
    if !fin.is_empty() && !inicio.is_empty() && fin < inicio {
        f.error.set(Some("La fecha de fin no puede ser anterior al inicio".into()));
        ok = false;
    }
}
```

Two warnings about that rule: UI validation is **not** business validation (the
engine validates again on the server, so a rule that lives only here is bypassed
with a direct `POST`), and an invisible field cannot block saving (`validate_form`
skips the ones `condition::is_visible` rejects, and a malformed expression
**shows** the field).

## 4. A button or an action

The form header buttons are not placed in the view: they are published in the
shared top bar.

```rust
use crate::components::desk::top_bar::{
    ButtonSpec, TopBarAction, use_top_bar_actions,
};
use crate::components::ui::button::ButtonVariant;

let actions = use_top_bar_actions();
actions.set(vec![TopBarAction::Button(ButtonSpec {
    label: "Cerrar tarea".into(),
    aria_label: None,
    icon: Some("Check"),
    variant: ButtonVariant::Outline,
    disabled: false,
    on_click: Callback::new(move |_| cerrar_tarea()),
})]);
```

The `Callback` is created in the **component body**, not inside the effect that
publishes the list: values created in an effect belong to its arena and are
disposed on the next run, leaving the button pointing at something dead.

For an action that is part of the app rather than the document life cycle, declare
it as a `DocType Action` row: it appears as a document, collection or global
action depending on its `context`
([actions](/conceptos/actions-links-customize/#doctype-action)).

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

A `Task` DocType with an editable priority and a custom header action:

```rust
// 1. metadata: priority (see above) — 2. list: .in_list_view() on priority
// 3. form header
let actions = use_top_bar_actions();
let cerrado = Signal::derive(move || docstatus.get() == 2);
Effect::new(move |_| {
    actions.set(vec![
        TopBarAction::Button(ButtonSpec {
            label: "Reabrir".into(),
            aria_label: None,
            icon: Some("RotateCcw"),
            variant: ButtonVariant::Outline,
            disabled: !cerrado.get(),
            on_click: reabrir,
        }),
    ]);
});
```

Save the change with `Ctrl+S` or the life-cycle button: `save_action` validates,
builds the payload and leaves the result in `last_write`, which the bar turns into
a toast.

## Manual check

1. `/desk/{module}/Task/new`: the field appears, with its default value.
2. Leave a mandatory field empty and save: the error is marked next to the control
   and no request goes out.
3. Put the field under a false condition: it disappears and no longer blocks
   saving.
4. Save, submit and cancel: each transition leaves its own message.

See [Forms](/frontend/formularios/) for the internal model and
[Lists and views](/guias/listas-y-vistas/) for the DocType index.
