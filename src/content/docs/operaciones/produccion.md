---
title: Production
description: Build, database, Redis, sessions, TLS, CORS, workers, migrations and upgrading of a Ferris installation.
---

This page is the list of decisions that separate a development installation from
one that serves real traffic. There is no magic "production" mode: Ferris applies
what `ferris.toml` says and fails when the configuration cannot be met.

## Build

```bash
# Everything
cargo build -p ferris-cli --release --features full

# Coherent minimum: API + Desk
cargo build -p ferris-cli --release --no-default-features --features api,web
```

A minimal build forces you to turn off in `[features]` everything that was not
compiled: `realtime`, `jobs`, `scheduler`, `email`, `files`, `print`, `report`,
`search` and `webhooks` to `false`. The binary does not guess: if you ask for
`print = true` without the feature, `serve` does not boot.

Do not compile `full` "just in case": each vertical adds dependencies, build time
and attack surface. Choose the ones you use and turn off the rest in both layers.

## Database

- **PostgreSQL or MySQL** for several replicas, hot backups and real concurrency;
  **SQLite** for a single instance, on a persistent volume.
- SQLite is a **single-writer** engine: the pool is capped at one connection and
  the process's API, worker and scheduler share that session. Keep them in the same
  `ferris serve` and do not point a second process at the same file; to split
  roles use PostgreSQL or MySQL.
- `ssl_mode = "verify-full"` if the database crosses a network, and
  `max_connections` below the engine's limit, adding up replicas and workers.

```toml
[database]
type = "postgres"
host = "db.internal"
port = 5432
name = "erp"
user = "ferris"
password = "..."
max_connections = 30
ssl_mode = "verify-full"
```

The pool is created once per process. A separate `worker` and `api` each open their
own: count both.

## Redis

Redis is optional. If it is there, the queue uses it; if not, it falls back to the
database with a warning in the log. For production with several workers, Redis
keeps them all from competing for the same rows.

```toml
[redis]
url = "redis://:clave@redis.internal:6379"
max_connections = 20
```

The embedded password is redacted in reports, but it is still in the file: inject
it through `REDIS_URL` if the file is versioned.

## Sessions and secrets

```bash
export FERRIS_SECRET_KEY="$(openssl rand -hex 32)"
```

- There is no JWT signing secret. The session is a `ferris_session` cookie (or
  `__Host-ferris_session` with TLS or an HTTPS `external_url`) backed by
  `tab_session_store`; `serve`, `run` and `dev` boot without any authentication
  variable.
- Without `[secrets] key`, the process boots but writing or revealing a `Secret`
  field fails; if the catalogue declares one, boot warns.

The `[secrets]` key is independent of any session credential: rotating it does not
close sessions, and closing sessions does not leave the stored secrets unreadable.

## TLS

Two valid options, never both half-done:

### TLS in the process

```toml
[server]
external_url = "https://erp.example.com"

[server.tls]
cert_path = "/etc/ferris/tls/fullchain.pem"
key_path = "/etc/ferris/tls/privkey.pem"
min_version = "1.3"
```

Advantage: the session cookies are marked `Secure` and the process knows the
scheme. Cost: the certificate and its rotation are the process's responsibility.

### TLS at the proxy

The process speaks plain HTTP on the internal network; `external_url` is still
mandatory for OAuth and for any absolute URL.

:::danger
With TLS terminated at the proxy, `[server.tls]` does not exist and the cookies are
**not** marked `Secure`. If that is not acceptable, terminate TLS at Ferris or add
the marker at the proxy with an explicit rule.
:::

## CORS

Leave it off if the Desk and the API are served from the same origin, which is the
normal case.

```toml
[server]
enable_cors = true
cors_origins = ["https://app.example.com"]
```

There is no wildcard. A `"*"` is rejected with a warning and the list stays inert.
The layer allows credentials, so a wildcard origin would be a hole, not a
convenience.

## Limits

