---
title: Backup and migrations
description: Per-engine copies, files, plugin worlds, restoration order and what cannot be undone with ferris migrate.
---

A Ferris backup is **four** things: the database, the files, the app worlds and the
key for the `Secret` fields. Restoring only the first loses attachments,
customizations or credentials.

## What to copy

| Piece | Where it lives | How it is copied |
|---|---|---|
| Database | PostgreSQL, MySQL or SQLite | Logical dump or volume snapshot. |
| Files | `FERRIS_FILES_DIR` or the object store | Prefix/volume copy or bucket versioning. |
| App worlds | `<wasm_dir>/<app>/` (`apps/<app>/` in a bench, `sites/<site>/plugins/<app>/` in a site) | Copy of the whole directory. |
| Secrets key | `[secrets] key` / `FERRIS_SECRET_KEY` | Secrets manager, **outside** the database backup. |
| Configuration | `config/ferris.toml` | With the deployment, without credentials if versioned. |

:::danger
Without the `[secrets]` key, the `Secret` fields are undecryptable. Do not store it
in the same backup as the database: a leak becomes a full decryption.
:::

## Backup per engine

### PostgreSQL

```bash
# Custom format: compressed and restorable with pg_restore
pg_dump --format=custom --no-owner --no-acl \
  --file=/backup/erp-$(date +%F).dump \
  "postgres://ferris@db.internal:5432/erp"

# Restore into an empty database
createdb -h db.internal -U ferris erp_restore
pg_restore --no-owner --no-acl --dbname=erp_restore \
  /backup/erp-2026-11-20.dump
```

A `pg_dump` is consistent by itself and does not block normal writes. For large
databases, combine it with WAL retention if you need point-in-time recovery.

### MySQL / MariaDB

```bash
mysqldump --single-transaction --routines --triggers --events \
  -h db.internal -u ferris -p erp > /backup/erp-$(date +%F).sql

mysql -h db.internal -u ferris -p erp_restore < /backup/erp-2026-11-20.sql
```

`--single-transaction` gives a consistent snapshot in InnoDB without locking the
table.

### SQLite

```bash
# Consistent copy with the database open
sqlite3 /srv/ferris/mi-app.db ".backup '/backup/mi-app-$(date +%F).db'"

# Alternative: write a new, compact file
sqlite3 /srv/ferris/mi-app.db "VACUUM INTO '/backup/mi-app-$(date +%F).db'"
```

Copying the `.db` with `cp` while the process is writing can produce an
inconsistent file. Use `.backup`, `VACUUM INTO` or stop the process.

### Built-in backup (SQLite only)

`ferris backup` takes a consistent snapshot with `VACUUM INTO`, copies the files
and the config, and writes checksums into `manifest.json`:

```bash
ferris backup                    # backups/<YYYYMMDDTHHMMSSZ>/
ferris backup --out /srv/backups
ferris backup --verify /srv/backups/20260101T000000Z
ferris restore --from /srv/backups/20260101T000000Z --yes
```

The directory is the same one the server publishes at
`GET /backups/<backup>/<artifact>`. Only `manifest.json` and `database.sqlite` are
downloadable, only for `System Manager`/`Administrator`, and the route does not
accept `..`, names outside the date pattern or arbitrary files. The server reads
`FERRIS_BACKUPS_DIR` (`./backups` by default, relative to the project directory);
it does not create or modify backups.

There is no need to expose `backups/` through the proxy: the server route already
applies authorization and `Cache-Control: private, no-store`. `config/ferris.toml`
stays out of the allow-list because it may contain credentials.

## Files and objects

With a local store:

```bash
FERRIS_FILES_DIR=/srv/ferris/files
tar -C "$(dirname "$FERRIS_FILES_DIR")" \
  -czf /backup/files-$(date +%F).tar.gz "$(basename "$FERRIS_FILES_DIR")"
```

If the deploy uses `FileStore::open_shared()`, the effective root is
`FERRIS_FILES_DIR` or the system temporary directory. Confirm which one it is
before calling the backup good: a store in `/tmp` does not survive a restart.

