---
title: The journey of an HTTP request
description: From axum to the document engine and to SQL, with the authentication, CSRF and permission layers in their real place.
---

This page follows a `PUT /api/resource/ToDo/TODO-1` request from the moment it
enters the process until the row is written. The names are those of the code:
`ferris-server/src/router/build.rs` builds the router, `ferris-api` resolves the
route and `ferris-document` performs the write.

## 1. Global layers

`build_router` merges into a single `Router` the roles the configuration asks for
(`api`, `web`, `realtime`, `files`, `wasm`) and applies the global layers. In axum
**the last `.layer()` is the outermost**, so the effective order from outside in
is:

```text
CORS  →  record_request  →  socket.io (solo si realtime)  →  security_headers
      →  TraceLayer / TimeoutLayer / RequestBodyLimitLayer  →  despacho de ruta
```

- **CORS** wraps everything, including `/socket.io`, to answer preflights before
  entering.
- **`record_request`** measures and logs every finished request, including 404
  and 504, because it sits outside `require_auth`.
- **`security_headers`** adds a CSP with a nonce per response, `X-Frame-Options`,
  `nosniff`, `Referrer-Policy` and HSTS. It also covers the fallback, so a 404
  comes out with the full header set.
- **Timeout and body limit** come from `settings.request_timeout_secs` and
  `settings.body_limit_mb`; a timeout responds `504`.

Dispatch comes next. `/health`, the public session routes
(`/api/auth/login`, `/api/auth/session`, `/api/auth/mfa/verify` and
`/api/auth/logout`, the last one with CSRF), `/files/{*path}` (signed download)
and `/api/oauth/*` are public by design. Everything else goes through the
authentication layer; self-service MFA
(`/api/auth/mfa/enable|activate|disable`) lives **inside** the authenticated
router.

## 2. Authentication, CSRF and ambient user

The API sub-router is mounted with three layers, from outside in:

```text
bind_client_identity  →  require_auth_or_device  →  bind_ambient_user  →  require_csrf  →  handler
```

- **`bind_client_identity`** extracts the data of the already verified client
  certificate (mTLS) and leaves it in the request extensions.
- **`require_auth_or_device`** accepts the session cookie or an API key. It also
  accepts a verified certificate **only** on `/api/method/*`: on
  `/api/resource/*` a certificate never replaces a role.
- **`bind_ambient_user`** resolves the optional user and runs the rest inside
  `ferris_document::with_user`. Without a user, the engine has no identity and
  denies (fail-closed); a device authenticated by certificate has no session, so
  it falls into that case.
- **`require_csrf`** is internal to the API router: with session-cookie
  authentication, every mutating route requires `X-CSRF-Token`. API keys and
  `GET`/`HEAD`/`OPTIONS` are exempt. `/api/auth/login` and
  `/api/auth/mfa/verify` are outside because there is not yet a session to store
  the token; `/api/auth/logout` does carry it, with its own layer.

:::note[Tenant]
There is no per-request tenant middleware. `TenantConfig`/`TenantManager`
(`ferris-core/src/tenant.rs`) is the startup registry used by `ferris tenant` in
the CLI: one `<root>/<id>.json` file per tenant, cached by file signature.
Tenant errors that do reach a response are mapped to `404` (`NotFound`) and
`409` (`AlreadyExists`).
:::

## 3. The handler

```rust
pub(super) async fn update(
    State(state): State<Arc<ApiState>>,
    Path((doctype, name)): Path<(String, String)>,
    Json(body): Json<Value>,
) -> Response {
    match DocStore::update(&state.pool, &doctype, &name, body).await {
        Ok(value) => Json(value).into_response(),
        Err(e) => error_response(e),
    }
}
```

The handler is thin on purpose: it extracts, calls `DocStore` and translates the
error. It does not build SQL or decide permissions.

## 4. `DocStore`: effective metadata and context

`DocStore` lives in `ferris-api/src/store/` and is the facade used by the REST
handlers and the native modules. Before touching the engine:

1. `validate_doctype` and `validate_name` validate the route parameters.
2. `effective_meta(pool, doctype)` takes the metadata from the registry and
   applies, in this order, `CustomizationStore::apply` (custom fields and property
   setters) and `custom_docperm::apply` (`Custom DocPerm` overrides).
3. `context(...)` builds the `EngineContext` with that metadata, the effective
   `naming_type` of the DocType and `ferris_document::current_user()`.

