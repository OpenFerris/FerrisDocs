# Documentos, rutas y ciclo de vida

Referencia de apoyo de la skill `ferris-apps`. Fuente de verdad:
`FerrisCore/ferris-api`, `FerrisCore/ferris-document`,
`FerrisFramework/ferris-wasm/wit/ferris.wit` y las páginas `/apps/data/`,
`/apps/descriptor/`, `/apps/mundo-y-rutas/` y `/apps/ciclo-de-vida/`.

## 1. El documento en el boundary

```wit
record document {
    name: string,
    doctype: string,
    owner: string,
    docstatus: string,   // "draft" | "submitted" | "cancelled"
    data: string,        // el cuerpo como JSON
}
```

`data` es JSON, no un tipo generado por DocType: el boundary es estable aunque el
DocType añada campos. `Currency`/`Percent` conservan su forma canónica como
string decimal.

Dos caminos al mismo store:

- la interfaz `data` del WIT, desde la app;
- `/api/resource/<doctype>`, desde HTTP.

Ambos autorizan **como el usuario que actúa**. La capability decide si la app
puede llamar; el permiso decide qué filas ve el usuario. Si no hay sesión, la app
actúa como invitado anónimo.

## 2. Leer

### Query tipada

```text
rows = data::list("Note", {
    filters: [{ field: "status", op: eq, value: "open" }],
    or-groups: [
        [{ field: "region", op: eq, value: "west" }],
        [{ field: "priority", op: eq, value: "high" }],
    ],
    search: "report",
    order-by: [{ field: "title", desc: false }],
    limit: 20,
    offset: 0,
    fields: ["name", "title"],
})
```

Operadores: `eq`, `ne`, `like` (substring, case-insensitive), `in` (`"a,b,c"`),
`gt`, `gte`, `lt`, `lte`, `between` (`"low,high"`).

Los nombres de los campos son los del WIT (`or-groups`, `order-by`); los
bindings de Rust los exponen con guion bajo (`or_groups`, `order_by`). El JSON de
`list-json` conserva `order_by`.

- `filters` se combinan con **AND**.
- `or-groups`: cada lista interna es una conjunción; los grupos se combinan con
  OR y el resultado con AND con `filters`. Es decir
  `filters AND (g1 OR g2 OR …)`.
- `search` es el término del Desk: substring case-insensitive; vacío no filtra.
- `fields` proyecta el JSON; los campos de sistema (`name`, `owner`,
  `docstatus`) siempre vienen.
- Superar el tope de escaneo del host es `validation-failed`, nunca un total
  truncado.
- `ne` y `between` se resuelven en Rust y no se pueden combinar con
  `or-groups`/`search` en la llamada tipada; para eso usa `list-json`.

### `list-json`: el envelope del Desk

`data::list-json(doctype, request)` recibe el **mismo JSON** que
`POST /api/resource/<doctype>/list` (`ListRequest`) y devuelve la respuesta tal
cual, sin re-serializar cada fila:

```text
json = data::list-json("Note", `{
  "limit_start": 0,
  "limit_page_length": 20,
  "filters": "[[\"title\",\"like\",\"report\",false],[\"status\",\"equals\",\"urgent\",true]]",
  "order_by": "modified desc",
  "search": "customer",
  "fields": ["name", "title", "status"]
}`)
```

`filters` es el **string** con el array `[field, operator, value, or?]` que usa el
Desk: una fila con `or: true` abre un grupo, y los grupos se combinan con OR.

No es un segundo motor: pasa por `DocStore::list_requested`, el mismo runner y la
misma política que la ruta REST. `total` cuenta lo que el usuario puede leer, no
la página.

### Por nombre, en lote

```text
docs = data::get("Note", ["N-1", "N-2"])
```

El resultado es **posicional**: la entrada *i* es `names[i]` o `none` si no
existe. Una fila ausente **no es error**; si necesitas estrictez, convierte el
`none` en `not-found` tú mismo. No hay un `get` individual separado.

### Cursor

