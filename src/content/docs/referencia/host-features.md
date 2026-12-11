---
title: Host features
description: What each Cargo feature means, which ones are on by default, how they are published to the runtime and how to detect a mismatch.
---

A Ferris subsystem is a **Cargo feature**, not a configuration switch. If the
binary did not compile it, no configuration adds it: the answer to "why is there no
`print`?" is the build command, not `ferris.toml`.

## Names and defaults

`ferris-server` and `ferris-cli` expose the same set, with the same names.

| Feature | Adds | By default |
|---|---|---|
| `api` | `/api/*` routes; it is the base, it is never turned off | always |
| `web` | Desk SPA (static; implies `cms`) | yes |
| `cms` | Public site/CMS from `ferris-website`, without the Desk | yes |
| `realtime` | socket.io role and events | yes |
| `jobs` | Worker and durable queue | yes |
| `scheduler` | Cron role | yes |
| `email` | Mail hub, accounts and worker | yes |
| `files` | `/files`, `/api/files`, `File` DocType | yes |
| `print` | Print DocTypes and routes | yes |
| `report` | Report DocTypes and routes | yes |
| `integrations` | OAuth/webhook DocTypes and hooks | yes |
| `wasm` | wasmtime host, `/plugins`, app methods | yes |
| `full` | All of the above | — |

These are the only **Cargo** features. In addition, `[features]` has two
runtime switches that do not compile anything different:

| Flag | Route or effect | Cargo feature |
|---|---|---|
| `search` | `GET /api/search` and the `search.query` method; off responds `404` | does not exist; the code lives in `ferris-api` |
| `webhooks` | Dispatch of integration webhooks | does not exist; the code lives in `ferris-integrations` |

`search = false` and `webhooks = false` are authoritative at runtime. The reverse does not
apply: there is no `--features search` to add to a build; the flag only
turns on or off code that is already linked.

The documented builds:

```bash
# Default: all verticals
cargo build -p ferris-cli --release

# Minimal: API + Desk
cargo build -p ferris-cli --release --no-default-features --features api,web

# Everything
cargo build -p ferris-cli --release --features full
```

## The configuration gate

`[features]` is a runtime switch, not a compiler:

```toml
[features]
print = true    # gate: allows the subsystem IF it was compiled
```

- `[features] x = false` is authoritative: it removes the role/routes even if they are
  compiled.
- `[features] x = true` **never adds** what the binary does not have, and on a
  binary without that feature it is a boot error, never a silent skip.

The message is explicit and names the command:

```text
invalid config value for [features]: `print` is enabled, but this `ferris`
binary was built without it; rebuild ferris with `--features print`
(or `--features full` for every subsystem), e.g.
`cargo build -p ferris-cli --features print`
```

## How the decision reaches the runtime

`cfg!(feature = …)` only exists at compile time; two consumers need it at
runtime:

1. **WIT guests** call `platform::features()` and hide their affinities
   (print panel, realtime) instead of calling an import that
   would answer `unsupported`.
2. **`ferris doctor`** prints the compiled set next to the configured one and fails
   if they contradict each other.

The single source is `ferris_core::host_features`:

- `ferris-server` fills it at boot with `HostFeatures::new([...])` from
  its own `cfg!`s and installs it in a `OnceLock`.
- `install` is *first install wins*: a second attempt returns `false` (a
  second boot in the process is a programming error, not a panic).
- `is_enabled(name)` responds `false` if nothing was installed: "not known to be
  compiled" is the safe reading.
- `ferris-cli/src/features.rs` reads that set, not its own `cfg!`s, and owns
  the wording and the mismatch check.

`ferris-server::server::validate_compiled_features` validates the merged config
again at boot, so `serve`, `run`, `dev` and `doctor` cannot
disagree.

## Minimal and full matrix

| Build | Configuration needed |
|---|---|
| `--features full` | Any; all the gates can be `true` |
| Default | Any |
| `--no-default-features --features api,web` | `[features] realtime/jobs/scheduler/email/files/print/report/integrations/wasm = false` |

A minimal build is **not** fixed by relaxing the check: the scaffold enables
the verticals, and the operator must turn off the ones it did not compile.

:::danger[Roles are not features]
`[server] roles` belongs to the server, not the CLI. `ferris serve --api` selects
routes within what was compiled; it compiles nothing. A role whose subsystem was not
compiled (or that `[features]` turned off) **does not start**: a warning is logged and the
rest of the roles continue. What does fail boot is a `[features]` that asks for something
absent.
:::

## What a client observes

A Cargo feature turned off or a `[features]` flag disabled **removes the
route**: `/api/search` without `search`, `/api/print/*` without `print` and `/api/report/*`
without `report` respond `404`. A `404` here means "the operator turned it off" (or
the binary did not compile it), not "no results".

## Checking

```bash
# The default set compiles
cargo check --all-targets

# If you touched ferris-cli/server/wasm
cargo check-cli

# Minimal and full CLI matrix
cargo check -p ferris-cli --no-default-features --features api
cargo check -p ferris-cli --features full

# In a project: compiled vs configured matrix (critical)
ferris doctor

# Report of the compiled set
ferris info
ferris config show    # the set goes to stderr; stdout stays JSON
```

`ferris info` and `ferris config show` print **switches**, never a
credential, a key or a certificate path.

## The WIT half

The contract declares capabilities and routes, not Cargo features: WIT is static.
What changes at runtime is the answer. A guest must first ask
what the host compiled:

```rust
let features = platform::features()?;
if !features.iter().any(|f| f == "print") {
    return Ok(text("print=absent".to_string()));
}
```

`platform::features()` is not a permission: that is what
`platform::grants()` is for.
