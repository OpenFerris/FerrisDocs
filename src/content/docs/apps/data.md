---
title: Documentos
description: Leer, escribir, listar, contar y agregar documentos desde una app o por HTTP, con lotes referenciados, concurrencia optimista, idempotencia, decimales exactos y errores tipados.
---

Hay dos caminos al mismo almacén de documentos: la interfaz WIT `data` desde la
app, y `/api/resource/<doctype>` por HTTP. Ambos autorizan **como el usuario que
actúa**: la capacidad de la app decide si puede llamar, y el host decide después
qué filas ve ese usuario. Las dos comprobaciones son independientes.

Los ejemplos muestran el nombre WIT y los argumentos de cada llamada. En el
contrato `0.4.0` todas las funciones importadas son `async func`: en un guest se
esperan (`.await` en Rust).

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
DocType añada campos. Los `Currency`/`Percent` conservan su forma canónica como
string (ver [decimales exactos](#decimales-exactos)).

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

`ne` y `between` se resuelven en Rust y no se pueden combinar con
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
  "offset": 0,
  "next_cursor": null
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

### Paginación por cursor

`ListRequest.cursor` acepta el `next_cursor` opaco que devolvió la página
anterior. El motor lo traduce a un predicado keyset `(clave, name) > (?, ?)`, así
que una tabla que cambia mientras se recorre no salta ni repite filas. Es la vía
de `list-json`, de la exportación y de los jobs de datos; la `query` tipada sigue
usando `limit`/`offset`. Un cursor de otro DocType, campo o dirección es
`validation-failed`: el motor lo identifica antes de paginar.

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
    ref: option<string>,
    data: option<string>,
    expected-version: option<string>,
    disposition: write-disposition,
}
```

| `kind` | Comportamiento |
|---|---|
| `create` | inserta; un nombre existente es `conflict` |
| `update` | actualiza; un nombre ausente es `not-found` |
| `upsert` | crea o actualiza por el `name` del cuerpo, idempotente |
| `delete` | borra y devuelve `none` |
| `submit` | borrador → enviado, en la misma transacción; ya enviado es `conflict` |
| `cancel` | enviado → cancelado, en la misma transacción; un borrador no se cancela |

`create` y `upsert` toman el nombre del cuerpo. Las operaciones sobre una fila
existente (`update`, `delete`, `submit`, `cancel`) llevan **exactamente uno** de
`name` y `ref`. `data` se ignora en `delete`, y `submit`/`cancel` lo exigen
ausente.

### Concurrencia optimista

`expected-version` es el `modified` que leíste antes de escribir. `update`,
`submit`, `cancel` y `delete` lo comparan con el valor almacenado **antes** de
tocar la fila; si no coincide, la escritura es `conflict` y el mensaje nombra el
`modified` actual para que recargues en vez de pisar una edición más nueva.

- `create` lo ignora; `upsert` lo comprueba solo cuando actualiza una fila que ya
  existe.
- `none` desactiva la comprobación y conserva el comportamiento de última
  escritura gana.
- El formulario del Desk envía el `modified` del documento cargado en cada
  guardado, submit, cancel y borrado; ante un `409` recarga el formulario antes
  de reintentar.
- Por HTTP viaja como query `?expected_version=<modified>`, percent-encoded, en
  `PUT`/`DELETE /api/resource/<doctype>/<name>`, en `POST …/<name>/submit` y
  `…/cancel`, y en `PUT /api/single/<doctype>`. `POST` (alta) y `PATCH` (parcial)
  no lo aceptan.

```text
actualizado = data::write({
    kind: update,
    doctype: "Nota",
    name: "N-1",
    ref: none,
    data: "{\"titulo\":\"Editada\"}",
    expected-version: "2026-12-03T10:15:42+00:00",
    disposition: emit-events,
})
```

```text
creado = data::write({
    kind: create,
    doctype: "Nota",
    name: none,
    ref: none,
    data: "{\"titulo\":\"Primera\"}",
    expected-version: none,
    disposition: emit-events,
})
```

La escritura valida los **Links** del documento antes de guardar: un `Link`,
`Dynamic Link` o `Table MultiSelect` que nombre una fila inexistente es
`validation-failed` (HTTP 422) con el DocType de origen, el campo, el DocType
destino y el valor. Un destino virtual se salta porque solo su proveedor puede
decidir si existe; un valor vacío no es una referencia. La misma validación
corre dentro de un lote y ve las filas creadas antes en la misma transacción.

### Lotes como una transacción

```text
resultados = data::apply([create, update, submit], none)
```

Aplica el lote como **una transacción**: si una operación falla (validación,
autorización, conflicto, fila ausente, `$ref` inválido), todo el lote revierte. El
resultado es posicional y `none` para un `delete`. Es el único primitivo de
lote: un alta masiva es un lote de `create`.

Un lote puede mezclar DocTypes y disposiciones, y puede crear un documento y
enviarlo o cancelarlo en la misma llamada. Los eventos `after-*` de todas las
operaciones se entregan **una vez, después del commit**: un lote revertido no
emite eventos de filas que no existen.

### Idempotencia del lote

El segundo argumento de `apply` es una **clave de idempotencia** opcional,
`option<string>`; `none` mantiene el comportamiento normal, sin deduplicar. Con
clave, el host registra `(app, clave)`, un hash del lote completo y su resultado
en la tabla `app_command`, dentro de la **misma transacción** que las escrituras.

- Un reintento con la misma clave y el mismo lote devuelve el resultado guardado
  sin volver a escribir ni reejecutar hooks.
- Reutilizar la clave con un lote distinto es `conflict` (409), nunca un replay
  silencioso de los documentos equivocados. El hash cubre también cada
  `expected-version`.
- La clave es única **por app**: dos apps pueden usar la misma sin chocar. No
  puede estar vacía ni superar 255 bytes.
- El registro guarda un vencimiento a siete días, configurable con
  `FERRIS_APP_COMMAND_TTL_SECS`; la purga de las filas vencidas es explícita
  (`purge_expired_app_commands`), no un job automático del motor.

```text
resultados = data::apply(ops, "factura-2026-0001")
```

Es la forma de hacer seguro un reintento de red o un job que puede entregarse dos
veces. No sustituye a `upsert` ni a una clave natural: deduplica **el lote**, no
cada escritura por separado.

### Referencias de lote

`ref` es un **handle local del lote**. Un `create`/`upsert` que lo declara
registra el nombre que realmente escribió, incluido el acuñado por una serie de
naming; una operación posterior del mismo `apply` puede pasar ese handle en vez
de `name`. Los handles son únicos por lote y solo resuelven a operaciones
anteriores.

En el cuerpo JSON, cualquier valor puede ser `{"$ref": "<handle>"}`; el motor lo
sustituye por el nombre resuelto antes de validar y escribir, recursivamente por
objetos y arrays (filas de tabla hija incluidas). Solo ese objeto exacto de un
miembro es una referencia: un string suelto nunca se interpreta como una. Un
handle desconocido, una referencia hacia delante, un handle duplicado o un
`$ref` con miembros extra o no-string es `validation-failed`.

```text
data::apply([
    { kind: create, doctype: "Factura", ref: "factura",
      data: "{\"cliente\":\"ACME\"}", expected-version: none,
      disposition: emit-events, name: none },
    { kind: create, doctype: "Linea Factura", name: none, ref: none,
      data: "{\"factura\":{\"$ref\":\"factura\"},\"importe\":\"10.00\"}",
      expected-version: none, disposition: emit-events },
    { kind: submit, doctype: "Factura", ref: "factura", name: none,
      data: none, expected-version: none, disposition: emit-events },
], none)
```

### Naming

```text
nombre = data::next-name("NOTA-.-YYYY-MM-####")
```

Requiere `docstore-write`: una serie **asigna**, no lee. No escribas series a
mano; dos peticiones concurrentes producirían el mismo nombre. Dentro de `apply`
no hace falta reservarlo antes: el handle `ref` resuelve el nombre acuñado en la
transacción.

La ruta del host al crear (`data::write` con `kind: create` y cada
`create`/`upsert` de `data::apply`) **respeta la declaración del DocType** igual
que `/api/resource`: copia `naming_type` y `naming_field` al contexto del motor.
Un DocType con `naming_type: field` acuña el nombre con el valor de su
`naming_field`, no con una serie implícita ni un UUID. No pases un `name` para
«arreglarlo»: deja que el motor aplique la regla declarada, o el `name`
explícito se rechazará si el método no lo permite.

### Escribir sin bucle

`disposition: silent` persiste y sella la fila sin reentrar en los handlers de
**esta** app, sin desactivar los de otras ni los del host. Se aplica a todas las
operaciones de `write` y `apply`. Es la forma de reaccionar a un documento propio
sin llamarte a ti mismo. Ver [ciclo de vida](/apps/ciclo-de-vida/).

## Decimales exactos

`Currency` y `Percent` son escalares exactos (`rust_decimal`), no `f64`:

- en JSON viajan como **string canónico**: `"0.1"`, `"100"`, nunca `1E-1` ni un
  número; un lector genérico los devuelve como `String` y solo la capa tipada los
  parsea;
- el DDL es `NUMERIC(21,9)` en PostgreSQL, `DECIMAL(21,9)` en MySQL y `TEXT` en
  SQLite; el bind escribe texto decimal y la lectura usa `BigDecimal` nativo o
  texto, nunca coma flotante;
- `aggregate`, los informes y la exportación CSV/JSON suman y serializan en
  `Decimal`. SQLite no ordena `TEXT` numéricamente, así que el planner deja los
  rangos y el orden decimal como residuo y los evalúa en Rust (`"10" < "9"` en
  texto);
- la validación comprueba escala, rango y `non_negative` de forma exacta: un
  valor con más decimales que `precision` se rechaza, no se redondea en silencio.

El Desk guarda el valor como texto decimal y pinta la escala declarada
(`precision = 2` → `100.00`); solo el redondeo de display es del cliente. Un
`Float` sigue siendo un número aproximado.

## Metadatos

`data::meta("<doctype>")` devuelve, en JSON, la metadata **efectiva**: la
definición del registro con los custom fields y property setters del sitio y los
overrides de `Custom DocPerm` aplicados, más las actions, links, permission types
y cada propiedad de campo (layout, `virtual`, `mask`, `allow-on-submit`,
`permlevel`, naming, vistas y ajustes de formulario y lista). Es la misma forma
que sirve `GET /api/doctype/meta/{doctype}`.

`data::doctypes()` enumera todos los DocType del registro y
`data::field-types()` el vocabulario canónico de fieldtypes. Requieren
`docstore-read`. Úsalos para construir formularios o validar opciones sin
duplicar el esquema en tu código.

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
en `POST /api/resource/.../{action}`. Para un lote atómico usa `apply` con
`submit`/`cancel`; `amend` sigue siendo una operación de `set-status`.

## Sustituir un método publicado

Si tu app declara un método con `overrides: true` (y la capacidad `overrides`
aprobada), no crea uno nuevo: reemplaza el handler del método con ese nombre.
Desde el tuyo, `data::call(name, params)` ejecuta el siguiente de la cadena —la
base del framework o la app que estaba debajo—, con JSON de entrada y salida.

```text
respuesta = data::call("metodo.publicado", params)
```

La llamada solo alcanza la posición de tu app: un método que no sobrescribes es
`permission-denied` y no puedes reentrar en tu propia entrada. Los métodos base
del host y su payload están en [métodos base](/apps/metodos-base/); el namespace
y la autorización de `/api/method`, en
[mundo, rutas y métodos](/apps/mundo-y-rutas/).

## Permisos, `Select` y Links

La app llama con su capacidad, pero cada fila se autoriza con el usuario. Dos
matices que confunden al migrar de Frappe:

- `select` es el **derecho normal** de ver un DocType en una lista o picker. No
  es el marcador que sustituye reglas. El marcador es
  `Custom DocPerm.replace_standard`: una fila con ese flag reemplaza **todas** las
  reglas estándar del mismo rol, no solo las del mismo permlevel, así que puede
  revocar de golpe.
- Un campo `Link` puede declarar `link_filters`, el array
  `[[campo, operador, valor, or?]]` que el Desk envía al buscar en el picker. El
  servidor lo canonicaliza contra la metadata del DocType destino (`equals`,
  `like`, `in`, …) y rechaza un filtro que nombre un campo que el destino no
  almacena. Recorta la búsqueda; no amplía el permiso ni evita la validación de
  existencia al escribir.

El motor valida todos los Links del documento antes de guardar
(`Link`/`Dynamic Link`/`Table MultiSelect`), una consulta por DocType destino y
sobre la conexión del lote. Una fila inexistente es `validation-failed` (422);
un destino virtual se salta porque solo su proveedor decide si existe. La misma
validación ve las filas creadas antes en un `apply`.

## Exportación e importación masivas

```http
POST /api/data/export/Nota
{ "format": "csv", "filters": "[[\"estado\",\"equals\",\"abierta\"]]" }

POST /api/data/import/Nota
{ "rows": [ { "titulo": "Primera" } ], "mode": "insert", "as_job": true }
```

`GET /api/data/export/{doctype}` exporta hasta 10 000 filas en la petición;
`POST` encola un job que recorre el conjunto filtrado con cursor y guarda el
resultado por páginas. La importación síncrona acepta 1 000 filas; con
`as_job: true` acepta hasta 100 000 y avanza con un checkpoint reanudable. El job
corre como la cuenta que lo pidió y vuelve a comprobar `Export`/`Import`; si esa
cuenta pierde el rol, falla en vez de seguir leyendo o escribiendo.

| Ruta | Efecto |
|---|---|
| `POST /api/data/export/{doctype}` | encola la exportación; `202` con `job_id` |
| `GET /api/data/jobs/{job_id}` | estado, progreso y filas procesadas |
| `GET /api/data/jobs/{job_id}/download` | descarga el resultado terminado |
| `POST /api/data/jobs/{job_id}/cancel` | cancela; el checkpoint se conserva |
| `POST /api/data/jobs/{job_id}/retry` | reencola sin tocar el checkpoint |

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
  "filters": "[[\"titulo\",\"like\",\"informe\"]]",
  "order_by": "titulo asc",
  "fields": ["name", "titulo"]
}
```

`filters` es una **cadena** con el JSON del array (así lo envía el Desk). La
respuesta es el sobre común con `data`, `total`, `page`, `page_size` y
`next_cursor`. `total` sale de un `count` real, no de la página.
`only_liked: true` filtra por los documentos que el llamante ha marcado, resuelto
antes de paginar para que `total` siga siendo correcto.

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

Las rutas que modifican una fila existente aceptan además
`?expected_version=<modified>`: `PUT` y `DELETE` sobre
`/api/resource/<doctype>/<name>`, `POST …/<name>/submit`, `POST …/<name>/cancel`
y `PUT /api/single/<doctype>`. Un valor obsoleto responde `409` con el `modified`
actual. El alta (`POST`) y el `PATCH` parcial no llevan la precondición.

```http
PUT /api/resource/Nota/N-1?expected_version=2026-12-03T10%3A15%3A42%2B00%3A00
Content-Type: application/json

{ "titulo": "Editada" }
```

## Errores

| Situación | Variante | HTTP |
|---|---|---|
| fila inexistente | `not-found` | 404 |
| sin permiso (usuario o capacidad) | `permission-denied` | 403 |
| validación de campo | `validation-failed` | 422 |
| Link a una fila inexistente | `validation-failed` (`LinkNotFound`) | 422 |
| `expected-version` desactualizado | `conflict` (`VersionConflict`) | 409 |
| clave de idempotencia reutilizada con otro lote | `conflict` (`IdempotencyConflict`) | 409 |
| nombre duplicado | `conflict` | 409 |
| demasiadas peticiones | `rate-limited(s)` | 429 |
| plazo agotado | `timeout` | 504 |
| fallo del host | `internal` | 500 |

:::caution[No parsees mensajes]
Ramifica sobre el variante. El texto es para el operador, no para la lógica: un
mensaje de validación puede cambiar sin que cambie el contrato.
:::

## Buenas prácticas

- Filtra en la consulta, no en memoria: `count` y `aggregate` existen para no
  traer N filas.
- Para recorridos grandes, usa el cursor o un job; `offset` sirve al pager del
  Desk, no a una migración.
- Usa `apply` cuando varias filas deban existir o fallar juntas, y `ref`/`$ref`
  en vez de adivinar un nombre que la serie todavía no acuñó.
- En una escritura interactiva envía `expected-version` con el `modified` que
  cargaste; en un `apply` que pueda reintentarse, una clave de idempotencia.
- Para reacciones en cadena, `silent` en la escritura propia y un job para el
  trabajo largo.
- No leas un DocType entero para comprobar si existe una fila: `get` con un
  nombre y un `none` es suficiente.