`ListRequest.cursor` acepta el `next_cursor` opaco de la página anterior. El
motor lo traduce a un keyset `(key, name) > (?, ?)`, así que una tabla que cambia
mientras se recorre no salta ni repite filas. Es el camino de `list-json`, de la
exportación y de los jobs de datos; la query tipada sigue usando `limit`/`offset`.
Un cursor de otro DocType, campo o dirección es `validation-failed`.

### Contar y agregar

```text
total = data::count("Note", { filters: [...] })
```

`count` empuja predicados y cuenta en la base cuando los campos están indexados;
`limit`, `offset` y `fields` se ignoran.

Un `aggregate-spec` es `fn` (`count`, `sum`, `avg`, `min`, `max`), `field` y un
`alias` opcional:

```text
rows = data::aggregate("Note", query, ["status"], [
    { fn: count, field: "", alias: "total" },
])
```

Un `group-by` vacío devuelve **una** fila de total general. Los números llegan en
forma decimal canónica; cada valor se nombra con `alias` o `"<fn>_<field>"`
(`count` si no hay campo).

## 3. Escribir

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
| `create` | Inserta; un nombre existente es `conflict`. |
| `update` | Actualiza; un nombre ausente es `not-found`. |
| `upsert` | Crea o actualiza por el `name` del body; idempotente. |
| `delete` | Borra y devuelve `none`. |
| `submit` | draft → submitted en la misma transacción; ya submitted es `conflict`. |
| `cancel` | submitted → cancelled en la misma transacción; un draft no se cancela. |

`create` y `upsert` toman el nombre del body. Las operaciones sobre una fila
existente (`update`, `delete`, `submit`, `cancel`) llevan **exactamente uno** de
`name` y `ref`. `data` se ignora en `delete`, y `submit`/`cancel` exigen que esté
ausente.

### Concurrencia optimista

`expected-version` es el `modified` leído antes de escribir. `update`, `submit`,
`cancel` y `delete` lo comparan con el valor guardado **antes** de tocar la fila;
si no coincide, la escritura es `conflict` y el mensaje nombra el `modified`
actual, para recargar en vez de sobrescribir.

- `create` lo ignora; `upsert` lo comprueba solo cuando actualiza una fila
  existente.
- `none` desactiva la comprobación (last-write-wins).
- El formulario del Desk envía el `modified` cargado en cada save/submit/cancel/
  delete; ante un `409` recarga antes de reintentar.
- Por HTTP viaja como `?expected_version=<modified>`, percent-encoded, en
  `PUT`/`DELETE /api/resource/<doctype>/<name>`, en `POST …/<name>/submit` y
  `…/cancel`, y en `PUT /api/single/<doctype>`. `POST` (create) y `PATCH`
  (partial) no lo aceptan.

### Lotes como una transacción

```text
results = data::apply([create, update, submit], none)
```

`apply` aplica el lote como **una transacción**: si una operación falla
(validación, autorización, conflicto, fila ausente, `$ref` inválido), todo vuelve
atrás. El resultado es posicional y `none` para `delete`. Es el único primitivo
de lote: un bulk insert es un lote de `create`.

Un lote puede mezclar DocTypes y disposiciones, y puede crear un documento y
enviarlo/cancelarlo en la misma llamada. Los `after-*` de todas las operaciones
se entregan **una vez, tras el commit**: un lote revertido no emite eventos de
filas que no existen.

### Idempotencia del lote

El segundo argumento de `apply` es una clave opaca (`option<string>`); `none` no
deduplica. Con clave, el host registra `(app, key)`, un hash del lote completo y
su resultado en `app_command`, dentro de la **misma transacción** que las
escrituras.

- Reintentar con la misma clave y el mismo lote devuelve el resultado guardado sin
  reescribir ni reejecutar hooks.
- Reusar la clave con otro lote es `conflict` (409), nunca un replay silencioso.
  El hash cubre también cada `expected-version`.
- La clave es única **por app**; no puede estar vacía ni superar 255 bytes.
- El registro caduca a los siete días (`FERRIS_APP_COMMAND_TTL_SECS`); la purga
  es explícita, no un job automático.

### Referencias de lote

`ref` es un **handle local del lote**. Un `create`/`upsert` que lo declara
registra el nombre que realmente escribió, incluido el acuñado por una serie; una
operación posterior del mismo `apply` puede pasar ese handle en vez de `name`.
Los handles son únicos por lote y solo resuelven operaciones anteriores.

