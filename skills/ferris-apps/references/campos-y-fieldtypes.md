# Campos y fieldtypes

Referencia de apoyo de la skill `ferris-apps`. La fuente de verdad es
`FerrisCore/ferris-schema/src/fieldtype.rs` (`FIELDTYPES`), `FieldMeta` en
`FerrisCore/ferris-schema/src/registry/types.rs` y las páginas actuales
`/referencia/fieldtypes/` y `/conceptos/campos-y-fieldtypes/`.

## 1. Reglas del catálogo

- Hay **47** fieldtypes canónicos.
- El nombre es el de Frappe, con espacios y mayúsculas exactas: `Small Text`,
  `Dynamic Link`, `Table MultiSelect`, `Attach Image`.
- `fieldtype::canonical(name)` solo recorta espacios; la comparación es sensible
  a mayúsculas. No hay alias camelCase ni minúsculas.
- Un nombre desconocido (`Dat`, `Long Int`, `Icon`, `datetime`, `small text`) se
  **rechaza** en las rutas estrictas: personalización, carga del bundle del
  world y DocType almacenado.
- El fieldtype decide la **columna SQL**, la **validación** y el **control** del
  Desk.

### 1.1 Qué se guarda

- Cada campo declarado tiene una columna real, salvo:
  - `Table` → tabla hija propia;
  - `Section Break`, `Column Break`, `Tab Break` → solo layout;
  - `HTML`, `Button`, `Image`, `Heading` → sin valor propio;
  - `Fold` es legado: aparece en `NON_STORED_FIELDTYPES` pero **no** en
    `FIELDTYPES`, así que no se puede declarar como fieldtype nuevo.
- `Widget` no viaja en el payload (lo pinta el Desk).
- El documento se reconstruye desde las columnas y las tablas hijas; **no** hay
  blob JSON. Solo un campo `JSON` guarda JSON como valor.
- Un campo que no es columna ni tabla hija es un error de escritura.

## 2. Catálogo completo

Leyenda: **Col.** = columna propia; **Opc.** = `options`.

### Texto y contenido

| Fieldtype | Col. | Opc. | Qué hace / cuándo usarlo |
|---|---|---|---|
| `Data` | sí | — | Cadena corta de una línea; tipo por defecto. |
| `Text` | sí | — | Texto multilínea. |
| `Small Text` | sí | — | Texto de capacidad media. |
| `Long Text` | sí | — | Texto largo. |
| `Text Editor` | sí | — | Editor enriquecido; HTML saneado. |
| `Markdown Editor` | sí | — | Markdown; el Desk lo previsualiza. |
| `Code` | sí | lenguaje | Bloque de código; `options` declara el lenguaje. |
| `HTML` | no | HTML | Bloque HTML de solo lectura; el HTML sale de `options`. |
| `HTML Editor` | sí | — | HTML editable (extra de Ferris). |
| `JSON` | sí | — | Objeto/array serializado; se valida al escribir. |
| `Read Only` | sí | — | Muestra un valor calculado; no editable. |
| `Heading` | no | — | Solo una etiqueta de sección (extra). |
| `Button` | no | acción | Abre el `DocType Action` que nombra `options`; no guarda valor. |

### Numéricos

| Fieldtype | Col. | Opc. | Qué hace / cuándo usarlo |
|---|---|---|---|
| `Int` | sí | — | Entero. No existe `Long Int`. |
| `Float` | sí | `precision` | Decimal aproximado; solo magnitudes físicas. |
| `Currency` | sí | `precision` | Importe exacto; `NUMERIC(21,9)`/`DECIMAL(21,9)`/`TEXT` en SQLite; viaja como string decimal. |
| `Percent` | sí | `precision`, `min_value`, `max_value` | Porcentaje exacto; **no** se limita a 0–100 solo. |
| `Rating` | sí | — | Valoración; rango 0–5 por defecto, una cota declarada lo reemplaza. |
| `Duration` | sí | — | Duración editada como `HH:MM:SS`; se guarda en segundos; no admite negativos. |

### Fecha y hora

| Fieldtype | Col. | Opc. | Qué hace / cuándo usarlo |
|---|---|---|---|
| `Date` | sí | — | Fecha ISO `YYYY-MM-DD`. |
| `Datetime` | sí | — | Fecha y hora; RFC 3339 o `YYYY-MM-DD HH:MM:SS`. |
| `Time` | sí | — | Hora; `HH:MM` o `HH:MM:SS`. |
| `Week` | sí | — | Semana ISO `YYYY-Www` (extra); sin regla de tipo propia. |

### Selección y relaciones

