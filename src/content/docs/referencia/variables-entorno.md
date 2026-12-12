---
title: Environment variables
description: Variables Ferris actually reads, what they do, their defaults and how credential leaks are avoided.
---

Configuration lives in `config/ferris.toml` (or `ferris.yaml`), but the process
reads environment variables for two things: **container injection** (secrets,
paths, ports) and **overrides** of a deployment.

Precedence that `ferris_core::Config::load*` implements:

```text
ferris.toml  →  ferris.yaml  →  FERRIS_* environment (with __ as separator)
```

A missing file is not an error; a missing configuration directory is
(`ConfigError::NotFound`).

:::caution[Current state: library API, not the binary]
That loader exists in `ferris_core`, but the `ferris` binary **does not use it
yet**. `ferris serve` builds the configuration from `CliConfig` and reads a
closed list of variables (the ones in the tables below). `ferris.yaml` and the
generic `FERRIS_*__*` overlay only work if you embed
`ferris_core::Config::load_from` in your own program. Wiring it into the CLI
is planned; until then, do not count on them from `ferris serve`.
:::

## Configuration selection

| Variable | Effect | Default |
|---|---|---|
| `FERRIS_CONFIG_DIR` | Configuration directory to load | `dirs::config_dir()/ferris` |
| `FERRIS_LOG_RETENTION_DAYS` | Days `Path Log` and `API Request Log` are kept; `0` disables it | `30` |
| `FERRIS_PROJECT_DIR` | Project root; `apps/`, `plugins/` and `sites/` hang from it | current directory |
| `FERRIS_PLUGINS_DIR` | Forces the plugins/worlds directory | `<project>/plugins` |
| `FERRIS_APPS_DIR` | Global app catalogue | `<project>/apps` |
| `FERRIS_SITES_DIR` | Root of the sites | `<project>/sites` |
| `FERRIS_TENANTS_DIR` | Root of the tenant files | `<config>/ferris/tenants` |
| `FERRIS_HOME` | Framework layout `ferris new` copies the WIT from | autodetected next to the binary |
| `FERRIS_DATA_DIR` | Data directory with the embedded WIT | — |

`FERRIS_HOME` is validated: if it points to something that is not a directory, the
command fails instead of looking elsewhere.

## Generic configuration access

The library API (`ferris_core::Config::load_from`) allows overwriting
any key with `FERRIS_` and `__` as the level separator. This is **not** applied
today by the `ferris` binary; it is the contract for a program that embeds the
server and calls the loader:

```bash
export FERRIS_DATABASE__TYPE=postgres
export FERRIS_DATABASE__HOST=db.internal
export FERRIS_SERVER__PORT=9000
export FERRIS_AUTH__MAX_LOGIN_ATTEMPTS=10
```

Figment applies this over the merged tree. There is no closed list: the key
exists if it exists in the configuration model.

## Database and Redis

| Variable | Effect | Default |
|---|---|---|
| `DATABASE_URL` | Full URL; applied to the structured config if the scheme is supported | — |
| `REDIS_URL` | Redis URL | `redis://localhost:6379` |

If `DATABASE_URL` cannot be mapped (unknown scheme or malformed URL), a
warning is logged and the value stays available in `custom.database_url`; it is **not**
applied halfway.

`DATABASE_URL` and `REDIS_URL` win over `sites/<site>/site_config.json` and over
`sites/common_site_config.json`: when serving with `--site`, the site does not rewrite
an endpoint the environment has injected. The full precedence is
environment → `site_config.json` → `common_site_config.json` → defaults.

## Server

| Variable | Effect | Default |
|---|---|---|
| `SERVER_HOST` | Listen host | `0.0.0.0` |
| `SERVER_PORT` | Port (u16; an invalid value is ignored with a warning) | `8000` |
| `FERRIS_BODY_LIMIT_MB` | Maximum body size in MB (`0` is rejected) | `50` |
| `FERRIS_HTTP_LOG` | `0`/`false` turns off the request log | enabled |
| `FERRIS_WORKER_STACK_MB` | Stack of each runtime thread in MiB; replaces `[runtime] worker_stack_mb` | `16` |

`FERRIS_WORKER_STACK_MB` below 2 is ignored with a notice and the file value
(16 by default) is kept; a value between 2 and 15 is applied, but
`ferris doctor`/`ferris info` flag it. `RUST_MIN_STACK` is no longer the way: the
runtime sets `thread_stack_size` explicitly.

## Print

| Variable | Effect | Default |
|---|---|---|
| `FERRIS_PRINT_TEMPLATE_DIR` | Root the `template_dir` folders of the `Print Format`s hang from; enables `{% include %}`, `{% extends %}` and Typst `read()`/`image()` | `templates/print` if it exists; otherwise inline templates only |
| `FERRIS_PRINT_FONT_DIR` | Directory with extra fonts for Typst | only the bundled ones |

`FERRIS_PRINT_TEMPLATE_DIR` **only** resolves the `template_dir` declared in each
`Print Format`. There are no logo or header/footer paths: the engine only
resolves templates and does not paint a watermark.

The server validates the root at boot (`ferris-print` fails in `boot` if it is not
readable) and each format resolves its relative subfolder without allowing `..`, absolute
paths or symlinks outside the root.

## Desk (SPA)

The product Desk is a static Solid bundle: `index.html`, hashed
`assets/` and `pkg/*.wasm`. The `web` role serves it and **never** renders a
document route on the server.

