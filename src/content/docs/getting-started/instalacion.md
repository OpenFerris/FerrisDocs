---
title: Installation
description: Requirements for Ferris 0.5.0 and how to prepare the development environment with Docker and Docker Compose.
---

Ferris has no installer or bootstrap script: it is compiled from the two
repositories with Cargo and the resulting binary is called `ferris`. The
canonical environment is a **Docker** container that already ships Rust, Bun, the
WebAssembly targets and the component tools, so the same checkout compiles the
same way on Linux, macOS and Windows.

## Requirements

| Requirement | Version | What for |
|---|---|---|
| Docker Engine | 24 or higher | Building and running the development image |
| Docker Compose | v2 (`docker compose`) | Orchestrating `ferris`, PostgreSQL and Redis |
| Git | 2.x | Cloning the repository |
| Disk | several GB free | Image, dependencies and `target/` |
| Node.js | 22.23.4 or higher | **Optional**: only for the docs site outside Docker |

There is no need to install Rust, Bun or Node on the host: the `Dockerfile`
leaves them inside the image. The first start does not need an external database
either, because the `ferris new` scaffold uses SQLite.

## What the image includes

The `ferris-dev` image starts from `rust:1.100.0-bookworm` and copies Bun from an
`oven/bun:1.4.5-slim` stage. On that base it installs:

| Tool | Version / value | What for |
|---|---|---|
| `rustc` and `cargo` | **1.100.0** (pin from `rust-toolchain.toml`) | Compiling the workspace and the CLI |
| Bun | **1.4.5** | Desk dependencies, typecheck, tests and build; repo scripts |
| Target | `wasm32-unknown-unknown` | Desk `pkg/*.wasm` (`form` and `list`) |
| Target | `wasm32-wasip3` | App component hosted by `ferris dev` (new in 0.4.0) |
| Target | `wasm32-wasip2` | Legacy component of an app older than 0.4.0 |
| `wasm-bindgen` | **0.2.130** | Generating the JS glue of `pkg/*.wasm` |
| `wasm-tools` | 1.263.0 | Componentizing the app's wasm module |
| System | `build-essential`, `pkg-config`, `libsqlite3-dev`, `libssl-dev`, `sqlite3` | Linking the workspace |

`libssl-dev` is only for the development tools; the application uses `rustls`.
The image does **not** install Node for the Desk: the Desk is built with Bun and
its lockfile is `bun.lock`.

## Clone and build

Ferris is split across two Rust repositories that must be **siblings**:
`FerrisFramework` (Desk, verticals, server and CLI) references `FerrisCore`
(minimal base) with `../../FerrisCore/ferris-*` paths.

```bash
mkdir ferris && cd ferris
git clone https://github.com/OpenFerris/FerrisFramework.git
git clone https://github.com/OpenFerris/FerrisCore.git
cd FerrisFramework
docker compose build
```

