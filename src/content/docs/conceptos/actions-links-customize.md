---
title: Actions, Links y Customize
description: Acciones de documento, colección y globales, enlaces del panel Connections, personalización en caliente y qué ejecuta el servidor.
---

Un DocType no es solo campos. Ferris modela también las **acciones** —un botón de
formulario, una operación sobre la selección de una lista, una orden global—, los
**enlaces** del panel Connections y las **personalizaciones** del sitio. Todo son
datos que viajan en la metadata: el Desk los pinta y el servidor los reautoriza.

## `DocType Action`

Una fila declara una acción y el servidor la lee de `tabDocTypeAction`. Las de un
DocType se publican en `DynMeta.actions` y en
`GET /api/doctype/actions/{doctype}`; las globales, en `GET /api/actions`.

| Campo | Tipo | Default | Uso |
|---|---|---|---|
| `name` | Data (fila) | | Identifica la fila; el editor borra exactamente esa acción. |
| `document_type` | Link `DocType` | | DocType al que pertenece; obligatorio salvo `Global`. |
| `label` | Data | | Texto visible; obligatorio. |
| `action_type` | Select | `Server Action` | `Server Action`, `Route` o `Widget`. |
| `action` | Data | | Método (`alertas.reconocer`), ruta (absoluta o del Desk) o `app/widget`; obligatorio. |
| `context` | Select | `Document` | `Document`, `Collection`, `Document + Collection` o `Global`. |
| `target` | Select | derivado | `Document`, `Selection`, `Query` o `None`. |
| `placement` | Select | `Menu` | `Menu`, `Toolbar`, `Primary` o `Button`. |
| `group` | Data | | Grupo del menú. |
| `order` | Int | `0` | Orden ascendente dentro del grupo; después, `label`. |
| `icon` | Data | | Nombre de Lucide; uno desconocido deja el icono vacío, nunca falla. |
| `variant` | Select | `Default` | `Default`, `Primary` o `Danger`. |
| `description` | Small Text | | Tooltip o subtítulo del menú. |
| `requires` | Data | | Expresión de regla; compuerta de la acción. |
| `visible_if` | Data | | Expresión de visibilidad. |
| `enabled_if` | Data | | Expresión de habilitación. |
| `show_disabled` | Check | `0` | Con `1`, un `enabled_if` falso la pinta deshabilitada. |
| `confirm` | Check | `0` | Pide confirmación antes de ejecutar. |
| `confirm_message` | Small Text | | Texto del diálogo; vacío usa el mensaje por defecto del Desk. |
| `params` | Table `Widget Param` | | Esquema de argumentos que rellena el usuario. |
| `success_message` | Data | `label` | Mensaje del resultado si el método no devuelve uno. |
| `refresh` | Select | `Auto` | `Auto`, `Document`, `List` o `None`. |
| `result_view` | Select | `Toast` | `Toast`, `Dialog` o `None`. |
| `row_action` | Check | `0` | Ofrece también la acción en cada fila de la lista. |
| `hidden` | Check | `0` | Oculta la acción de forma estática. |
| `app` | Data | | App propietaria; vacío significa fila del operador. |
| `managed` | Check | `0` | La fija `actions/` al aplicar y se reconcilia. |

`document_type` **no** se exige a nivel de DocType: el validador de `actions/`
impone «obligatorio salvo `Global`». El orden es `group` (vacío primero), `order`
ascendente y `label`. Para declararlas desde una app, ver
[Acciones](/apps/acciones/).

### Contexto, destino y colocación

`context` decide la superficie: `Document` (formulario), `Collection` (barra de
una lista), `Document + Collection` (ambas) o `Global` (fuera de cualquier
DocType). `target` es lo que recibe la acción; si no lo fijas se deriva a
`Document`, `Selection` o `None`, y `Query` trabaja sobre el filtro activo en vez
de sobre las filas marcadas. En `Document + Collection` el `target` guardado no
manda: el formulario entrega el documento y la colección entrega la selección o
el filtro. `placement` elige `Menu`, `Toolbar`, `Primary` o
`Button`, pero **`Button` solo lo dibuja un campo de formulario**. `row_action`
añade la acción al menú de cada fila (solo `Document`); la tabla está
virtualizada, así que debe ser barata.