That `current_user()` is the one set by `bind_ambient_user`. From it come the
`owner` on an insert and the subject of every permission decision.

## 5. `DocumentEngine`: authorize, validate, write

Inside the engine, the order is already described in
[lifecycle](/arquitectura/ciclo-de-vida/). What matters for a request:

- **Permissions before hooks.** `self.authorize(...)` runs before
  `BeforeValidate` so that a caller without `Write` cannot trigger effects or
  distinguish a 400 from a 403.
- **Field permissions after.** A field with a `permlevel` the caller does not
  reach is removed from the body; a `Password` is hashed; a `Secret` is
  encrypted.
- **Validation in the middle.** `validate(meta, &document)` applies `reqd`,
  `max_length`, `min_value`/`max_value` and the fieldtype rules.
- **A single `WriteSink`.** `Db` for a standalone write, `Tx` for a batch. The
  same path writes the row, the version and the naming counter.

## 6. `ferris-db`: SQL and error classification

The engine does not write SQL by hand except in a few exceptions; it builds
`Stmt` with bound values and quotes identifiers with
`Ident::new(name)?.quote(dialect)`. `Db` carries its `Dialect`, so the SQL is
written for the real backend and there is no way to forget which one it is.

Driver errors are converted **once**, in `ferris-db/src/error.rs::classify`, into
`DatabaseError::{Constraint, PoolExhausted, Query}`. That is why the engine can
translate a uniqueness violation into `DocumentError::AlreadyExists` without
reading the message text.

## 7. The response and the errors

`error_response` is the only mapping from `ferris_core::Error` to HTTP status:

| Error | Status |
|---|---|
| `DocumentError::NotFound`, `SchemaError::DocTypeNotFound` | `404` |
| `Validation`, `AuthzError::InvalidPolicy` | `400` |
| `DocumentError::AlreadyExists`, `WorkflowError::AlreadyExists`, `SchemaError::DuplicateField` | `409` |
| `AuthError::TooManySessions` | `429` |
| `AuthError(_)` | `401` (without `WWW-Authenticate`) |
| `Authz(_)` | `403` |
| `SingleNotCreatable` / `SingleNotDeletable` | `405` |
| `JobError::Timeout` | `504` |
| rest | `500` |

A `4xx` keeps its message, because it describes the caller's input. A `5xx`
**does not**: it is logged with the full error (SQL, paths, tables) and the
response says only `internal error`.

## 8. The surfaces that consume the API

There are two consumers and neither shares a process with the engine:

```text
Desk (SPA Solid)  : navegador → effects.ts → /api/doctype/meta, /api/resource ─┐
CMS / portal      : navegador → ferris-server::cms_page → ferris-website ──────┤
                                                                               ├─▶ DocStore → effective_meta / DocumentEngine
                                                                               ┘
```

- **The Desk is an SPA.** `ferris-desk-web` is served as static files
  (`index.html`, `assets/` and `pkg/*.wasm`); the route is resolved by the
  browser's router. Every piece of data goes through `/api`, and the only network
  surface is `ferris-desk-web/src/lib/effects.ts`: a view dispatches a command,
  the wasm core decides and the effect performs the `fetch`. The SPA never talks
  to the database or the engine.
- **The public CMS is served by `ferris-website`.** A published `Web Page`/`Web
  Form` is resolved in the catch-all of `pages.rs`: the stored `html` is served
  as is (with the CSP nonce), a `Web Page` without `html` falls back to the
  sanitized `main_section`, and a form `POST` creates **one** document with the
  engine. A draft page is `404`, never a preview.
- **The same metadata and the same engine.** `GET /api/doctype/meta/{doctype}`
  and the SPA write go through `DocStore`; a public form with a session uses
  `DocStore::create`, and a guest one uses `effective_meta` + `DocumentEngine`
  with `allow_anonymous` (`Lead`/`Contact` only). The rules and the payload are
  the same; what changes is who authorizes: the SPA carries a session and CSRF,
  and the public form goes through route → rate limit → body → CSRF →
  authorization → engine.

## 9. Why a single route for typed and dynamic

`POST /api/resource/ToDo` and `ToDo::insert(&db)` end up in
`DocumentEngine::create`. There is no "fast" route for compiled types and no
alternative `Resource`: if there were two, the second would skip something —a new
hook, a field permission, the `modified` stamp— and nobody would notice until
production.

The practical consequence for anyone extending the framework: **a behavior
change is made in the engine**, not in the handler.
