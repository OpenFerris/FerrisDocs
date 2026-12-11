---
title: ferris new
description: Creates a bench with apps/, config/ and sites/, or a --standalone app, and what exactly each layout writes.
---

`ferris new` generates the skeleton of a **Ferris app**: a `cdylib` crate that
compiles to `wasm32-wasip3` and runs as a plugin inside the server. It runs
**from the root of a bench** created with [`ferris init`](/cli/init-y-contexto/)
and writes the app into `apps/<name>`; outside a bench it requires
`--standalone` and creates a single-app project.

```bash
ferris new <name> [--into DIR] [--standalone]
```

| Argument / flag | Effect |
|---|---|
| `<name>` (positional) | App name. It is `package.name`, the directory name and the name of the future `<name>.wasm`. |
| `--into <DIR>` | App directory. It takes priority over the default calculation. |
| `--standalone` | Creates a self-contained app in `./<name>/`, with its own `config/ferris.toml` and `wasm_dir = "plugins"`. |

`--into` is not the global `--dir`: `--dir` moves the CLI to an existing project,
`--into` chooses where the new one is born.

The contract it copies is `ferris:framework@0.4.5`: the nine exports and the 62
imported functions are `async func`, and the bodies of `request`/`response` are
`stream<u8>`. The Rust scaffold enables `async-spawn` to write the response from
a child task. See [asynchrony and threads](/apps/async-y-hilos/).

## Name rules

The name is validated before touching the disk:

- it cannot be empty;
- the first character must be an ASCII letter;
- the rest only accepts ASCII letters, digits, `-` and `_`.

`ferris new mi_app` is valid; `ferris new 2app`, `ferris new mi app` or
`ferris new mi.app` fail with a message saying which character is not allowed.
The name is interpolated into `Cargo.toml`, into `src/lib.rs` and, in the
standalone layout, into the configuration.

## Default layout: bench

The working directory is the bench root (the one `ferris init` left with
`config/ferris.toml`, `apps/` and `sites/`). `ferris new billing` adds the app:

```text
<bench>/
├── .git/                  # one repository for the whole bench
├── .gitignore
├── config/
│   └── ferris.toml        # single config (created by `ferris init`)
├── apps/
│   └── billing/
│       ├── .cargo/config.toml    # target = wasm32-wasip3
│       ├── .gitignore
│       ├── Cargo.toml            # [profile.dev] opt-level = 1
│       ├── README.md
│       ├── rust-toolchain.toml
│       ├── src/lib.rs
│       └── wit/ferris.wit
└── sites/
```

`ferris new` uses the bench it finds when walking up (`config/ferris.toml`); it
does not create a new one. If there is none, it fails and refers you to
`ferris init` (or `--standalone`). The bench's `.gitignore` ignores `/sites/` and
the apps' data, because they carry credentials and files.

The configuration it writes is the catalogue one, with SQLite so it can start
without external services:

```toml
[database]
type = "sqlite"
name = "ferris.db"
# …

[server]
host = "127.0.0.1"
port = 8000
roles = ["api", "web", "realtime"]

[apps]
wasm_dir = "apps"
enabled = []

[i18n]
default_locale = "en"
supported = ["en", "es"]
```

`wasm_dir = "apps"` turns `apps/` into the global catalogue that `ferris build`
and `ferris site install-app` read.

## `--standalone` layout

```text
<name>/
├── .git/
├── .cargo/config.toml
├── .gitignore
├── Cargo.toml
├── README.md
├── config/ferris.toml     # its own, with wasm_dir = "plugins"
├── rust-toolchain.toml
├── src/lib.rs
└── wit/ferris.wit
```

It does not create `apps/` or `sites/`; the git repository is initialised inside
the app and the configuration uses the historical `plugins/` layout. It is the
option for an isolated app that serves itself, not for a bench with several
sites.

## File by file

