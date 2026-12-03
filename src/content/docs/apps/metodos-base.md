---
title: Métodos base
description: Los métodos que el host publica en /api/method, su payload, su permiso y cómo una app los invoca con data.call o los sustituye.
---

Además del CRUD de `/api/resource`, el host registra un conjunto de **métodos
base** en `/api/method`. Existen en todo arranque, se ejecutan como el usuario
ambiente y comprueban el permiso del documento o del DocType. Una app los usa con
`data::call` y puede sustituirlos declarándolos con `overrides: true` —con la
capacidad `overrides` aprobada—.

Todos reciben y devuelven JSON.

| Método | Payload | Permiso |
|---|---|---|
| `print.formats` | `{ "doctype": string }` | `Print` en el `DocType` |
| `print.render` | `{ "doctype": string, "name": string, "format"?: string, "print_format"?: string, "output"?: string }` | `Print` en el documento |
| `email.send` | `{ "to": [string], "subject": string, "body": string, "reference_doctype"?: string, "reference_name"?: string, "attachments"?: [string] }` | `Email` en el documento o `System Manager` sin referencia |
| `collab.comment` | `{ "doctype": string, "name": string, "body": string, "parent"?: string }` | `Read` en el documento |
| `collab.comments` | `{ "doctype": string, "name": string }` | `Read` en el documento |
| `collab.share` | `{ "doctype": string, "name": string, "user": string, "read"?: bool, "write"?: bool, "share"?: bool }` | `Share` en el documento |
| `collab.assign` | `{ "doctype": string, "name": string, "user": string }` | `Write` en el documento |
| `collab.attachments` | `{ "doctype": string, "name": string, "action"?: "list" \| "add" \| "remove", "id"?: string, "file_name"?: string, "file_url"?: string, "file_size"?: number }` | `Read` para listar; `Write` para añadir o quitar |
| `search.query` | `{ "q": string, "limit"?: number }` | `Read` por cada `DocType` visitado |
| `workspace.list` | `{}` | usuario autenticado |
| `workspace.get` | `{ "name": string }` | usuario autenticado; una página privada ajena es `not-found` |
| `data.export` | `{ "doctype": string, "format"?: "csv" \| "json", "limit"?: number, "filters"?: string, "order_by"?: string, "search"?: string }` | `Export` en el `DocType` |
| `data.import` | `{ "doctype": string, "rows": [object], "mode"?: "insert" \| "upsert" }` | `Import` en el `DocType` |
| `data.versions` | `{ "doctype": string, "name": string }` | `Read` en el documento |
| `data.restore` | `{ "doctype": string, "name": string, "version": number }` | `Write` en el documento |
| `data.activity` | `{ "doctype": string, "name": string }` | `Read` en el documento |
| `tour.list` | `{ "doctype": string }` | usuario autenticado; devuelve `{ "tours": [...] }` |
| `report.list` | `{}` o `{ "doctype"?: string }` | usuario autenticado; cada `Report` exige su `allowed_roles` |
| `report.run` | `{ "name": string, "filters"?: object }` | `allowed_roles` del `Report` y `Report` en su `ref_doctype` |

`report.list` es el mismo listado que `GET /api/report`: un array con `name`,
`report_name`, `ref_doctype`, `report_type` y los `filters` que declara la
consulta. El `doctype` opcional filtra por `ref_doctype`; no amplía el permiso,
solo recorta lo que el usuario ya podía ver.

`report.run` devuelve el mismo cuerpo que `POST /api/report/{name}/run`
(`columns` y `rows`) y pasa por el mismo motor de `ferris-report`: el informe
debe admitir al usuario en `allowed_roles` (vacío = solo `System Manager`;
`All` = cualquier autenticado) y el usuario necesita `Report` en el
`ref_doctype`. Un informe inexistente es `not-found`; una clave de `filters` que
la consulta no declara es `validation-failed`. Ni el SQL guardado ni el script
Rhai salen en la respuesta.

En `print.render`, `output` es el formato de salida (`pdf`, `svg`, `png`,
`html`); cuando está presente, `format` es la fila de `Print Format` (y
`print_format` sigue siendo el nombre explícito). Sin `output`, `format` es el
formato de salida, como en la ruta HTTP. Sin layout se usa la primera fila
habilitada o el genérico. El resultado lleva `bytes_base64`, `content_type`,
`extension` y `size`.

`data.export` devuelve `{ "format", "columns", "rows" }` y, para `csv`, además
`"csv"` con el texto ya escapado. `data.import` devuelve el mismo informe que
`POST /api/data/import/<doctype>`: `inserted`, `updated` y `errors`.

`data.versions` devuelve el mismo cuerpo que
`GET /api/resource/<doctype>/<name>/versions`:

```json
{
  "doctype": "Nota",
  "name": "N-1",
  "versions": [
    {
      "version": 2,
      "changed_by": "ana@local",
      "changed_at": "2026-01-01T10:00:00+00:00",
      "change_type": "Update",
      "comment": null,
      "changed_fields": ["titulo"],
      "changes": [{ "field": "titulo", "old": "Primera", "new": "Segunda" }]
    }
  ],
  "can_write": true
}
```

Las versiones llegan de la más nueva a la más antigua. Cada entrada solo incluye
los campos que el usuario puede leer: un `permlevel` sin `Read` se omite y un
`Password`/`Secret` se enmascara. `can_write` es la misma comprobación de `Write`
que aplica la restauración.

`data.restore` aplica un snapshot antiguo **a través del motor** y devuelve el
mismo cuerpo que `POST …/versions/<version>/restore`:

```json
{
  "doctype": "Nota",
  "name": "N-1",
  "restored_version": 1,
  "version": 3,
  "document": { "name": "N-1", "titulo": "Primera" }
}
```

`restored_version` es la versión cuyo snapshot se aplicó y `version` es la fila
nueva que el motor acaba de escribir: restaurar **crea una versión**, nunca
reescribe el historial. El payload solo lleva campos declarados y editables; los
campos que no existían en la versión antigua conservan su valor actual. Una
versión inexistente es `validation-failed`; un documento ausente es `not-found`.

`data.activity` devuelve el mismo feed que
`GET /api/activity/<doctype>/<name>`: una lista en orden cronológico de
`{ "kind", "actor", "at", "detail", "fields" }`, donde `kind` es `Create`,
`Update`, `Submit`, `Cancel`, `Amend`, `Delete`, `Comment`, `Reply`, `Like` o
`Email`. Los campos read-only y virtuales se eliminan de cada `Update`; el feed no
mezcla contadores de login ni valores derivados con las ediciones del usuario.

Un método que no exista es `not-found`; un permiso insuficiente o un documento
que el usuario no puede leer es `permission-denied` (HTTP `403`); una referencia
ausente es `not-found` (HTTP `404`). La app no recibe datos que el usuario no
pueda leer: filtros, exportación y búsqueda pasan por el mismo motor.
