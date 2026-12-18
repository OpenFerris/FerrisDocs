---
title: The Desk SPA and its build
description: How the bundle is built with Bun, what dist/ contains, how the server resolves it, why client routes answer index.html and why there is no SSR.
---

The Desk is a **client-side** SPA: the browser downloads an `index.html`, the
hashed assets and the two wasm artifacts, and from there resolves the route and
requests data from `/api`. The server does not run components, does not inject
state into the HTML and does not hydrate anything: it delivers files and a single
entry point.

## The split in one sentence

| Piece | What it contributes |
|---|---|
| `ferris-desk-web` | The Solid shell, the routes, the components and the effect executor. |
| `pkg/desk_form.{js,wasm}`, `pkg/desk_list.{js,wasm}` | `ferris-desk-core` compiled to wasm per feature; the page imports them on the route that uses them. |
| `ferris-server` | Serves the bundle and mounts `/api`; decides the session and authorizes every operation. |

## Building the bundle

Requirement: **Bun 1.4.5** (the `packageManager` and `engines` of
`ferris-desk-web/package.json`). `bun.lock` is the only lockfile and it is
committed.

```bash
cd ferris-desk-web
bun install --frozen-lockfile
bun run typecheck          # tsc --noEmit
bun run test               # vitest run
bun run build              # typecheck + vite build
```

`bun run build` writes `dist/`:

```text
ferris-desk-web/dist/
├── index.html           # the only HTML
├── assets/              # JS and CSS with a content hash
├── pkg/                 # copy of the .wasm files and their glue, if they exist
├── previews/            # widget thumbnails (`public/previews`)
└── favicon.svg
```

In development, `bun run dev` starts Vite on `http://localhost:5173` and proxies
`/api` to `FERRIS_API` (`http://127.0.0.1:8000` by default). The Vite plugin
serves `../pkg/` under `/pkg/` and answers **404** when an artifact is not built,
so the `import()` fails as a missing module and not as HTML parsed as JavaScript.

## The wasm artifacts

Vite does not compile the core: Cargo does, with `wasm-bindgen`, one variant per
feature.

```bash
sh ferris-desk-web/scripts/build-wasm.sh
```

The script builds `form` and `list` for `wasm32-unknown-unknown` with
`wasm-bindgen --target web`, checks that each `.js` exports the symbols the shell
calls (`form_open`, `form_dispatch`, `form_view`, `form_close` and their list
equivalents) and only then moves the pair into `pkg/`. A failed or interrupted
build does not leave a `form` artifact without its exports.

`pkg/` is a build product, not source: it is ignored by git. **The SPA build does
not need it**: without `.wasm`, `bun run typecheck`, `bun run test` and
`bun run build` still pass, and the page shows the "engine not built" screen with
the exact commands to generate it.

For the whole product there is a single entry point at the repository root:

```bash
make build
```

It builds, in this order, the two wasm files, the Vite bundle and the binaries
`ferris` and `ferris-appd` (the second hosts the apps with handlers). It fails if
`cargo`, `bun` or `wasm-bindgen` is missing, instead of producing an
`index.html` that cannot start.

## How the server resolves the bundle

With the `web` role, `ferris-server` looks for an `index.html` in this order
(`src/router/desk.rs`):

1. `FERRIS_DESK_DIR` (packaged deployments and CI);
2. `./desk` (the layout a deployment publishes);
3. `ferris-desk-web/dist` of the sibling checkout (what `ferris dev` and
   `cargo run` use);
4. `FERRIS_HOME` or `FERRIS_DATA_DIR` + `ferris-desk-web/dist`.

If it finds none, the `web` role warns at startup but **does not bring the process
down**: the API keeps responding and the browser routes give the normal 404 (the
Desk is not mounted). A missing or stale bundle cannot take the API down with it.

## The serving rules

- **`index.html` goes with `no-cache`**: it names hashed assets, and a stale copy
  after a deployment would request files that no longer exist.
- **`/assets/*` and `/pkg/*` go with `public, max-age=31536000, immutable`**: the
  hash in the name is the version.
- **A missing file with an extension is a 404**, never the shell HTML. Returning
  `index.html` for a missing `.js` or `.wasm` makes the browser parse HTML as a
  module and hides the real deployment problem.
- **Every other route answers `index.html`** and the client router decides what
  to paint: `/`, `/desk`, `/desk/:module/:doctype[/…]`, `/login`, `/settings/*`,
  `/report/*`, `/kanban/*`, `/calendar*`, `/tree/*`, `/gantt/*`, `/workspace/*`
  and the apps catch-all.
- A `Web Page` or `Web Form` saved in the CMS wins on its route: it is served by
  `ferris-website`, not by the shell.

## Session and data

- Login is `POST /api/auth/login`, which opens the session cookie and returns the
  CSRF token; from then on the token travels in `x-csrf-token` on every mutation.
- Every read and write goes through `src/lib/effects.ts`. A view that calls
  `fetch` directly breaks the contract: it skips CSRF, the timeout, the 401
  handling and the generation that discards stale responses.
- The pure core authorizes nothing: it projects what the server decided
  (read-only fields, available actions, `can_create`) and the server always
  reauthorizes.

## Why there is no SSR

The previous version of the Desk was rendered on the server and hydrated. Keeping
two identical trees forced parity rules (initial states, empty feeds, no
per-platform branches in the view) and was the source of most interface bugs. The
SPA removes that class of failure: there is a single tree, it is built in the
browser and the server only delivers files.

The trade-off is known and accepted: the first paint needs JavaScript and the
`.wasm` files; the `index.html` includes a `<noscript>` that says so. The Desk is
an authenticated administration application, not a public page: the public site
and the CMS are served as HTML from the server.

Next: [the Desk API](/frontend/api-desk/) and [Theming](/frontend/theming/).
