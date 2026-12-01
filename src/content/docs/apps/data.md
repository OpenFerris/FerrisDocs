---
title: Documentos
description: Leer, escribir, listar, contar y agregar documentos desde una app o por HTTP, con permisos del usuario y errores tipados.
---

Hay dos caminos al mismo almacén de documentos: la interfaz WIT `data` desde la
app, y `/api/resource/<doctype>` por HTTP. Ambos autorizan **como el usuario que
actúa**: la capacidad de la app decide si puede llamar, y el host decide después
qué filas ve ese usuario. Las dos comprobaciones son independientes.

Los ejemplos de esta página muestran el nombre WIT y los argumentos de cada
llamada. En el contrato `0.4.0` todas las funciones importadas son `async func`:
en un guest se esperan (`.await` en Rust), no se llaman de forma síncrona.

:::note[Una app no es un administrador]
Tener `docstore-write` no salta los permisos. Una lectura que el usuario no puede
hacer devuelve `permission-denied` aunque la app tenga la capacidad. Si la
petición no trae sesión, la app actúa como invitado anónimo.
:::

## El documento en el límite

```wit
record document {
    name: string,
    doctype: string,
    owner: string,
    docstatus: string,   // "draft" | "submitted" | "cancelled"
    data: string,        // el cuerpo en JSON
}
```

`data` es JSON, no un tipo generado por DocType: el límite es estable aunque el
DocType añada campos.

## Leer: listar y filtrar

Una `query` lleva `filters`, `or-groups`, `search`, `order-by`, `limit`,
`offset` y `fields`; un `filter` es un `field`, un `op` y un `value`.

Operadores: `eq`, `ne`, `like` (subcadena, sin distinguir mayúsculas), `in`
(`"a,b,c"`), `gt`, `gte`, `lt`, `lte`, `between` (`"bajo,alto"`). Los filtros de
`filters` se combinan con **AND**.

`or-groups` añade la consulta avanzada: cada lista interna es una conjunción
(sus filtros se combinan con AND), los grupos se combinan entre sí con OR y el
resultado se combina con AND con `filters`. Es decir,
`filters AND (g1 OR g2 OR …)`. `search` es el término de búsqueda del Desk:
subcadena sin distinguir mayúsculas sobre el documento; vacío no filtra.

```text
filas = data::list("Nota", {
    filters: [{ field: "estado", op: eq, value: "abierta" }],
    or-groups: [
        [{ field: "region", op: eq, value: "oeste" }],
        [{ field: "prioridad", op: eq, value: "alta" }],
    ],
    search: "informe",
    order-by: [{ field: "titulo", desc: false }],
    limit: 20,
    offset: 0,
    fields: ["name", "titulo"],
})
```

`eq` se resuelve con el índice del host; el resto se aplica en la consulta, así
que la paginación sigue siendo honesta. `fields` proyecta el JSON; los campos de
sistema (`name`, `owner`, `docstatus`) siempre vienen. Superar el tope de escaneo
del host es `validation-failed`, nunca un total truncado.

Los campos avanzados pasan por el mismo runner `ListRequest` que la ruta REST
(`DocStore::list_requested`): un solo motor, la misma política de permisos y un
`total` real. `ne` y `between` se resuelven en Rust y no se pueden combinar con
`or-groups`/`search` en la llamada tipada: para esa combinación, o para la
gramática completa de filtros del Desk, usa `list-json`.

### Consulta avanzada: OR, búsqueda y el sobre del Desk

`data::list-json(doctype, request)` recibe el **mismo JSON** que
`POST /api/resource/<doctype>/list` (`ListRequest`) y devuelve la respuesta de
esa ruta tal cual, sin volver a serializar cada fila:

```text
json = data::list-json("Nota", `{
  "limit_start": 0,
  "limit_page_length": 20,
  "filters": "[[\"titulo\",\"like\",\"informe\",false],[\"estado\",\"equals\",\"urgente\",true]]",
  "order_by": "modificacion desc",
  "search": "cliente",
  "fields": ["name", "titulo", "estado"]
}`)
```

```json
{
  "data": [ { "name": "N-1", "titulo": "Informe urgente", "estado": "urgente" } ],
  "total": 1,
  "page": 1,
  "page_size": 20,
  "limit": 20,
  "offset": 0
}
```

`filters` es la **cadena** con el array `[campo, operador, valor, or?]` que usa el
Desk: una fila con `or: true` empieza un grupo nuevo, y los grupos se combinan
con OR. `search` es la subcadena sin distinguir mayúsculas; `order_by`, `fields`,
`limit_start`, `limit_page_length` y `only_liked` funcionan como en HTTP.

No es un segundo motor: la llamada pasa por `DocStore::list_requested`, el mismo
runner y la misma política de permisos que la ruta REST. `total` cuenta lo que el
usuario puede leer (no la página) y una fila que no puede leer no aparece. Un
`request` que no sea JSON de `ListRequest` es `validation-failed`.

