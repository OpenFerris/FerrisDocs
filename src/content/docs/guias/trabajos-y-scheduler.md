---
title: Trabajos y scheduler
description: Cola Redis, cron, handle-job, la identidad de servicio de una app, los presupuestos por export y los jobs de informes y datos masivos.
---

Ferris separa dos cosas que suelen confundirse:

- **scheduler**: decide *cuándo* se encola algo (expresiones cron);
- **jobs**: la cola que ejecuta el trabajo, con reintentos y dead-letter.

Ambos necesitan el rol correspondiente y Redis.

## Roles y configuración

```toml
[server]
roles = ["api", "web", "worker", "scheduler"]

[jobs]
enabled = true
default_queue = "default"
worker_concurrency = 4
retry_backoff_base_secs = 60
dead_letter_queue = "dead_letter"

[scheduler]
enabled = true
timezone = "UTC"
```

| Rol | Qué arranca |
|---|---|
| `worker` | consume la cola y despacha cada job |
| `scheduler` | carga los schedules persistidos y encola según el cron |

Un proceso `api` sin `worker` acepta `jobs.enqueue` y **no ejecuta nada**. Es una
configuración válida: la cola es compartida, otro proceso puede consumirla.

:::caution[SQLite: un solo proceso]
Con SQLite, API, worker y scheduler deben vivir en el **mismo** `ferris serve`:
comparten un pool capado a una conexión y sus escrituras se encolan en la misma
sesión. No arranques un worker o un scheduler aparte contra el mismo fichero; el
`busy_timeout` de 30 s no convierte dos procesos en un escritor único. Para
separar roles, usa PostgreSQL o MySQL. `ferris doctor` avisa si ve la pareja
worker+scheduler con un `max_connections` que el runtime ignora.
:::

:::caution[Redis es opcional, la cola no]
La cola usa Redis para el reparto y el estado en SQL. Si Redis no está
configurado o no responde, el servidor **cae a una cola respaldada por la base de
datos** y lo registra con un `warn`: el trabajo sigue ejecutándose, más lento. Lo
que nunca ocurre es ejecutar el job en línea dentro de la petición.
:::

## Identidad del job

Un job no es una persona, y tampoco puede elegir quién es. La fila guarda
`created_by`:

| Origen | `created_by` | Identidad dentro del job |
|---|---|---|
| Petición autenticada (`jobs.enqueue`/`enqueue-id`) | `user.id` ambiental | ese usuario |
| Petición anónima o sin usuario | `app:<name>` | principal de servicio |
| Cron de app (`jobs.schedule` o `hooks.json`, tag `plugin:<app>`) | `app:<name>` | principal de servicio |
| Cron de framework o integración | vacío | anónimo (default-deny) |

`ferris-server` resuelve ese id en el worker: un usuario real se lee de `User`;
`app:<name>` usa el principal registrado; un id desconocido se convierte en un
`User` sintético con el mismo id y **roles vacíos**, y el motor decide. El guest
**no tiene un parámetro** para elegir el principal; no puede actuar como un
usuario arbitrario.

El principal de servicio pide roles en el mundo de la app y el operador los
aprueba:

```toml
# plugins/mi-app/plugin.toml
name = "mi-app"
version = "1.0.0"
service_roles = ["Sales User", "Support"]
```

```toml
# plugins/mi-app/grants.toml
service_roles = ["Sales User"]
```

`grants.toml` es la única fuente de verdad en runtime. Un rol pedido y no
aprobado **aborta el boot y la instalación** nombrando la app y el rol; no se
degrada en silencio:

```bash
ferris app install apps/mi-app --grant-role "Sales User"
ferris app install apps/mi-app --yes          # aprueba todo lo pedido
```

Un `app:<name>` sin roles aprobados es un `SystemUser` con lista vacía: el motor
lo deniega por defecto, exactamente como a cualquier principal sin `DocPerm`. No
hay `System Manager` implícito. `platform::current-user`, `data.*` y
`platform::can` ven la **misma** identidad; un `None` es anónimo y deny.

Ese principal es también el **usuario del write** que ejecuta el job. Un handler
de `hooks.json` disparado por esa escritura corre con el usuario completo
(roles incluidos), no como anónimo, y la fila de `Audit Event` que deja la
escritura lleva el `job_id` además del actor y la app. Si el `created_by` del job
ya no existe (o nombra un `app:<name>` sin principal registrado), el job falla
con un error tipado antes de ejecutar el guest; no se degrada a invitado.

## Encolar desde la app

```rust
use ferris::framework::jobs;

jobs::enqueue(
    "notas.reindexar",
    r#"{"desde":"2026-11-01"}"#,
)
.await?;
```