- **`Cargo.toml`** — `crate-type = ["cdylib"]`, a single dependency
  `wit-bindgen = { version = "0.62", features = ["async-spawn"] }`,
  `[profile.dev] opt-level = 1` and an empty `[workspace]` table so the crate is
  independent from the framework workspace. `async-spawn` provides
  `spawn_local`, which writes the response `stream<u8>` without blocking the
  export.
- **`.cargo/config.toml`** — `[build] target = "wasm32-wasip3"`, so a normal
  `cargo build` produces the right module. It is the declaration `ferris build`
  and `ferris dev` respect: an app older than `0.4.0` that says `wasm32-wasip2`
  still builds there.
- **`rust-toolchain.toml`** — channel `1.100.0`, components `rust-analyzer`,
  `clippy` and `rustfmt`, and the `wasm32-wasip3` and `wasm32-wasip2` targets (the
  second keeps a legacy app compilable in the same checkout).
- **`wit/ferris.wit`** — byte-for-byte copy of the host contract. If the source
  WIT is not found, `ferris new` fails **before** creating anything.
- **`src/lib.rs`** — guest of the `ferris-app` world: implements the nine exports
  as `async fn`, awaits each import with `.await` and declares its capabilities.
  The scaffold includes an HTTP route at `/apps/<name>` and a WebSocket stream at
  `/ws`. The response is built with `wit_stream::new::<u8>()` and the writer
  writes from `wit_bindgen::spawn_local`; writing before returning blocks the
  call.
- **The app's `.gitignore`** — `/target`, `Cargo.lock`, `*.db` and `.env`.
- **`README.md`** — what the app is, which capabilities it requests and the bench
  commands.

Streams are in the contract, but the host still buffers at the boundary: it reads
the request before delivering it and drains the response to `Vec<u8>` before
releasing the instance lock. It is not zero-copy or a live forward.

Creation is atomic: if any step fails, whatever was created in that invocation is
deleted (including the configuration, if this command wrote it) and nothing that
already existed is touched. If the destination already exists, the command
refuses.

`ferris new` does not rewrite an existing app. An app created before `0.4.0`
keeps its `target = "wasm32-wasip2"` and its synchronous signatures; to adopt the
`0.4.5` contract you have to update the WIT, rebuild, adapt the nine exports to
`async fn`, await the 62 imported functions and change the bodies to
`stream<u8>`. The host does not change an app's target on its own.

## Next step

From the bench root:

```bash
ferris dev --app billing      # builds and reloads; seeds the dev admin
ferris build --app billing    # catalogue package in apps/billing/
```

With several apps under `apps/`, `--app` is mandatory or you have to enter
`apps/<app>/`. In a `--standalone`, run `ferris dev` and `ferris build` inside
the app, without `--app`. The full walkthrough, with migration and site, is in
[quick start](/getting-started/inicio-rapido/).

:::tip Sessions without a signing secret
The configuration the scaffold writes needs no session secret: `serve`, `run`
and `dev` use `tower-sessions` over `tab_session_store` and a `ferris_session`
cookie (or `__Host-ferris_session` when TLS is on or `external_url` is HTTPS).
Sessions survive a restart because they live in the database, not in a signed
token.
:::

:::tip If rustup lacks the target
If `wasm32-wasip3` is not installed in the project's toolchain, `ferris new`
warns about it when it finishes. Add it with `rustup target add wasm32-wasip3`
before building. The p3 surface of `wasmtime-wasi` 49 is experimental and
incomplete; see [asynchrony and threads](/apps/async-y-hilos/).
:::

## What it does not do

- It does not create the database: it only writes the configuration; the SQLite
  file appears on first use.
- It does not migrate the schema: that is `ferris migrate`.
- It does not install the Desk dependencies or build it: the SPA bundle is the
  job of `ferris dev` or `make build` (Bun + Vite).
- It does not add the project to an existing workspace; `[workspace]` keeps it
  isolated on purpose.
