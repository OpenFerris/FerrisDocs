---
title: Security
description: Sessions, CSRF, CSP, secret redaction, WASM sandbox, mTLS, isolation and the limits of Ferris's security model.
---

Ferris takes a **fail-closed** stance: what is not configured is not enabled, and
what is requested without being compiled stops boot. This page lists the layers
that exist, the ones that do not, and the decisions an operator still has to make.

## Authentication and sessions

- Local login with a password (Argon2) or OAuth2 + userinfo with PKCE S256 forced.
- Session backed by the database (`tab_session_store`), not only in memory.
- `__Host-ferris_session` cookie when there is TLS in `[server.tls]` **or**
  `[server] external_url` is `https://`; then it is `HttpOnly`, `SameSite=Lax`,
  `Secure`, `Path=/` and without `Domain`. Only on plain HTTP in development is it
  called `ferris_session` and omits `Secure`. Deletion reuses the same name,
  `Path`, `Secure` and `Domain`.
- Absolute lifetime of `session_timeout_minutes` (60 min) and a sliding window of
  `session_idle_timeout_minutes` (30 min); each request renews the second, not the
  first.
- Lockout after 5 failed attempts for 15 minutes; the account counter and
  `locked_until` are persisted in the user row and apply to all replicas. The per-IP
  limit is local to the process. A successful login clears them.
- Maximum of 5 concurrent sessions per user; an extra login is rejected, it does
  not evict the previous one.
- Configurable password policy: minimum length, the
  uppercase/lowercase/digit/symbol classes and `password_min_score` (0–4, a local
  heuristic for common words, repetitions and variety). `GET
  /api/auth/password-policy` publishes the threshold; the policy is edited in
  `[auth]`, not in the Desk.
- Optional LDAP in `LDAP Settings`: direct bind with the password sent or service
  bind and search, `ldap://`/`ldaps://`, StartTLS and timeout. It is
  **fail-closed**: a rejected bind does not fall back to the local password unless
  `allow_local_fallback` is on. Roles are not copied from the directory to an
  existing account.
- Optional TOTP MFA, with two-step activation and **password re-authentication** in
  `enable`/`activate`/`disable`.
- Password recovery, email verification and invitations with single-use tokens;
  only their SHA-256 digest is stored.
- `Activity Log` records `login`, `logout` and `login_failed`.

There is no bearer token or signing secret: the cookie is the session identifier
and the registry is the authority. Signing out (or "sign out everywhere") deletes
the row and notifies the realtime engine so it closes the sockets.

## Second factor, recovery and API keys

- `User.mfa_secret` is a `Secret` field: the engine encrypts it with AES-256-GCM and
  requires a `[secrets]` key. Without a key, enabling or rotating MFA **fails
  closed**; the secret is never written in the clear.
- The last spent TOTP step is persisted in `User.mfa_last_step` with an atomic
  conditional write: a code cannot be repeated even against another replica.
- Reset and verification tokens are stored as a SHA-256 digest, expire (1 h and
  48 h) and are single-use. The reset request always responds `204`: it does not
  reveal whether the address has an account.
- API keys are stored as a `sha256:<64 hex>` digest; the secret is shown once. An
  inherited row with `$argon2...` is updated to the digest on the first successful
  use. Expired or revoked keys are rejected.

## OAuth and email verification

- The flow is **OAuth2 + userinfo**, not OpenID Connect: an `id_token` is not
  validated (no JWKS, `iss`, `aud` or `nonce`). A provider with `oidc = true` stops
  boot.
- `require_verified_email` is `true` by default; an absent or false
  `email_verified` is rejected.
- The provider's stable `sub` is linked to `User.oauth_subject` and a different
  `sub` is rejected; the email alone does not link an account.
- The OAuth `state` lives in `tab_oauth_state` (single-use, 600 s TTL), so the
  callback can be completed on any replica.
- Per-API-key quotas and general rate limiting are **not** Ferris's: they go in the
  gateway or the proxy.

## Several replicas

What decides a login does not live in the process's memory: the lockout and the
TOTP step are persisted in the user row, the OAuth `state` in `tab_oauth_state` and
the session in `tab_session_store`. The `User Permission` snapshot is reloaded
every 30 seconds in each instance: a write on another replica takes at most that
window to apply, and a failed refresh keeps the last good snapshot.

## Write auditing {#auditoría-de-escrituras}

In a server process (`serve`/`run`), each confirmed insert, update, submit, cancel
and trash leaves an `Audit Event` row. The observer belongs to the **host**, not to
the caller: it is registered once at boot and also covers the DocTypes an app
registers later.