`job-type` debe ser `<tu-app>.<job>` (o un nombre sin prefijo en una instalación
de una sola app). El payload es un JSON que la app interpreta. `enqueue-id`
devuelve el id de la cola y `status(id)` deja observarlo; un id de otra app es
`permission-denied`, uno inexistente es `not-found`.

## Programar con cron

```rust
let id = jobs::schedule(
    r#"{"cron":"0 3 * * *","job_name":"notas.reindexar","queue":"default",
        "payload":{"desde":"ayer"}}"#,
)
.await?;
```

Campos del payload:

| Campo | Obligatorio | Nota |
|---|---|---|
| `cron` | sí | cinco campos; vacío es un error de validación |
| `job_name` | no | por defecto `scheduled_job`; es el `job-type` que recibe el guest |
| `queue` | no | cola destino |
| `payload` | no | se conserva y se entrega al job |
| `priority` | no | se parsea si el scheduler la conoce |
| `tags` | no | se preservan; el host añade el tag de propiedad de la app |

El host etiqueta el schedule con la app que lo creó, así que `jobs::list` y
`jobs::cancel` solo ven los suyos. Cancelar un id de otra app es
`permission-denied`; cancelar uno ya inexistente es un éxito (idempotente).

```rust
for s in jobs::list().await? {
    println!("{} {} {} activo={}", s.id, s.job_name, s.cron, s.enabled);
}
jobs::cancel(&id).await?;
```

## Scheduler declarado en `hooks.json`

`hooks.json` puede declarar cron en la tabla `scheduler`; con la feature
`scheduler`, el host lo aplica al instalar la app, al migrar y al arrancar:

```json
{
  "scheduler": {
    "daily": ["mi-app.tareas.limpiar"],
    "0 3 * * *": ["mi-app.tareas.noche"]
  }
}
```

Cada entrada se registra como una fila de la tabla `schedules`:

- el id es **determinista** a partir de `(app, handler, cadencia)`, así que
  reinstalar, migrar o rearrancar hace upsert de la misma fila y conserva sus
  contadores, su estado y su `next_run`;
- la fila se guarda con la cola vacía; el proceso `scheduler` la sella con la
  cola por defecto del despliegue (`[jobs] default_queue`) al cargarla;
- lleva los tags `hooks.json` y `plugin:<app>`;
- el tick no ejecuta el método en línea: encola un job en la cola por defecto,
  que el worker resuelve como `app:<name>` y entrega al método publicado con el
  payload `{app, handler, cadence, job_id, attempt}`. Los reintentos y la
  dead-letter son los del sistema de jobs;
- quitar una entrada de `hooks.json` poda su fila en la siguiente pasada. Las
  filas creadas con `jobs::schedule` (id aleatorio, sin el tag de origen) no se
  tocan.

La cadencia es una de `hourly`, `daily`, `weekly`, `monthly` o `yearly`, o una
expresión cron de cinco o seis campos. `all` es el tick interno del scheduler y
se rechaza. El handler debe ser un método publicado por la app
(`app.modulo.funcion`); un `server_script:<name>` no puede correr desde un job y
también se rechaza. Una app que necesite un temporizador en runtime sigue usando
`jobs::schedule`; `hooks.json` es la vía declarativa que viaja con el paquete.

## Recibir el trabajo

```rust
async fn handle_job(job_type: String, payload: String) -> Result<String, Error> {
    if job_type == "notas.reindexar" {
        let args: serde_json::Value = serde_json::from_str(&payload)
            .map_err(|e| types::Error::ValidationFailed(e.to_string()))?;
        let n = reindexar(&args)
            .await
            .map_err(|e| types::Error::Internal(e.to_string()))?;
        // El string devuelto es el resultado del job.
        return Ok(format!("{n} notas"));
    }
    Err(types::Error::NotFound(format!("job desconocido: {job_type}")))
}
```

El worker del servidor instala un despachador con dos niveles:

1. handlers exactos (por ejemplo, los del runtime de integraciones, o los jobs
   nativos `report.prepare`, `data.export` y `data.import`);
2. **fallback** al `handle-job` de la app cargada.

Un job reclamado que ningún handler reconoce **falla ruidosamente**: reintenta y
acaba en dead-letter. No se descarta en silencio.

## Presupuesto por export

El runtime es **unbounded**: no hay deadline de epoch por llamada ni presupuestos
en `[wasm]`. Una app puede usar la CPU que necesite; el proceso es la unidad de
fallo y el supervisor externo (systemd/k8s/cgroup) pone el techo real. La única
clave de `[wasm]` es `backtraces` (diagnóstico): además de activar las trazas,
hace que `ferris dev`/`ferris build --profile dev` conserven el DWARF del
componente. Sin esa clave el build dev lo elimina. No hay perfil de
presupuestos configurable.

