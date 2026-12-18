---
title: Debugging
description: Hot reload, useful logs, the failures you will see when loading a component and a checklist to isolate the problem without guessing.
---

## `ferris dev` and reload

```bash
ferris dev --app my-app   # from the bench root: builds this app and reloads it
ferris dev --no-desk      # API + realtime only; no Desk build
```

`ferris dev` always watches the app it serves: it recompiles the component and
**replaces** the loaded instance, calling `describe()` again. There is no
`--hot-reload` flag — the watcher is the command's behaviour, and
`--no-desk` (alias `api-only`) is the only mode switch. The Desk SPA is a Solid
app served by Vite: for its own hot reload run `bun run dev` inside
`ferris-desk-web` and point it at a server started with `ferris dev --no-desk`.
If your app is written in another language, run your own build and restart the
host (`ferris serve`): the result is the same.

What a reload does **not** do:

| Change | Does it need a restart? |
|---|---|
| the body of `handle-request`, `doctype-event` or `handle-job` | no |
| `doctypes/`, `fixtures/` (including `Workflow` rows), `hooks.json`, reports and scripts of the world | not in `dev`; in `serve`, startup or `ferris migrate` |
| methods, themes, workspaces, widgets | no |
| declared capabilities | no (but a specific one needs `grants.toml`) |
| a **new route** in `routes` | **yes** |
| the host configuration (`[apps]`, features) | yes |

A new route answers the usual 404 until a restart: mounting patterns live would
force validating collisions against the live table, and a failure there is
unrecoverable.

## Logs

The host writes logs to stderr. Raise the level only when you need it:

```bash
RUST_LOG=info  ferris dev
RUST_LOG=debug ferris dev
```

At startup it logs, among others:

- every **rejected** route, with app, id and reason
  (`declared route not mounted (fail-closed)`);
- the mounting of the app's spaces
  (`app namespaces mounted at /api/plugins/ and /desk/<app>/`);
- a method that replaces another (`app method overrides an existing API`);
- an `overrides` with no base
  (`declared an overrides method with nothing below it; not registered`);
- the warning that assets are served on the same origin;
- a declared capability the host cannot satisfy (the app keeps loading).

Guest traps are logged with the app and the call (`handle-request`,
`doctype-event`, …) but with no guest message: a trap has no message. If you see a
trap, look for the uncaught exception in your code.

## Load failures

### 1. The component does not instantiate

The host cannot compile or instantiate the component. The messages usually
distinguish three cases: the `.wasm` is not a component, a world export is
missing, or the component imports an instance the host does not offer. The usual
causes:

- you compiled a **core module** instead of a component;
- the project's `wit/ferris.wit` is not the contract (or you edited it);
- a world export is missing;
- the component imports a surface the host does not offer.

```bash
wasm-tools validate mi-app.wasm
wasm-tools component wit mi-app.wasm | head -20
```

### 2. The metadata bundle does not validate

The component instantiates, but the host rejects the world tree. The error names
the file and the field: an invalid JSON, a duplicate or reserved DocType, a
nonexistent `server_script:` or a `hooks.json` handler the app does not publish.
`ferris migrate --verbose` or the startup log point to the file. A failure leaves
the app **unpublished** (or the migrate applying nothing), never half-applied
metadata.

### 3. `permission-denied("…")`

The text **is** the name of the missing capability. It is not a user error: it is
the app calling outside its grant. For a specific capability, declaring it in
`describe().capabilities` is not enough: the operator has to approve it in
`grants.toml` (`ferris app install --grant <capability>` or `--yes`). The
primordial ones are not declared because they are already there.

If the capability is declared and still fails, check the declaration and the
approval:

```bash
curl -s localhost:8000/plugins/mi-app | jq '.capabilities'
ferris app list
```

### 4. The route does not exist

The host did not mount it. Look for `declared route not mounted` in the log and
check:

- that the first segment is not `api`, `desk`, `plugins`, `static`, `files`,
  `events`, `socket.io`, `pkg`, `health`, `login`, `logout`, `assets`,
  `favicon.ico`;
