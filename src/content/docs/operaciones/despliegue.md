---
title: Deployment
description: ferris deploy targets, Docker, Kubernetes, binary, reverse proxy, assets, migrations and health.
---

A Ferris app is made of two different artifacts: the **server** (the `ferris`
binary, which comes from a Ferris installation) and the **app package**
(`<app>.wasm` + `plugin.toml` + `world/`, which `ferris build` produces).
`ferris deploy` deploys the second; it does not build the first.

In a bench, the package lives in `apps/<app>/` and is served by copying it into a
site with `ferris site install-app`. `ferris deploy` produces the flat layout
(`plugins/<app>.wasm`) that a `--standalone` already uses:

```bash
ferris deploy --target docker --env production --registry registry.example.com
ferris deploy --target kubernetes --env production
ferris deploy --target binary --env production --to /srv/ferris
```

| Flag | Default | What it does |
|---|---|---|
| `--target` | `docker` | `docker`, `kubernetes`, `serverless` or `binary`. |
| `--env` | `production` | Image tag, k8s namespace or directory name. |
| `--skip-build` | off | Does not recompile the plugin before deploying. |
| `--to` | — | Destination directory for `binary`. |
| `--registry` | — | Registry to tag and publish the image to. |

Except for `--skip-build`, the command compiles the plugin in the `release`
profile before touching the destination.

## `--target docker`

It requires a `Dockerfile` in the project directory. Ferris does **not** generate
one: the image needs the server binary and the plugin, and the CLI cannot invent
where the former comes from.

With `--registry`, the command runs `docker build`, `docker tag` and `docker push`.
Without `--registry` it does not run `docker build`: it only reports the tag it
would have used, so as not to publish an image nobody asked for.

A minimal Dockerfile looks like this:

```dockerfile
FROM rust:1.100.0 AS build
WORKDIR /src
COPY . .
RUN cargo build -p ferris-cli --release --features full

FROM debian:bookworm-slim
RUN apt-get update && apt-get install -y ca-certificates \
    && rm -rf /var/lib/apt/lists/*
COPY --from=build /src/target/release/ferris /usr/local/bin/ferris
WORKDIR /srv/app
COPY config/ ./config/
COPY plugins/ ./plugins/
# The SPA bundle: index.html, hashed assets/ and pkg/*.wasm
COPY desk/ ./desk/
EXPOSE 8000
ENTRYPOINT ["ferris", "serve"]
```

:::caution[Build context]
`ferris-cli` depends on `ferris-core` by path (`../../FerrisCore`). That Dockerfile
only compiles if the context includes **both sibling checkouts**; `COPY . .` from
`FerrisFramework/` leaves `FerrisCore` out and the build fails. Copy both
repositories or vendor the dependency.
:::

The example binary is compiled against the base image's glibc. Use the same base
image to compile and run, or a static binary, so as not to mix artifacts from
different libcs.

### With Docker Compose

A small installation fits in a `compose.yaml`: the server image, the file volume
and the mounted plugin. Migrate before bringing the service up.

```yaml
services:
  ferris:
    image: registry.example.com/ferris:production
    env_file: .env
    ports: ["8000:8000"]
    volumes: ["./config:/srv/app/config:ro", "./plugins:/srv/app/plugins",
              "ferris-files:/srv/app/files"]
    command: ["ferris", "serve"]

volumes:
  ferris-files:
```

```bash
docker compose run --rm ferris migrate
docker compose up -d
```

## `--target kubernetes`

It requires `kubectl` in the `PATH` and a `k8s/` directory with manifests.

```bash
kubectl apply -f k8s/ -n production
```

The command does not generate manifests or create the namespace. A missing `k8s/`
is an error, not an optimistic "deployment completed".

Points a manifest must resolve:

- **A single process with the scheduler.** Two replicas with `scheduler` run cron
  twice; split `api,web` from `worker,scheduler`.
- **Migrations as a prior Job**, not in each replica's `entrypoint`.
- **`external_url`** with the Ingress's public host, and secrets as `Secret`, not in
  the ConfigMap.
- **Persistence** for SQLite, local files, `<wasm_dir>/<app>/` (the world) and
  `sites/<site>/` when there are sites. With several replicas, use
  PostgreSQL/MySQL and object storage. Login lockout, the TOTP step, the session
  and the OAuth `state` are persisted in the database; the `User Permission`
  snapshot is refreshed every 30 s per instance.

## `--target binary`

It copies the plugin and `config/` to the destination. `/opt/ferris/<env>` by
default; `--to` changes it (for example `--to /srv/ferris-staging`).

`--env` becomes a path segment, so `../../etc` is rejected. The command finishes by
reminding you that a plugin is not a program: the server that loads it is the
`ferris` binary. The destination ends up as:

```text
<destination>/
├── config/ferris.toml       # no .env, *.pem or *.key
├── plugins/<app>.wasm
├── logs/                    # for the supervisor files
├── nginx.conf               # reverse proxy example
└── supervisord.conf         # web/worker/scheduler example
```

`nginx.conf` and `supervisord.conf` are **generated examples**, not a second
orchestrator: Ferris does not start or supervise those processes. Adjust the binary
path, the port and TLS. The `supervisord.conf` splits
`ferris serve --api --web --realtime`, `--worker` and `--scheduler` because two
schedulers would run the same cron twice. In Docker/Kubernetes they are not
generated: the orchestrator already declares those processes.

