---
title: Observability
description: Tracing logs, request records in system DocTypes, the client error endpoint and diagnostics with doctor and info.
---

Ferris observes a process from four places: the `tracing` logs, the rows the server
writes to system DocTypes, the endpoint that collects browser errors and the CLI's
diagnostic commands. There is no separate metrics system.

## Tracing logs

The CLI installs a `tracing_subscriber` subscriber with this filter:

```text
ferris=<level>,warn
```

- Without `--verbose`, `ferris=info` and the rest at `warn`.
- With `--verbose`, `ferris=debug`.
- The output goes to **stdout**, with `tracing_subscriber`'s default text format.

```bash
ferris serve            # info
ferris --verbose serve  # debug
```

:::note
The filter is fixed: `RUST_LOG` is not read when the CLI boots. Neither are
`[logging] level/format/output` or `[telemetry]`: the core model declares them, but
`ferris serve` builds that block with the default values. To change the level, use
`--verbose`; to collect, redirect stdout.
:::

In a container or under systemd, stdout is the right destination: the supervisor
already rotates and ships. A `[logging] file` would have no effect today.

## Request records

A layer outside the authentication middleware turns each finished request into
system rows. It runs after the response, so it sees the final status, including
`404`, `504` and timeouts.

| DocType | When it is written |
|---|---|
| `Path Log` | Every recordable request: method, path, status, duration, user and IP. |
| `API Request Log` | `/api/*` requests originating outside the Desk. |
| `Error Log` | `5xx` responses. |
| `View Log` | Opening a document. |

The writes are *fire-and-forget*: a logging failure is noted at `debug` and
discarded. A log must never bring down the request it describes.