### Por nombre, en lote

```text
docs = data::get("Nota", ["N-1", "N-2"])
```

El resultado es **posicional**: la entrada *i* es el documento `names[i]`, o
`none` si esa fila no existe. Una fila ausente **no es un error**; si necesitas
rigor, convierte el `none` en `not-found` tú mismo. No hay `get` individual: esto
es ambos.

## Contar y agregar sin traer filas

```text
total = data::count("Nota", { filters: [...] })
```

`count` empuja predicados y cuenta en la base cuando los campos están
indexados; `limit`, `offset` y `fields` se ignoran.

Un `aggregate-spec` es `fn` (`count`, `sum`, `avg`, `min`, `max`), `field` y un
`alias` opcional.

```text
filas = data::aggregate("Nota", query, ["estado"], [
    { fn: count, field: "", alias: "total" },
])
```

`group-by` vacío devuelve **una** fila de total general. Los números llegan en
forma decimal canónica y cada valor se nombra con `alias` o con
`"<fn>_<field>"` (`count` si no hay campo).

## Escribir

```wit
record write-op {
    kind: op-kind,
    doctype: string,
    name: option<string>,
    data: option<string>,
    disposition: write-disposition,
}
```

| `kind` | Comportamiento |
|---|---|
| `create` | inserta; un nombre existente es `conflict` |
| `update` | actualiza; un nombre ausente es `not-found` |
| `upsert` | crea o actualiza por el `name` del cuerpo, idempotente |
| `delete` | borra y devuelve `none` |

`name` lo exigen `update` y `delete`; `create` y `upsert` lo toman del cuerpo.
`data` se ignora en `delete`.

```text
creado = data::write({
    kind: create,
    doctype: "Nota",
    name: none,
    data: "{\"titulo\":\"Primera\"}",
    disposition: emit-events,
})
```

`data` lleva el cuerpo del documento en JSON; constrúyelo con los campos que el
DocType declara.

### Lotes como una transacción

```text
resultados = data::apply([create, update, delete])
```

Aplica el lote como **una transacción**: si una operación falla (validación,
autorización, conflicto, fila ausente), todo el lote revierte. El resultado es
posicional y `none` para un `delete`. Es el único primitivo de lote: un alta
masiva es un lote de `create`.

### Naming

```text
nombre = data::next-name("NOTA-.-YYYY-MM-####")
```

Requiere `docstore-write`: una serie **asigna**, no lee. No escribas series a
mano; dos peticiones concurrentes producirían el mismo nombre.

### Escribir sin bucle

`disposition: silent` persiste y sella la fila sin reentrar en los handlers de
**esta** app, sin desactivar los de otras ni los del host. Se aplica a `create`,
`update`, `upsert` y `delete` de `write` y a cada op de `apply`. Es la
forma de reaccionar a un documento propio sin llamarte a ti mismo. Ver
[ciclo de vida](/apps/ciclo-de-vida/).

## Metadatos

`data::meta("<doctype>")` devuelve, en JSON, la metadata **efectiva**: la
definición del registro con los custom fields y property setters del sitio y los
overrides de `Custom DocPerm` aplicados, más las actions, links, permission types
y cada propiedad de campo (layout, `virtual`, `mask`, `allow-on-submit`,
`permlevel`, naming, vistas y ajustes de formulario y lista). Es la misma forma
que sirve `GET /api/doctype/meta/{doctype}`, así que una app lee la metadata real
en vez de hardcodear una lista de campos.

`data::doctypes()` enumera todos los DocType del registro y
`data::field-types()` el vocabulario canónico de fieldtypes. Requieren `schema`
(primordial). Úsalos para construir formularios o validar opciones sin duplicar
el esquema en tu código.

## Renombrar y cambiar de estado

```text
doc = data::rename("Nota", "N-1", "N-1-bis")
doc = data::set-status("Nota", "N-1", submit)
```

`rename` mueve la clave primaria (siempre que el DocType permita
`allow-rename`): el motor ejecuta `before-rename`/`after-rename` y traslada en la
misma transacción las versiones y los shares. Devuelve el documento renombrado.

`set-status` mueve el documento por su ciclo (`draft → submitted → cancelled`) o
lo enmienda: `submit` y `cancel` devuelven el documento actualizado y `amend`
clona el documento en un borrador nuevo (`NAME-1`, `NAME-2`, …). La legalidad de
la transición, el workflow, los permisos y `allow-on-submit` se aplican igual que
en `POST /api/resource/.../{action}`.

## Sustituir un método publicado

`data` también resuelve la cadena de métodos. Si tu app declara un método con
`overrides: true` (y la capacidad `overrides`), no crea uno nuevo: reemplaza el
handler del método con ese nombre. Desde el tuyo,
`data::call(name, params)` ejecuta el siguiente de la cadena —la base del
framework o la app que estaba debajo—, con JSON de entrada y salida.

```text
respuesta = data::call("metodo.publicado", params)
```