```toml
[server]
request_timeout_secs = 30
body_limit_mb = 25
```

- `request_timeout_secs` covers the whole request; on expiry it responds `504`.
- `body_limit_mb` is applied in the router. Align it with the proxy.

A low timeout cuts legitimate reports; a high one keeps the workers busy with slow
clients.

## Worker stack {#stack-de-los-workers}

Each thread of the process's runtime gets a sizeable stack. The default is
**16 MiB**, the size at which a `data.apply` write and its post-commit hooks do not
overflow tokio's 2 MiB stack:

```toml
[runtime]
worker_stack_mb = 16
```

`FERRIS_WORKER_STACK_MB` overrides the value from the file. Below 2 MiB the value
is rejected and the runtime is not built; below 16 MiB it is accepted but
`ferris doctor`/`ferris info` flag it. `RUST_MIN_STACK` is no longer the way: the
explicit `thread_stack_size` replaces it. Raising it is safe; lowering it does not
fix an overflow.

## Process memory

The CLI limits the **glibc arenas** to two (`mallopt(M_ARENA_MAX, 2)`) on the first
line of `main`, before creating the runtime. Without that limit, a server with 12+
tokio threads and transient JSON/`Value` buffers lets glibc create up to
`8 × cores` 64 MiB arenas; freed memory stays in them, and a `ferris dev` in debug
with one app reached ~1 GiB while the guest used 3.3 MiB. With the limit, the same
process stays at ~50 MiB. An explicit `MALLOC_ARENA_MAX` still wins if the operator
wants more allocation parallelism.

Guest memory is independent and **has no framework ceiling**: the runtime does not
install `StoreLimits`, so an app can grow as far as the machine goes. The process is
the unit of failure: if the guest exhausts RAM, the cgroup/systemd kills and
restarts the whole server. In debug, compiling or reloading a large wasm component
can spike Cranelift; wasmtime's compilation cache avoids repeating it on the next
boot.

## Workers and scheduler

An `--all` process serves everything, including cron. With several replicas that
runs the scheduler several times. Split roles:

```bash
# Edge replicas
ferris serve --api --web --realtime

# A single background replica
ferris serve --worker --scheduler
```

The scheduler also respects `System Settings.enable_scheduler`: if it is `0`, the
role starts but does not run cron and says so in the log.

## Migrations

```bash
ferris migrate --dry-run
ferris migrate
```

In a pipeline, the migration job runs against production and only if it finishes
well are the replicas started or updated; if it fails, do not serve the new
version. There is no automatic rollback: an applied migration is reverted by
restoring a copy or writing another migration; the generated `down_sql` is not run
from the CLI. Before migrating, make and test a backup
(see [Backup and migrations](/operaciones/backup-y-migraciones/)).

## Upgrading without downtime

Ferris does not coordinate versions between replicas. What you can do:
backwards-compatible migrations (add first, remove later), migrate before shifting
traffic, deploy in waves checking `/health` and the logs, and keep a single
scheduler during the transition. What you cannot do is boot two versions with
incompatible schemas and expect the migration to reconcile them.

## Expected boot errors

| Message | Cause | Solution |
|---|---|---|
| `the configuration asks for subsystems this binary was not compiled with` | Feature matrix | Rebuild or turn the flag off. |
| `every requested role was disabled...` | `[features]` emptied the roles | Enable a role or rebuild. |
| `tls.require_client_cert is set but tls.client_ca_path is missing` | Incomplete mTLS | Add the CA or drop the requirement. |
| `invalid secret-field key material` | Malformed AEAD key | 32 bytes in hex or base64. |
| `failed to bind host:port` | Port in use or invalid host | Change `port`/`host`. |

## After booting

Run `ferris doctor` and `curl -s https://erp.example.com/health`, and review the
first minute of logs: active roles, disabled features, CORS warnings, secrets key
and file store. Almost every problem of a new installation shows up there before
it shows up in a request.
