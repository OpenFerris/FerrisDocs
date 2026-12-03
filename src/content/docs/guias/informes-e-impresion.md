---
title: Informes e impresión
description: Query, List y Script Reports con CSV y totales, y el Print Format mínimo con su motor Jinja/Typst, tres rutas y un visor simple.
---

Dos verticales que suelen confundirse:

- **Report** ejecuta una definición guardada y devuelve filas;
- **Print** renderiza **un documento** con una plantilla y devuelve un fichero.

Un `List Report` se arma en el diálogo del Desk y se guarda como fila del
DocType; los demás informes se editan en el formulario genérico. Print no tiene
constructor visual: su definición es una fila de `Print Format`.

## Report: una definición guardada

Un `Report` declara `report_name`, `ref_doctype`, `report_type`, `query` y
`script`. `ref_doctype` es obligatorio en todos los tipos ejecutables.

| `report_type` | Fuente | Dónde se ejecuta |
|---|---|---|
| `Query Report` | SQL con `:placeholders` en `query` | servidor (`ferris-report`) |
| `List Report` | definición JSON versionada en `query` | Desk, sobre el endpoint de lista |
| `Script Report` | Rhai en `script` | servidor, con `query(sql)` de solo lectura |
| `Custom Report` | — | **no** se ejecuta |

`GET /api/report` lista las definiciones que el llamante puede leer y
`GET /api/report/{name}` devuelve una. Ninguna de las dos publica el SQL ni el
script: son código de administrador y se quedan en el servidor. Lo que sí se
publica son los **filtros**: un Query Report los deriva de los `:placeholders`
de su SQL; un Script Report los declara en el campo JSON `filters`; un List
Report devuelve `[]` porque su definición no los declara aparte.

### Query Report

```json
{
  "name": "Notas abiertas",
  "report_name": "Notas abiertas",
  "ref_doctype": "Nota",
  "report_type": "Query Report",
  "query": "SELECT name, titulo FROM tabNota WHERE estado = :estado"
}
```

Los **filtros se derivan de los placeholders**: `:estado` se convierte en el
filtro `estado`. El cliente solo puede pasar las claves que la SQL declara; una
clave no declarada es `400`. Los valores siempre van **bindeados**, nunca
interpolados. El motor valida la consulta como una sola sentencia de solo
lectura (`SELECT`/`WITH`), aplica un tope de 10 000 filas y un deadline de 30 s.

Se ejecuta con `POST /api/report/{name}/run`, con `{ "filters": { … } }`; la
respuesta trae `columns` y `rows`, y la exportación se pide aparte. Un Query
Report exige permiso **`Report` sobre el `ref_doctype`** además de poder leer la
fila `Report`; no basta con `Read` sobre el DocType.

Una columna declarada `Currency`/`Percent` se decodifica como decimal exacto y
viaja en forma canónica (`"0.10"`), no como número en coma flotante; un agregado
monetario conserva la exactitud. El resto de columnas se decodifica por su
`fieldtype`; una columna sin tipo se sirve como texto.

### List Report

Un `List Report` guarda en `query` una definición JSON versionada —columnas,
filtros, orden, límite, agrupación y funciones de agregado— que crea o edita el
constructor del Desk. Un informe guardado se puede reabrir y volver a guardar
desde el mismo diálogo; no hay una copia paralela en el navegador. Sin
agrupación se ejecuta con el endpoint de lista del DocType; con `group_by` se
ejecuta con
`POST /api/resource/{doctype}/aggregate`, que usa el mismo
`DocumentEngine::list` (mismos filtros, permiso `Read` y `User Permission`),
no un segundo motor SQL.

```json
{
  "version": 1,
  "columns": ["name", "estado", "prioridad"],
  "filters": [],
  "sort": { "field": "modified", "direction": "desc" },
  "limit": 100,
  "group_by": ["estado"],
  "aggregates": [
    { "func": "count", "field": null, "alias": "count" },
    { "func": "sum", "field": "importe", "alias": "total_importe" }
  ]
}
```

