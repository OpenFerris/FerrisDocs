---
title: Database
description: SQLite, PostgreSQL and MySQL engines, connection string, pool, SSL and migrations in Ferris.
---

Ferris talks to SQLite, PostgreSQL and MySQL through a single entry point,
`ferris_db::create_pool`. That function applies the SSL mode, creates the SQLite
file if it is missing and installs the migration ledger table; no other path in
the framework opens a pool on its own.

:::note[Current state, not the vision]
**One pool per backend, no `sqlx::Any`**: `Db` holds a `DbPool` (`SqlitePool`,
`PgPool` or `MySqlPool`), rows and transactions are concrete and the public API
does not change. **PostgreSQL** and **MySQL/MariaDB** have a live test in CI
(`ferris-db/tests/{postgres,mysql}_live.rs`), in addition to the typed test with
columns and child tables (`ferris-document/tests/typed_live.rs`).

**Columns and child tables**: the declared fields of a `DocType` have a real
column and child tables (`Table`) are real tables; they are the **only** source of
truth and the document is reconstructed from them (system columns, declared
columns and child rows). There is no JSON blob per document. The only JSON that is
stored is data in itself: fields declared `JSON` and the historical snapshots of
`tab_version` and of the deletion tombstones (`Deleted Document`). The types are
native: `Date` is `DATE` (`TEXT` in SQLite), `Datetime` is `TIMESTAMP`/`DATETIME`
(`TEXT` in SQLite), `Currency`/`Percent` are `NUMERIC(21,9)`/`DECIMAL(21,9)`
(`NUMERIC` in SQLite), `Check` is `BOOLEAN` and `Float` is
`DOUBLE PRECISION`/`DOUBLE`/`REAL`. The list pushes filters and ordering down to
the columns; only what is not a column stays in Rust.
:::

## Performance

- **SQLite**: WAL, `synchronous=NORMAL`, `busy_timeout=30s`, `wal_autocheckpoint`
  every 1000 pages, a 4 MiB cache per connection and `mmap_size=0` (reads go
  through the system page cache, without mapping a large DB inside the process's
  RSS). The pool is limited to **one connection**: SQLite serialises writers and a
  second connection only causes `database is locked` waits. The limit applies even
  if `max_connections` says otherwise (`effective_max_connections`); a file, not
  `:memory:`, uses WAL.
- **PostgreSQL/MySQL**: pool with the `[database]` timings, per-connection prepared
  statements and native types (no conversion to text).
- **DDL**: the list of ensured tables is shared by `Db` identity, not by
  `DocumentEngine`. Creating an engine per request (the logger does) no longer
  repeats `CREATE TABLE`/`CREATE INDEX`.
- **Queries**: the list pushes filters and ordering down to native columns;
  declare `search_index` or `meta.indexes` for the fields you filter on.
- **Search**: full-text index per engine (`FTS5`, `GIN`/`tsvector`, `FULLTEXT`),
  created lazily and maintained on every write. The search is by **tokens/phrases**,
  not substring; if the index is not available, the list falls back to the previous
  scan. The `Password` and `Secret` columns are not indexed: a hash or a ciphertext
  is not document text.
- **Writes**: the document's columns and its child tables go in the same
  transaction; the audit version is the expected second row, not an N+1.
- **Logs**: bounded queue of 4096, batches of 64/50 ms outside the request path and
  daily retention of `Path Log`/`API Request Log` (`FERRIS_LOG_RETENTION_DAYS`).

## Fields

| Key | Type | Default | Notes |
|---|---|---|---|
| `type` | string | `"postgres"` | `postgres`, `postgresql`, `pg`, `mysql`, `mariadb`, `sqlite`, `sqlite3`. |
| `host` | string | `"localhost"` | Ignored by SQLite. |
| `port` | u16 | `5432` | Ignored by SQLite. |
| `name` | string | `"ferris_dev"` | Database; in SQLite, file path or `:memory:`. |
| `user` | string | `"ferris"` | Engine user. |
| `password` | string | `"ferris"` | Password; redacted in logs and in `config show`. |
| `max_connections` | u32 | `20` | Pool ceiling. Must be greater than 0. |
| `ssl_mode` | string | `"prefer"` | `disable`, `allow`, `prefer`, `require`, `verify-ca`, `verify-full`. |

The type is compared without separators and case-insensitively: `verify_full`,
`verify-full` and `verifyfull` are the same mode. An unknown type or `ssl_mode`
is an **error**, not a silent fallback to PostgreSQL or `prefer`.

:::caution
A misspelt `type` is an **error**, not a silent fallback to PostgreSQL:
`type = "postgress"` stops the command with the list of accepted values.
Connecting to the wrong engine is worse than not booting.
:::

## Connection strings

Ferris builds the URL from the fields, with user, password and name
**percent-encoded** so that an `@`, `:` or `/` in the credential does not break the
URL or inject parameters.

| Engine | Form |
|---|---|
| PostgreSQL | `postgres://user:pass@host:port/db?sslmode=<mode>` |
| MySQL | `mysql://user:pass@host:port/db?ssl-mode=<MODE>` |
| SQLite (file) | `sqlite://<name>?mode=rwc` |
| SQLite (memory) | `sqlite::memory:` |

