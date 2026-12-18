---
title: ferris info, doctor and config
description: What info prints, what doctor checks —with the feature matrix as a critical check— and how show, set, get, reset and edit treat the configuration file and its secrets.
---

Three diagnosis and configuration commands. None of them needs the server to be
running.

## `ferris info`

It always answers, even when a tool is missing: if `rustc` is not on the `PATH`
it says so, it does not crash. It prints seven sections:

| Section | Content |
|---|---|
| `Version` | Name and version of the CLI package. |
| `Features` | The **compiled** set, a `[features]` summary, contradiction notes and each *mismatch*. |
| `Runtime` | The `worker_stack_mb` the process will use and a warning if it is below 16 MiB. |
| `WASM resources` | The `unbounded` policy (no CPU/memory quotas) and the backtraces switch. |
| `Toolchain` | Output of `rustc --version` and `cargo --version`, or why it could not run. |
| `Project` | `name`, `version` and `description` read from `Cargo.toml`; if there is no project, it says so. |
| `Dependencies` | First 20 lines of `cargo tree --depth 1`. |

It only prints switches: no credentials, no keys, no certificate paths. It is
safe to paste into an issue.

```text
=== Features ===
  compiled: api, email, files, integrations, jobs, print, realtime, report, scheduler, wasm, web
  configured: realtime=on jobs=on scheduler=on email=on files=on print=on report=on search=on webhooks=on
```

A `mismatch` here is the same condition that keeps `serve` from booting: the
configuration asks for a subsystem this binary did not compile.

## `ferris doctor`

It runs seventeen checks, in this order, and returns a report with `✓ PASS` /
`✗ FAIL`, the `[CRITICAL]` marker and a summary.

| Check | Critical | What it looks at |
|---|---|---|
| `Rust toolchain` | yes | `rustc --version` works. |
| `Cargo` | yes | `cargo --version` works. |
| `Cargo.toml` | yes | It exists in the current directory, or the directory is the root of a bench with `apps/`. |
| `Project structure` | yes | At the bench root it requires `apps/` and `sites/`; inside an app it requires `src/` and warns if `wit/ferris.wit` is missing. |
| `Config files` | yes | The `config/ferris.toml` the CLI loaded exists. |
| `Logs directory` | no | The bench's `logs/` exists, if a supervisor redirects output there; it is not a boot failure. |
| `WIT version` | yes | `wit/ferris.wit` declares the same `package ferris:framework@<version>` the binary links against. |
| `App catalogues` | no | The `locales/*.toml` of each app in the catalogue parse and cover the declared locales; a failure only degrades one language. |
| `Feature matrix` | yes | What was compiled against what the configuration asks for. |
| `WASM resources` | yes | The resource policy (unbounded) and the backtraces switch. |
| `Runtime worker stack` | yes | `[runtime] worker_stack_mb` can be converted to bytes; below the 16 MiB default it passes with a warning, below 2 MiB it fails. |
| `SQLite single writer` | no | Warns if worker and scheduler share SQLite and `database.max_connections` exceeds the single-connection cap the driver applies. |
| `Database configuration` | depends | SQLite: always passes and is critical only if the file already exists. Servers: critical if it connects; if it does not connect, it fails without being critical. |
| `Redis` | no | It is skipped as "not required: realtime is disabled". With realtime enabled, it runs `PING`. |
| `Secret fields` | no | Looks for values stored in `Secret` fields that are not encrypted blobs (the ones predating encryption). |
| `Migrations` | no | Counts files in `migrations/`; subdirectories are namespaces, not migrations. |
| `WASM target` | no | `rustup target list --installed` contains `wasm32-wasip3`, `wasm32-wasip2`, `wasm32-wasip1` or `wasm32-unknown-unknown`. The message names the one it found; `wasm32-wasip3` is the one `ferris new` writes. |

`Runtime worker stack` is critical because without a valid size the runtime is
not built. `SQLite single writer` is a warning: the process is still usable, but
the configured value is ignored and a second process against the same file
remains a risk.