| Fieldtype | Col. | Opc. | Qué hace / cuándo usarlo |
|---|---|---|---|
| `Select` | sí | lista separada por `\n` | Lista cerrada; el motor valida contra `options`. |
| `Check` | sí | — | Booleano `0`/`1`. |
| `Link` | sí | DocType destino | Referencia a otro documento; el motor comprueba que exista al escribir (`422 LinkNotFound`). |
| `Dynamic Link` | sí | **campo** que nombra el DocType | Referencia cuyo destino lo decide otro campo. |
| `Table` | no (tabla hija) | DocType hijo | Filas hijas reales con `parent`, `parenttype`, `parentfield`, `idx`. |
| `Table MultiSelect` | sí (`VARCHAR`) | DocType enlazado | Lista de nombres separados por comas; **no** es tabla hija. |

### Ficheros y media

| Fieldtype | Col. | Opc. | Qué hace / cuándo usarlo |
|---|---|---|---|
| `Attach` | sí | — | Adjunto (`File`); exige ruta o URL. |
| `Attach Image` | sí | — | Adjunto restringido a imagen. |
| `Attachment Gallery` | sí | — | Galería; los ficheros viven en el gestor de ficheros. |
| `Image` | no | **campo** que tiene la ruta | Muestra la imagen de otro campo; de solo lectura, no guarda valor. |
| `File` | sí | — | Fichero del store (extra). |
| `Signature` | sí | — | Firma dibujada; data URL base64 (`data:<mime>;base64,…`). |
| `Barcode` | sí | — | Código de barras. |
| `Geolocation` | sí | — | Coordenadas; GeoJSON (geometry o feature collection) o `"lat,lon"`. |

### Credenciales

| Fieldtype | Col. | Opc. | Qué hace / cuándo usarlo |
|---|---|---|---|
| `Password` | sí | — | Hash irreversible; toda lectura devuelve `PASSWORD_MASK`. |
| `Secret` | sí | — | Cifrado AES-256-GCM recuperable; toda lectura devuelve `SECRET_MASK`; el plaintext solo con `DocumentEngine::read_secret` en servidor. |

### Validadores de cadena (extras de Ferris)

| Fieldtype | Col. | Opc. | Qué hace / cuándo usarlo |
|---|---|---|---|
| `Email` | sí | — | Valida formato de correo. |
| `Phone` | sí | — | Valida formato de teléfono. |
| `URL` | sí | — | Valida URL. |
| `Color` | sí | — | Color con selector; se guarda como cadena. |

### Layout

| Fieldtype | Col. | Opc. | Qué hace / cuándo usarlo |
|---|---|---|---|
| `Tab Break` | no | — | Abre una pestaña; `fieldname` actúa de ancla. |
| `Section Break` | no | — | Abre una sección. |
| `Column Break` | no | — | Abre una columna. |

### Widget

| Fieldtype | Col. | Opc. | Qué hace / cuándo usarlo |
|---|---|---|---|
| `Widget` | no viaja | `<app>/<widget>` | Widget del Desk dentro del formulario; no lleva valor. |

## 3. `FieldMeta`: propiedades

Las propiedades viajan en el JSON del DocType con estos nombres. Las que no se
declaran toman el valor por defecto (`false`, `None`, `0`).

### Identidad y valor

| Propiedad | Tipo | Efecto |
|---|---|---|
| `fieldname` | string | Nombre en el documento y de la columna/clave. |
| `label` | string? | Etiqueta visible; si falta, se usa `fieldname`. |
| `fieldtype` | string | Uno de los 47. |
| `options` | string? | `Select` (lista), `Link`/`Table` (DocType), `Image` (campo), `Button` (acción), `Code` (lenguaje), `Widget` (`<app>/<widget>`). |
| `default` | string? | Valor inicial; se siembra al materializar un Single. |
| `description` | string? | Texto de ayuda bajo el control. |
| `placeholder` | string? | Texto de ayuda del control. |

### Comportamiento

| Propiedad | Efecto |
|---|---|
| `reqd` | El motor rechaza el documento si el valor es nulo. |
| `read_only` | El Desk no edita; el motor **no** lo impone por sí solo. |
| `read_only_on_load` | Editable al crear; bloqueado al abrir uno existente. |
| `hidden` | Fuera del formulario. |
| `unique` | Unicidad declarada; se materializa al crear el índice. |
| `set_only_once` | El primer guardado lo fija; un update posterior lo rechaza. |
| `allow_on_submit` | Único caso en que puede cambiar con `docstatus = 1`. |
| `no_copy` | Se excluye al duplicar. |
| `depends_on` | Visibilidad condicional (Desk). No es regla de servidor. |
| `mandatory_depends_on` | Obligatoriedad condicional (Desk y motor). |
| `read_only_depends_on` | Solo lectura condicional (Desk y motor). |
| `fetch_from` | `"link_field.source_field"`: al cambiar el `Link`, copia el valor. |
| `fetch_if_empty` | Solo aplica `fetch_from` si el campo está vacío. |
| `virtual` | Campo calculado: no se persiste, de solo lectura. |
| `mask` | Enmascara la lectura salvo rol con permiso `mask` en ese `permlevel`. |

