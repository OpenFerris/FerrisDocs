---
title: Quick start
description: Create a bench with ferris new, start the app with ferris dev, publish the package and serve a site with ferris serve --site.
---

This page walks the minimal path: a new bench, its app, the migration, the first
login and a site that serves that app. All commands run inside the `ferris`
service of `compose.yaml`, which mounts the repository at `/workspace`. If you do
not have the image yet, start with [installation](/getting-started/instalacion/).

## 1. Build the product once

```bash
docker compose run --rm ferris make PROFILE=release build
```

`make build` compiles the Desk SPA, the `ferris` binary and `ferris-appd` (the
worker for apps isolated in their own process). The artifacts are left under the
checkout's `target/` (the Makefile prints the exact paths), also visible on the
host. The CLI is not installed inside each app: it is invoked by absolute path
from the bench directory. The first build takes several minutes and uses the
image's **1.100.0** toolchain.

## 2. Initialize the bench and create the app

The working directory **is** the bench. First `ferris init` creates the structure
in an existing folder (configuration, `apps/`, `sites/`), and then `ferris new`
adds the app under `apps/`:

```bash
mkdir -p bench
docker compose run --rm --workdir /workspace/bench \
  ferris /workspace/target/release/ferris init
docker compose run --rm --workdir /workspace/bench \
  ferris /workspace/target/release/ferris new billing
```

```text
bench/
├── config/ferris.toml     # a single configuration for apps and sites
├── apps/
│   └── billing/           # the WIT/WASM crate
└── sites/
    └── common_site_config.json
```

`ferris init` deletes nothing and refuses to run if a bench already exists.
`ferris new` is atomic: if a step fails, it deletes what it had created. It
rejects names that do not start with an ASCII letter or that contain anything
other than letters, digits, `-` and `_`, and it fails if the destination already
exists. If you need a self-contained app outside a bench (`./billing/` with its
own configuration), use `ferris new billing --standalone`; it is explained in
[ferris new](/cli/new/).

The available commands depend on where you are: the bench root, a site or an
app. [ferris init and context](/cli/init-y-contexto/) sums it up in a table.

## 3. Review `config/ferris.toml`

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
wasm_dir = "apps"        # the global catalogue
enabled = []

[i18n]
default_locale = "en"
supported = ["en", "es"]
```

`wasm_dir = "apps"` is what turns the bench into a catalogue: `ferris build`
publishes the package into `apps/<app>/` and `ferris site install-app` copies it
to a site. For PostgreSQL, change the block and start the `postgres` service;
`host = "postgres"` works because both containers share the Compose network.

## 4. Migrate

```bash
docker compose run --rm --workdir /workspace/bench \
  ferris /workspace/target/release/ferris migrate
```

It applies the framework migrations against `ferris.db` and the customizations
that each enabled app exports in its world. To see it before applying it:

```bash
docker compose run --rm --workdir /workspace/bench \
  ferris /workspace/target/release/ferris migrate --dry-run
```

## 5. Start in development

From the bench root, with `--app`:

```bash
docker compose run --rm --service-ports --workdir /workspace/bench \
  ferris /workspace/target/release/ferris dev --app billing
```

With a single app under `apps/` the flag is optional; with several it is
mandatory (or you enter `apps/<app>/` and run `ferris dev` there). The command
compiles to `wasm32-wasip3`, serves the API, the Desk SPA and realtime on port
8000 and reloads the app when its sources change. `--service-ports` publishes
`8000` and `4321` on the host.

If `ferris-desk-web/dist` does not exist, `ferris dev` builds the bundle with Bun
(`bun install --frozen-lockfile` and `bun run build`); if Bun is not available,
it fails with a message that says how to generate it. In development the Desk's
`index.html` and assets are served without cache.

The first run needs network access if dependencies are missing from the Cargo
cache. `Ctrl+C` stops the server.

## 6. Log in

`ferris dev` creates, if the users table is empty, the account:

```text
email:    admin@local
password: ferrisAdmin123
rol:      System Manager
```

The seed is idempotent and **it is a development credential**: change it as soon
as you leave the local environment. Open:

- Desk: `http://localhost:8000/desk`
- Login: `http://localhost:8000/login`
- Health: `http://localhost:8000/health`
- App descriptor: `http://localhost:8000/plugins/billing`

Login is a `POST /api/auth/login` that opens a cookie session and returns the
CSRF token in `X-CSRF-Token`. The Desk does it for you; to call the API by hand,
read [authentication](/api/autenticacion/).

## 7. Publish and serve a site

The build writes two artifacts: the flat component at
`apps/billing/plugins/billing.wasm` and the **catalogue package** at
`apps/billing/billing.wasm` with `plugin.toml`, `world/` and `assets/`.

```bash
ferris build --app billing
```

A site receives a **copy** of the package and fixes its version in
`site_config.json`; replacing the catalogue does not change what an
already-installed site serves.

```bash
docker compose run --rm --service-ports --workdir /workspace/bench \
  ferris bash
```

Inside the container, at the bench root:

```bash
export FERRIS=/workspace/target/release/ferris
export FERRIS_ADMIN_PASSWORD='cambia-esta-clave'

$FERRIS build --app billing
$FERRIS site new acme --host acme.localhost --db-type sqlite \
  --admin-email admin@acme.local
$FERRIS site install-app billing --site acme
$FERRIS site migrate --site acme
$FERRIS site info acme               # includes versions: billing=0.1.0
$FERRIS serve --site acme            # without role flags: uses [server] roles
```

Enter `http://acme.localhost:8000/desk` with `admin@acme.local` and the password
you exported. A different `Host` receives `421 Misdirected Request`.

To serve every enabled site from a single port and dispatch by `Host`:

```bash
$FERRIS serve --all-sites --port 8000
```

The limits of that dispatcher (TLS in front, HTTP/1.1 and WebSocket) are in
[ferris serve and run](/cli/serve-y-run/).

## 8. Check the installation

With the server stopped or in another terminal:

```bash
docker compose run --rm --workdir /workspace/bench \
  ferris /workspace/target/release/ferris doctor
```

`doctor` validates the toolchain, the bench or app layout, the configuration, the
feature matrix, the WASM resource policy, the worker stack, the database
(including the multi-writer SQLite warning), Redis, secrets, migrations, the wasm
target and, inside an app, that `wit/ferris.wit` matches the host version. A
critical failure returns a non-zero code, so it is useful in CI.

## 9. Next step

The scaffold declares a `Task` DocType with three fields (`subject`, `status`,
`due_date`) in `world/doctypes/Task.json`. To understand it and declare yours:

→ [Your first DocType](/getting-started/primer-doctype/)

:::tip[What to look at if something fails]
- `no roles selected` → the file does not define `[server] roles` and you did not
  pass any role flag.
- `invalid config value for [features]` → your binary does not compile that
  subsystem; rebuild with the feature or turn the gate off.
- `Project structure` or `WIT version` in red → `doctor` requires `apps/` +
  `sites/` at the bench root, or `src/` + `wit/ferris.wit` inside the app.
- The page does not load at `localhost:8000` → the container did not publish the
  port; repeat the start with `--service-ports` or `-p 8000:8000`.
:::
