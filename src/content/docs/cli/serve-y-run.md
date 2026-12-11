---
title: ferris serve and ferris run
description: Roles by flags or configuration, per-site boot, the --all-sites Host dispatcher and feature gating.
---

Both commands start **the same server**: a single port serving API, Desk SPA,
public CMS, realtime and the background roles. The difference is where the roles
come from.

The `web` role serves the `ferris-desk-web/dist` bundle (`index.html`, `assets/`
and `pkg/*.wasm`). The directory is resolved in this order: `FERRIS_DESK_DIR`,
`./desk`, the workspace checkout. If there is no bundle, the API starts anyway
and the log warns; the browser routes stay 404 until it is built.

| | `ferris serve` | `ferris run` |
|---|---|---|
| Roles | Flags (`--api`, `--web`, …), `--all`, or `server.roles` if there are no flags. | `server.roles` from the configuration. |
| Host and port | `--host` / `--port`, with `0.0.0.0:8000` by default. | `server.host` / `server.port`. |
| Site | `--site <name>` or `--all-sites`. | `--site <name>`. |

## `ferris serve`

```bash
ferris serve [--host HOST] [-p PORT] [--api] [--web] [--realtime]
             [--worker] [--scheduler] [--all] [--cors-origin ORIGIN]...
             [--site NAME | --all-sites]
```

| Flag | Effect |
|---|---|
| `--host <HOST>` | Listen address; `0.0.0.0` by default. |
| `-p`, `--port <PORT>` | Port; `8000` by default. |
| `--api` | REST routes `/api/*`. |
| `--web` | Desk SPA (static bundle in `ferris-desk-web/dist`; no server rendering). |
| `--realtime` | socket.io on the same port. |
| `--worker` | Background workers (email queue, WIT apps). |
| `--scheduler` | Periodic job scheduler. |
| `--all` | All compiled roles. |
| `--cors-origin <ORIGIN>` | Allowed origin for CORS. Repeatable. |
| `--site <NAME>` | Serves one `sites/<name>/` instance. |
| `--all-sites` | Serves all enabled sites and dispatches by `Host`. It does not combine with `--site` or `--tenant`. |

Without any role flag, `serve` uses `[server] roles` from the file, just like
`ferris run`. It only fails if there is no list in the configuration either:

```text
no roles selected: pass --all, one of --api/--web/--realtime/--worker/--scheduler,
or list them in [server] roles
```

`--cors-origin` adds the origin to the file's list and **enables** CORS: passing
at least one implies `enable_cors = true`. There is no wildcard mode; a `*` in
the list is ignored with a server warning.

## `ferris run`

`ferris run` does not accept role flags. It reads `server.roles` and uses
`server.host` and `server.port`:

```toml
[server]
host = "0.0.0.0"
port = 8000
roles = ["api", "web", "realtime"]
```

The valid names are `api`, `web`, `realtime`, `worker`, `scheduler` and `all`,
case-insensitively. An unknown name is an error that lists the accepted ones. An
empty list is also an error, because a server without roles answers everything
with a process that looks alive.

With `config/ferris.toml` absent, the defaults include `roles = ["all"]`, so
`ferris run` without a file tries to start all roles.

## Serving a site

```bash
ferris serve --site erp.example.com
ferris run   --site erp.example.com
ferris dev   --site erp.example.com
```

`--site` rewrites the process's data paths **before** building any pool:
database, files root, Redis, `[apps] enabled`, `apps.wasm_dir` (which becomes
`sites/<site>/plugins`, the instance scope) and the site's `[i18n]` policy. It
also installs its `host_name` in the `Host` allowlist: a request with another
`Host` gets `421 Misdirected Request`. A disabled site is rejected at boot.

Role flags remain optional: without them the file's are used, so
`ferris serve --site acme` is a complete command. `--site` and `--tenant` do not
combine; `--site` is the model with app instances.

## `--all-sites`: one port, one process per site

```bash
ferris serve --all-sites --port 8000
```

