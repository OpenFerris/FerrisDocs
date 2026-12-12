# Plantillas copiables

Referencia de apoyo de la skill `ferris-apps`. Antes de copiar, comprueba la
versión y las claves en el código o en la página actual: una plantilla vieja es
peor que no tener plantilla. El código, los identificadores, los labels base y
los comentarios están en inglés; las traducciones viven en `locales/<tag>.toml`.

## 1. Estructura de una app en bench

```text
apps/mi-app/
  .cargo/config.toml
  Cargo.toml
  rust-toolchain.toml
  wit/ferris.wit
  src/lib.rs
  doctypes/
    Task.json
  fixtures/
    task.json
  hooks.json
  reports/
  print_formats/
  actions/
  server_scripts/
  client_scripts/
  locales/
    en.toml
  docperm.toml
  plugin.toml
```

`ferris build` copia la metadata a `apps/mi-app/world/` (la plantilla que
`ferris site install-app` copia al site).

## 2. DocType principal

```json
{
  "name": "Task",
  "module": "Projects",
  "description": "A task assignable to a person.",
  "title_field": "subject",
  "allow_rename": true,
  "allow_import": true,
  "allow_export": true,
  "fields": [
    {
      "fieldname": "subject",
      "label": "Subject",
      "fieldtype": "Data",
      "reqd": true,
      "in_list_view": true
    },
    {
      "fieldname": "status",
      "label": "Status",
      "fieldtype": "Select",
      "options": "Open\nWorking\nDone",
      "default": "Open",
      "in_list_view": true,
      "in_standard_filter": true
    },
    {
      "fieldname": "priority",
      "label": "Priority",
      "fieldtype": "Select",
      "options": "Low\nMedium\nHigh",
      "default": "Medium"
    },
    {
      "fieldname": "due_date",
      "label": "Due Date",
      "fieldtype": "Date",
      "in_list_view": true
    },
    {
      "fieldname": "assignee",
      "label": "Assignee",
      "fieldtype": "Link",
      "options": "User"
    },
    {
      "fieldname": "notes",
      "label": "Notes",
      "fieldtype": "Text"
    }
  ],
  "permissions": [
    {
      "role": "Projects User",
      "read": true,
      "write": true,
      "create": true
    },
    {
      "role": "System Manager",
      "read": true,
      "write": true,
      "create": true,
      "delete": true
    }
  ]
}
```

## 3. DocType hijo

```json
{
  "name": "Task Checklist Item",
  "module": "Projects",
  "is_child_table": true,
  "fields": [
    {
      "fieldname": "description",
      "label": "Description",
      "fieldtype": "Data",
      "reqd": true,
      "in_list_view": true
    },
    {
      "fieldname": "done",
      "label": "Done",
      "fieldtype": "Check",
      "in_list_view": true
    }
  ]
}
```

En el padre:

```json
{
  "fieldname": "checklist",
  "label": "Checklist",
  "fieldtype": "Table",
  "options": "Task Checklist Item"
}
```

Un hijo no declara `parent`, `parenttype`, `parentfield` ni `idx`.

## 4. Single

```json
{
  "name": "Task Settings",
  "module": "Projects",
  "is_single": true,
  "fields": [
    {
      "fieldname": "default_assignee",
      "label": "Default assignee",
      "fieldtype": "Link",
      "options": "User"
    },
    {
      "fieldname": "auto_close_days",
      "label": "Days to close",
      "fieldtype": "Int",
      "default": "30"
    }
  ],
  "permissions": [
    { "role": "System Manager", "read": true, "write": true }
  ]
}
```

Un Single no tiene lista y su nombre es el del DocType. No puede ser
`is_submittable`.

## 5. Submittable con estado de negocio

```json
{
  "name": "Sales Invoice",
  "module": "Billing",
  "is_submittable": true,
  "naming_type": "series",
  "naming_series": "SINV-.#####",
  "fields": [
    { "fieldname": "customer", "fieldtype": "Link", "options": "Customer",
      "reqd": true, "in_list_view": true },
    { "fieldname": "posting_date", "fieldtype": "Date", "reqd": true },
    { "fieldname": "status", "fieldtype": "Select",
      "options": "Draft\nUnpaid\nPaid\nCancelled", "default": "Draft",
      "read_only": true },
    { "fieldname": "items", "fieldtype": "Table", "options": "Sales Invoice Item" }
  ],
  "permissions": [
    { "role": "Billing User", "read": true, "write": true, "create": true,
      "submit": true, "cancel": true, "amend": true },
    { "role": "System Manager", "read": true, "write": true, "create": true,
      "delete": true, "submit": true, "cancel": true, "amend": true }
  ]
}
```

`docstatus` es del motor (`0/1/2`); `status` es el estado de negocio y no lo
sustituye.

## 6. `hooks.json`

```json
{
  "doc_events": {
    "Sales Invoice": {
      "validate": ["mi-app.invoice.validate"],
      "on_submit": ["server_script:Post Invoice"]
    }
  },
  "scheduler": {
    "daily": ["mi-app.tasks.cleanup"],
    "0 3 * * *": ["mi-app.tasks.nightly"]
  },
  "patch": {
    "Sales Invoice": ["mi-app.invoice.derive_totals"]
  }
}
```

