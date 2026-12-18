---
title: Project structure
description: The bench layout with apps/ and sites/, the layout of a --standalone app, what ferris build writes and where the app ends and the framework begins.
---

A Ferris project is a **bench**: a directory that contains one or more apps, their
deployment sites and a single configuration. `ferris new <name>` builds that
layout; `--standalone` keeps the old one of a self-contained app.

## The bench

```text
bench/
├── .git/
├── .gitignore
├── config/
│   └── ferris.toml          # database, server, apps, i18n
├── apps/
│   └── billing/
│       ├── .cargo/
│       │   └── config.toml  # target = "wasm32-wasip3"
│       ├── .gitignore
│       ├── Cargo.toml       # cdylib crate, wit-bindgen only
│       ├── README.md
│       ├── rust-toolchain.toml
│       ├── src/
│       │   └── lib.rs       # describe + exports WIT
│       └── wit/
│           └── ferris.wit   # copy of the host contract
├── logs/                    # log target of supervisor/systemd
├── Procfile                 # documented web/worker/scheduler commands
└── sites/                   # starts empty
```

`ferris init` creates `logs/` and a `Procfile` with three lines (`web`, `worker`,
`scheduler`) so that an external supervisor knows what to run. There is **no**
process manager of its own: Ferris does not start or watch those processes.
There is no `env/` or virtualenv either: the binary is Rust and does not need
Python; the host dependencies are `ferris` itself and the external services
(PostgreSQL/MySQL and, optionally, Redis).

There is **one** git repository, at the root. A nested `.git` in `apps/billing/`
would hide the app from the bench history and leave `sites/` out of version
control.

`config/ferris.toml` is the configuration of the whole bench: `ferris build`,
`dev`, `app` and `site` read it from any subdirectory of `apps/`, because the
loader walks up the tree until it finds it. An app in the bench does **not** have
its own `config/`.

The bench `.gitignore` ignores the artifacts and, above all, `sites/`:

```text
/target
/apps/*/target
*.db
.env

# Runtime logs
/logs/

# Deployments: credentials, data, files and secrets
/sites/

# App dev worlds (the exported template lives in apps/<app>/world)
/apps/*/data/
/apps/*/files/
/apps/*/secrets/
/apps/*/world/data/
/apps/*/world/files/
/apps/*/world/secrets/
```

A `site_config.json` carries the database password and an app instance carries
files and secrets: none of that belongs in the repository.

### The app

`Cargo.toml` declares `crate-type = ["cdylib"]`, `wit-bindgen` with the
`async-spawn` feature and an empty `[workspace]` so that the crate is
independent. `.cargo/config.toml`
sets `wasm32-wasip3`, so a normal `cargo build` produces the core module that the
framework wraps in a component; an app older than `0.4.0` that declares
`wasm32-wasip2` keeps compiling there. The scaffold `rust-toolchain.toml` pins
**1.100.0** and the `wasm32-wasip3` and `wasm32-wasip2` targets.

`src/lib.rs` implements the `ferris-app` world. The exports are `describe`,
`handle_request`, `doctype_event`, `handle_stream`, `handle_stream_event`,
`handle_datagram`, `handle_job`, `ui_asset` and `ui_widget`, all `async fn` since
the `0.5.0` contract; the 62 imported functions are `async` too and the
`request`/`response` bodies are `stream<u8>`. `describe()` declares capabilities
and routes; DocTypes live in `world/doctypes/*.json` (the durable metadata tree
is `world/`). There is no `main` and no direct database access.

`wit/ferris.wit` is a byte-for-byte copy of the host contract. Do not edit it by
hand: if the contract changes, copy it again. `ferris doctor` compares the copy's
`package ferris:framework@<version>` with the one the binary links and fails if
they do not match.

## What `ferris build` writes

The build produces two artifacts with different purposes:

```text
apps/billing/
├── plugins/
│   └── billing.wasm     # development component
├── billing.wasm         # catalogue package: the component
├── plugin.toml          # generated from world/plugin.toml (manifest + [config])
├── world/               # durable metadata source + TEMPLATE copied to a site
│   ├── plugin.toml      # the manifest source
│   ├── customizations/
│   ├── data/
│   ├── files/
│   ├── secrets/
│   ├── doctypes/        # DocTypes (DoctypeMeta JSON)
│   ├── fixtures/
│   ├── hooks.json
│   ├── reports/
│   ├── print_formats/
│   ├── actions/
│   ├── server_scripts/
│   ├── client_scripts/
│   ├── locales/         # world/locales/<tag>.toml
│   └── docperm.toml
└── assets/              # UI assets, if the app has them
```

- `plugins/billing.wasm` is the flat build artifact (the one a `--standalone`
  uses); `ferris dev` compiles and loads directly from
  `target/wasm32-wasip3/debug/` (or `target/wasm32-wasip2/debug/` in a legacy
  app), without going through it.
