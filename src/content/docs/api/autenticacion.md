---
title: Authentication (API)
description: Session-based login, cookie and CSRF, MFA with TOTP and backup codes, recovery, invitations, API keys and OAuth2 + userinfo.
---

Ferris authenticates with **cookie sessions**. The login validates the password
(Argon2id), creates a session in `tab_session_store` through `tower-sessions` +
`axum-login`, writes the cookie and returns the CSRF token in a header so the
client can mutate.

The session routes are mounted **outside** the `require_auth` middleware: they are
the way in. `logout`, on the other hand, carries the CSRF gate.

## Login

```http
POST /api/auth/login
Content-Type: application/json
```

```json
{ "username": "admin@local", "password": "ferrisAdmin123" }
```

`username` accepts both the user's `email` and `username`; the lookup tries
`email` first and `username` afterwards.

```bash
curl -s -i -c cookies.txt -X POST http://localhost:8000/api/auth/login \
  -H 'Content-Type: application/json' \
  -d '{"username":"admin@local","password":"ferrisAdmin123"}'
```

Successful response: `200` with the public identity and two artifacts.

```http
Set-Cookie: ferris_session=…; HttpOnly; SameSite=Lax; Path=/
X-CSRF-Token: 9f2c…
```

```json
{ "id": "admin@local", "email": "admin@local", "username": "admin",
  "full_name": "Administrator", "roles": ["System Manager"],
  "user_type": "SystemUser" }
```

The cookie is called `__Host-ferris_session` and carries `Secure` when TLS is
configured **or** `[server] external_url` is `https://`; in development over
plain HTTP it is called `ferris_session` and does not carry `Secure`. `logout` and
expired sessions clear the cookie with the same name, `Path`, `Secure` and
`Domain`.

Possible failures:

| Status | `error` | When |
|---|---|---|
| `401` | `unauthorized` | Empty credentials, invalid user/password, disabled account |
| `429` | `rate_limited` | Attempts exhausted (`max_login_attempts`, 5 by default) |
| `500` | `internal` | Storage failure; the message does not describe the cause |

The account lockout is persisted in `User.failed_login_attempts` and
`User.locked_until`, so every replica sees it; the per-IP counter is
local to the process. A successful login clears both. The IP is the TCP peer of
the connection: `X-Forwarded-For` and `X-Real-IP` are **not** consulted, because they are
controlled by the client.

Every rejected attempt writes a `login_failed` row in `Activity Log`; a
successful login writes `login` and a session close writes `logout`.

## MFA

If the account has MFA enabled, the login does **not** open a session: it responds `200` with

```json
{ "mfa_required": true, "challenge": "8b1d4a3e-…" }
```

The challenge lasts 5 minutes, is single-use and lives in **the session itself**, not in
a process map. That is why `verify` can land on another replica:

```bash
curl -s -c cookies.txt -D headers.txt -X POST \
  http://localhost:8000/api/auth/mfa/verify \
  -H 'Content-Type: application/json' \
  -d '{"challenge":"8b1d4a3e-…","code":"123456"}'
```

`code` is a TOTP (±1 period window) **or** a single-use backup code. Success
returns the response of a normal login, with cookie and CSRF.

### MFA self-service

The three routes sit inside `require_auth` and the CSRF gate. They also require the
**account password** in the body: a live session is not enough
to enroll another authenticator or to turn off the second factor.

```bash
# 1. Generate the secret and backup codes (does not activate yet)
curl -s -b cookies.txt -X POST http://localhost:8000/api/auth/mfa/enable \
  -H "Content-Type: application/json" -H "X-CSRF-Token: $CSRF" \
  -d '{"account_name":"admin@local","password":"ferrisAdmin123"}'
```

```json
{
  "secret": "JBSWY3DPEHPK3PXP",
  "otpauth_uri": "otpauth://totp/Ferris:admin@local?secret=…",
  "backup_codes": ["…", "…"]
}
```

The backup codes are returned **only** there; the server stores Argon2
hashes. The TOTP secret is stored as a `Secret` field (AES-256-GCM): without a
`[secrets]` key installed, `enable` fails closed with `KeyMissing` instead of
writing the secret in the clear.

