---
title: Scripts
description: Client Script in the browser, Server Script and Script Report in Rhai — when to use each, API, events, queries, validation, limits, permissions and errors.
---

Ferris splits executable customization into three pieces and picks the language by
where it runs: **JavaScript only in the browser, Rhai only on the server**. There
is no Python or server-side JavaScript interpreter, and `Custom Report` is listed
but not executed. The full matrix is in
[Parity with Frappe](/referencia/paridad-frappe/).

| Piece | Language | Where it runs | What for |
|---|---|---|---|
| `Client Script` | JavaScript | browser, with the user's session | adjust and validate the form before saving |
| `Server Script` | Rhai | server, engine hooks and `/api/method` | react to events and publish methods |
| `Script Report` | Rhai + read-only SQL | server, on a blocking thread | report with its own query and projection |

None of the three is a visual editor: the DocType row, edited in the generic form,
is the source. Authoring any of the three requires `System Manager`.

## Client Script

A `Client Script` is a row with `dt` (`Link` to `DocType`), `enabled` and `script`
(JavaScript). The server **does not run it**: it publishes it and the Desk loads it
in the browser.

```http
GET /api/scripts/client/Tarea
```

```json
{
  "scripts": [
    { "name": "aviso-prioridad", "script": "const p = ferris.get_value(\"prioridad\"); …" }
  ]
}
```

The route is authenticated and returns only the enabled rows with a non-empty
`script` for that DocType, in `name` order. An unregistered DocType is a `404`. The
read cap is 500 rows.

### When it runs

`FormPage` loads the scripts **once per opening**, after `form_open`, after the
effects and after the `?field=value` prefill. The source is wrapped as:

```js
export default async function (ferris) {
  // the row's script
}
```

and imported as a **blob module** with `import()`; the URL is revoked in `finally`.
Neither `eval` nor `new Function` is used: the CSP allows `blob:` for this case and
still has no JavaScript `unsafe-eval`.

The script body is its **`onload`**: it runs once when the form opens. To react
afterwards, the script registers handlers with `ferris.on`:

| Event | When | Effect of a `false` or an error |
|---|---|---|
| `validate` | on pressing Save, before the request | stops the save and shows the message |
| `before_save` | after `validate`, before the request | stops the save and shows the message |
| `after_save` | after a successful save, with the document the server returned | logged to the console; reverts nothing |
| `refresh` | when re-reading the document (`ferris.refresh()`, bar reload or refresh after saving) | logged to the console |

Handlers run in registration order. A `validate` or `before_save` that returns
`false`, calls `ferris.abort("message")` or throws an error prevents the request
and paints the message in a toast; later handlers for that event do not run. An
error in `after_save` or `refresh` is caught and logged, because there is no write
left to stop. A script that fails to import or run is logged with its `name` and
skipped; the document is still usable and its partial handlers are unsubscribed.

Each opening has its own handler registry. If the route changes during loading,
running or a save, the previous registry is discarded: a script from the previous
screen does not write to or block the next one. `onload` and the events are browser
code, not a server API: the server keeps validating and authorizing every write.

### Field and row events

Besides the save life cycle, the form core emits field and child-table
happenings. The script subscribes to them:

| Member | When |
|---|---|
| `on_field_change(field, handler)` | the field took a confirmed value |
| `on_row_add(table, handler)` | a row was added |
| `on_row_remove(table, handler)` | a row was removed |
| `on_row_change(table, handler)` | a cell changed |

Only real changes are delivered; a handler runs at most once per causal pass (a
`set_value` inside `on_field_change` cannot cause a loop) and a throw is logged
without bringing the form down. `refresh_field(field)` re-projects a field from the
core without re-reading the document, and `set_field_property(field, props)`
changes `label`, `read_only` or `hidden` **in the view only**; the server
revalidates every write with the stored metadata, so it is not a permission.

Behaviour that depends on the database or on other documents still belongs to
`Server Script`; a reusable operation, to a WASM app method.

### The `ferris` API

