---
title: Jobs and scheduler
description: Redis queue, cron, handle-job, an app's service identity, per-export budgets and the report and bulk-data jobs.
---

Ferris separates two things that are often confused:

- **scheduler**: decides *when* something is queued (cron expressions);
- **jobs**: the queue that runs the work, with retries and dead-letter.

Both need the corresponding role and Redis.

## Roles and configuration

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

| Role | What it starts |
|---|---|
| `worker` | consumes the queue and dispatches each job |
| `scheduler` | loads the persisted schedules and queues according to cron |

An `api` process without `worker` accepts `jobs.enqueue` and **runs nothing**. That
is a valid configuration: the queue is shared, another process can consume it.

:::caution[SQLite: a single process]
With SQLite, API, worker and scheduler must live in the **same** `ferris serve`:
they share a pool capped at one connection and their writes are queued on the same
session. Do not start a separate worker or scheduler against the same file; the
30 s `busy_timeout` does not turn two processes into a single writer. To split
roles, use PostgreSQL or MySQL. `ferris doctor` warns if it sees the
worker+scheduler pair with a `max_connections` that the runtime ignores.
:::

:::caution[Redis is optional, the queue is not]
The queue uses Redis for distribution and state in SQL. If Redis is not configured
or does not respond, the server **falls back to a database-backed queue** and logs
it with a `warn`: work keeps running, slower. What never happens is running the
job inline inside the request.
:::

## Job identity

A job is not a person, and neither can it choose who it is. The row stores
`created_by`:

| Origin | `created_by` | Identity inside the job |
|---|---|---|
| Authenticated request (`jobs.enqueue`/`enqueue-id`) | ambient `user.id` | that user |
| Anonymous or userless request | `app:<name>` | service principal |
| App cron (`jobs.schedule` or `hooks.json`, tag `plugin:<app>`) | `app:<name>` | service principal |
| Framework or integration cron | empty | anonymous (default-deny) |

`ferris-server` resolves that id in the worker: a real user is read from `User`;
`app:<name>` uses the registered principal; an unknown id becomes a synthetic
`User` with the same id and **empty roles**, and the engine decides. The guest
**has no parameter** to choose the principal; it cannot act as an arbitrary user.

The service principal requests roles in the app world and the operator approves
them:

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

`grants.toml` is the only source of truth at runtime. A requested and unapproved
role **aborts boot and installation** naming the app and the role; it is not
silently downgraded:

```bash
ferris app install apps/mi-app --grant-role "Sales User"
ferris app install apps/mi-app --yes          # approves everything requested
```

An `app:<name>` without approved roles is a `SystemUser` with an empty list: the
engine denies it by default, exactly like any principal without `DocPerm`. There is
no implicit `System Manager`. `platform::current-user`, `data.*` and
`platform::can` see the **same** identity; a `None` is anonymous and deny.

That principal is also the **write user** the job runs as. A `hooks.json` handler
triggered by that write runs with the full user (roles included), not as anonymous,
and the `Audit Event` row the write leaves carries the `job_id` in addition to the
actor and the app. If the job's `created_by` no longer exists (or names an
`app:<name>` with no registered principal), the job fails with a typed error before
running the guest; it is not downgraded to guest.

## Enqueuing from the app

```rust
use ferris::framework::jobs;

jobs::enqueue(
    "notas.reindexar",
    r#"{"desde":"2026-11-01"}"#,
)
.await?;
```

`job-type` must be `<your-app>.<job>` (or an unprefixed name in a single-app
installation). The payload is JSON the app interprets. `enqueue-id` returns the
queue id and `status(id)` lets you observe it; an id from another app is
`permission-denied`, a nonexistent one is `not-found`.

## Scheduling with cron

```rust
let id = jobs::schedule(
    r#"{"cron":"0 3 * * *","job_name":"notas.reindexar","queue":"default",
        "payload":{"desde":"ayer"}}"#,
)
.await?;
```