- `billing.wasm` + `plugin.toml` + `world/` form the package that
  `ferris site install-app` copies. `world/` is the single source: `ferris build`
  regenerates the package-root `plugin.toml` from `world/plugin.toml` and never
  copies metadata from the source root.
- `world/customizations/` holds the exported customization files directly; the
  template's `data/`, `files/` and `secrets/` are runtime-only and created empty
  in the installed world.

## The world in development

The durable source is `apps/billing/world/`: doctypes, fixtures, hooks, locales,
docperm, grants, scripts and `plugin.toml` all live there. `ferris dev` watches
`world/` and mirrors those durable entries into the runtime world
`<bench>/plugins/billing/` (or `plugins/billing/` in a standalone app), which is
mounted at `/world` inside the sandbox and is the only thing the guest can write:

```text
world/                   # source: edit durable metadata here
├── plugin.toml
├── doctypes/
├── fixtures/
├── hooks.json
├── locales/
├── docperm.toml
├── grants.toml
├── reports/
├── print_formats/
├── actions/
├── server_scripts/
└── client_scripts/

<runtime world>/         # projection read by the host and mounted at /world
├── <same metadata entries>
├── customizations/
├── data/
├── files/
└── secrets/             # never served over HTTP
```

A site does not use the source directory: when the app is installed, the
`world/` template is copied to `sites/<site>/plugins/<app>/`, which becomes the
site's world. See [Sites](/configuracion/sites/). Its layout and its rules are in
[World, routes and methods](/apps/mundo-y-rutas/).

## The `--standalone` layout

`ferris new --standalone billing` keeps the self-contained project:

```text
billing/
├── .git/
├── config/ferris.toml   # its own configuration
├── plugins/             # [apps] wasm_dir
├── src/
└── wit/
```

The configuration uses `wasm_dir = "plugins"`, the component is written to
`plugins/billing.wasm` and the world to `plugins/billing/`. `ferris build` also
leaves the catalogue package at the app root (`billing.wasm`, `plugin.toml`,
`world/` and `assets/`), but the host only publishes `plugins/`: there is no
`apps/` or `sites/`. `ferris dev` runs inside `billing/` and `ferris serve --all`
publishes `plugins/`. It is the layout for an isolated app, not for a bench with
several sites.

## Framework and app: who does what

| Responsibility | Framework | App |
|---|---|---|
| Database, pool, SQL | yes | no |
| Validation, permissions, naming, hooks | yes | declares rules |
| Sockets, TLS, outbound HTTP | yes | requests policy |
| Scheduler, jobs, notifications | yes | invokes them |
| DocTypes | the framework's | its own, in `world/doctypes/*.json` |
| Frontend | Solid Desk (`ferris-desk-web`) | optional assets and widgets |

The app is **pure compute**: it requests services through the WIT imports and the
host executes them. That is what makes it possible to run it in a sandbox with
explicit capabilities.

## The framework's two workspaces

Ferris is **25 crates split across two repositories**:

| Repository | Crates | Content |
|---|---|---|
| **FerrisCore** | 9 | `ferris-core`, `ferris-macro`, `ferris-db`, `ferris-schema`, `ferris-document`, `ferris-api`, `ferris-auth`, `ferris-web-shared`, `ferris-web-ui` |
| **FerrisFramework** | 16 | `ferris-desk-core`, `ferris-desk-ports`, `ferris-desk-wasm`, `ferris-website`, `ferris-realtime`, `ferris-jobs`, `ferris-scheduler`, `ferris-files`, `ferris-email`, `ferris-print`, `ferris-report`, `ferris-script`, `ferris-integrations`, `ferris-wasm`, `ferris-server`, `ferris-cli` |

`ferris-web-shared` and `ferris-web-ui` are shared contract in Core (view types
and catalogue classes), not a product interface: the Desk UI is the Solid SPA of
`ferris-desk-web`, which is not a member of the Cargo workspace.

The framework depends on Core through `../../FerrisCore/ferris-*` paths; the two
repositories must be siblings.

In the framework, `default-members` includes six crates (`ferris-desk-core`,
`ferris-desk-ports`, `ferris-realtime`, `ferris-jobs`, `ferris-scheduler`,
`ferris-integrations`). The heavy verticals, wasm, server and CLI are compiled
with `cargo check-cli`.

:::tip[Do not mix the two trees]
A `ferris new` project is not a member of the framework workspace and must not
be. If you need to share code, publish a crate or copy it; putting the project
into the framework workspace breaks the toolchain pin and the cache.
:::

## Next step

With the structure clear, declare data:
[your first DocType](/getting-started/primer-doctype/).
