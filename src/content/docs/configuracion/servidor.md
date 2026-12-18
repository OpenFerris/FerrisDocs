---
title: Server
description: "Reference for [server] in ferris.toml: listener, roles, limits, CORS, TLS, mTLS, PKI and public URL."
---

The `[server]` section decides which address Ferris listens on, which roles it
serves, how much it accepts per request and how it presents itself to a proxy or
an OAuth provider.

```toml
[server]
host = "0.0.0.0"
port = 8000
workers = 4
request_timeout_secs = 60
body_limit_mb = 50
roles = ["api", "web", "realtime"]
enable_cors = false
cors_origins = []
external_url = "https://erp.example.com"
```

## Fields

| Key | Type | Default | What it does |
|---|---|---|---|
| `host` | string | `"0.0.0.0"` | Bind address of the HTTP/HTTPS listener. |
| `port` | u16 | `8000` | Listener port. |
| `workers` | usize | available cores | Worker threads of the server's Tokio runtime. `ferris serve` builds the runtime with this value. |
| `request_timeout_secs` | u64 | `0` | Global request timeout, in seconds. `0` disables the layer; a positive value answers `504` on expiry. |
| `body_limit_mb` | usize | `0` | Maximum request body, in MiB. `0` leaves the framework's own per-route ceiling in place. |
| `roles` | array | `["all"]` | Roles the process starts. |
| `enable_cors` | bool | `false` | Enables the CORS layer. |
| `cors_origins` | array | `[]` | Explicit origin allowlist. |
| `external_url` | string | undefined | Public origin for absolute URLs. |
| `[server.tls]` | table | undefined | TLS/mTLS terminated in the process. |
| `[server.pki]` | table | undefined | Internal CA that signs device CSRs. |

:::note
`request_timeout_secs` and `body_limit_mb` are only wired when they are greater
than zero (`ferris-server/src/router/build.rs`); the default `0` means "no global
timeout" and "no extra body cap", not "zero seconds" or "zero bytes". `workers`
is applied: `ferris serve` passes it to the runtime builder.
:::

## Roles

The valid values are `api`, `web`, `realtime`, `worker`, `scheduler` and `all`. An
unknown name is a boot error, even if `all` is also present, so that a typo is not
masked.

| Role | What it mounts |
|---|---|
| `api` | `/api/*`, public sessions, OAuth, `/health`. It is the base of every build. |
| `web` | The Desk's Solid SPA: `index.html`, `/assets/*` and `/pkg/*`. There is no `/static/*`; `/assets/` and `/pkg/` are served with caching and the rest of the bundle path is not cacheable. It also serves the CMS. |
| `realtime` | Socket.IO at `/socket.io` on the same listener. |
| `worker` | Consumer of the job queue (`jobs`). |
| `scheduler` | Cron and scheduled jobs. |

`--all` and `roles = ["all"]` ask for all of them, but `[features]` and the Cargo
features still rule: a disabled role does not start, and the log says whether it
was a configuration flag or a feature that was not compiled.

```bash
ferris serve --all
ferris serve --api --web
```

## CORS

CORS is off by default. When enabled, **only** the origins in `cors_origins` are
accepted; there is no wildcard mode.

```toml
[server]
enable_cors = true
cors_origins = ["https://app.example.com", "https://admin.example.com"]
```

A `"*"` entry is rejected with a warning and not applied. The layer allows
credentials (the session travels in a cookie), which is why the explicit list is
mandatory. It also exposes `X-CSRF-Token`, which the Desk returns on every
cookie-authenticated mutation.

```bash
ferris serve --cors-origin https://app.example.com
```

## TLS and mTLS

With `[server.tls]`, Ferris terminates TLS in the process. Without that table it
serves plain HTTP, which is the development mode.

```toml
[server.tls]
cert_path = "/etc/ferris/tls/fullchain.pem"
key_path = "/etc/ferris/tls/privkey.pem"
min_version = "1.2"
```