Payload fields:

| Field | Mandatory | Note |
|---|---|---|
| `cron` | yes | five fields; empty is a validation error |
| `job_name` | no | defaults to `scheduled_job`; it is the `job-type` the guest receives |
| `queue` | no | destination queue |
| `payload` | no | kept and delivered to the job |
| `priority` | no | parsed if the scheduler knows it |
| `tags` | no | preserved; the host adds the app's ownership tag |

The host tags the schedule with the app that created it, so `jobs::list` and
`jobs::cancel` only see its own. Cancelling an id from another app is
`permission-denied`; cancelling one that no longer exists is a success
(idempotent).

```rust
for s in jobs::list().await? {
    println!("{} {} {} activo={}", s.id, s.job_name, s.cron, s.enabled);
}
jobs::cancel(&id).await?;
```

## Scheduler declared in `hooks.json` {#scheduler-declarado-en-hooksjson}

`hooks.json` can declare cron in the `scheduler` table; with the `scheduler`
feature, the host applies it when installing the app, when migrating and at boot:

```json
{
  "scheduler": {
    "daily": ["mi-app.tareas.limpiar"],
    "0 3 * * *": ["mi-app.tareas.noche"]
  }
}
```

Each entry is registered as a row of the `schedules` table:

- the id is **deterministic** from `(app, handler, cadence)`, so reinstalling,
  migrating or restarting upserts the same row and keeps its counters, its state
  and its `next_run`;
- the row is stored with an empty queue; the `scheduler` process stamps it with
  the deployment's default queue (`[jobs] default_queue`) when loading it;
- it carries the `hooks.json` and `plugin:<app>` tags;
- the tick does not run the method inline: it enqueues a job in the default queue,
  which the worker resolves as `app:<name>` and delivers to the published method
  with the payload `{app, handler, cadence, job_id, attempt}`. Retries and
  dead-letter are the job system's;
- removing an entry from `hooks.json` prunes its row on the next pass. Rows created
  with `jobs::schedule` (random id, without the origin tag) are not touched.

The cadence is one of `hourly`, `daily`, `weekly`, `monthly` or `yearly`, or a cron
expression of five or six fields. `all` is the scheduler's internal tick and is
rejected. The handler must be a method published by the app
(`app.module.function`); a `server_script:<name>` cannot run from a job and is also
rejected. An app that needs a runtime timer still uses `jobs::schedule`;
`hooks.json` is the declarative path that travels with the package.

## Receiving the work

```rust
async fn handle_job(job_type: String, payload: String) -> Result<String, Error> {
    if job_type == "notas.reindexar" {
        let args: serde_json::Value = serde_json::from_str(&payload)
            .map_err(|e| types::Error::ValidationFailed(e.to_string()))?;
        let n = reindexar(&args)
            .await
            .map_err(|e| types::Error::Internal(e.to_string()))?;
        // The returned string is the job's result.
        return Ok(format!("{n} notas"));
    }
    Err(types::Error::NotFound(format!("job desconocido: {job_type}")))
}
```

The server worker installs a dispatcher with two levels:

1. exact handlers (for example, the integrations runtime's, or the native jobs
   `report.prepare`, `data.export` and `data.import`);
2. **fallback** to the loaded app's `handle-job`.

A claimed job that no handler recognizes **fails loudly**: it retries and ends up
in dead-letter. It is not silently discarded.

## Budget per export

The runtime is **unbounded**: there is no per-call epoch deadline or budgets in
`[wasm]`. An app can use as much CPU as it needs; the process is the unit of
failure and the external supervisor (systemd/k8s/cgroup) sets the real ceiling.
The only `[wasm]` key is `backtraces` (diagnostics): besides enabling traces, it
makes `ferris dev`/`ferris build --profile dev` keep the component's DWARF.
Without that key the dev build strips it. There is no configurable budget profile.

