---
title: Ciclo de vida
description: Los veinte puntos del contrato, cuáles abortan la escritura, el outbox duradero de los after-*, hooks.json y los hooks de instalación.
---

Cuando un documento cambia, el motor recorre sus puntos de ciclo de vida. Hay dos
formas de reaccionar: el export `doctype-event` de la app **dueña** del DocType y
una entrada de `hooks.json`, que puede suscribirse a cualquier DocType.

```wit
export doctype-event: async func(
    event: string,
    doctype: string,
    name: string,
    data: string,
) -> result<_, error>;
```

`data` es el documento en JSON canónico (claves ordenadas), la misma forma que
devuelve `data::get`. `name` puede ser la cadena vacía en los puntos anteriores
al naming. La app recibe los eventos de **sus** DocTypes, no los de otra app.

## Los veinte eventos

| `event` | ¿Aborta la escritura? | ¿Lo emite el host? |
|---|---|---|
| `before-naming` | sí | sí |
| `before-validate` | sí | sí |
| `validate` | sí | sí |
| `before-insert` | sí | sí |
| `created` | no | sí |
| `before-save` | sí | sí |
| `after-save` | no | sí |
| `on-update` | no | sí |
| `before-submit` | sí | sí |
| `submitted` | no | sí |
| `before-cancel` | sí | sí |
| `cancelled` | no | sí |
| `before-update-after-submit` | sí | sí |
| `on-update-after-submit` | no | sí |
| `on-change` | no | sí |
| `before-delete` | sí | sí |
| `trashed` | no | sí |
| `after-delete` | no | sí |
| `before-rename` | sí | sí |
| `after-rename` | no | sí |

## Orden por operación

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

Tres consecuencias que suelen sorprender:

- **Un `create` no emite `after-save`.** Recorre sus puntos previos, luego
  `created` y `on-update`; tampoco emite `on-change`, porque no hay estado
  anterior que comparar.
- **Un `update` no emite `created`.** Emite `after-save` y `on-update`, y si el
  documento estaba enviado, también `before-update-after-submit` y
  `on-update-after-submit`.
- **Un submit es un save.** Vuelve a validar antes de la transición y emite
  `on-update` y `on-change`; un cancel emite `on-change`.

## Puntos síncronos y duraderos

Los diez puntos que abortan (`before-naming`, `before-validate`, `validate`,
`before-insert`, `before-save`, `before-submit`, `before-cancel`,
`before-update-after-submit`, `before-delete`, `before-rename`) se entregan **en
línea**: tu app decide antes de que la fila se escriba. «En línea» describe el
orden, no la firma: `doctype-event` es `async func` y el host lo espera; un
`error` devuelto aborta la escritura.

Los demás observan una escritura que ya ocurrió. Cada uno se escribe como una
fila en `app_event_outbox` **antes** de intentar entregarlo, así que sobrevive a
un reinicio, a una recarga y a un trap. El drenaje reclama la fila
atómicamente (`pending → delivering`), la entrega a una instancia de la app y
registra el resultado:

| Estado | Significado |
|---|---|
| `pending` | duradero, esperando su `next_attempt_at` |
| `delivering` | reclamado por un drenaje |
| `delivered` | el guest lo aceptó |
| `dead` | intentos agotados; se puede reprocesar |
| `failed` | irrecuperable: la identidad guardada en la fila no se puede decodificar |

La aceptación es **ilimitada**: un enqueue nunca descarta el evento de una
escritura ya confirmada. Los límites son de entrega, no de admisión: un lote por
app y pasada, un máximo de filas `delivering` por app y un aviso de backlog. Un
fallo se reintenta con backoff y, tras el máximo de intentos, pasa a `dead` con
su `last_error` consultable. No se pierde en silencio.

Con un pool de instancias, una fila se entrega **exactamente una vez**, pero dos
instancias pueden entregar eventos de la misma app fuera de orden. Un guest que
necesite orden por documento debe claves propias en sus filas; el outbox
garantiza exactly-once, no FIFO por app.

En `data::apply`, los `after-*` de todas las operaciones se recogen y se
entregan **una vez, tras el commit**. Un lote revertido no emite el evento de una
fila que no existe.

## Abortar una escritura

En un punto que aborta, devolver un `error` cancela la operación y el host
propaga el status del variante:

| Variante devuelto | Status |
|---|---|
| `validation-failed` | 422 |
| `permission-denied` | 403 |
| `not-found` | 404 |
| `conflict` | 409 |
| `rate-limited(segundos)` | 429 |
| `timeout` | 504 |
| `internal` | 500 |

