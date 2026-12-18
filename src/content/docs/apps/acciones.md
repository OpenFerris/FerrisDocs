---
title: Actions
description: How an app declares document, selection, row and global actions in metadata, with parameters, rules and confirmation, without slots or injected JavaScript.
---

An app does not need a gap in the Desk bar to offer a button. It declares
`DocType Action` rows in `plugins/<app>/actions/*.json`; the Desk paints them in
the form, in a list's bar, in a row's menu or in the global menu, and the server
runs the one the user chooses. There is no `UiSlot`, no button injected through
the DOM and no method name sent by the client.

The full contract of fields, rules and response envelope is in
[Actions, Links and Customize](/conceptos/actions-links-customize/#doctype-action).
This page is the app recipe.

## Where they are declared

```text
plugins/mi-app/
  actions/
    acciones.json
```

The file contains **one object** or **an array** of `DocType Action` rows; the
host applies it at startup and in `ferris migrate`. The first recipe is a complete
row of that file.

`action` is the name of a method the app publishes from a `Method` fixture, one of its
routes or `app/widget`, depending on `action_type`; for a method, the host
resolves it at `/api/method/<name>`
([methods](/apps/descriptor/#method)). The client only sends the row's name.

## Document action with confirmation and parameters

```json
{
  "name": "reconocer-alerta",
  "document_type": "Alerta",
  "label": "Acknowledge",
  "action_type": "Server Action",
  "action": "alertas.reconocer",
  "context": "Document",
  "target": "Document",
  "placement": "Primary",
  "icon": "check",
  "variant": "Primary",
  "description": "Marks the alert as reviewed",
  "confirm": true,
  "confirm_message": "Acknowledge this alert?",
  "params": [
    { "param_name": "nota", "label": "Note", "value_type": "string",
      "required": true, "placeholder": "What was reviewed" }
  ],
  "success_message": "Alert acknowledged",
  "refresh": "Document",
  "result_view": "Toast"
}
```

The Desk asks for the note, confirms and sends `{ "nota": "…" }` in `args`. The
method receives the loaded document and the `args`; it returns a message or an
object `{ "ok": true, "data": … }`. The server validates that `nota` exists, is
required and is text before calling the method. The payload that reaches the
method is `{ action, doctype, name, doc, args, selection, filters }`.

`refresh` can be `Auto`, `Document`, `List` or `None`. `result_view` chooses
`Toast`, `Dialog` or `None`; `success_message` is the text if the method does not
bring one.

## Selection action {#acción-de-selección}

```json
{
  "name": "cerrar-seleccion",
  "document_type": "Tarea",
  "label": "Close selected",
  "action_type": "Server Action",
  "action": "tareas.cerrar",
  "context": "Collection",
  "target": "Selection",
  "placement": "Toolbar",
  "confirm": true,
  "confirm_message": "Close the checked tasks?",
  "refresh": "List"
}
```

With no rows checked the action is not offered. With a selection, the Desk makes
**one** request:

```http
POST /api/action/Tarea/cerrar-seleccion
{ "context": "collection", "selection": ["TAREA-1", "TAREA-2"], "args": {} }
```

The server caps the selection at **500** names; the method must authorise each
document before writing it. If the action declares `target: "Query"`, it receives
`filters` instead of names and the method must paginate the set: it is the variant
for "apply to everything filtered".

## Global action

```json
{
  "name": "reindexar",
  "label": "Reindex search",
  "action_type": "Server Action",
  "action": "mantenimiento.reindexar",
  "context": "Global",
  "target": "None",
  "placement": "Menu",
  "requires": "doc.roles.includes('System Manager')",
  "confirm": true,
  "refresh": "None",
  "result_view": "Dialog"
}
```

A global action carries no `document_type` and does not appear in a form or a row.
It is published at `GET /api/actions` and runs at
`POST /api/action/global/reindexar` with `{ "args": {} }`. Use it for an
installation operation, not for a button that depends on a specific document.

## Row action

```json
{
  "name": "marcar-urgente",
  "document_type": "Tarea",
  "label": "Mark urgent",
  "action_type": "Server Action",
  "action": "tareas.urgente",
  "context": "Document",
  "target": "Document",
  "placement": "Menu",
  "row_action": true,
  "refresh": "List"
}
```

`row_action: true` adds the action to every list row's menu. It is still a
document action: the Desk sends `context: "document"` and that row's `name` to the
same endpoint. The table is virtualized; the method must be cheap and cannot rely
on the user having opened the form.

## A form `Button`

A `Button` field does not call a method: its `options` is the action's name.

```json
{
  "fieldname": "cerrar_tarea",
  "fieldtype": "Button",
  "label": "Close task",
  "options": "cerrar-tarea"
}
```

The matching action declares `"placement": "Button"`. The server resolves the
row, so the field cannot point to a loose method and the client does not choose
what runs.

## `actions/` and reconciliation

The file is the source of truth for the app's actions:

- the host sets `app` and `managed = 1` on every row it applies; do not write
  them;
- a declared row is always **upserted**, even if it already exists;
- a `managed` row of that app that is no longer in the bundle is **deleted**, with
  its `params`; renaming `name` deletes the old one and creates the new one;
- the operator's rows (`app` empty) are never touched;
- applying the same file twice changes nothing.

Before writing, the host validates that `document_type` exists except in a global
action, that the `Select` values are valid, that `param_name` entries do not
repeat and that the rule expressions can be parsed. An invalid bundle does not
leave half an app applied.

```bash
curl -s -b cookies.txt localhost:8000/api/doctype/actions/Tarea | jq
curl -s -b cookies.txt localhost:8000/api/actions | jq
```

## Recipes for `requires`, `visible_if` and `enabled_if`

The three expressions use the same grammar as `depends_on`
([rules](/referencia/reglas/)). The server evaluates `requires` and answers `403`
if it fails; `visible_if` and `enabled_if` fail with `409`. The Desk only paints:
a broken expression does not hide the button, and a hidden button grants no
permission.

| You want | Expression |
|---|---|
| Administrators only | `requires: "doc.roles.includes('System Manager')"` |
| Only with a declared permission | `requires: "doc.custom_permissions.includes('approve')"` |
| Only active documents | `visible_if: "doc.status == 'active'"` |
| Only already saved documents | `visible_if: "!is_new"` |
| Editable but not in a closed state | `enabled_if: "can_write && doc.status != 'resolved'"` |
| Show the button disabled | `enabled_if: "…"` with `show_disabled: true` |

`show_disabled` is `false` by default: a false `enabled_if` **hides** the action.
If you want the user to see that it exists but cannot use it, set it to `true` and
explain why in `description`.

The available facts include `can_write`, `can_create`, `can_delete`, `can_submit`,
`can_cancel`, `can_amend`, `is_new`, `is_dirty`, `selection_count`, `page`,
`user`, `roles`, `custom_permissions` and the document's fields; the full list is
in [the contract](/conceptos/actions-links-customize/#reglas-y-autoridad).

:::caution[Hiding is not authorising]
`requires`, `visible_if` and `enabled_if` decide what the Desk offers, but the
server evaluates them again and, above all, authorises the document and the
method. An action that writes must check `Write` in the method; do not rely on
only those who can see the button.
:::

## Check it

1. `GET /api/doctype/actions/{doctype}` lists the row;
   `GET /api/doctype/meta/{doctype}` includes it in `actions` with its `params`.
2. A user without the `requires` role does not see the action and a direct `POST`
   receives `403`.
3. With no selection, the collection action is not offered; with more than 500
   names, the server rejects it.
4. The form `Button` opens the same confirmation and parameter dialog as the menu
   action.
5. After `ferris migrate`, a row deleted from the file no longer exists; a row
   created by hand by the operator is still there.

See [UI extensions](/apps/ui-extensions/) for the rest of the visual surface and
[Metadata](/api/metadatos/#acciones-conexiones-y-tipos-de-permiso) for the wire.