`group_by` acepta uno o varios campos (incluidos `name`, `owner`, `docstatus`,
`creation` y `modified`). Cada agregado usa `count`, `sum`, `avg`, `min` o
`max`; salvo `count`, exige un campo numérico (`Int`, `Float`, `Currency` o
`Percent`). La respuesta agrupada trae `columns`, `rows` (una por grupo) y
`totals`; `limit` acota los grupos devueltos y el escaneo queda en 10 000
filas. Un campo inexistente o no numérico es `400`, y un resultado recortado
marca `truncated`.

La exportación de un List Report se construye en el navegador sobre las filas
ya pintadas: CSV con las mismas columnas y totales, o JSON con `columns`,
`rows` y `totals`. El escapado y la protección contra fórmulas son los de la
vista de lista.

### Script Report

Un `Script Report` es Rhai. El script recibe `params` (los filtros ya
resueltos), puede llamar `query(sql)` y devuelve `#{ columns, rows }` o un array
de filas. Corre en `spawn_blocking` porque Rhai es síncrono.

```text
let rows = query(
    "SELECT name, estado, prioridad FROM tabTarea ORDER BY modified DESC"
);

let abiertas = [];
for fila in rows {
    if fila.estado != "Cerrada" {
        abiertas.push(fila);
    }
}

#{
    columns: [
        #{ fieldname: "name", label: "Tarea", fieldtype: "Link" },
        #{ fieldname: "estado", label: "Estado", fieldtype: "Data" },
        #{ fieldname: "prioridad", label: "Prioridad", fieldtype: "Data" }
    ],
    rows: abiertas
}
```

Cada llamada a `query(sql)` pasa por el mismo motor que un Query Report, con el
`ref_doctype` del informe: una sola sentencia de solo lectura, tope de filas,
deadline y permiso `Report`. Una mutación (`DELETE`, `UPDATE`, …) nunca llega a
la base de datos. El script no cambia el DocType que autoriza la lectura ni abre
otra conexión. El lexer de solo lectura no es un sandbox por tabla: una consulta
que nombre otra tabla puede leerla, y por eso la fila es de administrador.

Un Script Report **declara sus filtros** en el campo JSON `filters` de la fila
`Report`; `GET /api/report/{name}` los publica y el Desk los pinta. Cada entrada
es `{ "fieldname", "label", "fieldtype", "default", "options", "reqd" }`, con
`fieldtype` en `Date`, `Data`, `Link`, `Select`, `Check`, `Int`, `Float` o
`Currency`. `Link` y `Select` nombran su destino u opciones en `options`; un
`default` debe tener ya el tipo del control. El servidor valida el JSON al
guardar la fila y otra vez antes de ejecutar el script, rellena los defaults,
rechaza una clave no declarada y exige las `reqd`.

```json
[
  { "fieldname": "estado", "label": "Estado", "fieldtype": "Select",
    "options": "abierta\ncerrada", "default": "abierta" },
  { "fieldname": "desde", "label": "Desde", "fieldtype": "Date", "reqd": true }
]
```

El Desk envía los valores al ejecutar; un llamante de la API que omita un filtro
`reqd` o mande una clave desconocida recibe una validación. El script los lee en
`params`. Un Query Report ignora `filters` porque los deriva del SQL; un List
Report tampoco los declara.

La ejecución y la exportación comparten el runner y `export_rows`, y la fuente
no sale del servidor. El detalle de Rhai, sus límites y su validación está en
[Scripts](/guias/scripts/).

### Ejecutar y exportar

```http
POST /api/report/Notas%20abiertas/run
Content-Type: application/json

{ "filters": { "estado": "abierta" } }
```

```http
GET /api/report/Notas%20abiertas/export?format=csv&filters=%7B%22estado%22%3A%22abierta%22%7D
```

| `format` | Salida |
|---|---|
| `csv` (por defecto) | texto separado por comas |
| `tsv` | tabuladores |
| `md` / `markdown` | tabla Markdown |
| `html` | tabla HTML |
| `json` | filas serializadas |

`filters` viaja como un **único parámetro** con JSON codificado en URL.

### Informes preparados

Un informe grande puede prepararse en segundo plano. `POST
/api/report/{name}/prepare` valida la definición y los filtros, guarda una
ejecución `queued` y encola el job `report.prepare`; la petición vuelve con el
`id`. El worker ejecuta el informe **como la cuenta que lo creó** (`created_by`),
nunca como el usuario de sistema, y guarda las filas por páginas.