With S3, Azure or GCS, enable versioning and replication on the bucket: a logical
backup of the database does not include the objects.

## Plugin worlds

```bash
tar -czf /backup/plugins-$(date +%F).tar.gz plugins/
```

Each world contains `customizations/` (exported metadata that `ferris migrate`
applies), `data/`, `files/` and `secrets/`. Before a migration, export the
customizations that only exist in the Desk:

```bash
curl -X POST http://localhost:8000/api/customization/Invoice/export \
  -H 'Content-Type: application/json' \
  -b cookies.txt \
  -d '{"app": "facturacion"}'
```

Without that export, a customization made in the Desk and not saved to the world is
not in the `plugins/` backup and will not be recreated on a new database.

## Restoration order

1. **Infrastructure**: empty database, Redis (optional), file volume and `plugins/`
   directory.
2. **Database**: restore the dump into the destination database.
3. **Files**: extract the store at the path `FERRIS_FILES_DIR` says.
4. **Worlds**: extract `plugins/` into the project.
5. **Secrets key**: install `[secrets] key` and, if needed, `previous_keys`, before
   booting.
6. **Configuration**: place `config/ferris.toml` with the correct environment.
7. **Migrations**: `ferris migrate --dry-run` and then `ferris migrate`.
8. **Verification**: `ferris doctor`, `/health`, open a document with an attachment
   and a `Secret` field.

Step 7 is the one that applies `<wasm_dir>/<app>/customizations/*.json` onto the
restored database. On a new database, it is what returns the Custom Fields and
Property Setters to the state the app declares. In a deployment with sites, use
`ferris site migrate --site <site>` for each one.

```bash
ferris migrate --dry-run
ferris migrate
ferris doctor
```

## Migrations

```bash
ferris migrate --dry-run     # only lists
ferris migrate               # applies
ferris migrate --target 42   # stops at a version
ferris migrate --force       # different checksum -> warning, not error
```

The runner records each applied version and its checksum. A different checksum
means an already applied migration changed: by default it is an error, because
applying it again is not the same as having applied it well. `--force` downgrades
it to a warning and should be a conscious decision.

Each registered DocType generates a `create_table_<doctype>` migration with a
version derived from its name. Two DocTypes that collide on version stop the
migration instead of losing a table.

### Rollback

**There is no automatic rollback.** The generated migrations carry `down_sql`
(`DROP TABLE IF EXISTS ...`), but `ferris migrate` does not run it and there is no
`ferris migrate --down`.

To revert: restore the previous backup, write a new migration that undoes the
change or manually remove what was added, always with a copy at hand.

:::caution
A lower `--target` does not undo migrations: it only prevents applying the ones
above it. The database does not go back to a previous schema just because you ask.
:::

## What cannot be undone

- **Deleting a DocType, a table or a `Custom Field`/`Property Setter` row**: there
  is no DDL history, and `ferris migrate` only reapplies what the world says. A
  `Secret` deleted without the key cannot be recovered either.
- **Messages discarded from the DLQ** without consuming it first.
- **Logs and `Path Log`/`Error Log` rows** purged: they are not an immutable record.
- **Rotating a secrets key** without keeping the previous one while rows remain:
  those rows become `UnknownKeyId`.

## Testing the restoration

A backup is not tested until it is restored. Do it on a different database and
directory:

```bash
createdb -h db.internal -U ferris erp_drill
pg_restore --no-owner --no-acl --dbname=erp_drill /backup/erp-2026-11-20.dump

export FERRIS_SECRET_KEY=...       # the real one, or the Secret fields cannot be read
ferris --config /srv/drill/config/ferris.toml migrate --dry-run
ferris --config /srv/drill/config/ferris.toml doctor
```

Check three specific things: a document with an attachment downloads, a `Secret`
field is revealed with the correct key and an exported customization is still
applied.

## Retention

There is no automatic retention. Define a policy for the database dumps, the file
store and bucket versioning, the app worlds (`apps/<app>/` in a bench,
`sites/<site>/plugins/<app>/` in a site) before each deployment, the previous
secrets keys (until every row is rewritten) and `Path Log`/`Error Log`, which grow
without limit.