```text
func doctype-event(event, doctype, name, data):
    if event == "validate" and doctype == "Nota":
        doc = parse_json(data)
        if trim(doc["titulo"]) == "":
            return error.validation-failed("el título es obligatorio")
    return ok
```

Un trap (excepción no capturada, plazo de CPU agotado) no es un `error`: es un
fallo del host y se reporta como 500 sin mensaje del guest. No uses excepciones
para validar.

## `write-disposition`: escribir sin reentrar

Una app que reacciona a su propio DocType y escribe en él se llamaría a sí misma.
`data::write` lleva la decisión explícita:

```wit
enum write-disposition {
    emit-events,  // valida y encola los puntos posteriores
    silent,       // persiste y sella, sin reentrar en los handlers de la app
}
```

`silent` no desactiva los eventos de otras apps ni los del host: solo evita que
**esta** app vuelva a entrar en su propio evento. Se honra en `create`, `update`,
`upsert`, `delete`, `submit` y `cancel` de `data::write` y en cada op de
`data::apply`.

## Hooks de documento

Una app puede suscribirse a eventos de DocTypes que no son suyos —incluidos los
del framework— con `hooks.json`, en la raíz de su mundo:

```json
{
  "doc_events": {
    "Sales Invoice": {
      "validate": ["mi-app.factura.validar"],
      "on_submit": ["server_script:Post Invoice"]
    }
  },
  "scheduler": {
    "daily": ["mi-app.tareas.limpiar"],
    "0 3 * * *": ["mi-app.tareas.noche"]
  },
  "patch": {
    "Sales Invoice": ["mi-app.factura.derivar"]
  }
}
```

- La clave del evento es el nombre `snake_case` del punto del motor
  (`before_insert`, `validate`, `before_save`, `after_save`, `before_submit`,
  `on_submit`, `before_cancel`, `on_cancel`, `on_trash`, `after_delete`, …). Un
  DocType que no existe o una clave que el motor no emite es un error de carga,
  no un no-op.
- Un handler `app.modulo.funcion` debe ser un **método publicado** por la app en
  `describe()`. El host lo invoca con el mismo despachador de `/api/method` y le
  pasa `{event, doctype, name, user, is_new, docstatus, doc, request_id?,
  context?}`. Un error del método aborta la escritura. El método ve el documento
  pero **no reescribe campos en vuelo**: para transformar la fila en la misma
  escritura usa la tabla `patch`, que sí recibe el documento mutable, o escribe
  la fila él mismo.
- Un handler `server_script:<name>` solo se **valida**: la fila existe (en el
  bundle o ya almacenada) y se cablea desde su propio `doctype_event`. El host no
  registra un segundo hook, así que el script no corre dos veces.