### Presentación y permisos

| Propiedad | Efecto |
|---|---|
| `in_list_view` | Columna disponible en la lista. |
| `in_standard_filter` | Filtro estándar de la lista. |
| `in_global_search` | Entra en la búsqueda global. |
| `in_preview` | Visible en la previsualización de la lista. |
| `bold` | Etiqueta en negrita. |
| `columns` | Ancho en columnas de rejilla (1–12). |
| `permlevel` | Nivel de permiso de campo; `> 0` exige una regla `DocPerm` con ese nivel y el derecho. |
| `precision` | Escala de `Float`/`Currency`/`Percent`; más decimales → rechazo. |
| `min_value` / `max_value` | Límites numéricos. |
| `non_negative` | Prohíbe negativos. |
| `length` / `max_length` | Longitud en caracteres, no bytes. |
| `collapsible` / `collapsible_depends_on` / `hide_border` | Agrupación visual de una sección. |
| `print_hide` / `report_hide` / `print_width` / `width` | Impresión e informes. |
| `remember_last_selected_value` / `in_filter` | Comodidad de selección. |
| `ignore_user_permissions` | No aplica permisos de usuario al campo. |
| `ignore_xss_filter` | No aplica el filtro XSS al valor. |
| `convert_to_user_timezone` | Convierte la fecha/hora a la zona del usuario. |
| `link_filters` | Filtro del picker de un `Link`; no amplía permisos. |
| `search_index` | Índice de búsqueda declarado. |
| `sort_options` | Ordena las opciones del `Select`. |
| `ignore_xss_filter_field` | Variante de filtro XSS para el campo. |

## 4. Recetas de decisión

### Dinero, cantidades y porcentajes

- Importe monetario → `Currency`. Nunca `Float`.
- Porcentaje → `Percent` + `min_value`/`max_value` si el rango importa.
- Cantidad física con decimales → `Float`.
- Contador entero → `Int`.
- Tiempo trabajado → `Duration` (segundos; el Desk muestra `HH:MM:SS`).
- Puntuación 0–5 → `Rating`.

### Credenciales

| Necesitas | Usa |
|---|---|
| Contraseña que solo se verifica | `Password` |
| Clave de API, secreto OAuth, webhook key que el servidor debe recuperar | `Secret` |
| Secreto del operador, no legible por el guest | `config` con `value-type = "secret"` |
| Secreto propio de la app | fichero en `/world/secrets/` |

### Relaciones

| Necesitas | Usa |
|---|---|
| Apuntar a un documento de otro DocType | `Link` con `options = "<DocType>"` |
| Apuntar a un destino que decide otro campo | `Dynamic Link` con `options = "<campo_que_nombra_el_doctype>"` |
| Varias filas hijas con campos propios | `Table` + DocType hijo `is_child_table` |
| Varios enlaces en una sola columna | `Table MultiSelect` |
| Guardar el valor de un campo al elegir un Link | `fetch_from` (+ `fetch_if_empty` si solo debe rellenar vacíos) |

### Texto y contenido

| Necesitas | Usa |
|---|---|
| Nombre, código, referencia corta | `Data` |
| Descripción, notas | `Text` / `Small Text` / `Long Text` |
| Documento enriquecido | `Text Editor` |
| Documentación técnica en Markdown | `Markdown Editor` |
| Fragmento de código o configuración | `Code` |
| Bloque informativo fijo | `HTML` |
| HTML editable por el usuario | `HTML Editor` |
| Estructura arbitraria que **es** JSON | `JSON` |

### Ficheros

| Necesitas | Usa |
|---|---|
| Un adjunto cualquiera | `Attach` |
| Un adjunto que debe ser imagen | `Attach Image` |
| Mostrar la imagen de otro campo | `Image` con `options = "<field>"` |
| Un fichero del store | `File` |
| Galería | `Attachment Gallery` |
| Firma | `Signature` |
| Coordenadas | `Geolocation` |

### Presentación