## `--target serverless`

It is not implemented and fails explicitly: there is no provider adapter or
serverless runtime in Ferris.

## Server

The server is compiled from the workspace, not from the app:

```bash
# 1) The core wasm and the SPA bundle (Bun + Vite)
sh ferris-desk-web/scripts/build-wasm.sh
(cd ferris-desk-web && bun install --frozen-lockfile && bun run build)
# 2) The binary that serves it and the process worker
cargo build -p ferris-cli --release --features full
cargo build -p ferris-appd --release
# or a minimal build consistent with [features]
cargo build -p ferris-cli --release --no-default-features --features api,web
```

`make PROFILE=release build` chains the three steps (wasm, SPA and the two
binaries) at the repository root. `ferris-appd` must travel next to `ferris` (or be
resolved through `FERRIS_APPD_BIN`): without it, `ferris serve`/`run`/`dev` fails
when starting an app isolated in a process. The deployment carries the bundle next
to the binary: copy `ferris-desk-web/dist` to `./desk` (or point `FERRIS_DESK_DIR`
at it). Without a bundle the API keeps serving, but the Desk has no `index.html`;
boot warns about it.

The bundle includes `index.html`, hashed `assets/` and `pkg/` with the two wasm
artifacts. If you copy only `assets/`, the Desk loads but the form and the list show
the missing-engine screen.

```bash
./target/release/ferris --config /etc/ferris/ferris.toml migrate
./target/release/ferris --config /etc/ferris/ferris.toml serve
```

`ferris serve` starts in the foreground and stops on `SIGINT`/`SIGTERM`; shutdown is
orderly and waits for in-flight requests to finish.

## Migrations before serving

`ferris migrate` does not run by itself. The correct order is:

```bash
ferris migrate --dry-run     # review what is pending
ferris migrate               # apply tables and plugin customizations
ferris serve
```

In a deployment with several replicas, migrate is a single Job that finishes before
the new replicas start receiving traffic.

## Reverse proxy

Ferris can terminate TLS itself or stay behind a proxy. If the proxy terminates
TLS, the process speaks plain HTTP: `external_url` must be the public HTTPS origin.
The session cookie is marked `Secure` and takes the name `__Host-ferris_session`
when there is TLS in `[server.tls]` **or** `external_url` starts with `https://`;
otherwise it stays as `ferris_session` without `Secure`, which is only acceptable in
development.

Routes the proxy must forward without rewriting:

| Route | Notes |
|---|---|
| `/` and the client routes (`/desk/*`, `/login`, `/settings`, …) | the SPA's `index.html`; stored CMS pages win at their route. |
| `/api/*` | REST API, JSON-RPC, batch. |
| `/socket.io/*` | WebSocket; requires upgrade and `Connection: Upgrade`. |
| `/events`, `/api/notifications/stream` | SSE; disable buffering. |
| `/assets/*`, `/pkg/*` | SPA assets; let the server's headers through. A missing file is a 404, not the shell. |
| `/plugins/*` | Descriptor, assets and widgets of the apps. The generic forward only exists in development. |
| `/api/plugins/*` | API declared by the apps. |
| Declared routes | Any `path` an app declares at the root; the proxy forwards all of `/`, so it does not need to know them. |

The assets come from the same process; `index.html` is served with `no-cache` (it
names hashed assets) and `ferris dev` does not cache the bundle it rebuilds.

```nginx
location / {
    proxy_pass http://127.0.0.1:8000;
    proxy_http_version 1.1;
    proxy_set_header Host $host;
    proxy_set_header X-Forwarded-For $proxy_add_x_forwarded_for;
    proxy_set_header X-Forwarded-Proto $scheme;
}

location /socket.io/ {
    proxy_pass http://127.0.0.1:8000;
    proxy_http_version 1.1;
    proxy_set_header Upgrade $http_upgrade;
    proxy_set_header Connection "upgrade";
}

location /events {
    proxy_pass http://127.0.0.1:8000;
    proxy_buffering off;
}
```

Align the proxy's `client_max_body_size` with `[server] body_limit_mb`: if the
proxy cuts first, Ferris's limit is never exercised and the error the user sees is
the proxy's.

:::caution
Today `[server] trusted_proxies` is not configurable from `ferris.toml`: the logger
stores the TCP peer's IP, not the one in `X-Forwarded-For`. Configuring the proxy to
send the header does not change the log until that field is wired. Do not use the
log's IP for authorization.
:::

## Health

```bash
curl -s http://127.0.0.1:8000/health
# {"status":"ok"}
```

`GET /health` does not require a session and responds while the process is alive. It
does **not** check the database, Redis or saturation: it is not a readiness probe.
To know whether the process can really serve, use `ferris doctor` in the pipeline or
a check of your own against the API.

## Environment variables in the container

The essential ones are `FERRIS_SECRET_KEY`, `FERRIS_SECRET_PREVIOUS_KEYS`,
`DATABASE_URL`, `REDIS_URL`, `SERVER_HOST`, `SERVER_PORT`, `FERRIS_TLS_CERT` and
`FERRIS_TLS_KEY`. The rest is mounted as `config/ferris.toml` or passed with
`--config`.
