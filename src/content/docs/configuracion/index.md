---
title: config/ferris.toml
description: Discovery, precedence and the full map of sections of Ferris's configuration file.
---

Ferris is configured with a single TOML file, `config/ferris.toml`, at the root
of the **bench**. The CLI loads it before running any command and merges it over
its defaults, so a partial file is still valid. One file keeps the effective
configuration tied to the project, not to the machine it runs on.

```text
bench/
├── config/
│   └── ferris.toml
├── apps/
│   └── billing/
└── sites/
```

A `--standalone` app does have its own `config/ferris.toml` inside its directory
and uses the `plugins/` layout. See
[project structure](/getting-started/estructura-proyecto/).

## File discovery

`ferris` is global in all subcommands with `--config`/`-c` and `--dir`/`-d`.

| Invocation | File that is loaded |
|---|---|
| `ferris --config /srv/bench/config/ferris.toml serve` | Exactly that file. If it does not exist, it is an error. |
| `ferris --dir /srv/bench serve` | Walks up from `/srv/bench` until it finds `config/ferris.toml`. |
| `ferris serve` | The same, walking up from the current directory. |
| None of the above and the file does not exist | Only default values and the environment. It is a valid configuration. |

The root where `config/ferris.toml` appears becomes the **bench root**: the
directory that resolves `apps/` and `sites/`. That is why a command run inside
`apps/billing/` still reads the bench configuration.

An explicit `--config` that does not exist does **not** fall back silently to the
defaults: it returns `ConfigError::NotFound` with the path. A `--dir` that is not
a directory terminates the process with an error before running the command.

`--dir` does not just choose the file: it changes the process's working
directory, so `Cargo.toml`, `target/`, `apps/`, `sites/` and `tenants/` resolve
inside that project.

## Precedence

From lowest to highest priority:

1. **Compiled values** from `CliConfig::default()`.
2. **The TOML file**, merged table by table: scalar keys and arrays from the file
   replace the defaults, and tables are combined key by key.
3. **Specific environment variables**, always applied, whether there is a file or
   not.

```toml
# config/ferris.toml — only what changes
[server]
port = 9000
```

```bash
# The environment wins over the file
SERVER_PORT=8080 ferris serve
```

The CLI loader is its own: it does **not** read `ferris.yaml` or apply a generic
overlay of `FERRIS_*` variables. The variables that are read are in the table
below; the rest is configured in the file.

### Recognised environment variables

| Variable | Effect |
|---|---|
| `DATABASE_URL` | Parsed into `[database]` only for `postgres://`/`postgresql://`; the raw value stays in `custom.database_url`. |
| `REDIS_URL` | Replaces `[redis] url`. |
| `FERRIS_SECRET_KEY` / `FERRIS_SECRETS__KEY` | Key for `Secret` fields. |
| `FERRIS_SECRET_PREVIOUS_KEYS` | Previous keys, comma-separated. |
| `SERVER_HOST`, `SERVER_PORT` | Replace `[server] host` and `port`. |
| `FERRIS_BODY_LIMIT_MB` | Body limit in MiB; `0` is ignored with a warning. |
| `FERRIS_TLS_CERT`, `FERRIS_TLS_KEY` | Server PEM certificate and key. |
| `FERRIS_MTLS_CLIENT_CA`, `FERRIS_MTLS_REQUIRE` | Client CA and certificate requirement. |
| `FERRIS_TLS_MIN_VERSION` | `1.2` or `1.3`. |
| `FERRIS_CA_CERT`, `FERRIS_CA_KEY`, `FERRIS_CA_TTL_SECONDS` | Internal CA (`[server.pki]`). |
| `FERRIS_REALTIME`, `FERRIS_JOBS`, `FERRIS_SCHEDULER`, `FERRIS_EMAIL`, `FERRIS_FILES`, `FERRIS_PRINT`, `FERRIS_REPORT`, `FERRIS_SEARCH`, `FERRIS_WEBHOOKS` | Booleans that replace the same-named flag in `[features]`. |
| `FERRIS_HTTP_LOG` | `0` or `false` turns off request records in DocTypes. |
| `FERRIS_WORKER_STACK_MB` | Runtime thread stack; replaces `[runtime] worker_stack_mb`. |
| `FERRIS_UNLOCK_SOURCE` | `[cli] unlock_source`, needed for frontend hot-reload. |