- `scheduler` admite métodos publicados, nunca `server_script:`. Cada entrada se
  registra como una fila de `schedules` con id determinista `(app, handler,
  cadencia)`, cola por defecto y tags de la app; el tick encola un job que corre
  bajo `app:<name>`. Reinstalar no duplica y quitar la entrada la poda. El
  detalle está en [trabajos y scheduler](/guias/trabajos-y-scheduler/#scheduler-declarado-en-hooksjson).

### Identidad del handler

El handler corre con el **usuario completo de la escritura** —el de HTTP o el
principal que el worker resolvió para un job (`created_by`)—, con sus roles, no
con un id suelto ni un anónimo por defecto. Un write anónimo ejecuta el handler
como invitado y el motor aplica su política normal. Un principal de job que ya
no existe falla el job con un error tipado; no se degrada a invitado. El host
atribuye además la app y el `job_id` al contexto de auditoría.

### Pool mínimo para hooks

Un handler de `doc_events` o `patch` corre **dentro** de una escritura y puede
volver a entrar en la app. El arranque eleva su pool a un mínimo de **dos
instancias** (sin bajar un override mayor); si una llamada reentrante no
encuentra una libre, responde `503 plugin-busy` en vez de esperar al store
ocupado. El detalle está en
[asincronía e hilos](/apps/async-y-hilos/#pool-de-instancias-por-app).

### Auditoría de escrituras

En un proceso de servidor, el host instala un observador global que deja una
fila `Audit Event` por cada insert/update/submit/cancel/trash confirmado, con
actor, app, DocType, nombre, acción y `request_id`/`job_id`. La escribe como
sistema, así que el cuerpo de la petición no elige esos valores; es append-only
y una escritura `silent` también deja traza. El detalle está en
[seguridad](/operaciones/seguridad/#auditoría-de-escrituras).

### Campos derivados con `patch`

`patch` asocia un DocType a métodos publicados que calculan campos antes de
validar. El host registra un hook en `before_validate` con prioridad 100: llama
al método con los mismos parámetros que un doc event (con `event: "patch"`) y
espera un objeto JSON `{campo: valor}`.

El objeto se valida **entero** antes de tocar el documento: ningún campo de
sistema (`name`, `owner`, `docstatus`, `creation`, `modified`, `modified_by`,
`amended_from`) y ningún campo que el DocType no declare. Un valor inválido o un
error del método aborta la escritura con el error tipado, sin persistir un
documento a medio parchear. Después el motor hace su validación normal, así que
el valor derivado sigue sujeto a `reqd`, tipos, Links y permisos.

Corre en toda escritura que pase por el motor: el formulario genérico del Desk,
`/api/resource`, la importación masiva de `/api/data/*`, `data::apply` y los jobs
que escriben con `DocStore`. No corre en una importación SQL cruda ni en
`rename`/`delete`, que no pasan por ese punto. Un `server_script:` no vale como
patch: la fila del script se cablea en su propio evento y no puede devolver un
objeto de campos.

Cada hook se registra con una etiqueta `(app, doctype, event, handler)`, así que
un reinicio, una reinstalación o una recarga sustituyen su entrada en vez de
apilar otra copia. Un handler que desaparece de `hooks.json` deja de instalarse en
el siguiente arranque; no se desregistra en caliente.

`hooks.json` se valida contra el componente ya publicado: un método que la app no
declara aborta la carga y deja la app sin publicar. En `ferris dev` una recarga
vuelve a aplicar el bundle y recablea los hooks contra el registro vivo.

## Fixtures: crear por defecto

Los `fixtures/*.json` se aplican al instalar en un sitio, al migrar y al arrancar
`serve`. La forma agrupada admite `"mode": "create" | "upsert"`: **`create` es
el default** y no toca una fila existente, mientras que `upsert` es el opt-in
para datos de referencia que deben seguir al fichero. La forma plana (un array)
no puede declarar modo y siempre crea. Un `mode` desconocido es un error de
carga. Los ejemplos y el formato están en
[apps en disco](/configuracion/apps/#fixtures-create-por-defecto).

## Hooks de instalación

Además de los eventos de documento, el host llama a `handle-request` con tres
route ids reservados cuando la app se instala, migra o desinstala:

| Route id | Cuándo | Identidad |
|---|---|---|
| `app-install` | tras copiar el mundo en `ferris app install` / `site install-app` | `site-operator` |
| `app-migrate` | en `ferris migrate` / `site migrate` | `site-operator` |
| `app-uninstall` | antes de `ferris app remove` / `site uninstall-app` (best effort) | `site-operator` |

La petición es `POST /<id>` con `{"app","from_version","to_version"}`. `2xx`
significa que el hook corrió; cualquier otro estado hace fallar install/migrate
(con uninstall solo se registra). Una app que no implementa el id responde `404`
y el host sigue. El principal es el operador que lanzó el comando, no el
principal de servicio `app:<name>`, y cada acción deja un evento
`AppLifecycle` con la app, la acción y `site-operator`.

## Cuando un `before-*` no puede ejecutarse

Si la escritura nace **dentro** de una llamada de tu propia app (por ejemplo, un
`data::write` durante `handle-request`), la instancia no puede reentrar. El host
**rechaza** la escritura con un `validation-failed` (422) que nombra el punto que
no pudo ejecutar y te recuerda la salida explícita: `write-disposition: silent`.

La alternativa —dejar pasar la escritura sin la validación que la app declaró—
convertiría un bloqueo en corrupción silenciosa. Por eso el fallo es explícito y
nombra el opt-out.

Ese `422` es el `doctype-event` del DocType **propio** de la app, que no puede
ejecutarse desde dentro de su propia llamada. Un handler de `hooks.json` es otra
ruta: el host lo mueve a una instancia libre del pool y, si no queda ninguna,
devuelve el `503 plugin-busy` descrito en [pool mínimo](#pool-mínimo-para-hooks).

## Qué no hacer

- No devuelvas éxito desde un validador que no valida: el host lo trata como
  aprobación.
- No uses `doctype-event` para trabajo largo. Encola un job con
  `jobs::enqueue` y responde: el presupuesto de CPU por llamada es finito.
- No supongas que una clave ausente llega como `null`; ausente significa «no está
  en el documento».
- No escribas el mismo DocType desde su propio `after-save` con
  `emit-events`: usa `silent` o encola el trabajo.
