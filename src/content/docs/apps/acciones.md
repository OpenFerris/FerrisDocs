---
title: Acciones
description: Cómo una app declara acciones de documento, selección, fila y globales en metadata, con parámetros, reglas y confirmación, sin slots ni JavaScript inyectado.
---

Una app no necesita un hueco en la barra del Desk para ofrecer un botón. Declara
filas de `DocType Action` en `plugins/<app>/actions/*.json`; el Desk las pinta en
el formulario, en la barra de una lista, en el menú de una fila o en el menú
global, y el servidor ejecuta la que el usuario elige. No hay `UiSlot`, ni un
botón inyectado por DOM, ni un nombre de método enviado por el cliente.

El contrato completo de campos, reglas y sobre de respuesta está en
[Actions, Links y Customize](/conceptos/actions-links-customize/#doctype-action).
Esta página es la receta de una app.

## Dónde se declaran

```text
plugins/mi-app/
  actions/
    acciones.json
```

El archivo contiene **un objeto** o **un array** de filas `DocType Action`; el
host lo aplica al arrancar y en `ferris migrate`. La primera receta es una fila
completa de ese archivo.

`action` es el nombre de un método que la app publica en `describe()`, una ruta
suya o `app/widget`, según `action_type`; para un método, el host lo resuelve en
`/api/method/<name>` ([métodos](/apps/descriptor/#method)). El cliente solo manda
el nombre de la fila.

## Acción de documento con confirmación y parámetros

```json
{
  "name": "reconocer-alerta",
  "document_type": "Alerta",
  "label": "Reconocer",
  "action_type": "Server Action",
  "action": "alertas.reconocer",
  "context": "Document",
  "target": "Document",
  "placement": "Primary",
  "icon": "check",
  "variant": "Primary",
  "description": "Marca la alerta como revisada",
  "confirm": true,
  "confirm_message": "¿Reconocer esta alerta?",
  "params": [
    { "param_name": "nota", "label": "Nota", "value_type": "string",
      "required": true, "placeholder": "Qué se revisó" }
  ],
  "success_message": "Alerta reconocida",
  "refresh": "Document",
  "result_view": "Toast"
}
```

El Desk pide la nota, confirma y envía `{ "nota": "…" }` en `args`. El método
recibe el documento cargado y los `args`; devuelve un mensaje o un objeto
`{ "ok": true, "data": … }`. El servidor valida que `nota` existe, es obligatoria
y es texto antes de llamar al método. El payload que llega al método es
`{ action, doctype, name, doc, args, selection, filters }`.

`refresh` puede ser `Auto`, `Document`, `List` o `None`. `result_view` elige
`Toast`, `Dialog` o `None`; `success_message` es el texto si el método no trae
uno.

## Acción de selección

```json
{
  "name": "cerrar-seleccion",
  "document_type": "Tarea",
  "label": "Cerrar seleccionadas",
  "action_type": "Server Action",
  "action": "tareas.cerrar",
  "context": "Collection",
  "target": "Selection",
  "placement": "Toolbar",
  "confirm": true,
  "confirm_message": "¿Cerrar las tareas marcadas?",
  "refresh": "List"
}
```

Sin filas marcadas la acción no se ofrece. Con selección, el Desk hace **una**
petición:

```http
POST /api/action/Tarea/cerrar-seleccion
{ "context": "collection", "selection": ["TAREA-1", "TAREA-2"], "args": {} }
```

El servidor limita la selección a **500** nombres; el método debe autorizar cada
documento antes de escribirlo. Si la acción declara `target: "Query"`, no recibe
nombres sino `filters` y el método debe paginar el conjunto: es la variante para
«aplicar a todo lo filtrado».

## Acción global

```json
{
  "name": "reindexar",
  "label": "Reindexar búsqueda",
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

Una acción global no lleva `document_type` ni aparece en un formulario o una fila.
Se publica en `GET /api/actions` y se ejecuta en
`POST /api/action/global/reindexar` con `{ "args": {} }`. Úsala para una operación
de instalación, no para un botón que depende de un documento concreto.

## Acción en fila

```json
{
  "name": "marcar-urgente",
  "document_type": "Tarea",
  "label": "Marcar urgente",
  "action_type": "Server Action",
  "action": "tareas.urgente",
  "context": "Document",
  "target": "Document",
  "placement": "Menu",
  "row_action": true,
  "refresh": "List"
}
```

`row_action: true` añade la acción al menú de cada fila de la lista. Sigue siendo
una acción de documento: el Desk envía `context: "document"` y el `name` de esa
fila al mismo endpoint. La tabla está virtualizada; el método debe ser barato y
no puede depender de que el usuario haya abierto el formulario.

## Un `Button` del formulario

Un campo `Button` no llama a un método: su `options` es el nombre de la acción.

```json
{
  "fieldname": "cerrar_tarea",
  "fieldtype": "Button",
  "label": "Cerrar tarea",
  "options": "cerrar-tarea"
}
```

La acción correspondiente declara `"placement": "Button"`. El servidor resuelve
la fila, así que el campo no puede apuntar a un método suelto y el cliente no
elige qué se ejecuta.

## `actions/` y reconciliación

El archivo es la fuente de verdad de las acciones de la app:

- el host fija `app` y `managed = 1` en cada fila que aplica; no los escribas;
- una fila declarada se **upsert** siempre, aunque ya exista;
- una fila `managed` de esa app que ya no está en el bundle se **borra**, con sus
  `params`; un renombrado de `name` borra la anterior y crea la nueva;
- las filas del operador (`app` vacío) no se tocan nunca;
- aplicar dos veces el mismo archivo no cambia nada.

Antes de escribir, el host valida que `document_type` exista salvo en una acción
global, que los valores de los `Select` sean válidos, que los `param_name` no se
repitan y que las expresiones de regla se puedan parsear. Un bundle inválido no
deja media app aplicada.

```bash
curl -s -b cookies.txt localhost:8000/api/doctype/actions/Tarea | jq
curl -s -b cookies.txt localhost:8000/api/actions | jq
```

## Recetas de `requires`, `visible_if` y `enabled_if`

Las tres expresiones usan la misma gramática que `depends_on`
([reglas](/referencia/reglas/)). El servidor evalúa `requires` y responde `403`
si falla; `visible_if` y `enabled_if` fallan con `409`. El Desk solo pinta: una
expresión rota no esconde el botón, y un botón oculto no concede permiso.

| Quieres | Expresión |
|---|---|
| Solo administradores | `requires: "doc.roles.includes('System Manager')"` |
| Solo con un permiso declarado | `requires: "doc.custom_permissions.includes('approve')"` |
| Solo documentos activos | `visible_if: "doc.status == 'active'"` |
| Solo documentos ya guardados | `visible_if: "!is_new"` |
| Editable pero no en un estado cerrado | `enabled_if: "can_write && doc.status != 'resolved'"` |
| Mostrar el botón deshabilitado | `enabled_if: "…"` con `show_disabled: true` |

`show_disabled` es `false` por defecto: un `enabled_if` falso **oculta** la
acción. Si quieres que el usuario vea que existe pero no puede usarla, ponlo a
`true` y explica el motivo en `description`.

Los hechos disponibles incluyen `can_write`, `can_create`, `can_delete`,
`can_submit`, `can_cancel`, `can_amend`, `is_new`, `is_dirty`,
`selection_count`, `page`, `user`, `roles`, `custom_permissions` y los campos del
documento; la lista completa está en
[el contrato](/conceptos/actions-links-customize/#reglas-y-autoridad).

:::caution[Ocultar no es autorizar]
`requires`, `visible_if` y `enabled_if` deciden qué ofrece el Desk, pero el
servidor vuelve a evaluarlas y, sobre todo, autoriza el documento y el método.
Una acción que escribe debe comprobar `Write` en el método; no confíes en que el
botón solo lo vea quien puede.
:::

## Comprobarlo

1. `GET /api/doctype/actions/{doctype}` lista la fila; `GET /api/doctype/meta/{doctype}`
   la incluye en `actions` con sus `params`.
2. Un usuario sin el rol de `requires` no ve la acción y un `POST` directo recibe
   `403`.
3. Sin selección, la acción de colección no se ofrece; con más de 500 nombres, el
   servidor la rechaza.
4. El `Button` del formulario abre el mismo diálogo de confirmación y parámetros
   que la acción del menú.
5. Tras `ferris migrate`, una fila borrada del archivo deja de existir; una fila
   creada a mano por el operador sigue ahí.

Ver [UI extensions](/apps/ui-extensions/) para el resto de la superficie visual y
[Metadatos](/api/metadatos/#acciones-conexiones-y-tipos-de-permiso) para el wire.
