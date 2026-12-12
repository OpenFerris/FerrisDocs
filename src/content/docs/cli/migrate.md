---
title: ferris migrate
description: What ferris migrate applies, how DocType migrations are generated and registered, idempotency, the checksum guard and plugin-world customizations.
---

`ferris migrate` runs migrations **in process** against the database configured
in `config/ferris.toml`. It does not invoke external binaries or start the
server.

```bash
ferris migrate [-t VERSION] [--dry-run] [--force]
```

| Flag | Effect |
|---|---|
| `-t`, `--target <VERSION>` | Stops at the last migration with version ≤ `VERSION`. |
| `--dry-run` | Lists the pending migrations and exits without applying anything. |
| `--force` | Turns a checksum mismatch into a warning instead of an error. |

## What it does, in order

1. Checks that there is a project (`Cargo.toml`) and opens the pool. `create_pool`
   creates the `_ferris_migrations` ledger table if it is missing
   (`version`, `name`, `checksum`, `applied_at`, `execution_time_ms`).
2. Builds the runner with the **pool's** dialect: PostgreSQL, MySQL or SQLite
   depending on the connection, so that the DDL and the database cannot
   disagree.
3. Registers one migration per DocType the process registry knows about. The
   version is derived from the DocType name alone (FNV-1a above `1_000_000`, a
   space reserved for hand-written migrations), so adding or removing other
   DocTypes does not renumber the existing ones. Two colliding names are an
   explicit error, not a table silently lost.
4. With `--dry-run`, it prints `version  name` for each pending one and exits. It
   applies **neither** migrations **nor** customizations.
5. Applies the pending ones in ascending version order and records the version
   and checksum of each. A failure is counted and the command exits with an
   error.
6. Materialises the native schema of each `DocType`: system columns, one column
   per declared field and a real table per `Table` field (`ensure_table`,
   idempotent). There is no blob to fill in.
7. Applies the plugin-world customizations (see below).

## What each migration contains

Each DocType generates `create_table_<doctype>` with:

- `CREATE TABLE tab<DocType>` with the system columns `name`
  (`VARCHAR(255)`, primary key), `owner`, `docstatus` (`SMALLINT`, default 0),
  `creation` and `modified` (`BIGINT`), `modified_by`, `amended_from` and
  `workflow_state` (`VARCHAR(255)`), plus one column per declared field and one
  child table per `Table` field. The columns and child tables are the only source
  of truth: the document is reconstructed from them, there is no JSON `data`
  column.
- The three standard indexes: `idx_owner`, `idx_modified` and `idx_docstatus`.
- The indexes declared in `meta.indexes`. If all their fields are real columns,
  a normal index is created; an index that depends on a field with no column is
  skipped, because it has no portable form.
- `DROP TABLE IF EXISTS tab<DocType>` as `down_sql`.

The table name is formed by removing spaces and allowing only ASCII
alphanumeric characters or `_`; `To Do` and `ToDo` both give `tabToDo`.

:::note Tables are also created lazily
`migrate` does not start the server or load plugins: its registry only contains
the DocTypes the CLI process has registered. In practice, the framework's tables
appear when the server first serves that DocType, because the engine runs
`CREATE TABLE IF NOT EXISTS` before reading or writing. The same holds for the
auxiliary tables `tab_series` (naming counters), `tab_version` (history),
`tab_share` (shares) and `tab_assignment` (assignments): they are materialised on
first use.
:::

## Idempotency

- Re-running `ferris migrate` repeats nothing: every applied version is in
  `_ferris_migrations`.
- If the SQL of an already applied migration changes, the recorded checksum stops
  matching and the command **fails** with the list of affected versions. It is the
  signal that the database and the code disagree. `--force` downgrades it to a
  warning; it does not rewrite the row or the schema.
- The world customizations are *upserts*: applying the same file twice leaves a
  single row. Deleting a field from the world does **not** delete the row from the
  database; that is an explicit action in the Desk.
- On PostgreSQL and MySQL the batch is applied under a database lock
  (`pg_advisory_lock` and `GET_LOCK`), so two migrating processes do not apply the
  same version twice. SQLite does not take that lock.

## Plugin-world customizations

After the migrations, `migrate` walks the worlds of `<apps.wasm_dir>` (in a
bench, `apps/`; in a `--standalone`, `plugins/`) and, for each enabled app, reads
`customizations/*.json` in file-name order and applies it to `tab_custom_field`
and `tab_property_setter`. The file stores the DocType inside the JSON
(`doctype`, `fields`, `properties`), because the file name is sanitised and
cannot be reversed.

This is Frappe's *fixtures* model: the app owns the payload and the database is a
projection. It is applied in **migrate**, not on every boot, so that a
customization made in the Desk and not yet exported is not reverted on restart.
A malformed file fails the migration naming the file; it is not skipped
silently. If the directory does not exist, it is not an error: a
framework-only deployment migrates the same way.

## Examples

```bash
# see what is missing, without touching the database
ferris migrate --dry-run

# apply everything
ferris migrate

# apply up to a specific version
ferris migrate --target 1000005

# accept checksum drift (with a warning)
ferris migrate --force

# the project in another directory
ferris --dir /srv/billing migrate
```

Typical output of an applied migration:

```text
  ✓ 1000007 (create_table_invoice) in 12ms
```

:::danger Do not edit an already applied migration
Changing the SQL of a recorded version invalidates the checksum and blocks the
next `migrate` until you use `--force`. Add a new migration instead of rewriting
history.
:::
