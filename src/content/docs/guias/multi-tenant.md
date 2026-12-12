---
title: Multi-tenant
description: The tenant registry, how each one is provisioned, what it really isolates and how to migrate it.
---

A **tenant** is an installation with its own database, its own file directory, its
own Redis and its own admin. `ferris tenant` administers the registry; it does not
turn one process into a multi-tenant virtual server.

:::caution[What 0.4.5 does and does not do]
`ferris tenant` creates and maintains each tenant's **configuration** and
provisions its database and its directory. The server boots with **one**
configuration (`[database]`, `[files]`), so serving several tenants means running
one instance per tenant (with its own `ferris.toml`) behind a proxy that routes by
`Host`. The registry exposes `resolve_host`, but the HTTP server in this version
does not consult it per request.
:::

## The registry

Each tenant is a file, `<root>/<id>.json`:

```text
tenants/
  0199c3f2-…json
  0199c401-…json
```

`<root>` is `tenants/` inside the project (`--dir`); `FERRIS_TENANTS_DIR`
overrides it. The registry is a file and not a control table so as not to need a
database that stores the configuration of the databases, which would be a second
boot problem.

```json
{
  "id": "0199c3f2-7a4e-7c31-9d0e-2b1f6a8c5e10",
  "name": "acme",
  "host": "acme.example.com",
  "database": { "type": "postgres", "name": "acme", "host": "db", "port": 5432 },
  "redis_url": "redis://redis:6379",
  "files_path": "files/acme",
  "admin_email": "admin@acme.example.com",
  "admin_password_hash": "$argon2id$…",
  "enabled": true,
  "enabled_apps": ["acme-app"],
  "wasm_apps": [],
  "created_at": "2026-11-20T09:00:00Z",
  "updated_at": "2026-11-20T09:00:00Z"
}
```

| Field | Isolates |
|---|---|
| `database` | rows, migrations and schema |
| `files_path` | attachments and blobs |
| `redis_url` | queues, schedules and pubsub |
| `enabled_apps` | which apps that installation publishes |
| `host` | resolution key |

## Creating

```bash
ferris tenant create acme \
  --host acme.example.com \
  --admin-email admin@acme.example.com
```

Without `--admin-password`, the password is read from `FERRIS_ADMIN_PASSWORD` or
prompted for in the terminal with masked input. `--admin-password` exists and
works, but it is visible in `ps` and in the shell history.

`create` does three things, in this order:

1. derives the database name (`--db-name` or a slug of the name);
2. creates the file directory and opens a pool for the database;
3. writes the tenant file with the password hash.

In SQLite the file is created; in Postgres/MySQL **the database must exist**: the
pool fails if it does not.

## Listing, inspecting, enabling

```bash
ferris tenant list
ferris tenant info 0199c3f2-7a4e-7c31-9d0e-2b1f6a8c5e10
ferris tenant disable 0199c3f2-…
ferris tenant enable  0199c3f2-…
```

`list` loads the whole registry and **reports** the files that do not parse instead
of making them disappear: a corrupt tenant is an incident, not a gap.

`disable` deletes nothing: it stops resolving by host and keeps configuration and
data. It is the way to park a site.

## Migrating

```bash
ferris tenant migrate 0199c3f2-…
ferris tenant migrate 0199c3f2-… --target 12
```

It opens the tenant's pool and runs **its** migrations with the same runner as
`ferris migrate`. If any fails, the command exits with a non-zero code: a broken
schema cannot look like a successful deployment.

In SQLite each tenant is a file, so migrating one does not touch the others. In
Postgres/MySQL isolation is per database, not per shared schema.

:::note[Tenants do not inherit DocTypes from each other]
Each database starts empty and receives the framework migrations plus the DocTypes
of the apps it publishes. A `ferris tenant migrate` on a new database creates the
schema; it does not copy data from another tenant.
:::

## Deleting

```bash
ferris tenant delete 0199c3f2-…
ferris tenant delete 0199c3f2-… --force
```

It deletes the **configuration**, not the data. The confirmation message says so.
An accidental deletion of configuration can be rebuilt; one of a database cannot.

## Real isolation

| Resource | Isolated | How |
|---|---|---|
| data | yes | its own database |
| files | yes | its own `files_path` |
| queues/schedules | yes | its own `redis_url` (or queue prefix) |
| apps | yes | `enabled_apps` |
| app secrets | yes | `plugins/<app>/` world per installation |
| sessions | yes | `tab_session_store` in the installation's own database |
| code | no | the same binary for all |

Two tenants on the **same** Redis share a keyspace: use different Redis databases
(`redis://host/1`, `/2`, …) or separate instances, or one tenant will be able to
see another's keys.

## Good practices

- One database per tenant. The session lives in its `tab_session_store`; sharing a
  database would let a cookie from one site be valid on another.
- One file directory per tenant, never a shared one with prefixes: a path
  validation bug becomes a leak between customers.
- Migrate **before** booting the new instance; boot does not migrate.
- Version each tenant's `ferris.toml` next to its `[apps]`, not the
  `tenants/*.json` registry (it contains hashes and local paths).
- If you really need to delete a tenant, delete database and files with your own
  tools and verify the backup first.

## Checklist

- [ ] `--host` is the real name the traffic arrives on (and the proxy preserves
      it).
- [ ] The database exists before `create` (Postgres/MySQL).
- [ ] `files_path` is writable by the process user.
- [ ] The tenant has its own database and its own Redis space.
- [ ] `ferris tenant migrate` exits with code 0.
- [ ] `enabled_apps` names apps that exist in that instance's `wasm_dir`.