| Variable | Effect | Default |
|---|---|---|
| `FERRIS_DESK_DIR` | Directory of the bundle the `web` role serves; it must contain a readable `index.html` | resolved in order: `FERRIS_DESK_DIR`, `./desk`, `ferris-desk-web/dist` (relative and next to the compiled binary) and `FERRIS_HOME`/`FERRIS_DATA_DIR` + `ferris-desk-web/dist` |

A missing bundle is a boot warning, not a crash: the API keeps
answering and each browser route explains what is missing. A route with an extension
that does not exist (a `.js`, a `.wasm`) is a `404`, never `index.html`; the rest
of the client routes receive the SPA entry.

## TLS, mTLS and PKI

| Variable | Effect |
|---|---|
| `FERRIS_TLS_CERT` | Path of the server certificate |
| `FERRIS_TLS_KEY` | Path of the server key |
| `FERRIS_MTLS_CLIENT_CA` | CA to validate client certificates |
| `FERRIS_MTLS_REQUIRE` | `true` requires a client certificate |
| `FERRIS_TLS_MIN_VERSION` | Minimum TLS version |
| `FERRIS_CA_CERT` / `FERRIS_CA_KEY` | Internal CA (both required) |
| `FERRIS_CA_TTL_SECONDS` | Default TTL of issued certificates |

If you define only one of the two paths of a pair, boot **fails** because it cannot
read the file; TLS is not disabled silently.

## Secrets and authentication

| Variable | Effect | Notes |
|---|---|---|
| `FERRIS_SECRET_KEY` (or `FERRIS_SECRETS__KEY`) | Encryption key for `Secret` fields (AES-256-GCM) | Both spellings work |
| `FERRIS_SECRET_PREVIOUS_KEYS` | Previous keys, comma-separated | They allow decrypting values encrypted with them |
| `FERRIS_ADMIN_PASSWORD` | Admin password for `ferris tenant create` | Avoids passing it through argv |
| `FERRIS_UNLOCK_SOURCE` | `true` unlocks the CLI source mode | Boolean; an invalid value is ignored |
| `FERRIS_SMS_WEBHOOK_URL` | Provider URL for the `events.notify` `sms` channel | Without it, the channel fails closed |
| `FERRIS_SMS_WEBHOOK_TOKEN` | Optional token for the SMS webhook | Sent as `Authorization: Bearer …` |
| `FERRIS_SMS_FROM` | Optional sender forwarded to the provider | Free string |
| `FERRIS_SMS_TIMEOUT_SECS` | Timeout of the SMS request | 10 s by default |

:::note[No session secret]
There is no `FERRIS_JWT_SECRET`: the session is a cookie backed by
`tab_session_store`. `serve`, `run` and `dev` start without any authentication
variable. The only thing to protect is `FERRIS_SECRET_KEY`, which encrypts
the `Secret` fields.
:::

## Feature switches

They are applied as booleans over `[features]`. They only **turn off or allow** what
the binary compiled:

| Variable | Feature |
|---|---|
| `FERRIS_REALTIME` | `realtime` |
| `FERRIS_JOBS` | `jobs` |
| `FERRIS_SCHEDULER` | `scheduler` |
| `FERRIS_EMAIL` | `email` |
| `FERRIS_FILES` | `files` |
| `FERRIS_PRINT` | `print` |
| `FERRIS_REPORT` | `report` |
| `FERRIS_SEARCH` | `search` |
| `FERRIS_WEBHOOKS` | `webhooks` |

Enabling through the environment a gate whose subsystem was not compiled is a boot
error, just as in the file. Credentials of external services are not
configured through the environment: they belong to the file.

## Plugin host and outbound HTTP

| Variable | Effect | Default |
|---|---|---|
| `FERRIS_HTTP_ALLOWED_HOSTS` | List of hosts allowed for a guest's HTTP | `localhost,127.0.0.1` |
| `FERRIS_HTTP_MAX_BODY` | Maximum outbound body size | host limit |
| `FERRIS_HTTP_TIMEOUT_MS` | Outbound request timeout | host limit |
| `FERRIS_PLUGIN_STREAM_AUTH` | `required` requires a session or certificate on plugin streams | `optional` |
| `FERRIS_APP_ALLOWED_PROGRAMS` | `:`-separated list of host binaries an app can run with `process::run`; without it, only programs inside its `world` run | empty (only `world`) |
| `FERRIS_APP_COMMAND_TTL_SECS` | TTL in seconds of the `data::apply` idempotency records (`app_command`) | `604800` (7 days) |

## Others

| Variable | Effect |
|---|---|
| `FERRIS_BENCH_URL` | Base URL used by `ferris benchmark` |
| `EDITOR` | Editor for `ferris config edit` (`vim` by default) |

## Redaction

The commands that print configuration (`ferris config show`, `ferris doctor`,
`ferris info`) show **switches**, not sensitive values: no
passwords, no credentials embedded in a URL, no certificate paths. A
URL with `user:password@` is reported with the userinfo masked.

:::caution[Do not put secrets in argv]
`ferris tenant create --admin-password …` works, but warns: the value stays
visible in `ps` for any user on the machine. Use
`FERRIS_ADMIN_PASSWORD` or the interactive prompt.
:::

## Checking what was loaded

```bash
# Effective config (secrets redacted)
ferris config show

# One specific key
ferris config get database.type
```

The set of compiled features is printed to **stderr** in `config show`,
so that `stdout` stays parseable JSON.
