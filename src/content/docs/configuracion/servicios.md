---
title: Services
description: "Files, email, search, realtime, jobs and scheduler: what each section does, its defaults and its relation to the features."
---

Vertical subsystems are configured in their own sections and switched on in two
layers: the Cargo feature decides whether the code exists and `[features]` whether
the process starts it.

## Files — `[files]`

```toml
[files]
backend = "local"
local_path = "./files"
max_file_size_mb = 50
allowed_extensions = []
image_optimization = true
image_quality = 85
```

| Key | Default | Notes |
|---|---|---|
| `backend` | `"local"` | `local`, `s3`, `azure`, `gcs` or `memory`. |
| `local_path` | `"./files"` | Root of the local backend. |
| `max_file_size_mb` | `50` | Limit per file. |
| `allowed_extensions` | `[]` | Empty means "no allowlist". |
| `image_optimization` | `true` | Image optimisation on upload. |
| `image_quality` | `85` | Resulting quality. |
| `cdn_url` | undefined | Public prefix for serving attachments. |

Remote backends: `s3` uses `bucket`, `region`, `endpoint`, `access_key_id`,
`secret_access_key` and `force_path_style`; `azure` uses `account`, `container`
and `access_key`; `gcs` uses `bucket` and `credentials_path`. All are optional and
are only read if `backend` selects them.

The `files` feature compiles the store, `/api/files` and the signed downloads
`/files/{*path}`. `[features] files = false` leaves the file API unmounted.

:::caution
The server mounts `FileStore::open_shared()`, which takes the root from
`FERRIS_FILES_DIR` (or the temporary directory) and uses the store's default
values: today `[files] backend`, `local_path`, limits and image quality are not
projected onto it. Set `FERRIS_FILES_DIR` if you need a specific path.
:::

## Email — `[email]`

```toml
[email]
default_account = "soporte"
queue_concurrency = 10
retry_attempts = 3
retry_delay_secs = 60

[[email.accounts]]
name = "soporte"
email = "soporte@example.com"
smtp_host = "smtp.example.com"
smtp_port = 587
smtp_username = "soporte"
smtp_password = "..."
smtp_tls = false
smtp_starttls = true
# Inbound: with `imap_host` the IMAP poller of this account starts.
imap_host = "imap.example.com"
imap_port = 993
imap_username = "soporte"
imap_password = "..."
imap_tls = true
imap_starttls = false
```

| Key | Default | Notes |
|---|---|---|
| `default_account` | `"default"` | Accepted; the hub uses the **first** account in the array. |
| `accounts` | `[]` | With no accounts, queued sends fail with a clear warning. |
| `queue_concurrency` | `10` | Workers of the email worker. |
| `retry_delay_secs` | `60` | Backoff base. |
| `imap_host` | — | Activates the account's IMAP poller; absent or empty disables it. |
| `imap_port` | `993`/`143` | 993 with `imap_tls`, 143 with `imap_starttls`. |
| `imap_username` | `email` | Mailbox user; if missing the address is used. |
| `imap_password` | — | Mailbox credential. |
| `imap_tls` / `imap_starttls` | `false`/`false` | Mutually exclusive; with neither the account is rejected (it does not authenticate in clear). |

`smtp_tls` is implicit TLS (usually port 465); `smtp_starttls` is the upgrade over
a submission port (587). They are mutually exclusive in practice. The same goes
for `imap_tls` and `imap_starttls` (993 versus 143).

The `email` feature compiles the hub and its worker, and depends on `jobs`. The
email queue is drained with the same infrastructure as normal jobs. Each account's
**IMAP poller** starts in the process that has the `worker` or `scheduler` role,
and shuts down with `shutdown`; it polls every 60 s (it does not use IDLE), stores
each message as `Inbound Email` and marks it `\Seen` only after storing it. The
[Email](/guias/email/) guide describes the flow and the limits.