- `mi-app.invoice.validate` debe existir como método publicado en `describe()`.
- `server_script:<name>` debe existir como fila.
- Los eventos de `doc_events` van en `snake_case`.
- No metas trabajo largo en un handler: encola.

## 7. `docperm.toml`

```toml
[[permissions]]
doctype = "Task"
role = "Projects User"
read = true
write = true
create = true

[[permissions]]
doctype = "Task"
role = "System Manager"
read = true
write = true
create = true
delete = true
```

Todos los derechos son `false` por defecto. `if_owner = true` limita a las filas
propias. `permlevel = 1` protege campos, no el documento.

## 8. `plugin.toml`

```toml
name = "mi-app"
version = "0.1.0"

# Optional: non-secret configuration schema rendered by the Desk.
# [config]
# default_assignee = "Administrator"

# Optional: service roles the host must validate.
# service_roles = ["worker"]
```

`config` es schema, no valor. Un secreto del operador se declara con
`value-type = "secret"` en el descriptor; el guest no lo lee.

## 9. `locales/en.toml`

```toml
"doctype.Task.label" = "Task"
"doctype.Task.description" = "A task published by mi-app."
"field.Task.subject.label" = "Subject"
"field.Task.status.label" = "Status"
"field.Task.priority.label" = "Priority"
"field.Task.due_date.label" = "Due Date"
"field.Task.assignee.label" = "Assignee"
"field.Task.notes.label" = "Notes"
"field.Task.close_task.label" = "Close task"
"workspace.mi-app.label" = "mi-app"
"app.mi-app.form.task" = "Task"
"app.mi-app.action.acknowledge_alert" = "Acknowledge"
"app.mi-app.action.acknowledge_alert.description" = "Marks the alert as reviewed"
"app.mi-app.action.acknowledge_alert.confirm" = "Acknowledge this alert?"
"app.mi-app.action.acknowledge_alert.success" = "Alert acknowledged"
"app.mi-app.param.note" = "Note"
"app.mi-app.param.note.placeholder" = "What was reviewed"
"app.mi-app.action.close_selection" = "Close selected"
"app.mi-app.action.close_selection.confirm" = "Close the checked tasks?"
"app.mi-app.action.reindex" = "Reindex search"
"app.mi-app.action.mark_urgent" = "Mark urgent"
```

`en` es el idioma base y debe existir. Si declaras otro locale, añade su fichero
con **exactamente las mismas claves** y declara `Declaration::Locale("es")`:

```toml
# locales/es.toml
"doctype.Task.label" = "Tarea"
"doctype.Task.description" = "Una tarea publicada por mi-app."
"field.Task.subject.label" = "Asunto"
"field.Task.status.label" = "Estado"
"field.Task.priority.label" = "Prioridad"
"field.Task.due_date.label" = "Vence"
"field.Task.assignee.label" = "Responsable"
"field.Task.notes.label" = "Notas"
"field.Task.close_task.label" = "Cerrar tarea"
"workspace.mi-app.label" = "mi-app"
"app.mi-app.form.task" = "Tarea"
"app.mi-app.action.acknowledge_alert" = "Reconocer"
"app.mi-app.action.acknowledge_alert.description" = "Marca la alerta como revisada"
"app.mi-app.action.acknowledge_alert.confirm" = "¿Reconocer esta alerta?"
"app.mi-app.action.acknowledge_alert.success" = "Alerta reconocida"
"app.mi-app.param.note" = "Nota"
"app.mi-app.param.note.placeholder" = "Qué se revisó"
"app.mi-app.action.close_selection" = "Cerrar seleccionadas"
"app.mi-app.action.close_selection.confirm" = "¿Cerrar las tareas marcadas?"
"app.mi-app.action.reindex" = "Reindexar búsqueda"
"app.mi-app.action.mark_urgent" = "Marcar urgente"
```

Las claves libres que no se derivan de un identificador (label de acción,
descripción de método, label de extensión, parámetro) llevan el prefijo
`app.<app>.`:

```toml
"app.mi-app.action.close_task" = "Close task"
"app.mi-app.method.ping.description" = "Health check"
```

El instalador rechaza una declaración y un directorio que no coinciden. La
paridad de claves entre locales no la impone el instalador: verifícala tú.

## 10. `fixtures` agrupadas

```json
{
  "doctype": "Currency",
  "mode": "upsert",
  "records": [
    { "name": "EUR", "currency_name": "Euro", "currency_symbol": "€", "fraction_units": 100 }
  ]
}
```

- `mode: "create"` (por defecto) no toca una fila existente.
- `mode: "upsert"` actualiza solo si el fichero difiere.
- La forma plana (`[{ "doctype", "name", … }]`) siempre crea.
- `Workflow` va en `fixtures/*.json` con la forma agrupada.

## 11. Acción de documento

