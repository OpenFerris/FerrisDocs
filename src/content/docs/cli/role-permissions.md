---
title: ferris role-permissions
description: Reads and writes the DocPerm rows in the configured database, with their rights, permlevel and scope, and why a CLI change is not applied until a restart.
---

`ferris role-permissions` manages the per-role, per-DocType permission rows that
the authorization engine merges on every boot. It is the CLI equivalent of the
Desk's *Role Permissions Builder*.

```bash
ferris role-permissions <list|set|delete>
```

It requires a project (`Cargo.toml`) and a reachable database: it opens the pool
with the project configuration, just like `migrate`.

## `list [doctype]`

With no arguments it lists all rows; with a DocType, only its own. The output is
a JSON array with the full row (all rights, `permlevel`, `if_owner` and
`apply_to_all_doctypes`).

```bash
ferris role-permissions list
ferris role-permissions list Invoice
```

## `set <doctype> <role>`

Creates or replaces **the whole row** for the natural key
`(doctype, role, permlevel)`.

```bash
ferris role-permissions set <doctype> <role> [flags]
```

| Flag | Effect |
|---|---|
| `--permlevel <N>` | Permission level; `0` by default. |
| `--read` | Read. |
| `--write` | Write. |
| `--create` | Create. |
| `--delete` | Delete. |
| `--submit` | Submit (submittable documents). |
| `--cancel` | Cancel. |
| `--amend` | Amend. |
| `--print` | Print. |
| `--email` | Email. |
| `--share` | Share. |
| `--report` | Reports. |
| `--import` | Import. |
| `--export` | Export. |
| `--if-owner` | The right only reaches documents whose `owner` is the user. |
| `--all-doctypes` | Applies the rule to all DocTypes, not only the given one. |

The flags are **the complete state** of the row, not increments: a `set` without
`--read` writes `read = false`. To add a right, repeat the ones you want to keep.

```bash
# a read and write role, without delete
ferris role-permissions set Invoice "Billing User" --read --write --create

# only over its own documents
ferris role-permissions set Invoice "Billing User" --read --if-owner

# a role that applies to any DocType
ferris role-permissions set Invoice "Auditor" --read --report --all-doctypes
```

`--permlevel 0` takes part in the document authorization statements. A
`--permlevel` greater than 0 is a **field** rule: the engine merges it into
`effective_meta` and restricts read/write of the fields declared at that level.
The `--set-user-permissions` flag delegates management of `User Permission`
without granting the role matrix.

## `delete <doctype> <role>`

Deletes **all** rows for that pair, at every permission level:

```bash
ferris role-permissions delete Invoice "Billing User"
```

There is no `--force` or confirmation: the command deletes and exits.

## Where it is stored and when it is applied

The rows are `DocPerm` documents written by the document engine, so a row created
by CLI and one created by REST are the same row and go through the same
validation and the same hooks. The natural key `(doctype, role, permlevel)` makes
a repeated `set` overwrite instead of duplicate.

The important difference is **when it takes effect**:

| Path | Effect |
|---|---|
| `ferris role-permissions set` / `delete` | Writes to the database. A running server reads it on its **next restart**. |
| `POST /api/authz/role-permissions` (Desk) | Writes and **hot-reloads** the policy of the server handling the request. |

:::caution A CLI change is not a live change
If you edit permissions while the server is running, the API will keep applying
the previous policy until you restart. The command itself reminds you when it
writes; for an immediate change use the Desk endpoint.
:::

## Complete examples

```bash
# see what is there today
ferris role-permissions list

# give read/write/create to a module role
ferris role-permissions set "Sales Order" "Sales User" --read --write --create

# allow submission only to a manager
ferris role-permissions set "Sales Order" "Sales Manager" \
  --read --write --create --submit --cancel --amend

# remove a role's access
ferris role-permissions delete "Sales Order" "Sales User"

# same change in another project
ferris --dir /srv/billing role-permissions list Invoice
```

:::note Consistency with the declared policy
The engine installs the rules declared in code and those of this table on the
same boot, with a single translation. A row that contradicts a declared rule is
not "fixed" by itself: both are combined according to the engine's policy, which
is why it is worth reviewing `list` before assuming what is allowed.
:::