The **feature matrix** is always printed, whether it matches or not, because it
is the answer to "why did `serve` refuse to boot?". A *mismatch* is critical: the
process could not serve what the configuration declares. A role the
configuration asks for but a gate turns off is printed as a note on the right
check, not as a failure, because the server warns and simply does not start the
role.

`WIT version` is critical: an old copy of the contract compiles without errors
and produces a component the host cannot instantiate, with a linker failure at
boot. Inside an app, the check compares the `package` line of the copy with the
version the binary links and names the file to replace. At the bench root it
passes without comparing: each app carries its own `wit/ferris.wit`, and it is
reviewed when running `doctor` inside `apps/<app>/`.

The command accepts no flags of its own (only the global ones) and exits with an
error if any critical check fails (`N critical checks failed`).

```text
=== Ferris Health Check ===
Path: /srv/billing

✓ PASS Rust toolchain [CRITICAL]
    rustc rustc 1.100.0 (…)
✗ FAIL Feature matrix [CRITICAL]
    compiled: api, web; unknown to this binary: `features.realtime` asks for…
```

## `ferris config`

| Subcommand | Effect |
|---|---|
| `show` | Effective configuration as JSON, with the recognised sensitive keys redacted. |
| `get <key>` | Value or table of a dotted key (`server.port`, `database`). |
| `set <key> <value>` | Writes a key, validating the resulting file first. |
| `reset` | Rewrites the default values, keeping `[database]` and `[redis]`. |
| `edit` | Opens the file in `$EDITOR` and validates on save. |

All of them operate on **the file the CLI loaded**: `--config` or
`--dir`/`config/ferris.toml`. They never guess `./config/ferris.toml` if another
path was given.

### `show`

It dumps the **merged** configuration (file over default values, plus
environment variables) as JSON to `stdout`, and the line
`compiled features: …` to `stderr`. That separation keeps
`ferris config show | jq` valid.

Redacted:

- keys with a sensitive name (`password`, `passwd`, `secret`, `token`,
  `access_token`, `refresh_token`, `api_key`, `private_key`, `signing_key`),
  inside `custom` as well;
- the whole `redis.url`, because the userinfo carries the password.

:::caution Redaction is by key name
`[secrets] key` and `[secrets] previous_keys` are not on that list, so
`ferris config show` prints them as is. If you have the keyring configured, do
not paste the output into an issue or a log without removing them.
:::

```bash
ferris config show
ferris config show | jq '.server'
```

### `get` and `set`

`get` resolves dotted paths; a path that names a table prints the section
(`[database]` and its keys), not "not found". A nonexistent key is an error.

`set` infers the type: `true`/`false` → boolean, integer → integer, decimal →
float, the rest → string. It edits with `toml_edit`, so it keeps comments and
formatting. Before writing it validates the whole document: if the change would
leave the configuration invalid (for example a boolean where a string belongs),
nothing is written and the error says so.

```bash
ferris config get server.port
ferris config set server.port 9000
ferris config set features.print true
```

A key with an empty segment (`a..b`, `.a`) is rejected: it cannot be addressed
with `get` and must not be writable.

### `reset` and `edit`

`reset` asks for confirmation and rewrites the file with the default values. It
keeps `[database]` and `[redis]`, because they describe this machine's services
and a reset must not repoint a SQLite project at the example PostgreSQL. If one
of those sections was not in the file, it is not invented.

`edit` uses `$EDITOR` (`vim` by default) and accepts arguments (`code --wait`,
`emacsclient -nw`). On exit it validates by loading the configuration; if it does
not load, the command fails. It does not "reload" anything: the process that
reads the configuration is you, when you run it again.

:::tip One change, one command
`set` validates and writes in one step; for large changes, `edit` keeps the whole
file and checks that it is still loadable. `reset` is the only one that discards
whatever was there.
:::