A `handle-job` is not cut off by a host budget; `Job.timeout` is still the queue
deadline. The operator's ceiling always wins. An exhausted deadline is the typed
error `timeout` (HTTP 504), not a generic trap, and the job's retry policy decides
what happens next. Each value has its `max_*`; asking for more than the ceiling
fails boot naming both fields. `ferris doctor` validates the table.

## Framework jobs

Three product jobs use the same queue and the same identity:

| Job | What it does | Identity |
|---|---|---|
| `report.prepare` | runs a prepared report and stores the paginated result | the account that created the preparation (`created_by`) |
| `data.export` | walks the filtered table with a cursor and stores the file page by page | the account that requested the export |
| `data.import` | applies the rows page by page with a resumable checkpoint | the account that requested the import |

A prepared report is requested with `POST /api/report/{name}/prepare`; the
`report.prepare` job is not retried (`max_retries = 0`) because a report whose
definition or data fails is not fixed by repeating the query. The result is read
page by page at `GET /api/report/prepared/{id}/rows`.

Bulk exports and imports are requested with `POST /api/data/export/{doctype}`
and `POST /api/data/import/{doctype}` with `as_job: true`; progress and the
checkpoint are queried at `GET /api/data/jobs/{job_id}`. The runner re-checks
`Export`/`Import` with the stored identity: an account that lost the role does not
keep reading or writing the table. The detail is in
[documents](/apps/data/#exportación-e-importación-masivas).

## Concurrency

The app can be served from a pool of instances (`[wasm] instances_per_app`,
`[wasm.app_instances]`, `plugins.<app>.instances`). Two jobs of the same app can
run on different instances; the outbox guarantees exactly-once, not order. If a
job needs exclusivity over a document, use the document or a business lock, not
the guest's memory. A stream is pinned to its instance.

## Retries and dead-letter

```text
attempt 1 → fails → wait backoff → attempt 2 → … → max_retries → dead_letter
```

- the number of retries belongs to the **job** (`max_retries`), not to the queue;
- the wait is exponential with base `retry_backoff_base_secs`;
- when exhausted, the job goes to `status = dead_letter` and moves to
  `dead_letter_queue`, so the origin queue is not left with a ghost backlog;
- a dead-letter job is **never claimed**.

## Good patterns

- **Idempotency**: a retry can repeat the work. Use `upsert` or a natural key
  instead of a blind `create`.
- **Small payloads**: the payload travels through Redis and is stored; do not put
  a file in it, store the path in `/world` or a document's `name`.
- **CPU budget**: each guest call has a deadline. A long task must be split into
  several jobs or use the native checkpoint.
- **Typed errors**: return `validation-failed` for bad data (not retriable in
  practice) and `internal` for transient failures.

## Known limits

| Limit | Value |
|---|---|
| concurrent instances per app | one per app (two with `doc_events`/`patch`); not configurable |
| SQLite writer | one connection per process; API, worker and scheduler in the same `ferris serve` |
| queue | Redis with fallback to the database |
| cron | cron expression normalized by the host |
| scope of the schedules | per installation, with an ownership tag per app |
| deadline per guest call | `min(Job.timeout, job_call_budget_ms)` |
| `hooks.json` scheduler | `schedules` rows with a deterministic id; pruned when the entry is removed |

## Checking it

```bash
ferris doctor                       # Redis, config, feature matrix, [wasm]
ferris info                         # is `jobs`/`scheduler` compiled? which pool?
ferris app list                     # approved service roles

curl -s -b cookies.txt localhost:8000/plugins/mi-app | jq '.config'
```

If a scheduled `job_name` runs nothing: check that the `worker` role is in
`[server] roles`, that Redis responds and that `handle-job` recognizes the exact
`job-type` (it is a string comparison, not a pattern). If the job fails with
`permission-denied`, review the service roles in `plugin.toml` and `grants.toml`:
the job runs as `app:<name>`, not as administrator.