```bash
# 2. Verify the first TOTP code; only then is it activated
curl -s -b cookies.txt -X POST http://localhost:8000/api/auth/mfa/activate \
  -H "Content-Type: application/json" -H "X-CSRF-Token: $CSRF" \
  -d '{"code":"123456","password":"ferrisAdmin123"}'
# {"status":"enabled","id":"admin@local"}

# 3. Disable by proving a TOTP or spending a backup code
curl -s -b cookies.txt -X POST http://localhost:8000/api/auth/mfa/disable \
  -H "Content-Type: application/json" -H "X-CSRF-Token: $CSRF" \
  -d '{"code":"123456","password":"ferrisAdmin123"}'
# {"status":"disabled","id":"admin@local"}
```

A missing or incorrect password is a `400` and changes nothing. `enable` on
an already active account, or `activate` with no pending secret, respond `400`. The issuer is `Ferris`; the digits, the period and the number of backup codes
come from `AuthConfig`, not from the request.

A TOTP cannot be reused: the last spent step is persisted in
`User.mfa_last_step` with an atomic conditional update, shared by
every replica.

## Password policy (read-only)

`GET /api/auth/password-policy` returns the active strength threshold. It requires a
session; there is no write verb because the value is deployment configuration
(`[auth] password_min_score`), not a Desk setting.

```json
{ "min_score": 3, "max_score": 4 }
```

Settings → Security shows these numbers and the heuristic that produces them. A
process with no policy installed responds `0` (composition only).

## Current session

```bash
curl -s -b cookies.txt -D headers.txt http://localhost:8000/api/auth/session
```

Returns the public identity and puts `X-CSRF-Token` back in the response.
It is the way to recover the token after reloading the page. Without a cookie or with an
expired session it responds `401` (`not signed in` / `session expired`).

The session expires by absolute time (`session_timeout_minutes`, 60) or by
inactivity (`session_idle_timeout_minutes`, 30). The sliding window is
renewed on every request; the absolute ceiling is not. A session with no absolute date
—an inherited row— is not considered live. When `max_sessions_per_user` (5) is exceeded,
the login responds `429` instead of evicting another tab.

## Logout

```bash
curl -s -o /dev/null -w '%{http_code}\n' -b cookies.txt -X POST \
  http://localhost:8000/api/auth/logout \
  -H "X-CSRF-Token: $CSRF"
```

It responds `204`, removes the session from the store and sends the cookie with `Max-Age=0`,
reusing the name, `Path`, `Secure` and `Domain`. It carries CSRF on purpose: a
form from another site must not be able to close your session.

## Password recovery and email verification

Both flows issue a 32-byte token, store only its SHA-256 digest in the
user row and send the link through the host's `MailerPort`. The token is not
logged or returned in the response.

| Route | Session | Response |
|---|---|---|
| `POST /api/auth/password-reset/request` | no | Always `204`; the body is `{"email":"…"}`. |
| `POST /api/auth/password-reset/confirm` | no | `204`, or `400` if the token is unusable. |
| `POST /api/auth/email/verify/request` | yes + CSRF | `204`. |
| `POST /api/auth/email/verify/confirm` | no | `204`, or `400` if the token is unusable. |

```bash
# Request the link: the response does not distinguish an existing account
curl -s -o /dev/null -w '%{http_code}\n' -X POST \
  http://localhost:8000/api/auth/password-reset/request \
  -H 'Content-Type: application/json' -d '{"email":"ada@example.com"}'

# Spend the token and set the new password
curl -s -o /dev/null -w '%{http_code}\n' -X POST \
  http://localhost:8000/api/auth/password-reset/confirm \
  -H 'Content-Type: application/json' \
  -d '{"token":"…","new_password":"una-clave-larga"}'
```

`password-reset/request` responds `204` for an unknown address, a
disabled account or a storage failure: there is no user
enumeration. The reset link is valid for **1 hour**; the verification one,
**48 hours**. Both are single-use.

Verification is requested from a session (`POST /api/auth/email/verify/request`,
with no body) and confirmed on the public route with `{"token":"…"}`. Without a mailer
configured the flow does not fail: a warning is logged and the request is still
`204`.

## Invitations

| Route | Role | Response |
|---|---|---|
| `POST /api/auth/invitations` | `System Manager` | `201` with the invitation, no token. |
| `GET /api/auth/invitations` | `System Manager` | List of invitations, no token. |
| `DELETE /api/auth/invitations/{id}` | `System Manager` | `204`. |
| `POST /api/auth/invitations/accept` | public | `204`, or a generic `400`. |