En el JSON, cualquier valor puede ser `{"$ref": "<handle>"}`; el motor lo
sustituye por el nombre resuelto antes de validar y escribir, recursivamente por
objetos y arrays (filas hijas incluidas). Solo ese objeto exacto como miembro es
una referencia: un string suelto nunca se interpreta como tal. Un handle
desconocido, una referencia hacia delante, un handle duplicado o un `$ref` con
miembros extra/no string es `validation-failed`.

```text
data::apply([
    { kind: create, doctype: "Invoice", ref: "invoice",
      data: "{\"customer\":\"ACME\"}", expected-version: none,
      disposition: emit-events, name: none },
    { kind: create, doctype: "Invoice Item", name: none, ref: none,
      data: "{\"invoice\":{\"$ref\":\"invoice\"},\"amount\":\"10.00\"}",
      expected-version: none, disposition: emit-events },
    { kind: submit, doctype: "Invoice", ref: "invoice", name: none,
      data: none, expected-version: none, disposition: emit-events },
], none)
```

### Naming desde la app

```text
name = data::next-name("NOTE-.-YYYY-MM-####")
```

Requiere `docstore-write`: una serie **asigna**, no lee. No escribas series a
mano; dos peticiones concurrentes producirían el mismo nombre. Dentro de `apply`
no hace falta reservarlo: el handle `ref` resuelve el nombre acuñado en la
transacción.

La ruta del host al crear (`data::write` con `kind: create` y cada
`create`/`upsert` de `data::apply`) **respeta la declaración del DocType** igual
que `/api/resource`: copia `naming_type`, `naming_field` y la `naming_series`
declarada al contexto del motor. Un DocType con `naming_type: field` acuña el
nombre con el valor de su `naming_field`, no con una serie implícita ni un UUID.
No pases un `name` “para arreglarlo”: deja que el motor aplique la regla, o el
`name` explícito se rechaza si la estrategia no lo permite.

### Escribir sin bucle

`disposition: silent` persiste y sella la fila sin reentrar en **los handlers de
esta app**, sin desactivar los de otras apps ni los del host. Aplica a cada
operación de `write` y `apply`. Es la forma de reaccionar a tu propio documento
sin llamarte a ti mismo.

### Decimales exactos

`Currency`/`Percent` son escalares exactos (`rust_decimal`), no `f64`:

- en JSON viajan como **string canónico**: `"0.1"`, `"100"`, nunca `1E-1` ni un
  número;
- el DDL es `NUMERIC(21,9)` en PostgreSQL, `DECIMAL(21,9)` en MySQL y `TEXT` en
  SQLite;
- `aggregate`, los informes y la exportación suman y serializan en `Decimal`;
- SQLite no ordena `TEXT` numéricamente, así que el planner deja rangos y orden
  decimal como residual y los evalúa en Rust (`"10" < "9"` en texto);
- la validación comprueba escala, rango y `non_negative` exactamente: más
  decimales que `precision` es rechazo, no redondeo silencioso.

## 4. Metadatos desde la app

- `data::meta("<doctype>")` devuelve la metadata **efectiva** en JSON: definición
  registrada + custom fields + property setters + overrides de `Custom DocPerm`,
  con acciones, links, tipos de permiso y todas las propiedades de campo.
  Es la misma forma que `GET /api/doctype/meta/{doctype}`.
- `data::doctypes()` lista los DocTypes del registry.
- `data::field-types()` lista el vocabulario canónico de fieldtypes.

Los tres requieren `docstore-read`. Úsalos para construir formularios o validar
opciones sin duplicar el esquema en tu código.

## 5. Renombrar y cambiar de estado

```text
doc = data::rename("Note", "N-1", "N-1-bis")
doc = data::set-status("Note", "N-1", submit)
```

`rename` mueve la clave primaria (si el DocType permite `allow-rename`): el motor
ejecuta `before-rename`/`after-rename` y mueve versiones y shares en la misma
transacción. Devuelve el documento renombrado.