`Audit Event` is different: it records **document writes** (actor, app, DocType,
document, action and correlation), it is written by a global host hook even for
`silent` writes, and it is append-only. Its guarantee and its fields are in
[security](/operaciones/seguridad/#auditoría-de-escrituras).

The IP is taken from the TCP connection (`ConnectInfo`). Today
`[server] trusted_proxies` **is not wired** in the CLI (it passes an empty list), so
`X-Forwarded-For` and `X-Real-IP` are ignored: behind a proxy, the recorded IP is
the proxy's. It is informational data, never authorization data.

To turn off the HTTP records:

```bash
FERRIS_HTTP_LOG=0 ferris serve
```

Plugin assets (`/plugins/<app>/asset/…`) and open SSE streams are excluded so as not
to fill the table with noise.

## Periodic snapshots

Every 300 seconds, a producer walks the stores and writes the Desk read model:

- `Version`, once;
- `RQ Job` / `RQ Worker` if the `jobs` feature is compiled;
- `Scheduled Job Type` / `Scheduled Job Log` if `scheduler`.

The stores remain the source of truth; the system tables are the projection painted
in the Desk. A mirror that fails is logged with `warn` and the next tick retries it.

Health and disk usage are not persisted: they are computed when requested
(`GET /api/system/health`, `GET /api/system/storage`), and prepared reports are
listed from their real store (`GET /api/report/prepared`).

## Client errors

The Desk has no console the operator can read. `POST /api/log/client` turns a
browser error into a server log line.

```bash
curl -X POST http://localhost:8000/api/log/client \
  -H 'Content-Type: application/json' \
  -H "X-CSRF-Token: $CSRF" \
  -b cookies.txt \
  -d '{
    "level": "error",
    "message": "No se pudo guardar Invoice INV-0001",
    "context": "status=500 request_id=abc"
  }'
```

| Limit | Value |
|---|---|
| Accepted level | `warn` or `error`; anything else is a validation error. |
| Message | 2 KiB, a single line, truncated with a marker. |
| Context | 4 KiB, a single line. |
| Authentication | Mandatory; an anonymous caller is rejected before reading the body. |
| Effect on the database | None. It is a log sink, not a durable record. |
| Response | Does not echo the received text. |

The line is emitted with `target: "ferris_client"`, so a `target=ferris_client`
filter isolates exactly these reports from the rest of the log.

## Diagnostics with the CLI

### `ferris doctor`

It runs a battery of checks and fails if any **critical** one is red:

```bash
ferris doctor
```

| Check | What it looks at |
|---|---|
| `Rust toolchain` | `rustc` available and version. |
| `Cargo` | `cargo` available. |
| `Cargo.toml` | Project manifest. |
| `Project structure` | `src/`, `config/`, manifest. |
| `Config files` | `config/ferris.toml` parseable. |
| `Logs directory` | The bench's `logs/`, if a supervisor redirects there. |
| `WIT version` | The local copy matches the host version. |
| `App catalogues` | `locales/*.toml` of each app in the catalogue. |
| `Feature matrix` | What is configured against what is compiled (critical). |
| `WASM resources` | Guest resource policy: unbounded and backtraces. |
| `Runtime worker stack` | `[runtime] worker_stack_mb` valid and, if under 16 MiB, with a warning. |
| `SQLite single writer` | Warning if worker+scheduler share SQLite with more connections than the driver applies; shows the server minimum clipped to the cap. |
| `Database configuration` | Type, SSL and connectivity. |
| `Redis` | Only if `[realtime] enabled`; the queue falls back to the database. |
| `Secret fields` | AEAD key and rows encrypted with a previous key. |
| `Migrations` | State of the migrations. |
| `WASM target` | `wasm32-wasip3` installed (or `wasm32-wasip2` in a legacy installation). |

### `ferris info`

```bash
ferris info
```

It prints the version, the compiled and configured feature set with its
discrepancies, the worker stack (`[runtime]`), the budgets and pool of `[wasm]`,
toolchain, project data and dependencies. It is the answer to "why does `serve`
refuse to boot?" without launching it again.

### `ferris config show`

```bash
ferris config show | jq .server
```

Effective JSON on stdout, with secrets redacted. The compiled set is printed on
**stderr**, so the pipe stays valid JSON.

## Queue and retention

The request logger does not write on the request path: it queues the record in a
bounded queue (4096), and a worker writes batches of up to 64 every 50 ms. If the
queue fills up, the record is discarded and counted; the request never waits for
the database.

A daily task deletes `Path Log` and `API Request Log` older than
`FERRIS_LOG_RETENTION_DAYS` (30 by default; `0` disables it). `Error Log` is not
pruned: it is the operator's evidence.

## Health

```bash
curl -s http://localhost:8000/health
# {"status":"ok"}
```

It is a liveness probe: it responds if the process is alive. It does not query the
database, Redis or the queue. For real readiness, combine `/health` with an
authenticated API call or with `ferris doctor` in the pipeline.

## What is not there

- **No Prometheus metrics**: there is no `/metrics` or exporter.
- **No OTLP traces**: `[telemetry]` is declared in the core model, but the server
  does not wire it.
- **No file logging with rotation**: stdout and the environment's collector.
- **No alerts or automatic retention**: Ferris writes logs and rows; alerting,
  rotation and purging belong to the system that consumes them.

## What to really monitor

1. **`/health`** for liveness and restarts.
2. **`5xx` rate** in the logs or in `Error Log`.
3. **Latency** in `Path Log`/`data.duration_ms`, per route.
4. **Growth of `Path Log`**, of the queue (`RQ Job`, DLQ) and of the disk.
5. **Scheduler**: last run in `Scheduled Job Log`.

```sql
-- Example on PostgreSQL: slowest routes of the last hour.
-- Each document field is a real column (there is no JSON `data` blob).
SELECT path AS ruta,
       avg(duration_ms) AS media,
       max(duration_ms) AS peor
FROM "tabPathLog"
WHERE creation > extract(epoch FROM now()) - 3600
GROUP BY 1
ORDER BY peor DESC
LIMIT 20;
```

The physical table names are `tab` + the DocType without spaces: `Path Log` →
`"tabPathLog"`. The engine quotes the identifier, so in PostgreSQL you need the
quotes because of the capital letter; adjust it to your dialect. `creation` is a
Unix-seconds integer; the document fields, on the other hand, are columns with their
fieldtype's native type.
