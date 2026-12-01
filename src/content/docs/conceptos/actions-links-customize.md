---
title: Actions, Links y Customize
description: Botones de formulario, panel de Connections, campos y propiedades en caliente, y qué se ejecuta realmente.
---

Un DocType no es solo campos. Ferris modela también las **acciones** de un
formulario, los **enlaces** del panel de Connections y las **personalizaciones**
del sitio, todo como datos que viajan en el payload de metadata.

## `DocType Action`

Una fila declara un botón de formulario o de lista. El servidor las lee de
`tabDocTypeAction` y las publica en `DynMeta.actions`:

| Campo | Uso |
|---|---|
| `name` | Nombre de la fila; permite al editor borrar exactamente esa acción. |
| `label` | Texto del botón. |
| `action_type` | `Server Action` o `Route` (el `action_type` de Frappe). |
| `action` | El método `/api/method/…` o la ruta que invoca. |
| `group` | Agrupación opcional en el Desk. |
| `hidden` | Declarada pero no ofrecida. |

Orden de presentación: por `group` y luego por `label`, así que el Desk no depende
del orden de inserción.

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

### Cómo se resuelven los connections

`GET /api/doctype/connections/{doctype}/{name}` devuelve
`{ "connections": [ { link_doctype, link_fieldname, group, count, documents } ] }`.

- **Enlace externo** (sin `table_fieldname`): una lista del DocType enlazado con
  `filters = { link_fieldname: name }`. Pasa por `DocStore::list`, es decir, por el
  filtro de `Read` del motor.
- **Enlace interno** (`table_fieldname`): esta ruta no consulta la tabla hija, así
  que se pagina el DocType enlazado (tope duro de **100** filas) y se escanea en
  Rust. Es explícito a propósito.
- Se omiten los enlaces `hidden` o incompletos, y los grupos sin documentos no se
  emiten.

:::caution[El tope de 100]
Una conexión interna solo ve las primeras 100 filas del DocType enlazado. Si tu
caso necesita más, el dato debe modelarse como un `Link` real en el padre, no
dentro de una child table.
:::

## `Permission Type`

Declara un derecho con nombre propio para el DocType (`approve`, `verify`, …). Se
lee de `tabPermissionType` y se publica en `DynMeta.custom_permissions` con `role`
vacío: es la **declaración**. La asignación a roles vive en
`Custom DocPerm.custom_permissions`, y la resuelve
`has_custom_permission`/`has_custom_permission_on`.