`set-status` mueve el documento por su ciclo (`draft → submitted → cancelled`) o
lo enmienda: `submit`/`cancel` devuelven el documento actualizado y `amend` clona
el documento en un nuevo draft (`NAME-1`, `NAME-2`, …). Aplican la legalidad de
la transición, el workflow, los permisos y `allow-on-submit` igual que
`POST /api/resource/.../{action}`. Para atomicidad usa `apply` con
`submit`/`cancel`; `amend` sigue siendo `set-status`.

## 6. Descriptor

```wit
record descriptor {
    capabilities: list<capability>,
    declarations: list<declaration>,
    version: option<string>,
}
```

`declarations` es una lista plana; cada variante declara una cosa:

```wit
variant declaration {
    route(route),
    theme(theme),
    folder(folder),
    workspace(workspace),
    method(method),
    form-view(form-view),
    widget(widget-def),
    dashboard(dashboard),
    website(website-route),
    config(config-item),
    locale(string),
    asset(string),
    subscription(string),
    auth-mode(route-auth),
    http-policy(http-policy),
    tls-client(tls-client),
    tls-server(tls-server),
    requires-app(string),
}
```

El host llama `describe()` **una vez por app**, no por request. La respuesta se
cachea para todas las instancias; un reload es una instancia nueva y se describe
otra vez. Un cambio de declaración exige recargar.

`GET /plugins/<app>` devuelve una proyección estable: agrupa las declaraciones
por tipo y **redacta** material TLS inline y valores de `config` (solo su schema).
Un `auth` no declarado aparece como `inherit`; una sección vacía se omite. No
incluye `doctypes`: esa lista viene de la metadata en archivos y del registry
(`GET /api/doctype`).

### `route`

```wit
record route {
    id: string,
    method: string,          // GET, POST, … o "*"
    path: string,            // prefix, e.g. "/notes"
    kind: route-kind,        // http | %stream
    auth: option<route-auth>,
    body-limit: option<u32>,
    tls-server: option<tls-server>,
    listener: option<stream-listen>,
}
```

- `path` es un prefijo comparado por segmentos; gana el match más largo.
- El host **no** interpreta placeholders: entrega el `route-id` y el `path`
  restante.
- Sin `auth`, hereda el `auth-mode` (ausente = `session`).
- `none` despacha como invitado anónimo; `session` exige sesión y responde `401`
  antes de despachar; `capability("<name>")` exige
  `x-ferris-capability` contra el secreto `route.<name>.token` (`401` si falta o
  no coincide, `403` si la app no provisionó la clave; la cabecera no se reenvía
  al guest).
- Un `%stream` lleva `listener` y sus conexiones llegan por `handle-stream` y
  `handle-stream-event`.

Se rechazan, con log y sin montar:

- un primer segmento del framework: `api`, `desk`, `plugins`, `static`, `files`,
  `events`, `socket.io`, `pkg`, `health`, `login`, `logout`, `assets`,
  `favicon.ico`;
- `path = "/"`, que reclamaría todo el namespace;
- una ruta duplicada (mismo método y patrón) de la misma app u otra;
- un `path` que no es un prefijo URL montable;
- un `%stream` sin `listener`.

Una **ruta nueva** no se monta con hot reload: exige reiniciar.

### `method`

```wit
record method {
    name: string,
    params: list<tuple<string, string>>,
    returns: string,
    description: string,
    overrides: bool,
}
```

Se publica en `POST /api/method/<name>` y se despacha a `handle-request` con el
`route-id` reservado `method:<name>`, autorizado como el llamador. El body es el
JSON de params.

`overrides = true` **no** crea: reemplaza el handler de ese nombre. Exige la
capability `overrides` (declarada y aprobada) y un método debajo. Si no hay
ninguno, el host registra el error y **no** publica el handler. `data::call` es
el `super`: ejecuta el handler inmediatamente inferior; no hay fallback
automático y no se puede reentrar en la propia entrada.

### Otras declaraciones

- `form-view`, `widget`, `dashboard` y `website` alimentan el feed
  `/api/ui-extensions`.
- `config` es schema, nunca valor. `value-type`: `string`, `number`, `bool` o
  `secret`. Un `secret` pertenece al operador: el guest no lo lee ni escribe.