- that it is not `path = "/"` (claims everything);
- that it does not collide with another route of the same app or another;
- that you **restarted** if the route is new;
- that the `route-id` you expect is the one you declared (or `plugins`, `api`,
  `method:<name>` for the host's spaces).

If the route answers `404` only in `serve` and not in `dev`, it is not the route:
it is the `/plugins/<app>/*` forward, which **only exists in development**. In
production, use the declared route (for example `/apps/<app>`) or
`/api/plugins/<app>/*`.

### 5. The method does not answer

```text
declared an `overrides` method with nothing below it; not registered
```

An `overrides = true` with no base below publishes nothing, on purpose. If the
method is new, set `overrides: false`. If you are really replacing one, declare
the `overrides` capability and verify the exact name.

### 6. The event does not arrive

- Is the DocType exactly the one you declared in `doctypes/*.json`?
- Is the point one of the 20 in [lifecycle](/apps/ciclo-de-vida/)?
- Does the `event` arrive in kebab-case (`before-save`, not `before_save`)?
- If the previous handler aborted, the later ones do not run.
- If the event comes from `hooks.json`, is the handler a method published by the
  app (or a `server_script:<name>` that exists)? A name that does not resolve
  aborts the component's load.
- An `after-*` is durable: if the guest is down, the row stays `pending` in
  `app_event_outbox` and is retried; do not expect instant delivery.

### 7. The job does not run

`handle-job` needs the `worker` role to be active and the queue to answer. Check
the role and the connection with `ferris doctor`. A job whose `job-type` no loaded
app handles fails visibly: it retries and ends up in the dead queue, it is not
lost silently.

### 8. A surface not compiled

```text
unsupported: datagrams::udp-connect (no datagram transport in this runtime)
```

The error arrives with the typed `unsupported` variant (or `unimplemented` when
no implementation exists at all). The host was compiled without that vertical.
Check `platform::features()` before calling and check the binary with
`ferris info`. A declared capability the host did not compile is logged and the
app keeps loading.

## Inspect without guessing

```bash
# projected descriptor: capabilities, routes and methods
curl -s localhost:8000/plugins/mi-app | jq .

# is the component where the host looks for it?
ls -l apps/mi-app/mi-app.wasm apps/mi-app/plugins/mi-app.wasm 2>/dev/null
ls -l sites/acme/plugins/mi-app/mi-app.wasm 2>/dev/null

# the world: metadata and what the app has written
find apps/mi-app -maxdepth 2 -type f | sort

# what did the binary compile?
ferris info

# the UI feed
curl -s localhost:8000/api/ui-extensions | jq '.revision, [.apps[].owner]'
```

`/plugins/<app>` is generated by **projecting** the descriptor, not by forwarding
what the guest said: if something does not appear there, it is not declared. It
redacts inline TLS material and does not include configuration values.

```bash
# a jq that settles half the doubts
curl -s localhost:8000/plugins/mi-app \
  | jq '{caps: .capabilities, routes: [.routes[] | {id, method, path}],
         methods: [.methods[].name]}'

# the DocTypes come from the file bundle and the registry
curl -s localhost:8000/api/doctype | jq -r '.data[].name'
```

## `ferris doctor`

```bash
ferris doctor
```

It checks the toolchain, the project layout (bench or app), the configuration, the
database, Redis, the WASM target, the host's feature matrix and that
`wit/ferris.wit` declares the same `ferris:framework` version the binary links. An
old WIT compiles and produces a component the host does not instantiate; `doctor`
detects it before the first build. It does not inspect an app's descriptor: that
is what `/plugins/<app>` is for.

## Isolation checklist

1. `ferris doctor` in the green.
2. The `.wasm` is in `apps/<app>/<app>.wasm` (bench) or in `plugins/<app>.wasm`
   (flat layout), and its name is the app's.
3. `[apps] enabled` is empty or contains exactly that name.
4. `/plugins/<app>` answers 200 and the descriptor lists what you expect.
5. The route appears in `.routes` **and** there is no rejection line in the log.
6. In `serve`, you use the declared route or `/api/plugins/<app>/*`, not
   `/plugins/<app>/*`.
7. `platform::grants()` contains what the call needs; if not, the 403 names it.
8. For jobs: the matching role is active and the queue answers.
9. The user you test with has permission on the DocType; an app is not an
   administrator.

:::caution[Do not delete the build cache to "fix" something]
A full rebuild of the graph takes a long time and does not explain why a component
does not instantiate. The diagnosis is in `wasm-tools component wit`, in
`/plugins/<app>` and in the host log.
:::