```http
POST /api/report/Notas%20abiertas/prepare
{ "filters": { "estado": "abierta" } }

GET  /api/report/prepared/{id}
GET  /api/report/prepared/{id}/rows?page=1
GET  /api/report/prepared/{id}/export?format=csv
DELETE /api/report/prepared/{id}
```

| Ruta | Efecto |
|---|---|
| `POST /api/report/{name}/prepare` | crea y encola; `201` con `id` |
| `GET /api/report/prepared` | los preparados que el llamante puede ver |
| `GET /api/report/prepared/{id}` | estado, progreso, filas y páginas |
| `GET /api/report/prepared/{id}/rows?page=N` | una página del resultado |
| `GET /api/report/prepared/{id}/export` | el resultado completo como fichero |
| `DELETE /api/report/prepared/{id}` | cancela uno en curso o borra el terminado |

La ejecución interactiva mantiene el tope de 10 000 filas; un preparado sube a
50 000 y sigue sujeto al mismo deadline. Un informe que falla se guarda como
`failed` con el mensaje y el job **no** se reintenta: repetir una consulta cuya
definición está mal solo ocupa un worker. Sin rol `worker`/`scheduler` no hay
cola y `prepare` falla con un error tipado en vez de ejecutar en línea.

### Totales

La vista de informe de la lista pinta **contadores por estado**. Son tres
llamadas de lista con `limit_page_length=1`: el número sale del `total` de la
respuesta, no de contar las filas visibles. El conjunto que describen es el
filtrado **sin** el filtro de estado del operador; la tabla sí honra todos los
filtros. El CSV de esa página se genera en el navegador; el de un Query o Script
Report, en el servidor.

## Print: un documento, un formato

Un **`Print Format`** es la única fuente del layout. Referencia el DocType que
imprime y lleva todo lo demás en la misma fila:

| Campo | Significado |
|---|---|
| `format_name` | nombre legible del formato |
| `doc_type` | DocType al que se aplica (`Link` a `DocType`) |
| `description` | texto libre para el selector |
| `engine` | `Jinja` o `Typst` |
| `template` | fuente del formato en el lenguaje del motor |
| `template_dir` | subcarpeta relativa de la raíz `FERRIS_PRINT_TEMPLATE_DIR` para includes/extends |
| `parameters` | objeto JSON con valores por defecto para `params` |
| `sample_data` | documento de ejemplo para la vista previa |
| `paper_size`, `orientation`, `scale` | geometría de página |
| `margin_top/bottom/left/right` | márgenes en milímetros |
| `enabled` | si el formato se ofrece |

`Print Settings` (Single) es el fallback de instalación para `paper_size`,
`orientation` y `scale`; los valores de la fila ganan. La geometría se edita en
el **formulario genérico** del `Print Format`; el diálogo de impresión no la
duplica.

No hay `Letterhead`, ni cabecera/pie/logo, ni marca de agua, ni presets. Un
layout con membrete se escribe en la propia plantilla o se implementa en una
app.

### Los dos motores terminan en Typst

```text
Jinja → MiniJinja → fuente Typst ─┐
Typst ───────────────────────────┴→ tipografía → PDF/SVG/PNG/HTML
```

`Typst` compila la plantilla tal cual. `Jinja` la pasa primero por MiniJinja: la
plantilla es **Typst con expresiones Jinja**, así que el usuario puede usar
`{% for %}`, `{% if %}`, macros, herencia (`{% extends %}`/`{% include %}`) y
filtros, sin aprender un AST propietario.

```jinja
#set page(width: 120mm, height: 90mm)
#set text(size: 9pt)
#text(size: 15pt)[Factura {{ doc.number | typst }}]

{% for item in doc.items %}
{{ item.name | typst }} — {{ item.qty }} × {{ item.rate | money }}
{% endfor %}

#text(size: 12pt)[Total: {{ params.total | money }}]
```

### Includes, extends y carpetas de plantilla

El servidor fija una **raíz de plantillas** con `FERRIS_PRINT_TEMPLATE_DIR`. Si
la variable no existe y el directorio `templates/print` está presente, se usa
ese. La raíz nunca se toma del usuario ni del directorio de trabajo de una
petición.

