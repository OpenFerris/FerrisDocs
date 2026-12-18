---
title: Desk API
description: The frontend's single fetch, its three entry points, CSRF, the generated types and which endpoints each Desk surface consumes.
---

The Desk does not talk to the server on its own.
`ferris-desk-web/src/lib/effects.ts` is the **only** network door: it runs the
effects the core emits, stores the result and returns it as the command the
reducer expects. No page, component or helper calls `fetch` directly.

```text
page ──► command ──► wasm (ferris-desk-core) ──► Effect[]
                                                    │
                                   effects.ts ──────┴──► HTTP /api/*
                                                    │
                                   command ─────────┘  (the response goes back to the core)
```

## The three entry points

| Function | What for | Useful signature |
|---|---|---|
| `apiRequest(request)` | Run an `ApiRequest` that comes from `Effect::Request`. It is the normal path. | `{ method, path, body }` → `FetchOutcome` |
| `apiGet(path)` | A one-off read outside the reducer contract (metadata, catalogues, probes). | `path` → `FetchOutcome` |
| `rawRequest(path, init)` | Bodies JSON cannot carry: a `FormData`/`File` or a print PDF. Returns the raw `Response`. | `path`, `{ method, headers, body, accept, signal }` |

Around them, the module exports `bootstrapSession` (the first read of
`/api/auth/session`), `setUnauthorizedHandler` (the only 401 observer),
`errorText` (a readable message for a failure), `pushToast`, and view
persistence (`readPersisted`/`writePersisted`).

`FetchOutcome` distinguishes three things that must not be confused:

```ts
type FetchSuccess = { ok: true; status: number; body: unknown };
type FetchOutcome =
  | FetchSuccess
  | { ok: false; code: "network" | "timeout"; message: string };
```

A `500` with a JSON body is **not** a transport failure: it is a response with a
status that the core interprets. A `network` or a `timeout` is, and the UI treats
it as "could not reach the server", not as a validation error.

## CSRF and session

- The session is an `HttpOnly` cookie; JavaScript does not read it.
- The CSRF token arrives in the `X-CSRF-Token` header of every response
  (exposed by `ferris-auth`) and `effects.ts` stores it; any response refreshes
  it. On the next mutating request (`POST`, `PUT`, `PATCH`, `DELETE`) it sends it
  back in `x-csrf-token`.
- `bootstrapSession` does the first read of `GET /api/auth/session` and captures
  the token before the first write.
- A `401` that is not an expected response (failed login, rejected second factor,
  anonymous session probe) is reported to the handler the session provider
  installs. The transport does not navigate: it has no router or context.
- A 30 s timeout for JSON and 120 s for uploads and PDFs. A request that never
  answers does not leave a skeleton forever.

## The list generation

Every list load carries a **generation**. The core claims it when emitting the
request and the executor returns it as is; if another, newer load arrived in the
meantime, the old response is discarded instead of painting rows from a filter
the user already changed. It is not a performance detail: it is what stops a
table from showing two mixed sets.

## Types: `bindings/` and OpenAPI

DTOs are not written by hand. `ts-rs` generates `bindings/*.ts` from the Rust
contract and `tsconfig.json` resolves them with the `@bindings/*` alias; Vite
uses the same alias. Renaming a field in Rust breaks `tsc` instead of drifting
silently.

| Generated type | Who produces it |
|---|---|
| `ApiRequest`, `ApiResponse` | The envelope of a request and its response. |
| `Effect`, `FormCommand`, `ListCommand`, `Intent` | What the core emits and expects. |
| `FormView`, `FormSection`, `FormActions`, `FieldState` | The projected view of the form. |
| `ListColumn`, `ListFilter`, `ListFilterOp` | Columns and filters of the list. |

The server's HTTP contract comes from the OpenAPI each `Module` publishes
(`ferris-api`); the verticals contribute the routes they mount.

## Surfaces and endpoints

| Surface | Endpoints | Where it is consumed |
|---|---|---|
| Session | `POST /api/auth/login`, `GET /api/auth/session`, `POST /api/auth/logout`, `/api/auth/preferences`, MFA and recovery | `app/session.tsx` |
| Navigation | `GET /api/modules`, `GET/PUT /api/desk-layout` | `lib/modules.ts`, `lib/desktop.ts` |
| Workspace pages | `GET/PUT/DELETE /api/workspace/{name}`, `POST …/reset`, `GET /api/workspaces` | `lib/workspaces.ts` |
| Workspace dashboard | `/desk/workspace/:workspace` paints `Workspace.dashboard`; `/desk/workspace/:workspace/:doctype` (list), `/new`, `/:name` (document) and `?view=…`/`?filters=…` | `pages/WorkspacePage.tsx` |
| Extensions | `GET /api/ui-extensions` (dashboards, widgets, pages) | `lib/ui-feed.tsx` |
| Data | `POST /api/resource/{doctype}/list`, `/api/doctype/{doctype}` and the document routes | `effects/form.ts`, `effects/list.ts`, `lib/meta.ts` |
| Import and bulk update | `POST /api/data/import/{doctype}`, `POST /api/data/bulk-update/{doctype}` | `components/list/DataImportDialog.tsx`, `BulkUpdateDialog.tsx` |
| Client Script | `GET /api/scripts/client/{doctype}` | `lib/client-scripts.ts` |
| Tours | `GET /api/doctype/form-tours/{doctype}` | `lib/form-tours.ts` |
| Themes and language | `GET /api/themes`, `GET /api/i18n/{locale}` | `app/theme.tsx`, `lib/translate.ts` |
| App methods | `POST /api/method/{name}` | The override chain is resolved by the server (`MethodRegistry`). |
| Printing | `GET /api/print/formats/{doctype}`, `POST /api/print/preview/{doctype}` and the render | `lib/print.ts`, `components/form/PrintDialog.tsx` |

Importing and bulk updating are **server** operations: the UI sends the batch,
the server authorizes row by row and returns a report; the list does not write in
a loop from the browser.

## Client Script

`Client Script` is the only browser logic an administrator can write. The server
delivers the text through `GET /api/scripts/client/{doctype}` and the Desk wraps
it in a module (`export default async function (ferris) { … }`) that it loads
with `import()` from a **blob**, never with `eval` or `new Function`. The CSP
allows `blob:` precisely for this.

The `ferris` object the script receives is small and stable: `doc` (read-only
snapshot), `get_value`, `set_value` (goes through the core reducer), `refresh`,
`call(method, params)`, `notify` and `log`. A script error is logged and skipped;
it cannot take the form down with it.

## What does not exist

- **There is no frontend `DocStore`.** `ferris_api::DocStore` is the server's
  repository; the browser does not have that facade and does not need it: it
  talks through effects.
- **There is no global object like `frappe`.** The Frappe API is not reproduced
  as an interpreter that reads and writes someone else's DOM; each surface is a
  component or an endpoint with its contract.
- **No stored code is evaluated.** No `eval`, no `new Function`, no inline
  scripts: the only path is the Client Script blob module.
- **There is no `localStorage` as a data store.** Durable preferences live in
  `User` and are served by `/api/auth/preferences`; `localStorage` is only an
  instant-paint cache.

Next: [Forms](/frontend/formularios/) and
[the Desk SPA and its build](/frontend/ssr-hidratacion/).