| Member | What it does |
|---|---|
| `doc` | read-only snapshot of the stored document |
| `get_value(field)` | field text, or the boolean flag of a `Check`; a nonexistent field returns empty |
| `set_value(field, value)` | writes through the form core commands; an unknown field warns and does not write |
| `refresh()` | re-reads the document with the form reload; triggers `refresh` |
| `refresh_field(field)` | re-projects a field from the core, without re-reading the server |
| `set_field_property(field, props)` | changes `label`, `read_only` or `hidden` in the view (allow-list) |
| `on_field_change(field, handler)` | subscribes to a field change; returns the function to unsubscribe |
| `on_row_add/remove/change(table, handler)` | subscribes to a child-table row change |
| `call(method, params)` | `POST /api/method/{method}`; returns `null` on failure |
| `on(event, handler)` | subscribes to `validate`, `before_save`, `after_save` or `refresh`; returns the function to unsubscribe |
| `off(event, handler)` | removes a registered handler |
| `abort(message)` | throws and stops the save from `validate`/`before_save`; the text reaches the user |
| `notify(level, message)` | Desk toast: `info`, `success`, `warning` or `error` |
| `log(message)` | browser console, tagged with the script name |

The script runs as an `async` function, so it can use `await` at the top level.
Handlers receive the document as of the event (the save response in `after_save`,
the new read in `refresh`); for a field's current value use `get_value`. Writes go
through the form reducer: do not mutate `doc` directly.

```js
// Client Script on the Tarea DocType
const prioridad = ferris.get_value("prioridad");
const responsable = ferris.get_value("responsable");

if (prioridad === "Alta" && !responsable) {
  ferris.notify("warning", "Una tarea de prioridad alta necesita responsable.");
}

const resumen = await ferris.call("script.resumen_tarea", {
  name: ferris.doc.name,
});
if (resumen) {
  ferris.set_value("resumen", resumen.texto);
}
```

```js
// The same Client Script, now with the save life cycle.
ferris.on("validate", () => {
  if (
    ferris.get_value("prioridad") === "Alta" &&
    ferris.get_value("responsable") === ""
  ) {
    ferris.abort("Una tarea de prioridad alta necesita responsable.");
  }
});

ferris.on("before_save", (doc) => {
  // Returning false also stops the save, without a message of its own.
  if (doc.docstatus === 1) {
    return false;
  }
});

ferris.on("after_save", (doc) => {
  ferris.notify("success", `Tarea ${doc.name} guardada.`);
});

ferris.on("refresh", () => {
  ferris.log("documento releído");
});

ferris.on_field_change("prioridad", () => {
  if (ferris.get_value("prioridad") === "Alta") {
    ferris.set_field_property("responsable", { read_only: false });
  }
});
```

:::caution[It is not a sandbox]
`Client Script` is site code in the user's session, and the browser cannot stop it
from calling `fetch` directly. The `ferris` API is the supported path and the only
one that keeps writes inside the form. Its calls to `/api/resource` or
`/api/method` are authorized like any request from that session; hiding a button
does not replace the server's permission.
:::

## Server Script

A `Server Script` declares `script_name` (mandatory), `script_type`
(`DocType Event` or `API`), `event_type`, `reference_doctype`, `enabled` and
`script` with `Rhai` options. `event_type` and `reference_doctype` are ignored in
an `API` row.

### Document events

| `event_type` | Engine point | When |
|---|---|---|
| `Before Insert` | `BeforeInsert` | creation, after `BeforeValidate` and before schema validation |
| `After Insert` | `AfterInsert` | creation already written |
| `Before Save` | `BeforeSave` + `BeforeInsert` | edit; also wraps creation |
| `After Save` | `AfterSave` + `AfterInsert` | edit; also wraps creation |
| `Before Submit` | `BeforeSubmit` | before submit |
| `After Submit` | `OnSubmit` | submit applied |
| `Before Cancel` | `BeforeCancel` | before cancelling |
| `After Cancel` | `OnCancel` | cancellation applied |
| `Before Delete` | `BeforeDelete` | before deleting |
| `After Delete` | `OnTrash` | after deleting; the engine then emits `AfterDelete` for Rust/WASM hooks |

Frappe treats `Before Save`/`After Save` as the wrapper of **every** write,
including creation. This engine emits distinct insert points, so the same script is
also installed in `Before Insert`/`After Insert`. It does not run twice on the same
write: they are distinct points of the same creation.

Several rows with the same `reference_doctype` and `event_type` run in `name`
order; the next one sees the fields the previous one changed. An error stops the
write.

### Rhai: the minimum you need to know