- `locale` declara un idioma y debe tener `locales/<tag>.toml` en el paquete.
- `asset` es una ruta de asset same-origin que el Desk puede cargar.
- `subscription` es un canal pubsub: `events::publish` rechaza uno no declarado.
- `requires-app` son dependencias entre apps; se validan al cargar/instalar y un
  ciclo falla el arranque.

## 7. Espacios URL de la app

| Prefijo | `route-id` | Auth del host | Disponible |
|---|---|---|---|
| rutas declaradas (`path`) | el `id` de la ruta | la de la ruta | siempre |
| `/api/plugins/<app>/*` | el `id` de la ruta que case, o `api` | la de la ruta; sin match, sesión (y CSRF en mutaciones) | siempre |
| `/plugins/<app>/*` | `plugins` | ninguna impuesta; decide la app | **solo `ferris dev`** |
| `/desk/<app>/*` | — (ruta de cliente) | sesión del Desk | siempre |
| `/api/method/<name>` | `method:<name>` | sesión del llamador | siempre |

`/plugins/<app>/asset/*`, `/plugins/<app>/widget/*` y el descriptor
`/plugins/<app>` sí se sirven en producción: son el canal de UI, de confianza y
same-origin. Lo que **no** se monta fuera de desarrollo es el forward genérico
`/plugins/<app>/<rest>`: expondría el guest sin la política por ruta que sí
aplican las rutas declaradas y `/api/plugins`. En producción, el entry point es
la ruta declarada o `/api/plugins/<app>/*`.

## 8. Ciclo de vida

La app recibe `doctype-event(event, doctype, name, data)` de **sus** DocTypes.
`data` es el documento en JSON canónico (claves ordenadas), la misma forma que
devuelve `data::get`. `name` puede ser vacío en los puntos previos al naming.

### Los veinte puntos

| `event` | ¿Aborta la escritura? |
|---|---|
| `before-naming` | sí |
| `before-validate` | sí |
| `validate` | sí |
| `before-insert` | sí |
| `created` | no |
| `before-save` | sí |
| `after-save` | no |
| `on-update` | no |
| `before-submit` | sí |
| `submitted` | no |
| `before-cancel` | sí |
| `cancelled` | no |
| `before-update-after-submit` | sí |
| `on-update-after-submit` | no |
| `on-change` | no |
| `before-delete` | sí |
| `trashed` | no |
| `after-delete` | no |
| `before-rename` | sí |
| `after-rename` | no |

### Orden por operación

```text
insert  before-naming → before-validate → before-insert → validate → created → on-update
update  before-validate → validate → before-save → before-update-after-submit
        → after-save → on-update → on-update-after-submit → on-change
submit  before-validate → validate → before-submit → submitted → on-update → on-change
cancel  before-cancel → cancelled → on-change
trash   before-delete → trashed → after-delete
rename  before-rename → after-rename
amend   before-save → after-save
```

Consecuencias que sorprenden:

- Un `create` **no** emite `after-save` ni `on-change`; emite `created` y
  `on-update`.
- Un `update` **no** emite `created`; emite `after-save` y `on-update`, y si el
  documento estaba submitted, también `before-update-after-submit` y
  `on-update-after-submit`.
- Un submit es un save: revalida y emite `on-update`/`on-change`; un cancel emite
  `on-change`.

### Síncronos y durables

Los diez puntos que abortan se entregan **inline**: la app decide antes de que se
escriba la fila. “Inline” describe el orden, no la firma: `doctype-event` es
`async func` y el host lo espera; devolver `error` aborta la escritura.

El resto observa una escritura ya hecha. Cada uno se escribe como fila en
`app_event_outbox` **antes** de intentar entregarlo, así que sobrevive a un
reinicio, reload o trap. El drain reclama la fila atómicamente
(`pending → delivering`), la entrega a una instancia y registra el resultado:

| Estado | Significado |
|---|---|
| `pending` | durable, esperando `next_attempt_at` |
| `delivering` | reclamada por un drain |
| `delivered` | el guest la aceptó |
| `dead` | intentos agotados; se puede reprocesar |
| `failed` | irrecuperable: la identidad guardada no se puede decodificar |

