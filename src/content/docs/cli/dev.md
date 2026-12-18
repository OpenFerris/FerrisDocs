---
title: ferris dev
description: Development server with API, Desk SPA and realtime on a single port, with app and SPA bundle reload.
---

`ferris dev` starts API, Desk SPA and realtime on one port and reloads the app
when its sources change. It must run in a **bench** or inside an app (with
`Cargo.toml` and `wit/ferris.wit`); from the bench root you have to name the app
with `--app`, unless `apps/` contains exactly one.

The scaffold contract is `ferris:framework@0.5.0`: the nine exports and the 62
imported functions are `async fn`, the bodies of `request`/`response` are
`stream<u8>` and the default target is `wasm32-wasip3`. See
[asynchrony and threads](/apps/async-y-hilos/).

```bash
ferris dev [--app NAME] [--site NAME] [--host HOST] [--port PORT] [--open]
```

| Flag | Default | Effect |
|---|---|---|
| `--app <NAME>` | the only app in `apps/`, or the current directory | App that is built and served. |
| `--host <HOST>` | `0.0.0.0` | Listen address. |
| `-p`, `--port <PORT>` | `8000` | Single port for API, Desk and realtime. |
| `--open` | off | Opens `http://<host>:<port>` in the browser after ~1.2 s. |
| `--site <NAME>` | — | Serves that site: its database, files, Redis and apps. |

## The `ferris dev` cycle

1. Resolves the app before touching the working directory: `--app <name>` (or
   the only app in `apps/`) moves the process into `apps/<app>/`, so that the
   build, the watcher and the SPA bundle see the same crate.
2. Builds the component with `cargo build --target <target> --profile dev` and
   looks for it in `target/<target>/debug/<crate>.wasm` (the crate name turns
   `-` into `_`). `<target>` is `wasm32-wasip3` for a new app and
   `wasm32-wasip2` for one that declares it in `.cargo/config.toml`; the full
   resolution —declaration, toolchain pin, existing artifact and default— is in
   [`ferris build`](/cli/build-y-deploy/). The scaffold sets
   `[profile.dev] opt-level = 1`, so the development profile compiles with
   minimal optimisation. `ferris dev` adds `CARGO_PROFILE_DEV_DEBUG=0`: the dev
   component carries no DWARF unless `[wasm] backtraces = true`. That is the
   difference between a ~42 MB wasm and a ~9 MB one in a large app, and the host
   and the worker hold less memory.
3. Ensures the SPA bundle (`ferris-desk-web/dist`). If it is missing, it tries to
   generate the wasm artifacts (`scripts/build-wasm.sh`) and builds it with Bun
   (`bun install --frozen-lockfile` and `bun run build`); the server serves it on
   the same port, so the URL the command prints is the Desk. A missing
   `wasm-bindgen` is a warning, not a failure: the SPA starts and explains that
   the engine is missing. A Bun failure does stop the boot.
4. Pins the `api`, `web` and `realtime` roles — the file's `server.roles` is not
   used in development — and builds the settings with the database and session
   from `config/ferris.toml`.
5. Seeds a development operator if the user table is empty.
6. Mirrors the app's durable `world/` into its runtime world and publishes the
   component through the same path as `ferris serve`. In a standalone app the
   runtime world is `plugins/<app>/` (or `<wasm_dir>/<app>/`); in a bench it is
   `<bench>/plugins/<app>/` so the source `apps/<app>/world/` is never duplicated;
   in a site, `sites/<site>/plugins/<app>/`.
7. Watches `src/`, `wit/`, `Cargo.toml`, `Cargo.lock` and `world/`; on every
   change it waits for 250 ms of silence and rebuilds/reapplies once. Only
   `.rs`, `.wit`, `.toml`, `.json`, `.md` and `.lock` files that are not editor
   temporary files count. A change in `world/` (doctypes, fixtures, hooks,
   locales, docperm, grants, scripts or `plugin.toml`) is mirrored into the
   runtime world and reapplied; the i18n catalogues are reloaded in place.

The server sets `dev = true`: `index.html` and the Desk assets are served without
caching while the bundle is rebuilt.

:::caution Seeded operator
In development `admin@local` is created with the password `ferrisAdmin123` and
the role `System Manager`. It is convenient for the local Desk and **must not**
survive into production: change the password or do not reuse that database.
:::

## Frontend in hot mode

`ferris dev` does not run Vite: it serves the built bundle. To reload the
frontend while editing components, start the Vite server in parallel, which
proxies `/api` to the `ferris dev` port (`8000` by default):

```bash
# terminal 1
ferris dev --app billing

# terminal 2
cd ferris-desk-web
FERRIS_API=http://127.0.0.1:8000 bun run dev   # http://127.0.0.1:5173
```

`FERRIS_API` is the Vite proxy target; change it if `ferris dev` uses another
port. In that terminal, Vite serves `/pkg/` from the repository's `pkg/` and
returns 404 if the wasm artifacts have not been built. The production build of
the bundle is `bun run build` (`typecheck` + `vite build`).

:::tip Memory in large apps
The `ferris`/`ferris-appd` binary in **debug** carries quite a lot of code; for a
low-consumption development server use a **release** binary (in the repo,
`make dev-release`). The host releases the instance of apps with handlers; the
worker is still the owner of the guest's memory.
:::

## What it does not reload

- Changes to `config/ferris.toml`: the process has to be restarted.
- Migrations: `ferris migrate` is a separate command.
- Changes to the Desk sources (`ferris-desk-web/src`): use `bun run dev` (Vite)
  to see them live, or `bun run build` for the served bundle.
- Changes to the `ferris-*` crates: they require rebuilding the CLI.

:::tip Project in another directory
`ferris --dir /srv/bench/apps/billing dev` works the same way: the CLI places
itself in the project before detecting it, so `Cargo.toml`, `wit/` and the world
resolve there. From the root of a bench with several apps, use `--app`.
:::