La llamada solo alcanza la posición de tu app: un método que no sobrescribes es
`permission-denied` y no puedes reentrar en tu propia entrada. El detalle del
contrato está en [el WIT](/apps/wit/#sustituir-un-método-publicado); el namespace
y la autorización de `/api/method`, en
[mundo, rutas y métodos](/apps/mundo-y-rutas/).

## Métodos base del framework

Estos métodos son bases del host: existen en todo arranque, se ejecutan como el
usuario ambiente y comprueban el permiso del documento o del `DocType`. Una app
los usa con `data::call` y puede sustituirlos declarándolos con
`overrides: true`. Todos reciben y devuelven JSON.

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
`ref_doctype`. Un informe inexistente es `not-found`; una clave de `filters`
que la consulta no declara es `validation-failed`. Ni el SQL guardado ni el
script Rhai salen en la respuesta.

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

Las versiones llegan de la más nueva a la más antigua. Cada entrada solo
incluye los campos que el usuario puede leer: un `permlevel` sin `Read` se omite
y un `Password`/`Secret` se enmascara; nunca sale el hash ni el valor cifrado.
`can_write` es la misma comprobación de `Write` que aplica la restauración, así
que una app puede ocultar el botón sin repetir la política.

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
reescribe el historial. El payload solo lleva campos declarados y editables
(los de sistema, `read_only`, virtuales y credenciales se descartan), así que los
campos que no existían en la versión antigua conservan su valor actual. Una
versión inexistente es `validation-failed`; un documento ausente es `not-found`.

`data.activity` devuelve el mismo feed que
`GET /api/activity/<doctype>/<name>`: una lista en orden cronológico de
`{ "kind", "actor", "at", "detail", "fields" }`, donde `kind` es `Create`,
`Update`, `Submit`, `Cancel`, `Amend`, `Delete`, `Comment`, `Reply`, `Like` o
`Email`. Los campos read-only y virtuales se eliminan de cada `Update` y un
`Update` que se queda sin campos visibles se descarta; el feed no mezcla
contadores de login ni valores derivados con las ediciones del usuario.

Un método que no exista es `not-found`; un permiso insuficiente o un documento
que el usuario no puede leer es `permission-denied` (HTTP `403`); una referencia
ausente es `not-found` (HTTP `404`). La app no recibe datos que el usuario no
pueda leer: filtros, exportación y búsqueda pasan por el mismo motor.

## Por HTTP

```http
POST /api/resource/Nota
Content-Type: application/json

{ "titulo": "Primera", "cuerpo": "hola" }
```

```http
POST /api/resource/Nota/list
Content-Type: application/json

{
  "limit_start": 0,
  "limit_page_length": 20,
  "filters": "[{\"field\":\"titulo\",\"op\":\"like\",\"value\":\"informe\"}]",
  "order_by": "titulo asc",
  "search": "",
  "fields": ["name", "titulo"]
}
```

`filters` es una **cadena** con el JSON del array (así lo envía el Desk). La
respuesta es el sobre común:

```json
{ "data": [ { "name": "N-1", "titulo": "Informe" } ], "total": 1, "page": 1, "page_size": 20 }
```

`total` sale de un `count` real, no de la página. `only_liked: true` filtra por
los documentos que el llamante ha marcado, resuelto antes de paginar para que
`total` siga siendo correcto.

| Ruta | Efecto |
|---|---|
| `GET /api/resource/<doctype>/<name>` | lee un documento |
| `PUT` / `DELETE` en la misma | actualiza / borra |
| `POST …/<name>/submit` | borrador → enviado |
| `POST …/<name>/cancel` | enviado → cancelado |
| `POST …/<name>/amend` | cancelado → borrador |
| `POST …/<name>/rename` | renombra |
| `GET …/<name>/neighbors` | anterior y siguiente en el orden de lista |
| `GET` / `PUT /api/single/<doctype>` | DocType `is-single` |

## Errores

| Situación | Variante | HTTP |
|---|---|---|
| fila inexistente | `not-found` | 404 |
| sin permiso (usuario o capacidad) | `permission-denied` | 403 |
| validación de campo | `validation-failed` | 422 |
| nombre duplicado | `conflict` | 409 |
| demasiadas peticiones | `rate-limited(s)` | 429 |
| plazo agotado | `timeout` | 504 |
| fallo del host | `internal` | 500 |

:::caution[No parsees mensajes]
Ramifica sobre el variante. El texto es para el operador, no para la lógica: un
mensaje de validación puede cambiar sin que cambie el contrato.
:::

## Buenas prácticas

- Filtra en la consulta, no en memoria: `count` y `aggregate` existen
  para no traer N filas.
- Pagina siempre con `limit`/`offset`; un listado sin límite depende del tope del
  host.
- Para reacciones en cadena, `silent` en la escritura propia y un job para el
  trabajo largo.
- No leas un DocType entero para comprobar si existe una fila: `get` con un
  nombre y un `none` es suficiente.
