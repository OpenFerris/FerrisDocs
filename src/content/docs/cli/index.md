---
title: Command reference
description: The ferris binary, how to invoke it from Docker, its global flags, exit codes and commands.
---

`ferris` is the framework's CLI: a single binary, `ferris`, from the
`ferris-cli` package (the same version as `[workspace.package]`), which starts
the server, compiles WASM apps, migrates databases and diagnoses the project.
Everything in this section describes the behaviour of this repository's code
with the **Rust 1.100.0** toolchain.

## Canonical invocation

The repository is developed inside the `ferris` service of `compose.yaml`, which
mounts the checkout at `/workspace`. The way to run the CLI without installing
anything on the host is:

```bash
docker compose run --rm ferris cargo run -p ferris-cli -- <command>
```

For example:

```bash
docker compose run --rm ferris cargo run -p ferris-cli -- --version
docker compose run --rm ferris cargo run -p ferris-cli -- info
```

To repeat commands without recompiling, build the product once. `make build`
compiles the Desk, `ferris` and `ferris-appd`; `make bin` compiles only the two
binaries:

```bash
docker compose run --rm ferris make PROFILE=release bin
docker compose run --rm ferris /workspace/target/release/ferris --version
docker compose run --rm ferris /workspace/target/release/ferris-appd --help
```

The package is called `ferris-cli`, but the `[[bin]]` is called `ferris`; the
artifact is `/workspace/target/release/ferris`. `ferris-appd` must sit next to
the former (or in `FERRIS_APPD_BIN`): it is the process that hosts the apps whose
handlers the host detects.

## Project and working directory

Commands that operate on a project read the *bench* configuration: the loader
walks up from the current directory until it finds `config/ferris.toml`, so
`ferris build` and `ferris dev` work the same from the bench root or from
`apps/<app>/`. The bench is created with `ferris init` in an existing folder and
the available commands depend on where you are: `ferris --help` inside a site,
an app or an uninitialised folder shows different sets (see
[ferris init and context](/cli/init-y-contexto/)). A bench does **not** include
the CLI: its apps are WIT/WASM components the server hosts, and the CLI lives in
the framework installation, so you invoke it by path from the bench directory:

```bash
docker compose run --rm --workdir /workspace/bench \
  ferris /workspace/target/release/ferris doctor
```

Commands that open a port (`dev`, `serve`) need it published:

```bash
docker compose run --rm --service-ports --workdir /workspace/bench \
  ferris /workspace/target/release/ferris dev --app billing
```

`--service-ports` applies the mappings declared in `compose.yaml`; without it,
the container listens on its internal network but the host browser cannot reach
it.

`ferris new` and `ferris generate --what wit` copy
`ferris-wasm/wit/ferris.wit` from the framework root. That root is resolved, in
order, with `FERRIS_HOME`, the layout next to the executable
(`<prefix>/share/ferris`), `FERRIS_DATA_DIR`, the compile-time workspace layout
and, as a last resort, the copy of the WIT embedded in the binary, which is
extracted to a temporary directory.

## Commands

| Command | What it does |
|---|---|
| `ferris init` | Turns an existing folder into a bench (`config/`, `apps/`, `sites/`). |
| `ferris new` | Creates an app in `apps/<name>`; `--standalone` creates a single-app project outside a bench. |
| `ferris site` | Creates, queries, enables, migrates and deletes sites, and installs apps into them. |
| `ferris app` | Manages the global catalogue of apps. |
| `ferris dev` / `build` / `deploy` | Development, compilation and deployment of an app. |
| `ferris serve` / `run` | Serves the bench, a site (`--site`) or all of them (`--all-sites`). |
| `ferris migrate` / `backup` / `restore` | Work on the database and files of the site you are in, or of the bench. |
| `ferris doctor` / `info` / `config` | Diagnosis and configuration of the bench. |

## Global flags

| Flag | Effect |
|---|---|
| `-v`, `--verbose` | Raises the `ferris` log to `debug` and, in `ferris dev`, stops passing `--quiet` to `cargo`. |
| `-c`, `--config <FILE>` | Uses that configuration file. It must exist: otherwise the command fails with `ConfigError::NotFound`. |
| `-d`, `--dir <DIR>` | Project working directory. It must be a directory; otherwise the process exits with code 1. |

All three are `global = true`, so they work before or after the subcommand:

```bash
ferris --dir /srv/app doctor
ferris doctor --dir /srv/app
```

`--dir` is not the same as `ferris new`'s `--into`: `--dir` moves the process to
the project and makes every relative path (`Cargo.toml`, `config/`, `plugins/`,
`target/`) resolve there. `main` calls `set_current_dir` once, after loading the
configuration.

## How the configuration is discovered

`CliConfig::load` resolves the file like this:

1. `--config <FILE>`: used as is; if it does not exist, it is an error.
2. `--dir <DIR>`: walks up from `<DIR>` until it finds `config/ferris.toml`.
3. No flags: the same, walking up from the current directory.

Without `--config`, the root it finds becomes the *bench root*: the directory
containing `config/ferris.toml`, `apps/` and `sites/`. That is why a command run
inside `apps/billing/` still reads the bench configuration and writes to the
right catalogue. With `--config`, the bench root is the parent of the `config/`
directory holding the file, or the current directory if the file does not live
in a `config/`.

If the file does not exist and it was not explicitly requested, the command
starts with the defaults and applies environment variables; that is not an
error. The environment *overrides* are always applied on top of the loaded file
(`DATABASE_URL`, `REDIS_URL`, `SERVER_HOST`, `SERVER_PORT`, `FERRIS_REALTIME`,
`FERRIS_UNLOCK_SOURCE`, `FERRIS_TLS_*`, `FERRIS_CA_*`, …).

Two checks happen on every boot, for any command:

- the password and MFA policy is validated when `[auth]` is loaded;
- a malformed `[secrets] key` is fatal, because nothing written in that run could
  be decrypted afterwards.

## Output, logging and exit codes

The log filter is built as `ferris=<level>,warn`: `info` by default, `debug`
with `--verbose`, and `warn` for the rest of the crates. `RUST_LOG` is **not**
read; the level is changed with `--verbose`. `ferris dev` starts the server
in-process and serves the SPA bundle built with Bun; it does not delegate to a
second development server.

| Code | When |
|---|---|
| `0` | The command finished successfully. |
| `1` | The command returned an error; `Command failed: …` is printed and it exits. |
| `2` | Clap argument error (unknown flag, missing value). With no arguments the help is printed. |

`ferris shell <command…>` is the exception: if the inner command fails, the CLI
returns its own error with code 1, not the child's code.

## Commands

| Command | What it does | When to use it |
|---|---|---|
| [`ferris new`](/cli/new/) | Creates a bench (`apps/` + `config/` + `sites/`) or a `--standalone` app. | Starting a project. |
| [`ferris dev`](/cli/dev/) | Development server with API, Desk and realtime, plus plugin reload. | Programming the app. |
| [`ferris serve`](/cli/serve-y-run/) | Server with roles from flags, `--site` or `--all-sites`. | Starting a specific instance. |
| [`ferris run`](/cli/serve-y-run/) | Server with the roles from `server.roles`. | Starting with the project configuration. |
| [`ferris build`](/cli/build-y-deploy/) | Compiles the component and writes the catalogue package into `apps/<app>/`. | Publishing the artifact. |
| [`ferris deploy`](/cli/build-y-deploy/) | Docker, Kubernetes, binary or serverless (not implemented). | Deploying the artifact. |
| [`ferris app`](/cli/app/) | Installs, lists, enables and removes apps from the `apps/` catalogue. | Managing the global catalogue. |
| [`ferris migrate`](/cli/migrate/) | Schema migrations and plugin-world customizations. | Preparing or updating the database. |
| [`ferris generate`](/cli/generate/) | WIT, `schema.json`, TypeScript types and Typst templates. | Syncing derived artifacts. |
| [`ferris tenant`](/cli/tenant/) | Creating, deleting and migrating tenants. | Multi-tenancy. |
| [`ferris shell`](/cli/shell-benchmark/) | REPL or subcommand passthrough. | Chaining without leaving the CLI. |
| [`ferris benchmark`](/cli/shell-benchmark/) | API, database, realtime, jobs and print. | Measuring before optimising. |
| [`ferris info`](/cli/info-doctor-config/) | Version, compiled features, toolchain and project. | Attaching to an issue. |
| [`ferris doctor`](/cli/info-doctor-config/) | Health checks, with the feature matrix as critical. | Diagnosing a failed boot. |
| [`ferris config`](/cli/info-doctor-config/) | `show`/`set`/`get`/`reset`/`edit` with sensitive keys redacted. | Adjusting `config/ferris.toml`. |
| [`ferris role-permissions`](/cli/role-permissions/) | Reads and writes `DocPerm` rows in the database. | Permissions per role and DocType. |

## Availability according to Cargo features

`dev`, `build`, `deploy` and `app` only exist if the CLI was compiled with the
`wasm` feature (it is in the default set). A minimal build
(`--no-default-features --features api`) does not offer them, and
`serve`/`run`/`doctor` reply with the feature matrix that was actually compiled.
See [compile-time features](/configuracion/features/) for the full set.

:::tip[Building the binary with other gates]
```bash
docker compose run --rm ferris \
  cargo build -p ferris-cli --release --features full
```
The resulting binary is still `/workspace/target/release/ferris`; `full` adds all
subsystems.
:::
