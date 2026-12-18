---
title: Reports and printing
description: Query, List and Script Reports with CSV and totals, and the minimal Print Format with its Jinja/Typst engine, three routes and a simple viewer.
---

Two verticals that are often confused:

- **Report** runs a stored definition and returns rows;
- **Print** renders **a document** with a template and returns a file.

A `List Report` is put together in the Desk dialog and saved as a DocType row; the
other reports are edited in the generic form. Print has no visual builder: its
definition is a `Print Format` row.

## Report: a stored definition

A `Report` declares `report_name`, `ref_doctype`, `report_type`, `query` and
`script`. `ref_doctype` is mandatory in all runnable types.

| `report_type` | Source | Where it runs |
|---|---|---|
| `Query Report` | SQL with `:placeholders` in `query` | server (`ferris-report`) |
| `List Report` | versioned JSON definition in `query` | Desk, over the list endpoint |
| `Script Report` | Rhai in `script` | server, with read-only `query(sql)` |
| `Custom Report` | — | **not** run |

`GET /api/report` lists the definitions the caller can read and
`GET /api/report/{name}` returns one. Neither publishes the SQL or the script:
they are administrator code and stay on the server. What is published are the
**filters**: a Query Report derives them from its SQL's `:placeholders`; a Script
Report declares them in the JSON `filters` field; a List Report returns `[]`
because its definition does not declare them separately.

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

**Filters are derived from the placeholders**: `:estado` becomes the `estado`
filter. The client can only pass the keys the SQL declares; an undeclared key is
`400`. Values are always **bound**, never interpolated. The engine validates the
query as a single read-only statement (`SELECT`/`WITH`), applies a cap of 10 000
rows and a 30 s deadline.

It runs with `POST /api/report/{name}/run`, with `{ "filters": { … } }`; the
response brings `columns` and `rows`, and the export is requested separately. A
Query Report requires **`Report` permission on the `ref_doctype`** in addition to
being able to read the `Report` row; `Read` on the DocType is not enough.

A column declared `Currency`/`Percent` is decoded as an exact decimal and travels
in canonical form (`"0.10"`), not as a floating-point number; a monetary aggregate
keeps its exactness. The other columns are decoded by their `fieldtype`; a column
without a type is served as text.

### List Report

A `List Report` stores in `query` a versioned JSON definition —columns, filters,
sort, limit, grouping and aggregate functions— that the Desk builder creates or
edits. A saved report can be reopened and saved again from the same dialog; there
is no parallel copy in the browser. Without grouping it runs through the DocType's
list endpoint; with `group_by` it runs through
`POST /api/resource/{doctype}/aggregate`, which uses the same
`DocumentEngine::list` (same filters, `Read` permission and `User Permission`),
not a second SQL engine.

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

`group_by` accepts one or several fields (including `name`, `owner`, `docstatus`,
`creation` and `modified`). Each aggregate uses `count`, `sum`, `avg`, `min` or
`max`; except for `count`, it requires a numeric field (`Int`, `Float`, `Currency`
or `Percent`). The grouped response brings `columns`, `rows` (one per group) and
`totals`; `limit` bounds the groups returned and the scan stays at 10 000 rows. A
nonexistent or non-numeric field is `400`, and a clipped result marks `truncated`.

A List Report's export is built in the browser over the rows already painted: CSV
with the same columns and totals, or JSON with `columns`, `rows` and `totals`. The
escaping and the protection against formulas are the list view's.

### Script Report

A `Script Report` is Rhai. The script receives `params` (the already resolved
filters), can call `query(sql)` and returns `#{ columns, rows }` or an array of
rows. It runs in `spawn_blocking` because Rhai is synchronous.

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

Each call to `query(sql)` goes through the same engine as a Query Report, with the
report's `ref_doctype`: a single read-only statement, a row cap, a deadline and
`Report` permission. A mutation (`DELETE`, `UPDATE`, …) never reaches the database.
The script does not change the DocType that authorizes the read and does not open
another connection. The read-only lexer is not a per-table sandbox: a query that
names another table can read it, which is why the row belongs to an administrator.