An invalid boolean or numeric value is logged with `warn!` and ignored; it does
not abort the boot.

## Sections

| Section | What it is for | Page |
|---|---|---|
| `[project]` | Name, version, authors and licence of the application. | — |
| `[database]` | Engine, connection, pool and SSL mode. | [Database](/configuracion/base-de-datos/) |
| `[redis]` | URL and connections for the job queue. | [Services](/configuracion/servicios/) |
| `[server]` | Listener, roles, limits, CORS, TLS, PKI and public URL. | [Server](/configuracion/servidor/) |
| `[runtime]` | Runtime thread stack (`worker_stack_mb`). | [Production](/operaciones/produccion/#stack-de-los-workers) |
| `[auth]` | Sessions, password policy, MFA and OAuth. | [Authentication](/configuracion/autenticacion/) |
| `[files]` | File backend and upload limits. | [Services](/configuracion/servicios/) |
| `[email]` | SMTP/IMAP accounts and queue policy. | [Services](/configuracion/servicios/) |
| `[search]` | Search service settings. | [Services](/configuracion/servicios/) |
| `[realtime]` | Ping, timeouts and Redis channel. | [Services](/configuracion/servicios/) |
| `[jobs]` | Queues, retries and dead-letter queue. | [Services](/configuracion/servicios/) |
| `[scheduler]` | Time zone, tick and retention. | [Services](/configuracion/servicios/) |
| `[features]` | Runtime subsystem switches. | [Features](/configuracion/features/) |
| `[apps]` | Published WASM components and their directory. | [Apps](/configuracion/apps/) |
| `[i18n]` | Default locale and advertised locales. | [i18n](/configuracion/i18n/) |
| `[secrets]` | AEAD key for `Secret` fields. | [Secrets](/configuracion/secretos/) |
| `[cli]` | `unlock_source` for features that need the source tree. | — |
| `custom` | Free map of JSON values; Ferris does not interpret it. | — |

`[project]` is informative: the server does not use it for routing or migrating.
`custom` exists so that your own tooling can store data next to the
configuration; its keys go through secret redaction.

This file describes the process. A deployment with several sites splits
database, files, Redis and apps per site in `sites/<site>/`: see
[Sites](/configuracion/sites/).

## Secrets and redaction

`ferris config show` prints the effective configuration as JSON with these key
names replaced by `<redacted>` at any depth:

`password`, `passwd`, `secret`, `token`, `access_token`, `refresh_token`,
`api_key`, `private_key`, `signing_key`.

In addition, a password embedded in a URL (`redis://user:key@host`) is masked
while keeping the user. The `Debug` impls of `DatabaseConfig`, `AuthConfig`,
`RedisConfig`, `SearchConfig`, `EmailAccountConfig`, `S3Config`, `AzureConfig` and
`CliConfig` are hand-written for the same reason: a `{:?}` in a log or in a test
failure cannot print a credential.

:::caution
Redaction is for **showing**, not for storing. The `config/ferris.toml` file
contains the secrets in clear except for the database's `Secret` fields. Protect
its permissions or inject it through the environment.
:::

## Minimal example

A SQLite bench that starts without external services:

```toml
# config/ferris.toml
[database]
type = "sqlite"
name = "ferris.db"
host = ""
port = 0
user = ""
password = ""
max_connections = 1
ssl_mode = "disable"

[server]
host = "127.0.0.1"
port = 8000
roles = ["api", "web", "realtime"]

[runtime]
worker_stack_mb = 16

[apps]
wasm_dir = "apps"
enabled = []

[i18n]
default_locale = "en"
supported = ["en", "es"]
```

```bash
ferris migrate
ferris serve
```

There is no signing secret to configure: sessions live in `tab_session_store` and
the cookie is generated at login.

## Checking the configuration

```bash
ferris config show     # effective JSON, secrets redacted; features on stderr
ferris config get server.port
ferris config set server.port 9000
ferris doctor          # validates feature matrix, database, Redis and secrets
```