```json
{
  "name": "acknowledge-alert",
  "document_type": "Alert",
  "label": "app.mi-app.action.acknowledge_alert",
  "action_type": "Server Action",
  "action": "alerts.acknowledge",
  "context": "Document",
  "target": "Document",
  "placement": "Primary",
  "icon": "check",
  "variant": "Primary",
  "description": "app.mi-app.action.acknowledge_alert.description",
  "confirm": true,
  "confirm_message": "app.mi-app.action.acknowledge_alert.confirm",
  "params": [
    { "param_name": "note", "label": "app.mi-app.param.note", "value_type": "string",
      "required": true, "placeholder": "app.mi-app.param.note.placeholder" }
  ],
  "success_message": "app.mi-app.action.acknowledge_alert.success",
  "refresh": "Document",
  "result_view": "Toast"
}
```

Las claves vigentes del bundle son `document_type` y `action` (no
`ref_doctype`/`action_name`; esas son de Frappe). Verifica siempre contra
`DynDocAction` en `FerrisCore/ferris-schema/src/contract/meta/relations.rs`.
Las labels de la acción son claves `app.<app>.`; el catálogo de §9 las traduce.
Un literal inglés se muestra tal cual, pero no se traduce.

## 12. Acción de selección

```json
{
  "name": "close-selection",
  "document_type": "Task",
  "label": "app.mi-app.action.close_selection",
  "action_type": "Server Action",
  "action": "tasks.close",
  "context": "Collection",
  "target": "Selection",
  "placement": "Toolbar",
  "confirm": true,
  "confirm_message": "app.mi-app.action.close_selection.confirm",
  "refresh": "List"
}
```

El servidor limita la selección a 500 nombres. El método debe autorizar cada
documento.

## 13. Acción global

```json
{
  "name": "reindex",
  "label": "app.mi-app.action.reindex",
  "action_type": "Server Action",
  "action": "maintenance.reindex",
  "context": "Global",
  "target": "None",
  "placement": "Menu",
  "requires": "doc.roles.includes('System Manager')",
  "confirm": true,
  "refresh": "None",
  "result_view": "Dialog"
}
```

Una acción global no lleva `document_type`. Se publica en `/api/actions` y se
ejecuta en `/api/action/global/<name>`.

## 14. Acción de fila y `Button`

```json
{
  "name": "mark-urgent",
  "document_type": "Task",
  "label": "app.mi-app.action.mark_urgent",
  "action_type": "Server Action",
  "action": "tasks.urgent",
  "context": "Document",
  "target": "Document",
  "placement": "Menu",
  "row_action": true,
  "refresh": "List"
}
```

```json
{
  "fieldname": "close_task",
  "fieldtype": "Button",
  "label": "Close task",
  "options": "close-task"
}
```

El `Button` apunta al `name` de un `DocType Action`; el servidor resuelve la
fila y el cliente no elige qué se ejecuta.

## 15. `form-view` mínimo (elemento custom)

Descriptor (Rust):

```rust
descriptor::Declaration::FormView(descriptor_ui::FormView {
    doctype: Some("Task".to_string()),
    component: "task-editor".to_string(),
    label: Some("app.mi-app.form.task".to_string()),
    props: vec![("mode".to_string(), "compact".to_string())],
    requires: None,
}),
```

Elemento (JS, servido como asset same-origin):

```js
class TaskEditor extends HTMLElement {
  connectedCallback() {
    const doc = JSON.parse(this.dataset.doc || "{}");
    this.addEventListener("ferris-document", (event) => {
      this.render(event.detail.document);
    });
    this.render(doc);
  }

  render(doc) {
    this.replaceChildren();
    const title = document.createElement("h2");
    title.textContent = doc.subject || doc.name || "Task";
    this.append(title);
  }
}

customElements.define("ferris-task-editor", TaskEditor);
```

Recibe `data-doctype`, `data-name`, `data-module`, `data-owner`,
`data-component`, `data-label`, `data-props`, `data-doc` y `data-docstatus`.
El host mantiene la barra, el guardado y los permisos. Si el elemento no se
define, el Desk muestra un error visible, no un hueco silencioso.

## 16. Customización exportada

```json
{
  "doctype": "Invoice",
  "fields": [
    { "fieldname": "cost_center", "fieldtype": "Link",
      "options": "Cost Center", "insert_after": "customer" }
  ],
  "properties": [
    { "fieldname": "customer", "property": "label", "value": "Customer" }
  ]
}
```

Se escribe en `<world>/customizations/<doctype>.json` con
`POST /api/customization/<doctype>/export` y se aplica con `ferris migrate`, no
en cada arranque.

## 17. Comprobaciones antes de publicar

```bash
cargo fmt --all -- --check           # when the app is Rust
ferris dev --app mi-app
ferris build --app mi-app
wasm-tools validate apps/mi-app/mi-app.wasm
wasm-tools component wit apps/mi-app/mi-app.wasm | head -30
curl -s localhost:8000/plugins/mi-app | jq '{capabilities, routes, methods}'
ferris app install apps/mi-app --yes
ferris site install-app mi-app --site acme
ferris migrate
ferris doctor
```