La aceptación es **ilimitada**: un enqueue nunca descarta el evento de una
escritura ya confirmada. Un fallo se reintenta con backoff y, tras el máximo de
intentos, pasa a `dead` con su `last_error` consultable. No se pierde en silencio.

En `data::apply`, los `after-*` de todas las operaciones se recogen y se entregan
**una vez, tras el commit**.

### Abortar

En un punto que aborta, devolver `error` cancela la operación y el host propaga el
status de la variante:

| Variante | HTTP |
|---|---|
| `validation-failed` | 422 |
| `permission-denied` | 403 |
| `not-found` | 404 |
| `conflict` | 409 |
| `rate-limited(seconds)` | 429 |
| `timeout` | 504 |
| `internal` | 500 |

Un trap (excepción no capturada, deadline de CPU) **no** es un `error`: es un
fallo del host y se reporta como 500 sin mensaje del guest. No uses excepciones
para validar.

### `hooks.json`

```json
{
  "doc_events": {
    "Sales Invoice": {
      "validate": ["mi-app.invoice.validate"],
      "on_submit": ["server_script:Post Invoice"]
    }
  },
  "scheduler": {
    "daily": ["mi-app.tasks.cleanup"],
    "0 3 * * *": ["mi-app.tasks.nightly"]
  },
  "patch": {
    "Sales Invoice": ["mi-app.invoice.derive_totals"]
  }
}
```

- La clave del evento es el nombre `snake_case` del punto del motor
  (`before_insert`, `validate`, `before_save`, `after_save`, `before_submit`,
  `on_submit`, `before_cancel`, `on_cancel`, `on_trash`, `after_delete`, …). Un
  DocType inexistente o una clave que el motor no emite es un error de carga, no
  un no-op.
- Un handler `app.module.function` debe ser un **método publicado** por la app en
  `describe()`. El host lo invoca con el mismo dispatcher que `/api/method` y le
  pasa `{event, doctype, name, user, is_new, docstatus, doc, request_id?,
  context?}`. Un error del método aborta la escritura. El método ve el documento
  pero **no reescribe campos en vuelo**: para transformar la fila en la misma
  escritura usa `patch` o escribe tú la fila.
- `server_script:<name>` solo se **valida**: la fila existe (en el bundle o ya
  guardada) y se cablea desde su propio `doctype_event`. El host no registra un
  segundo hook, así que el script no corre dos veces.
- `scheduler` acepta métodos publicados, nunca `server_script:`. Cada entrada se
  registra como fila de `schedules` con id determinista
  `(app, handler, cadence)`, la cola por defecto y los tags de la app. Reinstalar
  no duplica; quitar la entrada la poda.
- `patch` asocia un DocType a métodos publicados que calculan campos antes de
  validar. El host registra un hook en `before_validate` con prioridad 100: llama
  al método con los mismos parámetros que un doc event (`event: "patch"`) y
  espera un objeto `{field: value}`. El objeto se valida **entero** antes de
  tocar el documento: nada de campos de sistema ni campos no declarados. Un valor
  inválido o un error del método aborta sin persistir un documento a medias.
  Después el motor valida normalmente (`reqd`, tipos, Links, permisos).
  No corre en `rename`/`delete` ni en una importación SQL cruda.
- Cada hook se registra con un tag `(app, doctype, event, handler)`, así que un
  reinicio, reinstalación o reload reemplaza su entrada en vez de apilar otra.
- `hooks.json` se valida contra el componente ya publicado: un método que la app
  no declara aborta la carga y deja la app sin publicar.

### Evitar duplicados en `validate`

Un `validate` puede leer su propio DocType con `data::list` y abortar con
`conflict` cuando la clave natural ya existe. El hook **ve** el documento pero
no lo reescribe; si además hay que calcular un campo, usa `patch` o escribe la
fila desde la app.

```text
func doctype-event(event, doctype, name, data):
    if event == "validate" and doctype == "Holiday":
        doc = parse_json(data)
        for row in data::list("Holiday", {filters: [{field: "date", op: eq, value: doc["date"]}]}):
            if row.name != name and row.holiday_name == doc["holiday_name"]:
                return error.conflict("duplicate holiday")
    return ok
```

La comprobación vive en el servidor; un Client Script puede mejorar el formulario,
pero no sustituye este `validate`.