A Script Report **declares its filters** in the `filters` JSON field of the
`Report` row; `GET /api/report/{name}` publishes them and the Desk paints them.
Each entry is `{ "fieldname", "label", "fieldtype", "default", "options", "reqd" }`,
with `fieldtype` in `Date`, `Data`, `Link`, `Select`, `Check`, `Int`, `Float` or
`Currency`. `Link` and `Select` name their target or options in `options`; a
`default` must already have the control's type. The server validates the JSON when
saving the row and again before running the script, fills in the defaults, rejects
an undeclared key and requires the `reqd` ones.

```json
[
  { "fieldname": "estado", "label": "Estado", "fieldtype": "Select",
    "options": "abierta\ncerrada", "default": "abierta" },
  { "fieldname": "desde", "label": "Desde", "fieldtype": "Date", "reqd": true }
]
```

The Desk sends the values on execution; an API caller that omits a `reqd` filter or
sends an unknown key receives a validation error. The script reads them in
`params`. A Query Report ignores `filters` because it derives them from the SQL; a
List Report does not declare them either.

Execution and export share the runner and `export_rows`, and the source never
leaves the server. The detail of Rhai, its limits and its validation is in
[Scripts](/guias/scripts/).

### Running and exporting

```http
POST /api/report/Notas%20abiertas/run
Content-Type: application/json

{ "filters": { "estado": "abierta" } }
```

```http
GET /api/report/Notas%20abiertas/export?format=csv&filters=%7B%22estado%22%3A%22abierta%22%7D
```

| `format` | Output |
|---|---|
| `csv` (default) | comma-separated text |
| `tsv` | tabs |
| `md` / `markdown` | Markdown table |
| `html` | HTML table |
| `json` | serialized rows |

`filters` travels as a **single parameter** with URL-encoded JSON.

### Prepared reports

A large report can be prepared in the background. `POST
/api/report/{name}/prepare` validates the definition and the filters, stores a
`queued` run and queues the `report.prepare` job; the request returns with the
`id`. The worker runs the report **as the account that created it** (`created_by`),
never as the system user, and stores the rows page by page.

```http
POST /api/report/Notas%20abiertas/prepare
{ "filters": { "estado": "abierta" } }

GET  /api/report/prepared/{id}
GET  /api/report/prepared/{id}/rows?page=1
GET  /api/report/prepared/{id}/export?format=csv
DELETE /api/report/prepared/{id}
```

| Route | Effect |
|---|---|
| `POST /api/report/{name}/prepare` | creates and queues; `201` with `id` |
| `GET /api/report/prepared` | the prepared ones the caller can see |
| `GET /api/report/prepared/{id}` | status, progress, rows and pages |
| `GET /api/report/prepared/{id}/rows?page=N` | one page of the result |
| `GET /api/report/prepared/{id}/export` | the full result as a file |
| `DELETE /api/report/prepared/{id}` | cancels one in progress or deletes the finished one |

Interactive execution keeps the 10 000-row cap; a prepared one goes up to 50 000
and is still subject to the same deadline. A report that fails is stored as
`failed` with the message and the job is **not** retried: repeating a query whose
definition is wrong only occupies a worker. Without the `worker`/`scheduler` role
there is no queue and `prepare` fails with a typed error instead of running inline.

### Totals

The list's report view paints **counters per state**. They are three list calls
with `limit_page_length=1`: the number comes from the response's `total`, not from
counting the visible rows. The set they describe is the one filtered **without**
the operator's state filter; the table does honour all filters. The CSV of that
page is generated in the browser; a Query or Script Report's, on the server.

## Print: a document, a format

A **`Print Format`** is the only source of the layout. It references the DocType it
prints and carries everything else in the same row:

| Field | Meaning |
|---|---|
| `format_name` | human-readable name of the format |
| `doc_type` | DocType it applies to (`Link` to `DocType`) |
| `description` | free text for the picker |
| `engine` | `Jinja` or `Typst` |
| `template` | format source in the engine's language |
| `template_dir` | subfolder relative to the `FERRIS_PRINT_TEMPLATE_DIR` root for includes/extends |
| `parameters` | JSON object with default values for `params` |
| `sample_data` | sample document for the preview |
| `paper_size`, `orientation`, `scale` | page geometry |
| `margin_top/bottom/left/right` | margins in millimetres |
| `enabled` | whether the format is offered |