| Field | Origin |
|---|---|
| `actor` | Ambient write user (or the engine context's principal if there is none). |
| `app` | App whose dispatch caused the write; empty for a framework write. |
| `doctype`, `document_name`, `action` | Document and life-cycle verb (`insert`, `update`, `submit`, `cancel`, `trash`). |
| `request_id`, `job_id` | Correlation of the HTTP request or the claimed job, when it exists. |

The host derives those values from the execution context; it **does not read them
from the request body**. The row is inserted as the system identity and the table
is append-only: the store rejects `update` and `delete` even for `System Manager`,
and no role receives `create`/`write` in its declaration. The only read rule is for
`System Manager` (plus `Administrator`'s usual bypass).

A write with `write-disposition.silent` also leaves a trace: `silent` keeps the app
from re-entering its own handlers, not the host from observing the write. `Audit
Event` itself is excluded from the observer so it does not audit itself. If the row
insert fails, a `warn` is emitted and the business write —already confirmed— is not
reverted.

Auditing covers **writes**, not reads. Reads still only have the request logs and
`View Log`.

## CSRF

Every mutation authenticated by **cookie** requires `X-CSRF-Token`. The token is
delivered by login or `GET /api/auth/session`, and the Desk returns it on every
call.

| Case | CSRF |
|---|---|
| Session cookie + `POST`/`PUT`/`PATCH`/`DELETE` | Required |
| `Authorization: token <key>:<secret>` | Exempt |
| `GET`/`HEAD`/`OPTIONS` | Exempt |
| Client certificate on `/api/method/*` | Exempt |

`logout` also carries CSRF: it is a public route with an effect on the session, and
a form from another site must not be able to close it.

## Security headers

Every response, including the 404, goes out with:

The socket.io WebSocket is *same-origin*, so `connect-src 'self'` covers it; the
code **forbids** explicit `ws:`/`wss:` (there is a test that checks it), because
opening them would allow exfiltration to any host.

```text
Content-Security-Policy: default-src 'self';
  script-src 'self' 'nonce-<aleatorio>' 'wasm-unsafe-eval' blob:;
  worker-src 'self' blob:;
  child-src 'self' blob:;
  style-src 'self' 'unsafe-inline';
  img-src 'self' data: blob: https://tile.openstreetmap.org;
  font-src 'self' data:;
  connect-src 'self';
  object-src 'none'; base-uri 'self'; form-action 'self';
  frame-ancestors 'self'
X-Content-Type-Options: nosniff
X-Frame-Options: SAMEORIGIN
Referrer-Policy: strict-origin-when-cross-origin
Strict-Transport-Security: max-age=31536000; includeSubDomains
X-XSS-Protection: 0
```

- The **nonce** is generated per response and stamped on the inline `<script>` tags
  the server emits: the public site bootstrap and the document globals. The Desk
  bundle is a `same-origin` module and does not need a nonce.
- `script-src` does **not** include `'unsafe-eval'`. What it does carry is
  `'wasm-unsafe-eval'`, which allows instantiating same-origin wasm (`pkg/*.wasm`)
  without opening JavaScript `eval`.
- `blob:` in `script-src` exists for one thing only: the **Client Script** module,
  which the Desk loads with `import()` from a blob. `worker-src`/`child-src` cover
  it for workers and for attachments the browser materializes.
- `style-src 'unsafe-inline'` is needed because the Desk sets theme and dashboard
  geometry custom properties in `style` attributes; it does not enable external
  stylesheets.
- `img-src` names a specific host for the geolocation widget's tiles; there is no
  `https:` wildcard.

`frame-ancestors` and `X-Frame-Options` block clickjacking. `X-XSS-Protection: 0`
disables the obsolete XSS filter, which introduces more problems than it solves.

## Secret redaction

Three layers, not one:

1. **Types**: `DatabaseConfig`, `AuthConfig`, `RedisConfig`, `SearchConfig`,
   `EmailAccountConfig`, `S3Config`, `AzureConfig`, `SecretsConfig` and `CliConfig`
   have a hand-written `Debug` that masks their credentials. A `{:?}` in a log does
   not print them.
2. **Reports**: `ferris config show` replaces with `<redacted>` the keys
   `password`, `passwd`, `secret`, `token`, `access_token`,
   `refresh_token`, `api_key`, `private_key`, `signing_key`, and the password of a
   URL.
3. **Values**: `SecretValue`, the plaintext of a `Secret`, implements neither
   `Display` nor `Serialize`; it only comes out through a read that explicitly
   asked to reveal it.

:::caution
`ferris.toml` stores credentials in the clear. Redaction prevents leaking them on
screen and in logs, it does not encrypt them on disk. Protect the file or generate
an ephemeral one from the secrets manager.
:::

## WASM sandbox

A plugin does not receive the process; it receives a world and a set of
capabilities.

- **World**: `<wasm_dir>/<app>/` (`apps/<app>/` in a bench,
  `sites/<site>/plugins/<app>/` in a site) mounted at `/world`, read/write. The
  preopen is the sandbox: wasmtime rejects `..`, paths that escape the root and a
  symlinked root. The mount is per instance, so one app does not see another's
  world.
- **Primordial capabilities**, always granted: its own routes, outbound HTTP under
  policy, docstore, config, scheduler, notifications, pubsub and its world.
- **Specific capabilities**, declared by the app and approved by the operator in
  `grants.toml`: `http-unrestricted`, `tls-client`, `tls-server`, `streams`,
  `streams-listen`, `udp`, `raw-sockets`, `dns-server`, `pki`, `process`,
  `overrides` and `threads`.
- **Resources**: each guest call has a CPU deadline (wasmtime epoch clock) and the
  payloads are bounded.

There is no `[apps] trusted`, no grant list, no trust profile. Declaring a specific
capability is the request and the grant; the host applies it and rejects the import
if it is not there. An app cannot read the operator configuration's `secret` keys.

## mTLS and devices

With `[server.tls] client_ca_path`, the server requests a client certificate and
verifies it against that CA. With `require_client_cert = true`, it requires one.

- The certificate is attached to the request in the handshake, before any route.
- It is accepted as a credential for `/api/method/*`, not for `/api/resource/*`.
- The internal CA (`[server.pki]`) issues device certificates and keeps the
  revocation list consulted in the handshake: a revoked certificate is rejected
  before running the route.
- The CA key is never handed to a plugin.

## Isolation

| Level | How it is isolated |
|---|---|
| WASM app | Its own world, capabilities, CPU deadline, no access to the host. |
| Request | Session or certificate; per-DocType and role permissions. |
| Files | Per-file ACL; `/private/files/<path>` with session and ACL; signed downloads with expiry and HMAC; `/backups/*` for administrators only. |
| Process | One database per process. |

:::danger[Multi-tenant]
`TenantManager` and `ferris tenant` manage tenant configurations (one JSON per
tenant, with its database, Redis, files and admin), but the server does **not**
resolve the tenant by `Host` on the request path. A process serves the database its
configuration says. Do not present an installation as multi-tenant by host without
putting a router in front that selects the instance.
:::

## What Ferris does NOT do

- **No WAF** or application payload filtering.
- **No global rate limiting** per IP or per route, and no per-API-key quotas; only
  per-user login lockout and the recovery flow's limiter. Quotas, if needed, go in
  the gateway or the proxy.
- **No antivirus** or analysis of uploaded files.
- **No encryption of the configuration file**.
- **No automatic rotation** of integration secrets or certificates.
- **No SAML SSO** or OIDC/`id_token` validation; OAuth2 + userinfo is the supported
  mechanism.
- **No multi-tenant isolation by host** in the server.
- **No Prometheus metrics** or wired OTLP traces.
- **No read log** beyond the request logs.

## Hardening checklist

- [ ] Secrets key per environment, never in the repository. MFA cannot be enabled
      without it.
- [ ] TLS with `min_version = "1.3"` if the client supports it.
- [ ] Correct `external_url` and HTTPS: it decides the cookie's `Secure`; CORS off
      or with an explicit list.
- [ ] `body_limit_mb` and timeouts aligned with the proxy.
- [ ] Database with `verify-full` and a least-privilege user.
- [ ] Files and plugin worlds on volumes with restricted permissions.
- [ ] `[secrets] previous_keys` only while rows remain to be rewritten.
- [ ] Review which apps are in `[apps] enabled` and which capabilities they
      declare.
- [ ] `ferris doctor` in the deployment pipeline.
- [ ] Request logs collected and alerted on 5xx.

## Hardened example

```toml
[server]
external_url = "https://erp.example.com"
enable_cors = false
body_limit_mb = 25
request_timeout_secs = 30

[server.tls]
cert_path = "/etc/ferris/tls/fullchain.pem"
key_path = "/etc/ferris/tls/privkey.pem"
min_version = "1.3"

```

```bash
openssl rand -hex 32                       # FERRIS_SECRET_KEY
curl -sI https://erp.example.com/health | grep -i strict-transport-security
```

The second check must return the HSTS header; if it does not appear, the process is
not seeing the request over HTTPS or the proxy is stripping it.
