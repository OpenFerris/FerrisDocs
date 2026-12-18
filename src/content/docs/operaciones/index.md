---
title: Operations
description: Ferris deployment map and the minimum checklist before putting an installation into production.
---

This section covers the life cycle of an installation: how it is deployed, what
has to be hardened before opening it, how it is observed, how it is protected and
how it is restored. It does not describe local development; for that there are
[Installation](/getting-started/instalacion/) and [ferris dev](/cli/dev/).

## The map

```text
                 ┌──────────────────────────────┐
  browser   ───► │ reverse proxy (TLS, HTTP/2)   │
                 └──────────────┬───────────────┘
                                │  /  /api  /socket.io  /events
                 ┌──────────────▼───────────────┐
                 │ process `ferris serve`        │
                 │  api + web + realtime         │
                 └───┬───────────┬───────────┬──┘
                     │           │           │
              ┌──────▼───┐ ┌─────▼────┐ ┌────▼─────┐
              │PostgreSQL│ │  Redis   │ │  files   │
              │/MySQL/   │ │(optional)│ │  local   │
              │SQLite    │ └──────────┘ │  or S3   │
              └──────────┘              └──────────┘
```

Ferris is a single process that can serve API, Desk, realtime, queues and scheduler
at the same time. It can also be split by roles: an `api,web` process and another
`worker,scheduler` against the same database.

| Piece | Mandatory? | Notes |
|---|---|---|
| Database | Yes | SQLite, PostgreSQL or MySQL. |
| Redis | No | If missing, the queue falls back to the database. |
| Files | Yes, for attachments | Local or object store. |
| Reverse proxy | Recommended | TLS, compression, limits and edge logs. |

## Before deploying

1. **Pin the version.** Ferris `0.5.0` is pre-1.0: until `1.0.0` a minor release
   can change the API or the WIT contract. Pin a tag or a commit; the policy is in
   [Versioning](/referencia/versionado/).
2. **Choose the features.** `--features full` for everything, or a minimal build
   with a coherent `[features]`. A configuration that asks for something not
   compiled does not boot.
3. **Decide the engine.** SQLite for a small installation and a single process;
   PostgreSQL or MySQL for concurrency, hot backups and several instances.
4. **Decide the session store.** `tab_session_store` lives in the same database;
   for several replicas, share the database and not an in-memory store.
5. **Configure TLS.** In the process (`[server.tls]`) or in the proxy, with the
   correct `external_url`.
6. **Migrate before serving.** `ferris migrate` is a deployment step, not something
   boot does for you.
7. **Check.** `ferris doctor` and `GET /health` before opening traffic.

## Production checklist

- [ ] `[secrets] key` (or `FERRIS_SECRET_KEY`) configured and backed up separately.
- [ ] `[database] ssl_mode = "verify-full"` if the database is not on the same host.
- [ ] `[server] external_url` with the real public origin.
- [ ] TLS in the process or terminated at the proxy, and decided where.
- [ ] `enable_cors = false` unless another origin needs it; then, an explicit list
      without `*`.
- [ ] `body_limit_mb` and `request_timeout_secs` tuned to the real load.
- [ ] Roles split if the scheduler or the workers compete with the API.
- [ ] `ferris migrate` run and verified with `--dry-run`.
- [ ] Backup of database, files and `<wasm_dir>/<app>/` tested.
- [ ] `[secrets]` key stored outside the database backup.
- [ ] `ferris doctor` with no critical checks in red.
- [ ] `/health` monitored and logs collected.
- [ ] Pool connection limits below the engine's maximum.

```bash
ferris migrate --dry-run   # review what is pending
ferris migrate             # apply tables and plugin worlds
ferris doctor              # critical checks before opening traffic
```

## What Ferris does not bring

So you do not go looking for what does not exist:

- **No Prometheus metrics** and no `/metrics` endpoint.
- **No separate readiness probe**; `/health` only says that the process responds.
- **No global rate limiting**; only per-user login throttling.
- **No automatic backup** or scheduled retention.
- **No migration rollback** from the CLI.
- **No multi-tenant orchestration by host** in the server; the tenant manager and
  `ferris tenant` exist, but one process serves one database.

## Next step

- [Deployment](/operaciones/despliegue/): targets, Docker, Kubernetes and proxy.
- [Production](/operaciones/produccion/): build, limits and upgrading.
- [Security](/operaciones/seguridad/): sessions, CSP, sandbox and mTLS.
- [Observability](/operaciones/observabilidad/): logs and diagnostics.
- [Backup and migrations](/operaciones/backup-y-migraciones/): restoration and the
  correct order.