| Key | Meaning |
|---|---|
| `cert_path` | Server PEM chain, leaf first. |
| `key_path` | PEM key (PKCS#8, PKCS#1 or SEC1). |
| `min_version` | `"1.2"` (default) or `"1.3"`. Any other value fails. |
| `client_ca_path` | CA(s) that sign client certificates; enables mTLS. |
| `require_client_cert` | Requires a verified client certificate. |

`require_client_cert = true` without `client_ca_path` is a boot error: a server
that claims to require identity and has nothing to verify it against must not come
up. With `client_ca_path` and no requirement, the certificate is requested and, if
valid, attached to the request; without it, the client stays anonymous.

Client certificates are accepted as a credential for `/api/method/*`; they do not
replace a session role on `/api/resource/*`.

### Flat variables

In containers it is often more convenient to inject paths than tables:
`FERRIS_TLS_CERT`, `FERRIS_TLS_KEY`, `FERRIS_MTLS_CLIENT_CA`,
`FERRIS_MTLS_REQUIRE` and `FERRIS_TLS_MIN_VERSION`. Defining only one of the two
certificate paths does not disable TLS: the boot fails because the missing file
cannot be read.

## Internal PKI

`[server.pki]` enables the CA that signs device certificates and, at the same
time, the revocation list consulted during the mTLS handshake.

```toml
[server.pki]
ca_cert_path = "/etc/ferris/pki/ca.pem"
ca_key_path = "/etc/ferris/pki/ca-key.pem"
default_ttl_seconds = 7776000   # 90 days
```

The key must be ECDSA P-256/P-384 or Ed25519: the `ring` backend does not sign
with RSA, and an RSA CA is rejected on load instead of issuing useless
certificates. The CA is never handed to a plugin; only the issued material is. Via
the environment: `FERRIS_CA_CERT`, `FERRIS_CA_KEY` and `FERRIS_CA_TTL_SECONDS`.

## Public URL

`external_url` is the origin used to build absolute URLs that leave the process
(today the OAuth ones: `${external_url}/api/oauth/{provider}/callback`) and the
signal to mark the session cookie as `Secure`. It is written as
`external_url = "https://erp.example.com"` in `[server]`.

Without `external_url`, Ferris uses the bind `host:port` and the scheme implied by
TLS. That is only correct locally: behind a proxy, or with a `0.0.0.0` bind, the
provider rejects the callback. The boot warns when it detects that case.

:::danger
If you publish Ferris behind a proxy and the browser arrives over HTTPS, set
`external_url` to the `https://` origin. That value is enough for the cookie to be
`__Host-ferris_session` with `Secure`; the process does not need to terminate TLS.
Without it, the cookie is issued as `ferris_session` without `Secure` and would
travel over an insecure transport.
:::

## Examples

### Development

```toml
[server]
host = "127.0.0.1"
port = 8000
roles = ["api", "web", "realtime"]
enable_cors = false
```

With this profile, `ferris dev` starts without any session secret: the cookie is
`ferris_session` (no `Secure`) and the record lives in `tab_session_store`.

### Production with TLS in the process

```toml
[server]
host = "0.0.0.0"
port = 8443
roles = ["api", "web"]
request_timeout_secs = 30
body_limit_mb = 25
enable_cors = false
external_url = "https://erp.example.com"

[server.tls]
cert_path = "/etc/ferris/tls/fullchain.pem"
key_path = "/etc/ferris/tls/privkey.pem"
min_version = "1.3"

[server.pki]
ca_cert_path = "/etc/ferris/pki/ca.pem"
ca_key_path = "/etc/ferris/pki/ca-key.pem"
```

## Boot checks

A `serve` fails, with a message, when the `[features]` matrix asks for something
the binary did not compile, `[features]` leaves the role list empty,
`tls.require_client_cert` has no `client_ca_path` or `[server.pki]` points to a key
`ring` cannot use.
