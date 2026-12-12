---
title: Compile-time features
description: "Cargo feature matrix and runtime [features], defaults and boot failure."
---

Ferris separates two decisions that are easily confused: **what the binary
compiled** (a Cargo feature, decided at build time) and **what the installation
allows** (`[features]` in `ferris.toml`, decided at boot). The latter can only
turn off the former.

```toml
[features]
realtime = true
jobs = true
scheduler = true
email = true
files = true
print = true
report = true
search = true
webhooks = true
```

## Cargo features

| Feature | Adds |
|---|---|
| `api` | Always-present base: REST, authorization, public sessions, `/health`. |
| `web` | Desk SPA served as static files: `index.html`, `assets/` and `pkg/*.wasm`. No SSR or Leptos; implies `cms`. |
| `cms` | Public site and CMS served by `ferris-website`, with or without the Desk. |
| `realtime` | Socket.IO at `/socket.io`. |
| `jobs` | Job queue and `worker` role. |
| `scheduler` | Cron; depends on `jobs`. |
| `email` | Email hub and worker; depends on `jobs`. |
| `files` | File backend, `/api/files` and signed downloads `/files/*`. |
| `print` | Routes `/api/print/*`. |
| `report` | Routes `/api/report*`. |
| `integrations` | OAuth/Google/LDAP/webhooks and their runtime. |
| `wasm` | wasmtime host and plugin routes. |
| `full` | Alias that enables all of the above. |

The default build of `ferris-cli` and `ferris-server` is **all verticals**:
`api`, `web`, `cms`, `realtime`, `jobs`, `scheduler`, `email`, `files`, `print`,
`report`, `integrations` and `wasm`.

`cms` and `web` are not the same: `--no-default-features --features api,cms`
serves the public site without the Desk, and
`--no-default-features --features api,web` serves the Desk SPA with its CMS. `web`
implies `cms`; `cms` does not imply `web`.

### Building

```bash
# Default build
cargo build -p ferris-cli --release

# Full build
cargo build -p ferris-cli --release --features full

# Minimal server: API and Desk, no verticals
cargo build -p ferris-cli --release \
  --no-default-features --features api,web
```

:::caution[The minimal binary requires a minimal configuration]
`--no-default-features --features api,web` is not enough. The generated
`ferris.toml` enables the verticals, and the boot fails if you ask for something
the binary does not have. Pair the build with:

```toml
[features]
realtime = false
jobs = false
scheduler = false
email = false
files = false
print = false
report = false
search = false
webhooks = false
```

Do not relax the check: the boot failure is the guarantee that the process does
not declare itself healthy while serving less than what is configured.
:::

## `[features]` at runtime

| Flag | `false` removes |
|---|---|
| `realtime` | The realtime role and Socket.IO. |
| `jobs` | The `worker` role and the queue consumer. |
| `scheduler` | The `scheduler` role and the cron. |
| `email` | The email hub and worker. |
| `files` | `/files/*` and the files surface. |
| `print` | `/api/print*`. |
| `report` | `/api/report*`. |
| `search` | `/api/search`. |
| `webhooks` | Integrations webhook dispatch. |

A disabled route **does not exist**: it responds `404`. It is not an empty
response or a warning in the body, because a client must not confuse "turned off"
with "no results".

`search` and `webhooks` have no equivalent Cargo feature: their code lives in
`ferris-api` and `ferris-integrations`, which are always linked. They are runtime
switches only, which is why they do not take part in the matrix check.

## The boot-failure rule

`ferris serve`, `run`, `dev` and `doctor` compare what is configured with what
was compiled before opening a socket or a pool:

- `[features] realtime = true` in a binary without `realtime` → boot error.
- `[features] print = true` in a binary without `print` → boot error, with the
  instruction to rebuild.

The message names all the discrepancies at once and ends with
`Compiled features: ...`, so a configuration can be fixed in a single restart.

```text
the configuration asks for subsystems this binary was not compiled with:
[features] print = true.
Either rebuild ferris with `--features <name>`, or set the matching
`[features]` flag to false.
```

The source of truth for "what was compiled" is `ferris_server::host_features`,
built with `cfg!` in the server. The CLI does not read its own `cfg!`: it reads
that set, and the WIT publishes it in `platform::features()` so a guest knows what
it can ask for.

## Roles and features are not the same

`roles` chooses what starts; `[features]` can prevent it. The combination is an
AND: with `roles = ["all"]` and `realtime = false`, `scheduler = false`, the
process starts `api`, `web` and `worker`. Switched-off roles are removed with a
log saying why; if the list ends up empty, the boot fails.

Roles are the server's business. The CLI validates only the feature matrix; a
second policy in the CLI would be a layer that can disagree.

## Checking what you have

```bash
ferris info
ferris doctor
ferris config show
```

`info` prints the compiled set and the discrepancies; `doctor` has a **critical**
`Feature matrix` check; `config show` leaves the JSON on stdout and the compiled
set on stderr, so as not to break `| jq`. None of them prints credentials, keys or
certificate paths: only switches.

## Examples

### Full installation

```bash
cargo build -p ferris-cli --release --features full
```

```toml
[features]
realtime = true
jobs = true
scheduler = true
email = true
files = true
print = true
report = true
```

### API only, without Desk or verticals

```bash
cargo build -p ferris-cli --release --no-default-features --features api
```

```toml
[server]
roles = ["api"]

[features]
realtime = false
jobs = false
scheduler = false
email = false
files = false
print = false
report = false
search = false
webhooks = false
```

`api` has no runtime flag: it is the base and cannot be turned off.
