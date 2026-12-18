---
title: Native modules
description: How ferris-api defines the Module contract, how a vertical implements its routes, and how the server composes them without the API knowing the feature.
---

`ferris-api` is the generic REST facade and the **native module contract**. It
does not know `ferris-print`, `ferris-report` or any other vertical. Each feature
implements the `Module` trait in its own crate and `ferris-server` composes it at
startup.

This is not a cosmetic separation: it is the condition for a feature to be truly
optional, for it to be tested in isolation, and for a future features repository
not to force the API to depend on it.

## Dependency direction

```text
ferris-core / schema / document / auth
              ▲
         ferris-api        ← trait Module, ModuleState, REST genérica
              ▲
   ferris-print, ferris-report, …   ← implementan Module (feature `http`)
              ▲
        ferris-server      ← composition root: los conoce y los monta
```

The arrow never reverses. A test in `ferris-api` reads its `Cargo.toml` and fails
if a direct dependency on `ferris-print`, `ferris-report` or `ferris-realtime`
reappears.

## The contract

```rust
#[async_trait]
pub trait Module: Send + Sync {
    fn name(&self) -> &'static str;
    fn order(&self) -> ModuleOrder;                 // Core | Vertical

    fn register_doctypes(&self);
    fn register_workspaces(&self) -> WorkspaceRegistration;
    fn register_methods(&self, methods: &MethodRegistry);

    fn mount(&self) -> &'static str;                // "/api" by default
    fn routes(&self) -> Router<ModuleState>;
    fn public_mount(&self) -> &'static str;         // "/" = no public routes
    fn public_routes(&self) -> Router<ModuleState>;
    fn openapi(&self) -> OpenApiFragment;

    async fn boot(&self, ctx: &ServiceContext) -> Result<()>;
    async fn shutdown(&self, ctx: &ServiceContext);
}
```

- **`ModuleState`** contains `Arc<ApiState>` and `AuthState`. A handler still
  extracts `State<Arc<ApiState>>` or `AuthenticatedUser`; the module state
  resolves them with `FromRef`. It does not see any UI state, the plugin store or
  the file service.
- **`mount()` + relative routes.** `PrintModule` declares `mount() = "/api"` and
  routes `/print/...`; the host nests them and the public URL remains
  `/api/print/...`.
- **`openapi()`** returns the full paths (`/api/print/...`) that the host merges
  into `/api/openapi.json`. The router and the documentation come from the same
  registry.
- **`ModuleRegistry`** orders the modules (`Core` before `Vertical`) so that
  mounting and the document are deterministic, and starts/stops the lifecycle in
  reverse order.
- **Public routes** (`public_mount` different from `/`) are mounted **before**
  the auth layers. This is the slot for a signed download: the handler validates
  its own signature and must not go through `require_auth`. The `/` prefix is
  reserved so that a module cannot register a catch-all ahead of the server.

## Security: the host provides it, not the module

A module **does not mount** its own authentication or CSRF. The server nests its
router inside the same layers as the generic API:

- `require_auth_or_device` and `bind_client_identity` wrap the entire API router
  in `ferris-server`;
- `require_csrf` is applied inside `api_router_with_modules`, before resolving
  the state.

The practical consequence: a module route without authentication responds `401`
just like `/api/resource/...`; a mutation with a cookie requires the CSRF token.
If a module could mount its own router at the root, it could bypass the policy,
so the contract does not allow it.

## Lifecycle

`ServiceContext` carries what a module needs to start: `Db`, `AuthState`,
`Arc<Config>`, `FeatureFlags` and the active roles (`api`, `web`, `realtime`,
`worker`, `scheduler`). It does not carry UI state, the plugin store or server
types.

The order is:

1. `ferris-server` builds the registry before the authz bootstrap, so that the
   DocTypes declared by verticals enter the same policy installation.
2. `ModuleRegistry::boot` starts each module in order. A failure is fatal: the
   process does not serve a role it could not prepare.
3. `build_router` mounts the routes, the methods and the OpenAPI.
4. When the listener stops, `ModuleRegistry::shutdown` walks the modules in
   reverse order.

`FilesModule` is the complete example: `boot` builds the store and the signed
download service; if the store cannot be opened, it leaves the routes absent
(404) instead of taking the process down. Its API routes and its public route
use the same service, and `register_methods` installs the `files.list` base that
an app can override.

## Ports and handles

A module must not depend on `ferris-jobs` or `ferris-email` to enqueue a job or
send an email: that would reverse the direction of the graph. The contract lives
in `ferris_core::ports` and the host installs it once:

- `QueuePort` receives a `JobRequest` (`job_type`, `payload`, optional `queue`).
  `ferris_jobs::ports::JobQueuePort` adapts it to the real queue; the adapter
  persists/enqueues and exposes neither Redis nor SQL to the module.