Un `handle-job` no se corta por un presupuesto del host; el `Job.timeout` sigue
siendo el plazo de la cola. El techo
del operador siempre manda. Un deadline agotado es el error tipado `timeout`
(HTTP 504), no un trap genérico, y la política de reintentos del job decide qué
pasa después. Cada valor tiene su `max_*`; pedir más que el techo falla el boot
nombrando ambos campos. `ferris doctor` valida la tabla.

## Jobs del framework

Tres trabajos del producto usan la misma cola y la misma identidad:

| Job | Qué hace | Identidad |
|---|---|---|
| `report.prepare` | ejecuta un informe preparado y guarda el resultado paginado | la cuenta que creó el preparado (`created_by`) |
| `data.export` | recorre la tabla filtrada con cursor y guarda el fichero por páginas | la cuenta que pidió la exportación |
| `data.import` | aplica las filas por página con checkpoint reanudable | la cuenta que pidió la importación |

Un informe preparado se pide con `POST /api/report/{name}/prepare`; el job
`report.prepare` no se reintenta (`max_retries = 0`) porque un informe cuya
definición o datos fallan no se arregla repitiendo la consulta. El resultado se
lee por páginas en `GET /api/report/prepared/{id}/rows`.

Las exportaciones e importaciones masivas se piden con `POST
/api/data/export/{doctype}` y `POST /api/data/import/{doctype}` con
`as_job: true`; el progreso y el checkpoint se consultan en
`GET /api/data/jobs/{job_id}`. El runner vuelve a comprobar `Export`/`Import` con
la identidad guardada: una cuenta que perdió el rol no sigue leyendo o
escribiendo la tabla. El detalle está en
[documentos](/apps/data/#exportación-e-importación-masivas).

## Concurrencia

La app puede servirse desde un pool de instancias
(`[wasm] instances_per_app`, `[wasm.app_instances]`,
`plugins.<app>.instances`). Dos jobs de la misma app pueden correr en instancias
distintas; el outbox garantiza exactly-once, no orden. Si un job necesita
exclusividad sobre un documento, usa el documento o un lock de negocio, no la
memoria del guest. Un stream queda fijado a su instancia.

## Reintentos y dead-letter

```text
intento 1 → falla → espera backoff → intento 2 → … → max_retries → dead_letter
```

- el número de reintentos es del **job** (`max_retries`), no de la cola;
- la espera es exponencial con base `retry_backoff_base_secs`;
- al agotarse, el job pasa a `status = dead_letter` y se mueve a
  `dead_letter_queue`, de modo que la cola de origen no queda con un backlog
  fantasma;
- un job dead-letter **nunca se reclama**.

## Buenos patrones

- **Idempotencia**: un reintento puede repetir el trabajo. Usa `upsert` o una
  clave natural en lugar de `create` ciego.
- **Payloads pequeños**: el payload viaja por Redis y se guarda; no metas un
  fichero, guarda la ruta en `/world` o el `name` de un documento.
- **Presupuesto de CPU**: cada llamada al guest tiene un deadline. Un trabajo
  largo debe partirse en varios jobs o usar el checkpoint nativo.
- **Errores tipados**: devuelve `validation-failed` para datos malos (no
  reintentable en la práctica) e `internal` para fallos transitorios.

## Límites conocidos

| Límite | Valor |
|---|---|
| instancias concurrentes por app | una por app (dos con `doc_events`/`patch`); no configurable |
| escritor SQLite | una conexión por proceso; API, worker y scheduler en el mismo `ferris serve` |
| cola | Redis con fallback a la base de datos |
| cron | expresión cron normalizada por el host |
| alcance de los schedules | por instalación, con tag de propiedad por app |
| plazo por llamada al guest | `min(Job.timeout, job_call_budget_ms)` |
| scheduler de `hooks.json` | filas de `schedules` con id determinista; se podan al quitar la entrada |

## Comprobarlo

```bash
ferris doctor                       # Redis, config, matriz de features, [wasm]
ferris info                         # ¿está `jobs`/`scheduler` compilado? ¿qué pool?
ferris app list                     # roles de servicio aprobados

curl -s -b cookies.txt localhost:8000/plugins/mi-app | jq '.config'
```

Si un `job_name` programado no ejecuta nada: comprueba que el rol `worker` está
en `[server] roles`, que Redis responde y que `handle-job` reconoce el
`job-type` exacto (es una comparación de cadenas, no un patrón). Si el job falla
con `permission-denied`, revisa los roles de servicio en `plugin.toml` y
`grants.toml`: el job corre como `app:<name>`, no como administrador.