- Strings use **double quotes**: `"Abierta"`, not `'Abierta'`.
- A map is written `#{ key: value }` and an array `[1, 2, 3]`.
- Comments are `//` or `/* … */`.
- `doc` is a map with the document's fields. There are also
  `get_value(field)`, `set_value(field, value)`, `log(value)` and
  `abort(message)`.
- Direct assignment (`doc.estado = "Cerrada"`) is accepted and compared at the
  end; returning a map is also a set of changes.
- There is no `eval`, `import`, `export`, `Fn`, `call`, `curry`, `this`,
  `is_def_fn`, `is_def_var`; `sleep` is rejected.

```text
// Server Script · DocType Event · Before Save · Tarea
if doc.prioridad == "Alta" && doc.responsable == "" {
    abort("Una tarea de prioridad alta necesita responsable");
}

if doc.estado == "Abierta" && doc.revisada == false {
    set_value("revisada", true);
    log("tarea marcada para revisión");
}

// Returning the change works too:
// return #{ estado: "Pendiente" };
```

### API methods

A row with `script_type = "API"` is registered as the method `script.<script_name>`.
The script receives `params` (the request object) and returns the value of its last
expression. It receives no document, database or user; authorization, CSRF and the
limits of `/api/method` are the host's.

```text
// Server Script · API · script_name = saludo
let nombre = params.nombre;
if type_of(nombre) == "()" {
    abort("falta `nombre` en params");
}

#{ saludo: "Hola, " + nombre }
```

```bash
curl -s -b cookies.txt -X POST http://localhost:8000/api/method/script.saludo \
  -H 'Content-Type: application/json' -H "X-CSRF-Token: $CSRF" \
  -d '{"nombre": "Ada"}'
```

```json
{ "saludo": "Hola, Ada" }
```

The method's owner is `server-script:<document>`, which distinguishes its origin in
the method catalogue. An unknown name responds `404`; there is no script registry
apart from the row catalogue.

### Catalogue and reload

- Only `enabled` rows with a non-empty `script` are loaded.
- The read uses system context: the catalogue does not depend on the user who
  triggered the event.
- Saving or deleting a row reloads the catalogue with a high-priority hook. The
  reload is best-effort: a database failure leaves the previous snapshot and does
  not bring the save down.
- The catalogue has a cap of 1 000 rows. An invalid inherited row is skipped with a
  `warn`; it does not take the rest with it.
- A DocType registered after boot also receives its hooks on reload.

## Script Report

A `Report` with `report_type = "Script Report"` carries its source in `script`; its
`ref_doctype` is still mandatory. The script runs in `spawn_blocking` because Rhai
is synchronous, and it sees:

- `params`, the filters the caller sent;
- `query(sql)`, which returns an array of maps (one row per map, with one key per
  column);
- `log(value)` and `abort(message)`.

`query(sql)` builds a synthetic `QueryReport` with the report's `ref_doctype` and
goes through the same engine: **a single `SELECT`/`WITH` statement**, read-only, a
cap of 10 000 rows, a 30 s deadline and `Report` permission on the origin DocType.
The script does not change the `ref_doctype` that authorizes the read and does not
open another connection. The read-only lexer is not a per-table sandbox: a query
that names another table can read it, which is why the `Report` row belongs to an
administrator.

```text
// Report · Script Report · ref_doctype = Tarea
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

The result is `#{ columns: [...], rows: [...] }` or an array of rows. A column can
be a name (`"estado"`) or a map with `fieldname`, `label` and `fieldtype`; without
`label`, the name is used. A row can be a map (the columns are read by name) or a
positional array.