- `MailerPort` receives a neutral `EmailMessage`. The host implements it with the
  `email` hub (`EmailHubMailer`), which enqueues in the same queue as the email
  worker; a module never sees SMTP credentials.
- `ServiceHandles` is the typed bag that travels in `ServiceContext.handles`.
  Each slot is a `OnceLock`: the first installation wins, so a second boot or a
  hot reload does not replace the live service. `queue()`/`mailer()` return
  `Option<Arc<dyn …>>`.

The composition root builds the default queue and the mailer **before**
`modules.boot`, so that a module can use them during startup. The ports let
`email` and `integrations` consume the infrastructure without seeing
credentials; the host keeps the runtime and passes it already built.

## The notification port

`ferris-api` does not call `ferris-realtime` to publish document changes: it
publishes through `ferris_api::notify::Notifier`.

- the default sink is a no-op;
- `ferris-server` installs an adapter that forwards to `ferris_realtime` when the
  `realtime` feature is compiled and the role is active;
- a confirmed write does not fail because a socket is unavailable: the adapter
  logs the error and moves on.

## Migration status

| Vertical | Declarations | Routes | Lifecycle |
|---|---|---|---|
| `files` | yes | API + signed public + `/private/files` | yes (store + downloads) |
| `print` | yes | API + base methods | no-op |
| `report` | no-op | API | no-op |
| `email` | yes | `/api/email/*` | the hub/worker lives in the server, which passes it its ports |
| `integrations` | yes | — (hooks and DocTypes only) | the runtime (hooks/webhooks) lives in the server |
| `website` | yes | public CMS | no-op |
| `realtime` | — | socket.io layer over the listener | startup in the server |
| `jobs`, `scheduler` | — | — | startup in the server |
| `script` | — | hooks and `/api/method/script.*` | no-op |

**All** verticals implement `Module` and are registered in
`ferris-server/src/router/modules.rs`; those that do not contribute a table of
their own (`jobs`, `scheduler`, `script`, `website` outside the catch-all and
`integrations`, whose routes are hooks) still use the trait to declare their
presence and their lifecycle. `email` mounts its routes; `integrations` shares
the queue and the mailer through `QueuePort`/`MailerPort` without seeing SMTP
credentials. The host remains the owner of startup: `boot` and `shutdown` exist
in the contract, and a module that starts nothing leaves them as `no-op`.

Document permissions are not duplicated in the module: they stay in the DocType
metadata and in the central `Authorizer`. A module declares routes; not a second
permission policy. UI extensions are still registered through the global
catalogue; that is the next declarative block that can enter the trait.

## Adding a feature

1. Implement the logic in the vertical's crate. The engine does not depend on
   HTTP.
2. Expose a module behind an `http` feature (so that someone who only wants the
   engine does not drag in `ferris-api` or axum):

   ```toml
   [features]
   default = []
   http = ["dep:ferris-api", "dep:axum", ...]
   ```

3. Implement `Module` with `name`, `register_doctypes`, `register_workspaces`,
   `mount`, `routes`, `openapi` and, if it starts anything, `boot`/`shutdown`.
4. Add a line in `ferris-server/src/router/modules.rs`, under the feature `cfg`
   and the `[features]` switch:

   ```rust
   #[cfg(feature = "print")]
   if features.print {
       modules.push(Arc::new(ferris_print::PrintModule));
   }
   ```

5. Test the handler in the vertical and the real mounting in `ferris-server`.
   The composition test checks that the route responds, that it returns `401`
   without authentication and that its path appears in `/api/openapi.json`.

Today **all** verticals implement the contract: `files`, `print`, `report`,
`email`, `integrations`, `website`, `realtime`, `jobs`, `scheduler` and `script`,
plus `backups` and the framework base methods. `jobs` and `scheduler` do not mount
HTTP routes, but they do use `boot`/`shutdown` to start and stop their workers;
the trait exposes both from the original contract.

## Minimal native surfaces

A native module contributes the **minimal surface** of its vertical (ADR 0014):
portal and Web Forms with raw `html`/`javascript`/`css` (no `Web Form Field` and
no preview; the editor is the generic form); Print as engine + formats, preview
and render + simple viewer (no builder and no `Letterhead`); Email as the
`/api/email/*` API over the DocTypes (no inbox or composer). A WASM app extends
or overrides **published methods** (`descriptor.method.overrides` +
`data::call`); it does not duplicate the native surface, and without `overrides`
it fails to load.

## What remains framework

Not everything should be a module. The generic document API, metadata,
permissions, session/MFA/OAuth, Desk, notifications, JSON-RPC, GraphQL and Batch
are the core and stay in `ferris-api`. A module contributes the **surface of one
vertical**, not a second implementation of those policies.

The boundary is the same as in WASM: the host defines the frame and the rules;
the app or the module contributes its declaration. The difference is that a
native module shares the process and the database, and a WASM app runs in the
sandbox.