| Necesitas | Usa |
|---|---|
| Pestañas | `Tab Break` |
| Sección | `Section Break` |
| Columnas dentro de una sección | `Column Break` |
| Etiqueta sin valor | `Heading` |
| Botón que lanza una acción | `Button` con `options = "<nombre_de_la_acción>"` |
| Widget de app en el formulario | `Widget` con `options = "<app>/<widget>"` |
| Valor calculado de solo lectura | `Read Only` o `virtual: true` |

## 5. Validación en el motor

`ferris_document::validation::validate_field` aplica, en orden:

1. `reqd` si el valor es nulo.
2. La regla del fieldtype:
   `Link`, `Select`, `Email`, `Phone`, `URL`, `Currency`/`Float`, `Int`,
   `Percent`, `Rating`, `Duration`, `Date`/`Datetime`/`Time`, `Check`, `JSON`,
   `Geolocation`, `Signature`, `Attach`/`Attach Image`.
3. `max_length` contando caracteres.
4. `min_value` y `max_value`.

Los tipos sin regla propia (`Text`, `Heading`, breaks) solo pasan por 1, 3 y 4.
Un `Percent` con `"abc"` o una `Signature` con un objeto se rechazan: no caen en
un `_ => {}`.

`Link`/`Dynamic Link`/`Table MultiSelect` se validan contra la existencia real
del destino al escribir; un destino virtual lo decide su provider.

## 6. Ejemplos JSON

### Campos comunes

```json
{
  "fieldname": "customer",
  "fieldtype": "Link",
  "label": "Customer",
  "options": "Customer",
  "reqd": true,
  "in_list_view": true,
  "in_standard_filter": true
}
```

```json
{
  "fieldname": "items",
  "fieldtype": "Table",
  "label": "Lines",
  "options": "Sales Invoice Item"
}
```

```json
{
  "fieldname": "status",
  "fieldtype": "Select",
  "label": "Status",
  "options": "Draft\nOpen\nClosed",
  "default": "Draft",
  "in_list_view": true
}
```

```json
{
  "fieldname": "total",
  "fieldtype": "Currency",
  "label": "Total",
  "precision": 2,
  "read_only": true,
  "non_negative": true
}
```

```json
{
  "fieldname": "api_secret",
  "fieldtype": "Secret",
  "label": "API secret"
}
```

### Condicionales y fetch

```json
{
  "fieldname": "reason",
  "fieldtype": "Text",
  "label": "Reason",
  "depends_on": "status == \"Closed\"",
  "mandatory_depends_on": "status == \"Closed\""
}
```

```json
{
  "fieldname": "customer_name",
  "fieldtype": "Data",
  "label": "Customer name",
  "fetch_from": "customer.customer_name",
  "fetch_if_empty": true,
  "read_only": true
}
```

### Hijo

```json
{
  "name": "Sales Invoice Item",
  "is_child_table": true,
  "fields": [
    { "fieldname": "item_code", "fieldtype": "Link", "options": "Item",
      "reqd": true, "in_list_view": true },
    { "fieldname": "qty", "fieldtype": "Float", "default": "1" },
    { "fieldname": "rate", "fieldtype": "Currency", "precision": 2 },
    { "fieldname": "amount", "fieldtype": "Currency", "precision": 2,
      "read_only": true }
  ]
}
```

Un DocType hijo **no** declara `parent`, `parenttype`, `parentfield` ni `idx`:
los añade el motor.

## 7. Errores y trampas

| Error / trampa | Causa | Solución |
|---|---|---|
| `unknown fieldtype` al cargar | nombre fuera de los 47 o mal escrito | usa el nombre canónico exacto |
| `422` por `Currency` | demasiados decimales para `precision` | ajusta el valor o la escala; no se redondea solo |
| `422 LinkNotFound` | el `Link` apunta a una fila inexistente | crea la fila o corrige el valor |
| el campo no aparece | `depends_on` falso, `hidden`, `permlevel` o DocType no registrado | revisa metadata y permisos |
| el campo aparece pero no bloquea el guardado | `depends_on` no es regla de servidor | usa `mandatory_depends_on` o un hook `validate` |
| `Password` no se puede leer | es irreversible | usa `Secret` si necesitas recuperarlo |
| `Image` no guarda | muestra otro campo | guarda la ruta en un `Attach`/`Data` y apunta `options` ahí |
| `Table MultiSelect` no tiene filas | no es una tabla hija | usa `Table` si necesitas filas |
| un campo nuevo no tiene datos | se añadió una columna nullable | rellena con `ferris migrate`/script, no esperes un default retroactivo |
| un campo quitado sigue en la base | quitar del JSON no borra la columna | el borrado de datos es una acción explícita |
