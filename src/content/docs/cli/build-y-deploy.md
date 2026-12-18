---
title: ferris build and ferris deploy
description: Compiles the component, writes the catalogue package into apps/<app>/ and what each deployment target copies.
---

`ferris build` produces the deployable artifact of an app: a WASM component and,
in a bench, the **catalogue package** a site can install. `ferris deploy`
packages it or copies it to the target you choose. Neither one compiles the
Ferris server: the app is a guest, and the process hosting it is the `ferris`
binary of the installation.

## `ferris build`

```bash
ferris build [--app NAME] [-p PROFILE] [-o OUT_DIR]
```

| Flag | Default | Effect |
|---|---|---|
| `--app <NAME>` | the only app in `apps/`, or the current directory | App to build when the command runs at the bench root. |
| `-p`, `--profile <PROFILE>` | `release` | Cargo profile. `dev` writes to `target/.../debug/`. |
| `-o`, `--out-dir <DIR>` | none | Copies the component and the project assets to that directory. |

The `ferris new` scaffold sets `[profile.dev] opt-level = 1`, so a
`--profile dev` build does not compile the component unoptimised. `ferris build`
also compiles the `dev` profile with `CARGO_PROFILE_DEV_DEBUG=0` (no DWARF)
unless `[wasm] backtraces = true`; a development component without symbols
weighs much less and the host/worker hold all of it. `ferris build` does not
change the profile: it uses the one you ask for.

The command resolves the app and runs:

1. `cargo build --target <target> --profile <profile>` in `apps/<app>/` (or the
   current directory). The target is chosen in this order: the app's
   `[build] target` in `.cargo/config.toml`; a single component target in its
   `rust-toolchain.toml`; an artifact that already exists under `target/`; and,
   if there is none, `wasm32-wasip3`. An app older than `0.4.0` that declares
   `wasm32-wasip2` still builds there: the declaration wins.
2. Locates the compiled module at `target/<target>/<folder>/<crate>.wasm` —
   `target/wasm32-wasip3/release/…` for a new app, `target/wasm32-wasip2/…` for
   a legacy one. The folder is `debug` for the `dev` profile and the profile
   name otherwise; the file uses the crate name, so `mi-app` produces
   `mi_app.wasm`.
3. Passes it through the `ferris-wasm` pipeline to guarantee it is a
   **component**, not a plain module.
4. Writes `plugins/<package>.wasm` inside the app, this time with the package
   name and its hyphens: `apps/mi-app/plugins/mi-app.wasm`.
5. Writes the catalogue package next to the sources:

```text
apps/mi-app/
├── mi-app.wasm      # the component
├── plugin.toml      # generated from world/plugin.toml (name + version + [config])
├── world/           # durable metadata source + package template
└── assets/          # UI assets
```

`world/` is the single durable source and is packaged as-is. The package-root
`plugin.toml` is regenerated from `world/plugin.toml` (which gets
`name`/`version` defaults if it does not exist yet); metadata next to the
sources is never read or copied. The package is exactly what `ferris site
install-app mi-app --site <site>` copies.

A new app produces a component of the `ferris:framework@0.5.0` contract for
`wasm32-wasip3`; in that contract the nine exports and the 62 imported functions
are `async func`, and the bodies of `request`/`response` are `stream<u8>`. The
build converts none of that: if the component declares another contract, the
host does not instantiate it. The p3 surface of `wasmtime-wasi` 49 is
experimental and incomplete. A legacy app that declares `wasm32-wasip2` is
packaged the same way, from its own target. See
[asynchrony and threads](/apps/async-y-hilos/).

```bash
# release, catalogue package under apps/
ferris build --app billing

# dev profile, into a staging folder with config and static
ferris build --app billing --profile dev --out-dir /srv/staging/billing
```

With `--out-dir`, besides the component, the assets that exist are copied:

```text
<out-dir>/
├── <package>.wasm
├── config/        # if the project has it
├── static/        # if it exists
└── templates/     # if it exists
```