### Reentrada

Si la escritura empieza **dentro** de una llamada de la propia app (por ejemplo,
un `data::write` durante `handle-request`), la instancia no puede reentrar. El
host **rechaza** la escritura con `validation-failed` (422) que nombra el punto
que no pudo correr y recuerda la salida explícita: `write-disposition: silent`.

No dejes pasar la escritura sin la validación declarada: eso convertiría un
bloqueo en corrupción silenciosa. El 422 es explícito y nombra el opt-out.

Un handler de `hooks.json` es otro camino: el host lo mueve a una instancia libre
del pool y, si no queda ninguna, devuelve `503 plugin-busy`.

### Hooks de instalación

El host llama `handle-request` con tres `route-id` reservados:

| `route-id` | Cuándo | Identidad |
|---|---|---|
| `app-install` | tras copiar el world en `ferris app install` / `site install-app` | `site-operator` |
| `app-migrate` | en `ferris migrate` / `site migrate` | `site-operator` |
| `app-uninstall` | antes de `ferris app remove` / `site uninstall-app` (best effort) | `site-operator` |

La petición es `POST /<id>` con `{"app","from_version","to_version"}`. `2xx`
significa que el hook corrió; cualquier otro status hace fallar install/migrate
(en uninstall solo se registra). Una app que no implementa el id responde `404` y
el host continúa.

## 9. Errores de datos

| Situación | Variante | HTTP |
|---|---|---|
| fila inexistente | `not-found` | 404 |
| sin permiso (usuario o capability) | `permission-denied` | 403 |
| validación de campo | `validation-failed` | 422 |
| `Link` a fila inexistente | `validation-failed` (`LinkNotFound`) | 422 |
| `expected-version` obsoleto | `conflict` (`VersionConflict`) | 409 |
| clave de idempotencia reusada con otro lote | `conflict` (`IdempotencyConflict`) | 409 |
| nombre duplicado | `conflict` | 409 |
| demasiadas peticiones | `rate-limited(s)` | 429 |
| deadline agotado | `timeout` | 504 |
| fallo del host | `internal` | 500 |

Ramifica por **variante**, no por el texto: el mensaje es para el operador y
puede cambiar sin que cambie el contrato.

## 10. Rutas HTTP de recursos

| Ruta | Efecto |
|---|---|
| `GET /api/resource/<doctype>/<name>` | Lee un documento. |
| `PUT` / `DELETE` en la misma | Actualiza / borra. |
| `POST /api/resource/<doctype>` | Crea. |
| `POST /api/resource/<doctype>/list` | Lista con el envelope del Desk. |
| `POST …/<name>/submit` | draft → submitted. |
| `POST …/<name>/cancel` | submitted → cancelled. |
| `POST …/<name>/amend` | cancelled → draft. |
| `POST …/<name>/rename` | Renombra. |
| `GET …/<name>/neighbors` | Anterior y siguiente en el orden de la lista. |
| `GET` / `PUT /api/single/<doctype>` | DocType `is_single`. |

`POST /api/resource/<doctype>/list` recibe `filters` como **string** con el array
JSON (así lo envía el Desk). La respuesta es el envelope común con `data`,
`total`, `page`, `page_size` y `next_cursor`. `total` sale de un `count` real, no
de la página.

## 11. Buenos hábitos

- Filtra en la consulta, no en memoria: `count` y `aggregate` existen para no
  traer N filas.
- Para recorridos grandes usa cursor o un job; `offset` sirve al pager del Desk,
  no a una migración.
- Usa `apply` cuando varias filas deben existir o fallar juntas, y `ref`/`$ref`
  en vez de adivinar un nombre que la serie no ha acuñado.
- En una escritura interactiva envía `expected-version` con el `modified`
  cargado; en un `apply` reintentable, una clave de idempotencia.
- Para reacciones encadenadas: `silent` en la escritura propia y un job para lo
  largo.
- No leas un DocType entero para comprobar si existe una fila: `get` con un
  nombre y un `none` basta.
- No devuelvas éxito de un validador que no valida: el host lo trata como
  aprobación.
- No asumas que una clave ausente llega como `null`: ausente significa “no está
  en el documento”.