`Print Settings` (Single) is the installation fallback for `paper_size`,
`orientation` and `scale`; the row's values win. The geometry is edited in the
**generic form** of the `Print Format`; the print dialog does not duplicate it.

There is no `Letterhead`, no header/footer/logo, no watermark and no presets. A
layout with letterhead is written in the template itself or implemented in an app.

### Both engines end in Typst

```text
Jinja → MiniJinja → Typst source ─┐
Typst ────────────────────────────┴→ typesetting → PDF/SVG/PNG/HTML
```

`Typst` compiles the template as is. `Jinja` first passes it through MiniJinja: the
template is **Typst with Jinja expressions**, so the user can use `{% for %}`,
`{% if %}`, macros, inheritance (`{% extends %}`/`{% include %}`) and filters,
without learning a proprietary AST.

```jinja
#set page(width: 120mm, height: 90mm)
#set text(size: 9pt)
#text(size: 15pt)[Factura {{ doc.number | typst }}]

{% for item in doc.items %}
{{ item.name | typst }} — {{ item.qty }} × {{ item.rate | money }}
{% endfor %}

#text(size: 12pt)[Total: {{ params.total | money }}]
```

### Includes, extends and template folders

The server fixes a **template root** with `FERRIS_PRINT_TEMPLATE_DIR`. If the
variable does not exist and the `templates/print` directory is present, that one is
used. The root is never taken from the user or from a request's working directory.

The `template_dir` field of `Print Format` is a **relative subfolder** inside that
root. Both the Jinja partials and the files Typst reads with `read()` live there:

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

Paths are relative; `/`, `..` and a symlink that escapes the root are not allowed;
an unsafe or nonexistent folder is a `validation-failed`. Without a configured
root, a template that asks for `template_dir` or uses an include fails with an
error saying `FERRIS_PRINT_TEMPLATE_DIR` is missing.

### Template context

| Variable | Content |
|---|---|
| `doc` / `document` | the full document |
| `params` | the format's `parameters`, with the request's `params` on top |
| `meta` | DocType metadata, when the caller has it |
| `user` | user requesting the print |
| `now`, `today`, `now_unix` | render date/time |
| `format` | `name`, `doctype`, `engine`, `description` |

Available filters: `typst` (escapes markup), `typst_str` (string literal),
`typst_value` (code literal, for arrays/objects), `date`/`datetime`, `money`,
`number`, `percent` and `json`.