El campo `template_dir` de `Print Format` es una **subcarpeta relativa** dentro
de esa raíz. Ahí viven tanto los parciales de Jinja como los ficheros que Typst
lee con `read()`:

```text
templates/print/
└── invoice/
    ├── base.typ
    ├── line.typ
    └── ...
```

```jinja
{# invoice/base.typ #}
#set text(size: 11pt)
{% block body %}{% endblock %}
```

```jinja
{# Print Format: template_dir = "invoice" #}
{% extends "base.typ" %}
{% block body %}
  {% include "line.typ" %}
  Total: {{ params.total | money }}
{% endblock %}
```

Las rutas son relativas, no se admite `/`, `..` ni un enlace simbólico que salga
de la raíz; una carpeta insegura o inexistente es un `validation-failed`. Sin
raíz configurada, una plantilla que pida `template_dir` o use un include falla
con un error que dice que falta `FERRIS_PRINT_TEMPLATE_DIR`.

### Contexto de la plantilla

| Variable | Contenido |
|---|---|
| `doc` / `document` | el documento completo |
| `params` | `parameters` del formato, con los `params` de la petición encima |
| `meta` | metadatos del DocType, cuando el llamante los tiene |
| `user` | usuario que pide la impresión |
| `now`, `today`, `now_unix` | fecha/hora del render |
| `format` | `name`, `doctype`, `engine`, `description` |

Filtros disponibles: `typst` (escapa markup), `typst_str` (literal de cadena),
`typst_value` (literal de código, para arrays/objetos), `date`/`datetime`,
`money`, `number`, `percent` y `json`.

:::caution[Escapa siempre el texto del documento]
La plantilla es Typst. Un `#`, `*`, `[` o `$` dentro de un campo cambia el
significado del documento o rompe la compilación. Usa `{{ doc.campo | typst }}`
para texto, `| typst_str` dentro de una cadena y `| typst_value` para construir
código.
:::

### Las tres rutas

| Método | Ruta | Qué hace |
|---|---|---|
| `GET` | `/api/print/formats/{doctype}` | formatos guardados más el `builtin` |
| `POST` | `/api/print/preview/{doctype}` | render de preview contra el servidor |
| `POST` | `/api/print/{doctype}/{name}` | render real del documento |

`GET /api/print/formats/{doctype}` lista los formatos del DocType más
`builtin`, la tabla genérica de dos columnas que se usa cuando no hay ninguno
habilitado. Cada entrada incluye `engine`, `parameters`, `sample_data` y
`valid`; una fila malformada se lista con `valid: false` y su `error` en vez de
romper la lista.

### Renderizar

```http
POST /api/print/Nota/N-1
Content-Type: application/json

{
  "format": "pdf",
  "print_format": "Carta",
  "paper_size": "a4",
  "orientation": "portrait",
  "scale": 1.0,
  "params": { "total": 27.5 }
}
```

| `format` | Salida |
|---|---|
| `pdf` (por defecto) | documento PDF |
| `svg` | vector |
| `png` | imagen |
| `html` | HTML renderizado |

`print_format` ausente usa el primer formato habilitado del DocType o el
`builtin`. `paper_size`, `margins`, `orientation`, `scale` y `params` se
aplican; `margins` es `{ "top": 20, "bottom": 20, "left": 20, "right": 20 }` en
milímetros. Un valor desconocido es un error tipado, no un no-op silencioso.
`watermark` y `letterhead` no existen en el motor: enviarlos no cambia el render.

La respuesta es el fichero con su `Content-Type` y un `Content-Disposition`
`inline` con un nombre saneado.

### Vista previa

```http
POST /api/print/preview/Nota
Content-Type: application/json

{
  "format": "html",
  "template": "#text[{{ doc.titulo | typst }}]",
  "engine": "jinja",
  "data": { "titulo": "Borrador" },
  "params": { "sufijo": "!" }
}
```

También acepta `print_format` en lugar de `template`/`engine`; en ese caso usa
el `sample_data` de la fila si no se envía `data`. `template` y `print_format`
son mutuamente excluyentes. No lee ningún documento: el gate es el permiso
`print` **del DocType**. `template_dir` permite probar una carpeta de parciales.

### El visor del Desk

El diálogo de impresión es simple:

1. elige un `Print Format` guardado o el `builtin`;
2. elige salida **PDF** o **HTML**;
3. previsualiza;
4. imprime o descarga.

La API admite además `svg` y `png`; el diálogo nativo no los ofrece. No hay
Print Format Builder ni editor visual: la plantilla, los parámetros y la
geometría se editan en el formulario genérico del DocType. Un constructor de
layout es una app que lee y escribe la misma fila y llama a estas rutas.

### Permisos

El render de un documento usa `Permission::Print` **sobre el documento**, no
`Read`. Un usuario que puede ver una nota no puede automáticamente producir una
copia imprimible.

La fila `Print Format` se lee con contexto de sistema: una plantilla es una
definición de layout, no datos por usuario. Exigir `Read` sobre `Print Format`
convertiría imprimir en una operación de administrador. La preview se autoriza
con el permiso `print` del DocType, porque no lee ningún documento.

### Límites

Una plantilla es editable desde el Desk, así que el motor la trata como entrada
no confiable:

| Límite | Valor por defecto |
|---|---|
| tamaño de la plantilla | 256 KiB |
| tamaño de la fuente Typst generada | 4 MiB |
| fuel de MiniJinja | 20 000 000 |
| recursión de MiniJinja | 100 |

Superarlos es un `validation-failed`, nunca un render a medias. Los valores se
pueden cambiar construyendo `PrintEngine` con otro `PrintConfig`/`TemplateLimits`;
el servidor usa los de por defecto.

:::note[Typst es síncrono]
El render corre en `spawn_blocking`. Un formato muy pesado ocupa un hilo de
bloqueo durante toda la generación; no lo uses como motor de informes masivos.
Para lotes, encola un job por documento.
:::

## Métodos base

Una app puede sustituir el comportamiento de impresión declarando un método con
`overrides = true`; el host registra estas bases:

| Método | Para qué |
|---|---|
| `print.render` | renderiza un documento con un `Print Format` |
| `print.preview` | renderiza una plantilla guardada o inline con datos de muestra |
| `print.formats` / `print.formats.list` | lista los formatos de un DocType (el nombre corto es el del contrato público; el largo se conserva) |
| `print.format.save` | crea o actualiza una fila `Print Format` |

`print.render` acepta `format` como formato de salida (`pdf`, `svg`, `png`,
`html`) y `print_format` para elegir la fila. En la forma pública con `output`,
`output` es la salida y `format` pasa a ser la fila del layout. `print.render` y
`print.preview` devuelven el binario en base64:

```json
{
  "format": "pdf",
  "content_type": "application/pdf",
  "extension": "pdf",
  "size": 12345,
  "bytes_base64": "JVBERi0xLjQK..."
}
```

El llamante se toma del **usuario ambiente** de la petición, nunca de los
parámetros. Una app que declare `print.render` puede llamar a la base con
`data::call("print.render", params)` (el `super` explícito).

## Feature gates

| Vertical | Rutas |
|---|---|
| `report` | `/api/report`, `/api/report/{name}`, `/api/report/{name}/run`, `/api/report/{name}/export`, `/api/report/prepared*` |
| `print` | `/api/print/{doctype}/{name}`, `/api/print/formats/{doctype}`, `/api/print/preview/{doctype}` |

Sin el feature, las rutas no existen. Con `[features] print = true` en un binario
sin `print`, el arranque falla diciendo qué recompilar.

## Checklist

- [ ] `report`/`print` compilados y activados en `[features]`.
- [ ] El `Report` declara `ref_doctype` y el llamante tiene `Report` sobre él.
- [ ] En un Query Report, los placeholders coinciden con los filtros enviados.
- [ ] En un Script Report, `query(sql)` es de solo lectura y devuelve
      `columns`/`rows`.
- [ ] El DocType tiene un `Print Format` habilitado, o se acepta `builtin`.
- [ ] El formato referencia el `doc_type` correcto y declara `engine` y
      `template`.
- [ ] La geometría (papel, orientación, escala) está en el `Print Format` o en
      `Print Settings`, no en un builder.
- [ ] El texto del documento se escapa con `| typst` (o `| typst_str`).
- [ ] Para volúmenes, un job por documento en lugar de una petición gigante.