Detalle en [Permisos](/conceptos/permisos/#permission-type-y-custom_permissions).

## El payload de metadata

`effective_dyn_meta(pool, doctype)` es la única función que construye
`GET /api/doctype/meta/{doctype}`:

```text
registro  →  CustomizationStore::apply  →  Custom DocPerm  →  DynMeta::from_serde_meta
          →  + actions  + links  + custom_permissions
```

El handler REST y el Desk llaman a la misma función, así que el servidor y la
SPA trabajan con exactamente el mismo payload. Los tres conjuntos de filas son
**opcionales**: una base que nunca creó sus DocTypes de metadata devuelve listas
vacías, no un error. Una fila corrupta sí falla: es metadata rota, no ausencia.

## Customize Form

La superficie de personalización es `/api/customization/{doctype}`:

| Método y ruta | Efecto |
|---|---|
| `GET /api/customization/{doctype}` | Campos y propiedades actuales. |
| `POST …/fields` | Añade o reemplaza un custom field. |
| `DELETE …/fields/{fieldname}` | Borra el custom field. |
| `POST …/properties` | Añade o reemplaza un property setter. |
| `DELETE …/properties/{property}` | Borra el setter. |
| `POST …/export` | Exporta una selección al formato de mundo de un plugin. |

### Custom Fields

Un campo añadido en runtime se guarda en `tab_custom_field` y se aplica **solo si
el DocType no tiene ya un campo con ese `fieldname`**: un custom field **no puede
sobrescribir** un campo compilado; para cambiar su comportamiento se usa un
property setter. `fieldtype` pasa por el allowlist canónico
(`fieldtype::canonical`), así que solo se acepta la grafía exacta y un nombre
desconocido es `SchemaError::InvalidFieldType`; un `label` vacío se rellena
con el `fieldname`; `insert_after` coloca el campo tras el ancla (o al final si no
existe); y los layout breaks (`Tab Break`, `Section Break`, `Column Break`) son
custom fields normales. Un campo custom es un `FieldMeta` más: valida, aparece en el
formulario y cuenta para permisos de campo.

### Property Setters

Un setter sobrescribe **una** propiedad de un DocType o de uno de sus campos.
`fieldname = None` significa "propiedad del DocType".

La lista siguiente es un **subconjunto de referencia**, no una lista cerrada.
`apply_field_property` reconoce además las propiedades de formato y validación:

```text
label, fieldtype, options, default, description, placeholder, depends_on,
reqd, hidden, read_only, in_list_view, in_standard_filter, unique,
precision, max_length, min_value, max_value, non_negative, width, print_width,
length, fetch_from, fetch_if_empty, bold, allow_on_submit, read_only_on_load,
no_copy, set_only_once, search_index, sort_options, in_global_search,
in_preview, in_filter, print_hide, report_hide, ignore_user_permissions,
ignore_xss_filter, ignore_xss_filter_field, convert_to_user_timezone,
remember_last_selected_value, hide_border, collapsible,
collapsible_depends_on, mandatory_depends_on, read_only_depends_on,
columns, permlevel, mask
```

Propiedades de DocType que `apply_doctype_property` reconoce:

```text
title_field, show_title_field_in_link, search_fields, naming_series,
sort_field, sort_order, description, date_field, default_view,
kanban_group_field, kanban_card_fields, calendar_end_field,
calendar_title_field, tree_parent_field, tree_label_field,
tree_expanded_levels, gantt_start_field, gantt_end_field,
gantt_dependency_field, gantt_progress_field
```

Y una propiedad reservada muy útil: **`insert_after`**. Se aplica al final, cuando
los valores ya están puestos, y mueve el campo (también uno compilado) a la
posición indicada. El ancla `__first__` lo pone al principio. Un ancla inexistente
deja el campo donde estaba, en lugar de mandarlo al final.

`Custom Field` y `Property Setter` **sí** funcionan por la vía del DocType: la
escritura por `/api/resource/Custom Field` se proyecta a `tab_custom_field` (y
`Property Setter` a `tab_property_setter`), la siguiente lectura de
`effective_meta` ya los ve y borrar la fila revierte el efecto. No hay una tabla
paralela que se quede sin leer.

:::caution[Propiedades desconocidas]
Un setter con una propiedad que `apply` no conoce se **almacena** pero no tiene
efecto. No hay error. Si una personalización "no hace nada", comprueba el nombre
contra las dos listas de arriba antes de suponer que la propiedad no existe.
:::

Un `fieldtype` puesto por setter pasa por el mismo allowlist que un custom field y
se guarda canonicalizado.

### `custom = 1`

Un DocType declarado por la app puede marcarse `custom` (`custom: true` en
`DoctypeMeta`, `custom = true` en la macro). Es una señal de que el DocType nace
para personalizarse en el sitio, no una regla de permisos.

### Export a un mundo de plugin

`POST /api/customization/{doctype}/export` escribe los cambios seleccionados como
`<mundo>/customizations/<doctype>.json` (en un bench,
`apps/<app>/customizations/…`), con esta forma:

```json
{ "doctype": "Task",
  "fields": [ { "fieldname": "priority", "fieldtype": "Select", "options": "Low\nHigh" } ],
  "properties": [ { "fieldname": null, "property": "title_field", "value": "subject" } ] }
```

El nombre del DocType viaja **dentro** del fichero porque el nombre del fichero es
un stem saneado (`Task-Line` para `Task Line`) y no se puede revertir. `ferris
migrate` aplica esos ficheros de vuelta a `tab_custom_field` y
`tab_property_setter`, que es lo que hace efectivo un mundo exportado en una base
nueva. El endpoint acepta un `ExportScope` para exportar solo lo que el usuario
cambió en esta sesión (`{"Fields": [...]}` o
`{"Properties": [[fieldname, property], ...]}`), de modo que el fichero sea un diff
revisable y no una foto de todas las personalizaciones previas.

## Client Script y Server Script

Los dos DocTypes existen y **se ejecutan**, en lados distintos:

- **`Client Script`** es JavaScript del navegador y solo lo crea un
  `System Manager`. `GET /api/scripts/client/{doctype}` devuelve los scripts
  habilitados y el formulario los carga una vez por apertura como módulo blob con
  `import()`, nunca con `eval`/`new Function`. La API `ferris` expone `doc`,
  `get_value`, `set_value`, `refresh`, `call`, `on`, `off`, `abort`, `notify` y
  `log`; `on` cubre `validate`, `before_save`, `after_save` y `refresh`. Un
  script que falla se registra y se salta sin tumbar el documento. El servidor no
  ejecuta ese JavaScript.
- **`Server Script`** es Rhai en el servidor: las filas `DocType Event` corren en
  los hooks Before/After Insert/Save/Submit/Cancel/Delete, en orden de `name`, y
  las filas `API` se publican en `/api/method/script.<script_name>`. `abort(...)`
  o un resultado inválido detienen la escritura con `400`; la sintaxis se valida
  al guardar. No tiene base de datos, red, ficheros ni runtime.

El reparto de eventos, los límites del sandbox y los ejemplos están en
[ciclo de vida](/conceptos/controladores/#server-script-los-mismos-hooks-declarados-como-dato)
y en [scripts](/guias/scripts/).

Para lógica de negocio, el camino es:

| Necesitas | Usa |
|---|---|
| Lógica in-process del framework | Un hook `HookFn` ([controladores](/conceptos/controladores/)). |
| Comportamiento de una app externa | Un plugin WASM con `doctype-event`. |
| Lógica de documento editable por un administrador | `Server Script` en Rhai. |
| Personalización de formulario en el navegador | `Client Script` en JavaScript. |
| Un botón que llame a algo | `DocType Action` con `action_type = Server Action`. |
| Un enlace en el panel Connections | `DocType Link`. |