:::caution[Always escape the document's text]
The template is Typst. A `#`, `*`, `[` or `$` inside a field changes the document's
meaning or breaks compilation. Use `{{ doc.field | typst }}` for text,
`| typst_str` inside a string and `| typst_value` to build code.
:::

### The three routes

| Method | Route | What it does |
|---|---|---|
| `GET` | `/api/print/formats/{doctype}` | stored formats plus the `builtin` |
| `POST` | `/api/print/preview/{doctype}` | preview render against the server |
| `POST` | `/api/print/{doctype}/{name}` | real render of the document |

`GET /api/print/formats/{doctype}` lists the DocType's formats plus `builtin`, the
generic two-column table used when none is enabled. Each entry includes `engine`,
`parameters`, `sample_data` and `valid`; a malformed row is listed with
`valid: false` and its `error` instead of breaking the list.

### Rendering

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

| `format` | Output |
|---|---|
| `pdf` (default) | PDF document |
| `svg` | vector |
| `png` | image |
| `html` | rendered HTML |

An absent `print_format` uses the DocType's first enabled format or `builtin`.
`paper_size`, `margins`, `orientation`, `scale` and `params` are applied; `margins`
is `{ "top": 20, "bottom": 20, "left": 20, "right": 20 }` in millimetres. An
unknown value is a typed error, not a silent no-op. `watermark` and `letterhead` do
not exist in the engine: sending them does not change the render.

The response is the file with its `Content-Type` and an `inline`
`Content-Disposition` with a sanitized name.

### Preview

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

It also accepts `print_format` instead of `template`/`engine`; in that case it uses
the row's `sample_data` if no `data` is sent. `template` and `print_format` are
mutually exclusive. It does not read any document: the gate is the DocType's
`print` permission. `template_dir` allows testing a partials folder.

### The Desk viewer

The print dialog is simple:

1. choose a stored `Print Format` or the `builtin`;
2. choose **PDF** or **HTML** output;
3. preview;
4. print or download.

The API also supports `svg` and `png`; the native dialog does not offer them. There
is no Print Format Builder or visual editor: the template, the parameters and the
geometry are edited in the DocType's generic form. A layout builder is an app that
reads and writes the same row and calls these routes.

### Permissions

Rendering a document uses `Permission::Print` **on the document**, not `Read`. A
user who can see a note cannot automatically produce a printable copy.

The `Print Format` row is read with system context: a template is a layout
definition, not per-user data. Requiring `Read` on `Print Format` would turn
printing into an administrator operation. The preview is authorized with the
DocType's `print` permission, because it does not read any document.

### Limits

A template is editable from the Desk, so the engine treats it as untrusted input:

| Limit | Default value |
|---|---|
| template size | 256 KiB |
| size of the generated Typst source | 4 MiB |
| MiniJinja fuel | 20 000 000 |
| MiniJinja recursion | 100 |

Exceeding them is a `validation-failed`, never a half-done render. The values can
be changed by building `PrintEngine` with another `PrintConfig`/`TemplateLimits`;
the server uses the defaults.

:::note[Typst is synchronous]
The render runs in `spawn_blocking`. A very heavy format occupies a blocking thread
for the whole generation; do not use it as a bulk report engine. For batches, queue
one job per document.
:::

## Base methods

An app can replace the printing behaviour by declaring a method with
`overrides = true`; the host registers these bases:

| Method | What for |
|---|---|
| `print.render` | renders a document with a `Print Format` |
| `print.preview` | renders a stored or inline template with sample data |
| `print.formats` / `print.formats.list` | lists a DocType's formats (the short name is the public contract's; the long one is kept) |
| `print.format.save` | creates or updates a `Print Format` row |

`print.render` accepts `format` as the output format (`pdf`, `svg`, `png`, `html`)
and `print_format` to choose the row. In the public form with `output`, `output` is
the output and `format` becomes the layout row. `print.render` and `print.preview`
return the binary in base64:

```json
{
  "format": "pdf",
  "content_type": "application/pdf",
  "extension": "pdf",
  "size": 12345,
  "bytes_base64": "JVBERi0xLjQK..."
}
```

The caller is taken from the request's **ambient user**, never from the
parameters. An app that declares `print.render` can call the base with
`data::call("print.render", params)` (the explicit `super`).

## Feature gates

| Vertical | Routes |
|---|---|
| `report` | `/api/report`, `/api/report/{name}`, `/api/report/{name}/run`, `/api/report/{name}/export`, `/api/report/prepared*` |
| `print` | `/api/print/{doctype}/{name}`, `/api/print/formats/{doctype}`, `/api/print/preview/{doctype}` |

Without the feature, the routes do not exist. With `[features] print = true` on a
binary without `print`, boot fails saying what to rebuild.

## Checklist

- [ ] `report`/`print` compiled and enabled in `[features]`.
- [ ] The `Report` declares `ref_doctype` and the caller has `Report` on it.
- [ ] In a Query Report, the placeholders match the filters sent.
- [ ] In a Script Report, `query(sql)` is read-only and returns `columns`/`rows`.
- [ ] The DocType has an enabled `Print Format`, or `builtin` is accepted.
- [ ] The format references the correct `doc_type` and declares `engine` and
      `template`.
- [ ] The geometry (paper, orientation, scale) is in the `Print Format` or in
      `Print Settings`, not in a builder.
- [ ] The document's text is escaped with `| typst` (or `| typst_str`).
- [ ] For volume, one job per document instead of a giant request.