It brings up **all enabled sites**, each in a child process listening on loopback,
with a dispatcher in front that picks the child by the `Host` header. The schema
registry is global, so serving two sites in the same process would let the
DocTypes of one site's app shadow another's. The model is still **one process per
site**; what `--all-sites` adds is a single entry point.

- A `Host` that matches no site responds `421 Misdirected Request`, the same as a
  single-site process.
- The dispatcher reads the request header and **splices** the TCP connection with
  the chosen child. That is why HTTP/1.1 with keep-alive and WebSocket upgrades
  work without reimplementing a proxy: a connection stays bound to the site of
  its first `Host`.
- **TLS must terminate in front.** The dispatcher needs the `Host` in clear; a
  direct TLS `ClientHello` is rejected with `400` and a message saying so. Put the
  TLS terminator (proxy, load balancer or ingress) in front of this port.
- An HTTP/2 connection with *prior knowledge* is not dispatched: it does not
  carry the request in clear text the dispatcher knows how to read.
- Child ports are chosen free on `127.0.0.1`; the parent process starts them,
  waits for them to accept and terminates them on exit. A child that never
  listens fails the boot with its log.

For sites with independent databases and files on different machines, one
process per site with its own port and its own TLS terminator is still valid;
`--all-sites` is the convenience of a single origin.

## Gating: two layers that do not replace each other

Boot applies two different decisions:

1. **Compile time.** The binary only contains the subsystems it was compiled
   with. In a minimal CLI, `--web` cannot serve the Desk.
2. **Runtime.** `[features]` from the file overrides `--all` and `server.roles`:
   a `realtime = false` **removes** the role even if it was requested.

The real sequence is:

1. `features::validate` (inside `settings_for`) compares what the configuration
   asks for with what was compiled. An impossible request (for example
   `[features] print = true` in a binary without `print`) fails **before**
   creating the pool, with the message saying which `--features` must be
   recompiled.
2. `serve::start` opens the pool and publishes the apps from `[apps]`, unless the
   process already brings a store (that is the `ferris dev` case).
3. `Server::run` validates the matrix again from the server side, applies
   `gate_roles` —with a warning for each removed role— and, if none is left,
   fails:
   `every requested role was disabled by [features] or was not compiled into this binary…`.
   Then it validates the settings and serves.

A minimal build needs the configuration to say so: with
`--no-default-features --features api,web`, a file that leaves `realtime`, `jobs`,
`scheduler`, `email`, `files`, `print` or `report` as `true` does not boot. It is
deliberate; it is not "fixed" by relaxing the check.

:::caution `--all` adds no subsystems
`--all` selects all roles, but a role whose subsystem was not compiled (or which
`[features]` turned off) is discarded by `gate_roles` with a warning. On the
other hand, a `[features]` gate asking for something missing does prevent the
boot, because it is a request, not a permission.
:::

## Apps and plugins

Both commands publish the components from `apps.wasm_dir` before serving:

- in a bench, `wasm_dir = "apps"` and `apps/<app>/<app>.wasm` is published (the
  catalogue package);
- in a flat layout, `plugins/<app>.wasm` and `plugins/<app>/<app>.wasm` are valid;
  the flat file wins if both exist, so an old copy inside the world does not hide
  a recent build;
- `[apps] enabled = []` loads all the ones found; a list with a name without a
  file is a boot error, not a warning;
- the app name is the file's *stem*, hyphens included.

`ferris dev` does not go through this step: it already published the artifact it
just built.

## Examples

```bash
# API and Desk, on the default port
ferris serve --api --web

# the roles config/ferris.toml says
ferris serve

# everything, allowing the Desk from another origin
ferris serve --all --cors-origin https://desk.example.com

# API on 127.0.0.1:9000, without the Desk
ferris serve --api --host 127.0.0.1 --port 9000

# one site and all sites
ferris serve --site acme
ferris serve --all-sites --port 8000
```

:::note Persisted session
`serve` and `run` require no signing secret: the session is a cookie backed by
`tab_session_store` and managed by `tower-sessions` + `axum-login`. The cookie is
`__Host-ferris_session` when TLS is configured or `external_url` is `https://`,
and `ferris_session` over plain HTTP.
:::