A `Script Report` **declares filters** in the `filters` JSON field of the `Report`
row; the server validates them on save and publishes them in
`GET /api/report/{name}`. The resolved values reach the script in `params`. A Query
Report derives them from its `:placeholders`; a List Report does not declare them
separately. The detail is in
[Reports and printing](/guias/informes-e-impresion/#script-report).

Execution and export reuse the runner and `export_rows`, so
`GET /api/report/{name}/export?format=csv` produces the same CSV as a Query Report.
The report details are in
[Reports and printing](/guias/informes-e-impresion/).

## Validation on save

`ferris-server/src/router/scripts/hook.rs` validates the syntax with the same
parser and the same list of forbidden symbols as execution, in `BeforeInsert` and
`BeforeSave` of `Server Script` and of `Report`.

| Case | Result |
|---|---|
| syntax error in `Server Script` | `400` on save |
| `Report` of type `Script Report` with an error | `400` on save |
| disabled row | not validated |
| empty script | required field |
| unresolved function name | not detected on save; it is a runtime error |
| `Report` that is not a `Script Report` | its `script` is not validated |

Validating on save turns a typo into an immediate `400`, not into the failure of
the next write or the next report.

## Sandbox and limits

Each execution creates a new `rhai::Engine`. There are no imports, module
resolution, files, process or network. The budgets are part of the engine:

| Limit | Value | What it prevents |
|---|---:|---|
| source | 256 KiB | a giant row |
| operations | 1 000 000 | cheap infinite loops |
| call depth | 32 | overflowing recursion |
| expression depth | 64 | pathological trees |
| string | 1 MiB | `"x" * 100000000` |
| array | 100 000 | endless accumulators |
| map | 10 000 | endless maps |
| wall clock | 2 s | slow loops in aggregate |
| logs per execution | 1 000 | a `log` in a loop |

A timeout or a limit maps to `Error::Validation` (`400`). An `abort(message)` is
also a `400`. An SQL driver failure stays as a database error, not as validation.

## Permissions and trust boundary

| Piece | Authoring | Execution |
|---|---|---|
| `Client Script` | `System Manager` | the user's session; its calls are authorized like any request |
| event `Server Script` | `System Manager` | the hook's authority over the document it receives; it receives no user and does not check field permissions |
| API `Server Script` | `System Manager` | the normal `/api/method` pipeline; the script adds no authorization |
| `Script Report` | `System Manager` | the caller's identity; `Report` on the `ref_doctype` is checked first and `query(sql)` uses the same read guard |

An event `Server Script` cannot read anything that is not in the document the
engine hands it. A `Client Script` is not a security boundary: its only guarantee
is that the server reauthorizes every request.

## Errors you will see

| Symptom | Cause |
|---|---|
| `400` when saving the script | invalid Rhai syntax |
| `400` when running | `abort(...)`, a limit, a timeout or an invalid result |
| the write fails with the script's message | a `Before*`/`After*` returned an error; the write is stopped |
| `404` on `/api/method/script.x` | the row is not enabled, was deleted or is not of type `API` |
| `404` on `/api/scripts/client/{doctype}` | the DocType is not registered |
| the client script does nothing | it threw on import or run; check the console using its name |
| the save does not happen and a notice appears | a `validate`/`before_save` returned `false`, called `ferris.abort(...)` or threw |
| `after_save` does not update the form | the server rejected the write: the event only runs after a successful save |
| an inherited row is ignored | it does not compile; the catalogue skips it with a notice |

## What to use in each case

1. **Change the form when it opens and validate it in the browser** (notices,
   initial values, a button that calls a method, a `validate` that blocks saving):
   `Client Script`.
2. **Validate or mutate a document in its life cycle**: `Server Script` with
   `DocType Event`.
3. **Publish a small operation as an API**: `Server Script` with `API`; if it needs
   state, files or a larger surface, a WASM app method.
4. **Combine SQL and a projection of your own**: `Script Report`.
5. **A dynamic report in JavaScript/Python**: it does not exist; rewrite it as a
   Rhai Script Report or as a WASM app method.

The form and its effects are explained in [Forms](/guias/formularios/).

## Checklist

- [ ] The row is `enabled` and the `script` is not empty.
- [ ] In `Server Script`, `script_type`, `event_type` and `reference_doctype`
      describe the correct case.
- [ ] Rhai strings use double quotes and no forbidden symbols are used.
- [ ] The event script does not assume a user or field permissions.
- [ ] The `Script Report` declares `ref_doctype` and returns `columns`/`rows`.
- [ ] The SQL of `query(sql)` is a single read-only statement.
- [ ] The `Client Script` does not mutate `doc`, does not use `eval` and
      unsubscribes its handlers when they no longer apply.
- [ ] A `validate`/`before_save` that blocks explains why with
      `ferris.abort("…")`; the server is still the authority.
- [ ] The author has `System Manager`.
- [ ] The script was tested by opening the form, saving with and without an error,
      running the method or launching the report, not just by saving it.
