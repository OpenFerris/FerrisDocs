---
title: The Ferris frontend
description: How the Desk is split between the Solid SPA, the Rust core compiled to wasm and the API, and where to start reading.
---

The product Desk is a **SolidJS 2 SPA** (`ferris-desk-web/`) over a pure Rust
core (`ferris-desk-core`) compiled to WebAssembly per feature. The server does
not render the Desk: it serves an `index.html`, the hashed assets and the
`.wasm` files, and the browser resolves the route and talks to `/api`. There is
no SSR and no hydration.

```text
ferris-desk-web/src/          Solid 2 SPA (CSR, Vite)
        │  import() of /pkg/desk_{form,list}.js
        ▼
pkg/desk_form.wasm  ──────►  ferris-desk-core  (state, commands, rules)
pkg/desk_list.wasm  ──────►  ferris-desk-core  (the same core, another feature)
        │
        │  effects (HTTP) through lib/effects.ts
        ▼
     /api/*  ──────────────►  ferris-server (axum) + ferris-api (engine)
```

## The split of responsibilities

| Piece | Responsibility | Does not do |
|---|---|---|
| `ferris-desk-core` | State, commands, reducers, validation, `depends_on`, payload, view projection. Pure Rust, no I/O or runtime. | Network, DOM, authorization. |
| `ferris-desk-ports` | The traits the adapter implements: HTTP, local persistence, realtime, clock and message catalogue. No runtime. | Execute them. |
| `ferris-desk-wasm` | wasm-bindgen facade of the core: two artifacts, `form` and `list`, over the internal `rules` feature. | Decide anything on its own. |
| `ferris-desk-web` | Shell, routes, Solid components, painting the projected view and running effects. | Validate, authorize or invent data. |
| `ferris-server` / `ferris-api` | Authentication, permissions, writes, queries and the canonical response of each endpoint. | Render the interface. |

The dependency direction is strict: the UI depends on the compiled core and on
the API; the core knows nothing about Solid, `fetch` or the DOM. The
`ferris-desk-core/tests/architecture.rs` test fails if the core gains a
dependency on Leptos, `web-sys`, `tokio` or `reqwest`.

## What is inside `ferris-desk-web`

```text
ferris-desk-web/
├── index.html            # the only HTML: a single <div id="root">
├── src/
│   ├── index.tsx         # Solid render(); paints the saved theme and mounts
│   ├── App.tsx           # route table (createRouter) + shell
│   ├── app/              # session, preferences, theme, sidebar, top bar, dialogs
│   ├── pages/            # one page per route: Desk, list, form, settings…
│   ├── components/
│   │   ├── ui/           # Solid UI primitives (copy-and-own)
│   │   ├── form/         # body, tabs, fields, layout, tours, versions
│   │   ├── list/         # virtual table, filters, columns, import/update
│   │   ├── collections/  # kanban, calendar, tree, gantt, reports
│   │   ├── dashboard/    # fixed 16:9/9:16 stages, widgets, builder
│   │   ├── workspace/    # workspace page (dashboard + links)
│   │   └── settings/     # /settings sections
│   ├── lib/              # pure logic: effects.ts, wasm.ts, meta, filters, csv…
│   └── styles/           # tokens.css, app.css, components.css, solid-ui.css
├── scripts/              # build-wasm.sh, i18n-audit.mjs, e2e-cdp.mjs
├── package.json          # bun.lock is the lockfile
└── dist/                 # build output (not committed)
```

`ferris-desk-web` is **not** a member of the Cargo workspace: it consumes the
core through the two wasm artifacts and the TypeScript DTOs that `ts-rs`
generates in `../bindings/`, and it gets data over REST.

## Three rules that hold the design together

1. **The UI paints the view, it does not compute it.** The core returns the view
   already projected (fields, sections, flags, errors, available actions) and
   the page only draws it. A form check in TypeScript would be a second source
   of truth.
2. **A single `fetch`.** `src/lib/effects.ts` runs the `Effect[]` the core emits;
   no page or component calls the network on its own. See
   [the Desk API](/frontend/api-desk/).
3. **Discarding is not updating.** Every list response carries a generation: a
   slow page is thrown away instead of overwriting a newer one. The core claims
   the token and the executor returns it as is.

## Where to start

- If you are going to **use** the Desk: [The Desk](/frontend/desk/) and
  [Forms](/frontend/formularios/).
- If you are going to **touch the interface**: [Component library](/frontend/componentes-ui/)
  and [Theming](/frontend/theming/).
- If you are going to **understand the build and serving**: [the Desk SPA and its build](/frontend/ssr-hidratacion/).
- If you are going to **extend it from an app**: [Widgets](/guias/widgets/) and
  [Themes and UI](/guias/temas-y-ui/).

## Frontend gates

They run inside the development container, from `ferris-desk-web/`:

```bash
bun install --frozen-lockfile
bun run typecheck          # tsc --noEmit
bun run test               # Vitest (lib + jsdom components)
bun run build              # typecheck + vite build -> dist/
bun scripts/i18n-audit.mjs # en/es parity and every key present
```

For the whole product —the two `.wasm` files, the SPA and the binaries that
serve it— there is a single entry point at the repository root:

```bash
make build                 # container cargo, bun and wasm-bindgen
make desk                  # wasm only + the SPA
```

The wasm artifacts are generated separately with
`sh ferris-desk-web/scripts/build-wasm.sh`; without them the Vite build still
works, but the pages show the "engine not built" screen instead of data.

## Versions

Ferris `0.5.0`, SolidJS `2.0`, `@solidjs/router` `2`, Rust `1.100.0` and Bun
`1.4.5`. The Rust edition is 2024.
