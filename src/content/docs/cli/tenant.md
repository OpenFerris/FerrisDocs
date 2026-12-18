---
title: ferris tenant
description: Creating, listing, inspecting, migrating, enabling and deleting tenants, where their configurations are stored, and how data, files and credentials are isolated.
---

`ferris tenant` administers tenants: each one is a configuration with its host,
its database, its files directory, its Redis and its apps, plus the initial
administrator credential.

```bash
ferris tenant <subcommand>
```

| Subcommand | Arguments | Effect |
|---|---|---|
| `create` | `<name> <host> --admin-email <EMAIL> [--db-name <DB>] [--admin-password <PW>]` | Creates and provisions a tenant. |
| `list` | — | Table of tenants, or a notice if there are none. |
| `info` | `<id>` | Full record of the tenant. |
| `delete` | `<id> [--force]` | Deletes **the configuration**; the data is kept. |
| `migrate` | `<id> [--target <VERSION>]` | Migrates that tenant's database. |
| `enable` / `disable` | `<id>` | Enables or disables its resolution by host. |

`<id>` also accepts the tenant's **name**: the lookup tries the identifier
first and then the name.

## Where the registry lives

Each tenant is a JSON file `<root>/<id>.json`, with a UUID v7 `id`. The root
directory is:

1. `FERRIS_TENANTS_DIR`, if it is set and non-empty;
2. `<project>/tenants`, where `<project>` is the one `--dir` resolves to.

That way two projects do not share a registry. A file that cannot be read or
parsed does not disappear silently: `list` emits a warning for each one.

## `create`

```bash
ferris tenant create billing billing.example.com \
  --admin-email admin@example.com \
  --db-name billing_prod
```

What it does:

- `--db-name` is optional; by default the sanitised tenant name is used
  (lowercase, non-alphanumeric characters to `_`).
- Provisions the files directory at `<files.local_path>/<sanitised-tenant>`.
- Opens a pool against the tenant's database. On SQLite that creates the file
  and the migration ledger table; on PostgreSQL or MySQL **the database must
  already exist**.
- Stores the administrator password as an **Argon2 hash**, never in clear.
- Requires that the `host` is not already assigned to another tenant.
- Prints `id`, `host`, database, admin email and files path.

### The admin password

It is resolved in this order:

1. `--admin-password <PW>`;
2. `FERRIS_ADMIN_PASSWORD`;
3. interactive prompt with masked input.

An empty value is treated as absent, so `--admin-password ""` does not create a
tenant with an empty password: it prompts instead.

:::danger `--admin-password` is visible in `ps`
The password becomes part of the process's `argv` and stays in the shell history.
For scripts and CI, use the environment variable:

```bash
FERRIS_ADMIN_PASSWORD="$(openssl rand -base64 24)" \
  ferris tenant create billing billing.example.com \
  --admin-email admin@example.com
```

The command warns about this cost when the flag is used.
:::

## Isolation

Each tenant carries its own database configuration (same engine, different
database name), its `redis_url`, its `files_path`, its list of apps and its
host:

- **Data**: separate databases. There is no per-tenant column filter that can
  be forgotten in a query.
- **Files**: one directory per tenant under `files.local_path`.
- **Resolution by host**: the host identifies the tenant; a duplicate host is an
  error at creation time. A `disabled` tenant is skipped in that resolution
  without deleting its configuration or its data.
- **Credential**: only the Argon2 hash of the initial administrator is stored.

:::caution `tenant info` does not redact
The record prints `redis_url` exactly as stored. If that URL carries a password
(`redis://:secret@host:6379`), redact the output before sharing it. Unlike
`ferris config show`, this command does not mask secrets.
:::

## `migrate`

`ferris tenant migrate <id>` opens **the tenant's** database and applies the same
runner as `ferris migrate`, with the optional `--target`. A failed migration
makes the command exit with an error; it does not stop at a warning with code 0.

```bash
ferris tenant migrate billing
ferris tenant migrate billing --target 1000005
```

It does not apply the customizations of plugin worlds: that belongs to the
project's `ferris migrate`.

## `delete`, `enable` and `disable`

- `delete` asks for confirmation (`Delete tenant '<id>'? This removes its
  configuration (data is kept).`) and, with `--force`, does not ask. It deletes
  the registry JSON; the database and the files are still there so you can
  archive or delete them yourself.
- `disable` keeps everything and stops serving the tenant by host; `enable`
  brings it back into service.

```bash
ferris tenant list
ferris tenant info billing
ferris tenant disable billing
ferris tenant enable billing
ferris tenant delete billing --force
```

:::caution `tenant` starts nothing
These subcommands read and write the registry and, in `create`/`migrate`, touch
the database. They do not spin up a server per tenant or change the running
process: resolution by host happens in the server serving the installation.
:::