:::danger
`smtp_password` and `imap_password` are plain strings in `config/ferris.toml`;
they are not encrypted with `[secrets]`. Use file permissions or a secret manager
that generates the file at boot. The transport uses `rustls` (`ring`), never
`native-tls`, and never logs the password.
:::

## Search — `[search]`

```toml
[search]
enabled = true
host = "http://localhost:7700"
api_key = "..."
index_prefix = "ferris"
batch_size = 1000
```

The fields exist for an installation with an external search service. Today
`/api/search` does **not** consume `host` or `api_key`: it is a scoped Desk search
over the database, which walks the DocTypes with `in_global_search` and limits
results and the number of DocTypes. There is no external index or synchronisation.
`[features] search = false` unmounts the route and responds `404`. The Cargo
feature does not exist: the code lives in `ferris-api`.

## Realtime — `[realtime]`

```toml
[realtime]
enabled = true
ping_interval_secs = 25
ping_timeout_secs = 60
```

Socket.IO is served on the **same listener** as the API, under `/socket.io`; it
does not open a second port in `ferris serve`. `ping_interval_secs` and
`ping_timeout_secs` feed the socketioxide engine. `host`, `port`, `workers`,
`max_connections_per_worker` and `redis_channel` are part of the core model, but
the unified server does not use them to bind or to size the process. There is no
bus between replicas either: an event only reaches the clients connected to the
same process.

The `realtime` feature compiles the engine and its layer; `[features] realtime =
false` removes the role and the route.

## Jobs — `[jobs]`

```toml
[jobs]
default_queue = "default"
worker_concurrency = 10
poll_interval_ms = 1000
default_timeout_secs = 300
max_retries = 3
retry_backoff_base_secs = 60
dead_letter_queue = "dead_letter"
```

| Key | Effect |
|---|---|
| `default_queue` | Queue consumed by the app worker and the scheduler. |
| `worker_concurrency` | Concurrent tasks per worker; forced to ≥ 1. |
| `poll_interval_ms` | Queue polling cadence. |
| `default_timeout_secs` | Model value; each job carries its own timeout. |
| `max_retries` | Model value; each job carries its own maximum. |
| `retry_backoff_base_secs` | Base of the exponential backoff. |
| `dead_letter_queue` | Queue for jobs that could not be delivered. |

The queue uses Redis if `[redis] url` responds; if not, it falls back to a
database-backed queue, and the switch is written to the log.

`queues` describes additional queues for your own consumers; the server worker
consumes `default_queue`. The `jobs` feature compiles the queue and the `worker`
role; `[features] jobs = false` removes them.

## Scheduler — `[scheduler]`

```toml
[scheduler]
enabled = true
timezone = "Europe/Madrid"
tick_interval_secs = 60
max_concurrent_jobs = 100
history_retention_days = 30
```

The scheduler runs cron and enqueues the jobs in `default_queue`. It needs the
`scheduler` feature (which depends on `jobs`) and is started with
`ferris serve --scheduler`. Besides the configuration flag, the role checks
`System Settings.enable_scheduler`: an operator can stop the cron from the Desk
without relaunching the process with another set of roles.

## Redis — `[redis]`

```toml
[redis]
url = "redis://localhost:6379"
max_connections = 20
```

Redis is optional: the queue uses it when available. Without it, jobs keep working
against the database and realtime keeps its state in process.
`REDIS_URL=redis://:key@redis.internal:6379` replaces the URL; the password is
redacted in `ferris config show` and in the type's `Debug` impls.

## Dependency summary

| Service | Cargo feature | `[features]` flag | Needs |
|---|---|---|---|
| Files | `files` | `files` | Local or object store. |
| Email | `email` | `email` | `jobs`; SMTP accounts. |
| Search | — | `search` | Nothing external. |
| Realtime | `realtime` | `realtime` | Nothing; uses the main listener. |
| Jobs | `jobs` | `jobs` | Database; Redis optional. |
| Scheduler | `scheduler` | `scheduler` | `jobs`; `System Settings`. |