Neither `target/` nor the Desk bundle is copied (`ferris-desk-web/dist`: the
server serves it, not the app). A native binary would only be copied if it
existed, and a `cdylib` crate for a component target (`wasm32-wasip3` or
`wasm32-wasip2`) does not generate one: the command says so instead of inventing
a file.

:::note The plugin name is the identity
`<package>.wasm` is published as app `<package>` (the *stem* with hyphens). If
you rename the package in `Cargo.toml`, the file and the name the server loads
it by change together.
:::

## `ferris deploy`

```bash
ferris deploy [-t TARGET] [-e ENV] [--skip-build] [--to DIR] [--registry REG]
```

| Flag | Default | Effect |
|---|---|---|
| `-t`, `--target` | `docker` | `docker`, `kubernetes`, `serverless` or `binary`. |
| `-e`, `--env <ENV>` | `production` | Image tag, k8s namespace or directory name. |
| `--skip-build` | off | Does not rebuild; uses the existing `plugins/<app>.wasm`. |
| `--to <DIR>` | — | Destination directory for `--target binary`. |
| `--registry <REG>` | — | Registry to tag and push the image to. |

Unless `--skip-build` is given, it first runs the equivalent of
`ferris build --profile release`. The command operates on an **app directory**:
from the bench root it enters `apps/<app>/` (or uses `--dir`). To publish into a
bench's catalogue, the command is `ferris build` + `ferris site install-app`,
not `deploy`.

### `--target docker`

- Requires a `Dockerfile` in the project. The command does **not** generate it:
  the image needs the server binary and the plugin, and the command cannot
  invent that recipe.
- **Without** `--registry` it does not run `docker build`: it reports the tag
  `ferris-app:<env>` and exits. This is the "local tag only" mode.
- **With** `--registry`, it runs `docker build -t ferris-app:<env> .`,
  `docker tag ferris-app:<env> <registry>/ferris-app:<env>` and
  `docker push <registry>/ferris-app:<env>`.

```bash
ferris deploy --target docker --env staging \
  --registry registry.example.com/team
```

### `--target kubernetes`

It checks the client with `kubectl version --client`, requires a `k8s/`
directory with the manifests and applies `kubectl apply -f k8s/ -n <env>`. It
does not render templates or create the namespace: the manifests must exist and
be valid.

### `--target serverless`

It is not implemented and fails on purpose:

```text
--target serverless is not implemented. `ferris deploy` knows how to build an
image with docker, apply k8s/ manifests, or copy the plugin to a directory; a
serverless deployment needs a provider and an adapter that do not exist yet.
```

### `--target binary`

Copies the plugin and the configuration to a directory: `--to <DIR>` if given,
otherwise `/opt/ferris/<env>`.

- The plugin ends up at `<dir>/plugins/<app>.wasm` and `config/` is copied next
  to it.
- `--env` is a name, not a path: it must be a single segment without `/`, `\` or
  `..`, because it is concatenated to `/opt/ferris/`. For a real path, use
  `--to`.
- `/opt` requires root permissions; the error says so and suggests `--to`.

```bash
ferris deploy --target binary --env staging --to /srv/billing
```

:::caution What is deployed is the plugin, not the running app
When it finishes, `deploy` reminds you: the plugin is not a program. You have to
run the Ferris server pointing at that directory, with `plugins/` next to the
configuration and `[apps] wasm_dir = "plugins"`. `deploy` does not copy the
server binary, does not run migrations and does not start anything.
:::

## What is out of scope

- Building or versioning the Ferris **server** image.
- Generating `Dockerfile`, Kubernetes manifests or a serverless adapter.
- Applying migrations or customizations: that is
  [`ferris migrate`](/cli/migrate/).
- Publishing the Desk SPA bundle; the framework builds and serves it, not the
  app deployment.

For the full deployment, see [deployment](/operaciones/despliegue/).