```bash
# Issue: default expiry 48 h; maximum 30 days
curl -s -b cookies.txt -X POST http://localhost:8000/api/auth/invitations \
  -H "Content-Type: application/json" -H "X-CSRF-Token: $CSRF" \
  -d '{"email":"ada@example.com","full_name":"Ada","roles":["System User"]}'

# Accept: creates the account and the token is spent
curl -s -o /dev/null -w '%{http_code}\n' -X POST \
  http://localhost:8000/api/auth/invitations/accept \
  -H 'Content-Type: application/json' \
  -d '{"token":"…","full_name":"Ada Lovelace","password":"una-clave-larga"}'
```

`ttl_seconds` bounds the validity (from 1 second to 30 days). The invitation is
single-use and the token travels only in the email; `User Invitation.token_hash` stores
its digest. An invalid, expired or already accepted token is a `400` that does not distinguish
the reason.

## API keys

The middleware accepts a credential without a cookie:

- `Authorization: token <key>:<secret>` — key from the `API Key` table.

There is no JWT and no endpoint that issues bearer tokens. A machine client uses its API
key; the Desk and the browser use the session cookie. A valid key is
**exempt** from CSRF: a cross-site attacker cannot attach that header without
knowing the secret.

Each account manages its own keys; the `secret` is returned **once** when
created and stored as a `sha256:<64 hex>` digest, never in the clear or in a
later listing.

```bash
# Issue: 201 with the secret, which cannot be read again
curl -s -b cookies.txt -X POST http://localhost:8000/api/auth/api-keys \
  -H "Content-Type: application/json" -H "X-CSRF-Token: $CSRF" \
  -d '{"description":"CI"}'
# {"id":"…","key":"…","secret":"…","expires_at":null}

# List (without hash) and revoke
curl -s -b cookies.txt http://localhost:8000/api/auth/api-keys
curl -s -o /dev/null -w '%{http_code}\n' -b cookies.txt -X DELETE \
  http://localhost:8000/api/auth/api-keys/… -H "X-CSRF-Token: $CSRF"
```

A disabled or expired key is rejected on every request. Old rows
with an `$argon2...` hash are accepted and rewritten with the SHA-256 digest
on the first successful use. Another account's key responds `404`, just like a
nonexistent identifier. Per-key quotas are **not** enforced by Ferris: if you
need them, configure them in the gateway or the proxy.

## OAuth2 + userinfo

```text
GET /api/oauth/providers
GET /api/oauth/{provider}/login?next=/desk
GET /api/oauth/{provider}/callback?code=…&state=…
```

- `login` generates a single-use `state`, persists it in `tab_oauth_state`
  (TTL 600 s) and binds it to this browser with an `HttpOnly` cookie,
  `SameSite=Lax` and `/api/oauth` scope; then it redirects (302).
- `callback` verifies the cookie, consumes the `state` in the database —so another
  replica can complete the flow—, exchanges the code with PKCE, resolves the
  account and opens a **session** (cookie + `X-CSRF-Token`), redirecting with 303 to
  `next` (`/desk` by default). The provider tokens never reach the
  browser.
- The account must exist and be enabled: there is no auto-provisioning, and an
  account with MFA enabled is rejected (the provider cannot supply the second factor).

It is **OAuth2 + userinfo**, not OpenID Connect. An `id_token` is **not validated**: there is
no JWKS signature and no `iss`/`aud`/`nonce`/`exp` check, and a provider with
`oidc = true` is rejected while building the manager instead of ignoring the token.

`require_verified_email` is `true` by default: if the userinfo does not bring
`email_verified: true`, the login is rejected. The `email` alone is not enough
to link an account: the provider's stable `sub` is bound to
`User.oauth_subject` on the first login and a different `sub` is rejected.

`next` only accepts internal paths; anything else falls back to `/desk`.

## Relevant configuration

```toml
[auth]
password_min_length = 12
password_require_uppercase = true
password_require_lowercase = true
password_require_numbers = true
password_require_symbols = false
session_idle_timeout_minutes = 30
```

The absolute lifetime is `session_timeout_minutes` (60 by default). The five
password policy values are enforced when creating, changing and
resetting a key.

The cookie is called `__Host-ferris_session` when there is TLS in `[server.tls]` or
`external_url` is `https://`; it then carries `Secure`, `Path=/` and no
`Domain`. In plain development HTTP it is called `ferris_session` and does not carry
`Secure`.
