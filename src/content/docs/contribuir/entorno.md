---
title: Development environment
description: How the Docker image is built, what Compose mounts, the devcontainer, and how to diagnose or clean the environment.
---

The Ferris environment is a Docker image built from the root `Dockerfile` and
orchestrated by `compose.yaml`. This page explains what is inside, why it is split
into stages and what to do when something does not fit. For daily use,
[installation](/getting-started/instalacion/) and
[contributing](/contribuir/) are enough.

## The image, stage by stage

```text
oven/bun:1.4.5-slim        ──►  Bun binary only
                                      │
rust:1.100.0-bookworm      ──►  base + system + toolchain + Bun
                                      │
                                non-root user + /workspace
```

1. **`bun` stage.** Starts from `oven/bun:1.4.5-slim` only to copy
   `/usr/local/bin/bun` into the final image. Bun is the runtime and package
   manager of the Desk: `bun install`, `bun run typecheck`, `bun run test`,
   `bun run build` and the repository's `.mjs` scripts.
2. **Final stage.** Starts from `rust:1.100.0-bookworm`, which already brings
   `rustup` and the **1.100.0** toolchain. It adds `build-essential`,
   `ca-certificates`, `curl`, `git`, `libsqlite3-dev`, `libssl-dev`, `pkg-config`
   and `sqlite3`.
3. **Targets.** `rustup target add wasm32-unknown-unknown wasm32-wasip3 wasm32-wasip2`:
   the first produces `pkg/desk_{form,list}.wasm`, `wasm32-wasip3` is the new app
   component and `wasm32-wasip2` keeps a legacy app compilable.
4. **Tools.** `wasm-bindgen-cli` **0.2.130** and `wasm-tools` **1.263.0**,
   installed with `--locked` in `/usr/local/cargo/bin`, outside the workspace and
   frozen in the image layer.

`CARGO_HOME` and `RUSTUP_HOME` point to `/usr/local/cargo` and `/usr/local/rustup`,
and `PATH` puts those binaries first. That is why `cargo`, `rustc`,
`wasm-bindgen`, `bun` and `wasm-tools` resolve to the image versions and not to
the base system's.

## User, mount and ownership

The image creates an unprivileged user named `ferris` and works in `/workspace`:

```dockerfile
ARG USER_NAME=ferris
ARG USER_ID=1000
ARG GROUP_ID=1000
```

`USER_ID` and `GROUP_ID` exist so that files created inside the container belong
to your host user on Linux. Compose passes them as build arguments from the
environment:

```yaml
build:
  args:
    USER_ID: ${USER_ID:-1000}
    GROUP_ID: ${GROUP_ID:-1000}
```

If your UID is not `1000`, write a local `.env` (ignored by git) and rebuild:

```bash
printf 'USER_ID=%s\nGROUP_ID=%s\n' "$(id -u)" "$(id -g)" > .env
docker compose build
```

The repository is **not copied** into the image: Compose mounts it as a bind
mount.

```yaml
volumes:
  - .:/workspace
  # FerrisFramework references Core by path; the sibling is visible here.
  - ../FerrisCore:/FerrisCore
```

That makes host changes visible instantly and keeps `target/` on your disk, not
inside the image. The second mount is mandatory: Framework crates point to
`../../FerrisCore/ferris-*`, which from `ferris-server/` (or any sibling crate)
resolves to `/FerrisCore`. `FerrisCore` has its own `Dockerfile` and
`compose.yaml` to work on the base alone.

The image's `CMD` is `bash`; Compose overrides it when you pass a command
(`docker compose run --rm ferris cargo check`).

## Devcontainer

`.devcontainer/devcontainer.json` reuses the same image:

| Key | Value |
|---|---|
| `build.dockerfile` | `../Dockerfile` with the context at the root |
| `workspaceFolder` | `/workspace` |
| `workspaceMount` | bind of the local checkout to `/workspace` |
| `remoteUser` | `ferris` |
| `postCreateCommand` | prints `cargo`, `rustc` and `bun --version` |
| `forwardPorts` | `8000`, `4321`, `5432`, `6379` |