### Parámetros

`params` reutiliza la tabla hija `Widget Param`: el mismo esquema sirve a un
widget y a una acción, y `parenttype` los separa. Una fila declara `param_name`,
`label`, `value_type` (`string`, `number`, `bool`, `doctype` o `json`), `default`,
`options` (array JSON para un `Select`), `required`, `description`, `group`,
`placeholder`, `depends_on`, `read_only` y `hidden`. El Desk los pide antes de
ejecutar y el servidor valida `args`: `required` salvo que `depends_on` lo oculte,
pertenencia a `options`, parseo de número o booleano y rechazo de claves no
declaradas.

### Reglas y autoridad

`requires`, `visible_if` y `enabled_if` comparten la gramática de `depends_on`
([reglas de metadata](/referencia/reglas/)), con hechos propios: `roles` y
`custom_permissions` (texto separado por comas, con `.includes(...)`), `can_read`, `can_write`,
`can_create`, `can_delete`, `can_submit`, `can_cancel`, `can_amend`, `is_new`,
`is_dirty`, `selection_count`, `page` (`form`, `list` o `global`), `user` y los
campos del documento por nombre o `doc.<campo>`.

```text
doc.status == 'active' && can_write
doc.roles.includes('System Manager')
```

`requires` es una compuerta (`403`); `visible_if` oculta y `enabled_if`
deshabilita (`409`). El Desk **falla abierto** al pintar y el servidor **falla
cerrado**. `requires` no sustituye los permisos del documento: el motor sigue
autorizando cada lectura y escritura. `show_disabled` decide si un `enabled_if`
falso la esconde (`0`, el default) o la pinta deshabilitada (`1`).

### Confirmación, resultado y refresco

`confirm` abre un diálogo antes de ejecutar y `confirm_message` es su texto.
`success_message` se anuncia si el método no devuelve mensaje; vacío usa `label`.
`result_view` elige `Toast` (default), `Dialog` para un `data` con estructura o
`None`. `refresh` decide qué recarga el Desk; la respuesta lo repite en
minúsculas (`auto`, `document`, `list`, `none`).

### Un `Button` apunta a una acción

Un campo `Button` no ejecuta un método: su `options` es el **nombre de una fila
`DocType Action`** con `placement = Button`. El servidor resuelve la fila y
aplica las mismas reglas, parámetros y confirmación. No hay un camino que acepte
un método suelto: es la misma frontera que impide que el cliente elija el método.

```text
campo:  { "fieldtype": "Button", "options": "cerrar-tarea" }
acción: { "name": "cerrar-tarea", "placement": "Button", … }
```

### Acciones globales

Una acción global declara `context = Global`, deja `document_type` vacío y usa
`target = None`. Se publica en `GET /api/actions` y se ejecuta en
`POST /api/action/global/{action}`; no aparece en un formulario ni en una fila.
Es el hueco para una operación de instalación y se controla con `requires`.

## Ejecución

| Ruta | Qué hace |
|---|---|
| `POST /api/action/{doctype}/{action}` | Acción de documento o de colección. |
| `POST /api/action/global/{action}` | Acción global. |
| `GET /api/doctype/actions/{doctype}` | Acciones declaradas para un DocType. |
| `GET /api/actions` | Acciones globales; exige sesión. |

El cliente **nunca** envía el nombre del método: envía el nombre de la fila y el
servidor la resuelve. El campo `context` usa la grafía capitalizada (`Document`);
la petición usa `document`, `collection` o `global` en minúscula.

```json
{ "context": "document", "name": "ALERTA-0001",
  "args": { "nota": "Revisada" }, "expected_version": 3 }
```

Una colección envía `selection` (nombres) o `filters`, según su `target`; una
global solo envía `args`.

```json
{ "context": "collection", "selection": ["A", "B"],
  "filters": [{ "field": "estado", "operator": "=", "value": "activo" }],
  "args": {} }
```

`expected_version` es opcional: se compara con la versión del documento cargado y
un desajuste es `409`. La respuesta es un sobre estable:

```json
{ "ok": true, "message": "Alerta reconocida", "refresh": "document",
  "redirect": null, "data": {}, "close": true }
```