The documentation lives in a third repository,
[`FerrisDocs`](https://github.com/OpenFerris/FerrisDocs), and is built with
Node/Astro without depending on either of the two Rust checkouts.

`docker compose build` builds the `ferris-dev` image from the `Dockerfile`. The
first time it takes several minutes because it installs `wasm-bindgen-cli`,
`wasm-tools` and the system dependencies; the following times reuse the layers.

The `ferris` service mounts `FerrisFramework` at `/workspace` and `FerrisCore` at
`/FerrisCore`, so host changes are visible instantly inside the container and the
`../../FerrisCore/...` paths resolve.

## Open a shell

```bash
docker compose run --rm ferris bash
```

`--rm` deletes the container on exit; the repository and `target/` remain on the
host because they are mounted. For a one-off command the shell is not needed:

```bash
docker compose run --rm ferris cargo check -p ferris-desk-core
docker compose run --rm ferris cargo run -p ferris-cli -- --version
```

## Sanity check

```bash
docker compose run --rm ferris bash -lc \
  'rustc -V && cargo -V && bun --version'
```

It must print `1.100.0` for `rustc` and `cargo`, and the Bun version
(`1.4.5`). If `cargo -V` prints anything else, you are using an old image:
rebuild with `docker compose build`.

Also check the targets and the tools:

```bash
docker compose run --rm ferris rustup target list --installed
docker compose run --rm ferris bash -lc \
  'wasm-bindgen --version && wasm-tools --version'
```

The first command must list `wasm32-unknown-unknown`, `wasm32-wasip3` and
`wasm32-wasip2`. The second must answer with `wasm-bindgen 0.2.130` and the
`wasm-tools` version.

:::tip[An alias so you do not repeat yourself]
```bash
dc() { docker compose run --rm ferris "$@"; }
dc cargo check -p ferris-document
dc bun --version
```
Commands that open a port also need to publish it; see
[quick start](/getting-started/inicio-rapido/).
:::

## PostgreSQL and Redis

SQLite is enough for the minimal path. If you are going to use PostgreSQL or
Redis, the services are already declared in `compose.yaml`:

```bash
docker compose up -d postgres redis
docker compose ps
```

| Service | Development credentials | Host port |
|---|---|---|
| `postgres` | user `ferris`, password `ferris`, database `ferris` | `127.0.0.1:5432` |
| `redis` | no authentication (development only) | `127.0.0.1:6379` |

From the `ferris` container, the connection host is the service name:
`postgres://ferris:ferris@postgres:5432/ferris` and `redis://redis:6379`. From
the host it is `localhost`. Both services have a `healthcheck`, so
`docker compose ps` shows `healthy` when they are ready.

To point the application at PostgreSQL without editing `config/ferris.toml`,
export `DATABASE_URL` in the service or pass it to the command that starts the
project. For example, once you have the `billing` from
[quick start](/getting-started/inicio-rapido/):

```bash
docker compose run --rm --workdir /workspace/bench \
  -e DATABASE_URL=postgres://ferris:ferris@postgres:5432/ferris \
  ferris /workspace/target/release/ferris migrate
```

You can check connectivity without a project:

```bash
docker compose exec postgres psql -U ferris -d ferris -c 'select 1'
```

## Volumes and permissions

The repository is mounted as a *bind mount* (`.:/workspace`), it is not copied
into the image. That keeps your files and your `target/` on the host, but it
means the container user's UID must match yours on Linux, or the files will
appear with a different owner.

The `USER_ID` and `GROUP_ID` build arguments exist for that. Compose reads them
from the environment (or from a local `.env`, which is in `.gitignore`):

```bash
printf 'USER_ID=%s\nGROUP_ID=%s\n' "$(id -u)" "$(id -g)" > .env
docker compose build
# or, from the repository root, which reads the checkout owner:
make image
```

On Docker Desktop (macOS and Windows) Docker itself translates owners; the
default values `1000` are usually correct.

:::caution[Do not mix users]
If you run a command as `root` inside the container, `target/` and the repository
are left with files your host user cannot overwrite. In rootless
Podman/Distrobox, `root` inside the container maps to a **subuid** (for example
`100000`), not to your user. Always use the image's default user (`ferris`) or,
in `rust_env`, `distrobox enter` / `podman exec -u 1000`. The Ferris Makefile
rejects a UID/GID different from the checkout owner.
:::

## Without Docker

Docker is the supported path and the only one that guarantees the exact
versions. If you cannot use it, you need to reproduce the image by hand:

```bash
rustup toolchain install 1.100.0 --profile minimal \
  --component rustfmt clippy rust-analyzer \
  --target wasm32-unknown-unknown wasm32-wasip3 wasm32-wasip2
cargo install wasm-bindgen-cli --version 0.2.130 --locked
cargo install wasm-tools --version 1.263.0 --locked
```

You also need **Bun 1.4.5** (`bun --version`), `build-essential`,
`pkg-config`, `libsqlite3-dev` and `libssl-dev`. The Desk does not need Node:
`bun install --frozen-lockfile` and `bun run build` are enough. This path is not
covered by the documentation or by CI; if something fails because of a different
version, the first step is to go back to Docker.

## Next step

With the image built and the sanity check green, create a project and start it:

→ [Quick start](/getting-started/inicio-rapido/)