It adds the Rust, TOML, Tailwind and Astro extensions, and sets
`rust-analyzer.check.command = "check"`. The language server runs **inside** the
container, so it uses the image toolchain and does not touch the host's.

`docker compose build` and the devcontainer build the same image: a change in the
`Dockerfile` affects both and you have to rebuild.

## Compose services

| Service | Image | Ports | Notes |
|---|---|---|---|
| `ferris` | `ferris-dev` (local build) | `127.0.0.1:8000`, `127.0.0.1:4321` | Development shell; `RUST_BACKTRACE=1` |
| `postgres` | `postgres:17-alpine` | `127.0.0.1:5432` | User, password and database `ferris`; volume `postgres-data` |
| `redis` | `redis:7-alpine` | `127.0.0.1:6379` | No persistence (`--save "" --appendonly no`) |

`postgres` and `redis` declare `healthcheck`, so `docker compose ps` shows
`healthy` when they accept connections. `docker compose up -d postgres redis`
starts them without bringing up the development service.

The ports of the `ferris` service are only published when using
`docker compose up` or `docker compose run --service-ports`; a normal `run` does
not map them. They are bound to loopback on purpose: the development server has
no TLS.

## Troubleshooting

When something does not start, these commands narrow the problem without touching
the code:

```bash
# Resolved configuration (variables included)
docker compose config

# Status and images
docker compose ps
docker compose images

# Versions actually available inside the container
docker compose run --rm ferris bash -lc \
  'id && rustc -V && cargo -V && bun --version'

# Logs of a service
docker compose logs --tail=100 postgres
```

If you suspect a corrupt layer or a badly installed tool, rebuild without cache:

```bash
docker compose build --no-cache
```

It is slow (it recompiles `wasm-bindgen-cli`, `wasm-tools` and the system
dependencies); use it as a last resort. A normal `docker compose build` is enough
when the `Dockerfile` or the UID/GID arguments change.

:::tip[Permission errors]
If files owned by someone else appear, check `id` inside the container and the
build arguments. Fix the `.env`, rebuild and adjust the ownership of the affected
files from the host. Do not run commands as `root` to "fix it": that creates more
files with the wrong owner.
:::

## macOS and Windows

Docker Desktop runs the engine in a virtual machine, which changes two things:

- **Bind mount performance.** `target/`, `node_modules/` and `dist/` contain tens
  of thousands of files; on a shared mount, links and reads are slower than on
  Linux. Keep the checkout on the native file system (not in a cloud-synced
  folder) and do not move `target/` outside the project.
- **Resources.** Give the Docker engine enough memory and CPU; the test suite and
  Rust linking are intensive. If the engine kills processes, raise the limit
  before blaming the code.

File system event propagation may not be immediate. If `ferris dev` does not
reload after a change, save the file again or restart the process; it is not a
watcher bug.

On Windows, keep LF line endings in the files that run inside the container
(`git config core.autocrlf input`). A script with CRLF fails with an interpreter
error that has nothing to do with Ferris.

## Cleaning without breaking the cache

**Never run `cargo clean`**: it deletes the whole compiled graph and turns the
next `cargo check` into a full rebuild. If you need space, remove a single
profile:

```bash
# Only the artifacts of a specific target
docker compose run --rm ferris rm -rf target/wasm32-unknown-unknown

# Or a whole profile
docker compose run --rm ferris rm -rf target/debug
```

The Desk artifacts (`ferris-desk-web/dist`, `pkg/`, `node_modules/`) are build
output: they can be deleted and regenerated with `bun run build` and
`sh ferris-desk-web/scripts/build-wasm.sh`.

For the environment:

```bash
docker compose down          # stops and removes the containers; keeps postgres-data
docker compose down -v       # also removes the PostgreSQL volume (you lose data)
docker image rm ferris-dev   # forces the image to be rebuilt on the next build
docker system df             # how much space Docker uses
```

`docker builder prune` frees build cache, but forces expensive layers to be
rebuilt. Use it with the same caution as `cargo clean`.

## Next step

With the environment clear, review the gates and the PR flow in
[contributing](/contribuir/) and the suite rules in
[tests](/contribuir/pruebas/).