`DATABASE_URL` is accepted as a shortcut, but only for PostgreSQL: it is parsed
into the structured fields and the original value stays in `custom.database_url`.
A `sqlite://` or `mysql://` in that variable is not applied; a warning is logged.

```bash
DATABASE_URL='postgres://ferris:secret@db.internal:5432/erp?sslmode=require' \
  ferris migrate
```

## Local SQLite

SQLite is the path without external services and the one `ferris new` generates.

```toml
[database]
type = "sqlite"
name = "mi-app.db"
host = ""
port = 0
user = ""
password = ""
max_connections = 1
ssl_mode = "disable"
```

- A relative `name` is resolved against the project directory, because the CLI
  `cd`s to `--dir` before running the command.
- `name = ":memory:"` or empty uses `sqlite::memory:`. An in-memory pool must stay
  on **one** connection: a second one would see another, empty database.
- `mode=rwc` creates the file if it does not exist.
- `ssl_mode` has no effect; it is accepted so that the same configuration schema
  works on all three engines.
- `max_connections = 1` is the honest value: the driver caps it at one on SQLite.
  The `site_config.json` that `ferris site new` generates already writes it that
  way.

### One writer, one process {#un-solo-escritor-un-solo-proceso}

The API, the worker and the scheduler of the same process share the pool, so their
writes are **queued** in the same session instead of competing for the file lock.
What SQLite does not support is a second `ferris` process writing the same file:
the 30 s `busy_timeout` absorbs a normal batch, but two independent processes will
still take turns and can exhaust the wait.

- Keep `worker` and `scheduler` in the same `ferris serve` as the API.
- Do not start two processes against the same SQLite file.
- `ferris doctor` warns (without being critical) if worker and scheduler share
  SQLite with a `max_connections` greater than the cap; the value is ignored at
  runtime.
- To separate worker and scheduler into different processes, use PostgreSQL or
  MySQL.

## PostgreSQL

```toml
[database]
type = "postgres"
host = "db.internal"
port = 5432
name = "erp"
user = "ferris"
password = "a-long-key"
max_connections = 40
ssl_mode = "verify-full"
```

In production, `verify-full` is the only variant that verifies both certificate
and host name. `require` encrypts but does not authenticate the server.

```bash
psql "postgres://ferris@db.internal:5432/erp" -c 'select 1'
```

## MySQL / MariaDB

```toml
[database]
type = "mysql"
host = "db.internal"
port = 3306
name = "erp"
user = "ferris"
password = "a-long-key"
max_connections = 40
ssl_mode = "verify-full"
```

MySQL uses the `ssl-mode` key and its own mode names; Ferris translates them in
the dialect so as not to send `sslmode`, which MySQL ignores.

## Pool

`create_pool` validates before opening a socket:

- `create_pool` rejects `max_connections = 0`; the CLI raises it to 1 before
  building the configuration;
- a `min_connections` greater than the maximum is also an error (sqlx would
  silently clamp it).

The CLI sets `min_connections = 5` in the server (`SERVER_MIN_CONNECTIONS`) and
leaves the pool timings at the core's values: `connect_timeout_secs = 10`,
`idle_timeout_secs = 600`, `max_lifetime_secs = 1800`. Those three fields are
**not** exposed in `config/ferris.toml`; the connection maximum is.

On SQLite, `min_connections` is clamped to the effective maximum (1), just like the
maximum: the configured value cannot open a second connection.

:::tip
A high `max_connections` speeds nothing up if the server has fewer CPUs or the
engine's connection plan is small. Size the pool to the database's limit, not to
the number of concurrent requests you would like to serve.
:::

## Migrations

```bash
ferris migrate --dry-run    # list the pending ones without applying
ferris migrate              # apply up to the last one
ferris migrate --target 12  # stop at one version
ferris migrate --force      # a different checksum becomes a warning
```

`ferris migrate` builds the runner from the pool it is going to migrate, so that
dialect and migrations cannot disagree. For each registered DocType it generates a
`create_table_<doctype>` migration; two DocTypes with the same derived version are
an explicit error, not a lost table.

After the tables, the command applies the customizations of each plugin world
(`plugins/<app>/customizations/*.json`). It is Frappe's fixtures model and runs in
**migrate**, not at boot: an edit made in the Desk after the last export is not
reverted by restarting.

There is no rollback command. The generated migrations carry `down_sql`, but the
CLI does not run it; to go back, restore a copy or write a new migration.

## Error classification

Driver errors are translated once, in `ferris-db/src/error.rs`:

| Driver error | Variant |
|---|---|
| `PoolTimedOut`, `PoolClosed` | `DatabaseError::PoolExhausted` |
| `Io`, `Tls` | `DatabaseError::Connection` |
| `RowNotFound` | `DatabaseError::NotFound` |
| unique, FK or check violation | `DatabaseError::Constraint` |
| anything else | `DatabaseError::Query` |

That way the document engine distinguishes a duplicate (`AlreadyExists`) from an
absent row or a broken query without parsing the message text. Retryable
transaction conflicts (deadlock, serialization failure, SQLite busy) are also
recognised in a single place.

## Diagnosis

```bash
ferris doctor
ferris info
```

`doctor` validates the database configuration and, where applicable, tries to
connect. A credential or network failure shows up as a critical check, not as a
half-finished boot.