`redirect` navega antes de refrescar y `close` cierra el diálogo aunque haya
`data`. Un método que devuelve un objeto con `ok` conserva el sobre; cualquier
otro valor se envuelve como `{ "ok": true, "data": <valor> }`, y un `ok: false`
se convierte en `409` con el mismo cuerpo.

El servidor resuelve la fila y comprueba que `document_type` y `context`
coinciden; en documento lee con `Read` (`403`/`404`); en colección exige
`selection` no vacía para `Selection` y la limita a **500** nombres, o usa
`filters` para `Query` y el método pagina; evalúa `requires` (`403`), luego
`visible_if`/`enabled_if` (`409`); valida `args`; despacha el `Server Action` por
el registro de métodos y normaliza el resultado. `Route` y `Widget` son de
cliente: el endpoint responde `400`, una ruta navega y un widget abre
`/plugins/<app>/widget/<widget>`; no hay ejecución de esos tipos en el servidor.

## `DocType Link`

Una fila declara una relación para el panel **Connections**. Se lee de
`tabDocTypeLink` y se publica en `DynMeta.links`:

| Campo | Uso |
|---|---|
| `link_doctype` | DocType del otro lado. |
| `link_fieldname` | Campo de **este** DocType que apunta al documento actual. |
| `table_fieldname` | Child table que contiene el campo, cuando el enlace no está en el padre. |
| `group` | Agrupación en el panel. |
| `hidden` | Declarado pero no ofrecido. |

`GET /api/doctype/connections/{doctype}/{name}` devuelve
`{ "connections": [ { link_doctype, link_fieldname, group, count, documents } ] }`.
Un enlace externo es una lista filtrada por `link_fieldname`; uno interno
(`table_fieldname`) pagina el DocType enlazado con un tope duro de **100** filas y
escanea en Rust. Se omiten los enlaces `hidden` o incompletos y los grupos vacíos.
Si una conexión interna necesita más de 100 filas, modela el dato como un `Link`
real en el padre.

## `Permission Type`

Declara un derecho propio (`approve`, `verify`, …) en `tabPermissionType` y lo
publica en `DynMeta.custom_permissions`; la asignación a roles vive en
`Custom DocPerm.custom_permissions`. Ver
[Permisos](/conceptos/permisos/#permission-type-y-custom_permissions).

## El payload de metadata

`GET /api/doctype/meta/{doctype}` sale de `effective_dyn_meta`, la misma función
para el handler REST y el Desk:

```text
registro → CustomizationStore::apply → Custom DocPerm → DynMeta::from_serde_meta
         → + actions + links + custom_permissions
```

Los tres conjuntos son **opcionales**: una base sin esos DocTypes devuelve listas
vacías, no un error; una fila corrupta sí falla.

## Customize Form

La superficie es `/api/customization/{doctype}`: `GET` lee, `POST …/fields` y
`DELETE …/fields/{fieldname}` gestionan custom fields, `POST …/properties` y
`DELETE …/properties/{property}` gestionan property setters, y `POST …/export`
escribe `<mundo>/customizations/<doctype>.json` para `ferris migrate`. El
detalle está en [Metadatos](/api/metadatos/#personalización).

Un custom field solo se aplica si el DocType no tiene ya ese `fieldname`; no
sobrescribe un campo compilado. Un property setter sobrescribe **una** propiedad
(o una del DocType con `fieldname = None`); `insert_after` también mueve un campo
compilado y `__first__` lo pone al principio. Una propiedad que `apply` no conoce
se almacena pero no tiene efecto: comprueba el nombre en
[campos y fieldtypes](/conceptos/campos-y-fieldtypes/).

## Scripts

`Client Script` (JavaScript del navegador) se carga por
`GET /api/scripts/client/{doctype}` como módulo blob con `import()`, nunca con
`eval`; `Server Script` (Rhai) corre en los hooks de `DocType Event` o se publica
en `/api/method/script.<script_name>`. Los límites están en
[ciclo de vida](/conceptos/controladores/#server-script-los-mismos-hooks-declarados-como-dato)
y en [scripts](/guias/scripts/); para un botón, usa `DocType Action`.
