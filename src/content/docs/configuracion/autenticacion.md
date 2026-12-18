---
title: Authentication (configuration)
description: "Sessions with tower-sessions, CSRF, password policy, MFA, recovery, invitations, API keys and OAuth providers in the [auth] section."
---

`[auth]` brings together the password policy, the second factor, session lifetime
and the OAuth providers the Desk can use to sign in. There is **no** JWT signing
secret anymore: the session is a cookie backed by `tab_session_store` and managed
by `tower-sessions` + `axum-login`.

```toml
[auth]
password_min_length = 12
password_require_uppercase = true
password_require_lowercase = true
password_require_numbers = true
password_require_symbols = true
password_min_score = 3
session_idle_timeout_minutes = 30
```

## Fields

| Key | Type | Default | Effect |
|---|---|---|---|
| `password_min_length` | usize | `8` | Minimum length, counted in characters. |
| `password_require_uppercase` | bool | `true` | Requires at least one uppercase letter. |
| `password_require_lowercase` | bool | `true` | Requires at least one lowercase letter. |
| `password_require_numbers` | bool | `true` | Requires at least one digit. |
| `password_require_symbols` | bool | `false` | Requires at least one symbol. |
| `password_min_score` | u8 | `0` | Minimum strength (0–4) of a local heuristic: length, classes, common words and repetitions. `0` keeps the composition policy. |
| `session_idle_timeout_minutes` | u64 | `30` | Sliding inactivity window. |
| `session_timeout_minutes` | u64 | `60` | **Absolute** session lifetime (ceiling). |
| `max_sessions_per_user` | u32 | `5` | Concurrent sessions; an extra login is rejected. |
| `max_login_attempts` | u32 | `5` | Failed attempts before lockout. |
| `lockout_duration_minutes` | u64 | `15` | Lockout duration. |
| `mfa_issuer` | string | `"Ferris"` | Issuer the authenticator app shows in the `otpauth://` URI. |
| `require_email_verification` | bool | `false` | Requires a verified email to sign in. |
| `[auth.oauth]` | table | no providers | Enables `/api/oauth/*`. |

The password policy applies when creating an account, when changing it and when
confirming a reset. The four character classes, the minimum length and, if
configured, `password_min_score` are checked together; a value that does not meet
them is a `400`. The score is local and dependency-free: with
`password_min_score = 3`, `Password1` is rejected for being a common word.

The Desk does not edit this policy: Settings → Security shows it read-only
(threshold and heuristic) by reading `GET /api/auth/password-policy`. To change it
you edit this section and restart the server; that way the value has a single
origin and is not duplicated in `System Settings`.

`User`'s `email` and `username` are **unique** (unique indexes): login resolves the
account by email and then by username, and a reset looks up by email, so two
accounts with the same address would make access and the recovery link resolve an
arbitrary account. A second signup with an email or username already taken is
rejected as a conflict.

:::caution[What `ferris serve` reads]
`ferris serve` transfers every key of this section to the core `AuthConfig`:
`password_*`, `session_timeout_minutes`, `session_idle_timeout_minutes`,
`max_sessions_per_user`, `max_login_attempts`, `lockout_duration_minutes`,
`mfa_issuer`, `require_email_verification` and `[auth.oauth]`. If a key is missing,
the default from the table applies.
:::

## Sessions

Login opens a session in `tab_session_store`. The cookie is `HttpOnly` and
`SameSite=Lax`; its name and the `Secure` attribute come from a single decision:

| Condition | Cookie |
|---|---|
| `[server.tls]` configured **or** `[server] external_url` starts with `https://` | `__Host-ferris_session`, with `Secure`, `Path=/` and no `Domain` |
| Neither | `ferris_session`, without `Secure` (development only) |

The `__Host-` prefix forces `Secure`, `Path=/` and no `Domain`, so the cookie
cannot be shadowed by a subdomain. The scheme comparison ignores case and leading
spaces, because the value is edited by a person.

`external_url` is the signal for a deployment behind a proxy that terminates TLS:
the process speaks plain HTTP, but the browser sees an HTTPS origin and a cookie
without `Secure` would travel over an insecure transport. Deletion (`logout`,
`logout-all`, expired session) uses the same name, `Path`, `Secure` and `Domain`,
with `Max-Age=0`; it never leaves an orphan cookie.

| Setting | Effective value |
|---|---|
| Absolute lifetime | `session_timeout_minutes` (60 min) |
| Inactivity window | `session_idle_timeout_minutes` (30 min) |
| Concurrent sessions per user | `max_sessions_per_user` (5) |
| Failed attempts before lockout | `max_login_attempts` (5) |
| Lockout duration | `lockout_duration_minutes` (15 min) |

The absolute lifetime is a ceiling checked when reading the session: a session
without that datum (for example, an inherited row) is **not** considered alive.
The sliding window is the TTL handed to the store: every request renews it and the
absolute ceiling does not move.

Only **failed** attempts count towards the lockout; a successful login clears the
counter persisted in the user row. The counter and `locked_until` live in the
database, not in memory: two replicas see the same lockout.

A password or MFA change changes the session *fingerprint* and invalidates all
existing sessions of that account.

### Routes without a session

| Route | Method | Function |
|---|---|---|
| `/api/auth/login` | `POST` | Validates credentials; opens a session or returns an MFA challenge. |
| `/api/auth/session` | `GET` | Returns the current session's identity and the CSRF token. |
| `/api/auth/mfa/verify` | `POST` | Completes the login MFA challenge. |
| `/api/auth/password-reset/request` | `POST` | Requests a reset link. Always `204`. |
| `/api/auth/password-reset/confirm` | `POST` | Spends the token and sets the new password. |
| `/api/auth/email/verify/confirm` | `POST` | Marks the email as verified. |
| `/api/auth/invitations/accept` | `POST` | Creates the account from an invitation. |

These routes stay outside `require_auth` because they are the way in or the way to
recover access. The recovery, verification and invitation ones respond generic
`204`/`400` and never say whether an address has an account.

### Routes with CSRF

`logout`, `logout-all`, MFA self-service, `POST /api/auth/email/verify/request`,
API keys and invitations carry the CSRF layer; MFA self-service, that request,
keys and invitations also require a session. `logout` deletes the session record
and notifies the realtime engine so it closes the sockets opened with that cookie.
`logout-all` deletes every `tab_session_store` row for the account by user index
and closes all its sockets. Neither is in `require_auth`: closing an already
expired session must not return a `401`.

## CSRF

Requests authenticated by **cookie** must send `X-CSRF-Token` with the value
delivered by login or `GET /api/auth/session`, on every mutating route. Callers
with `Authorization: token <key>:<secret>` (API key) and the `GET`/`HEAD`/`OPTIONS`
methods are exempt. The token lives in the session itself and is compared in
constant time. The layer lives inside the API router, after the session is
resolved.

## MFA

MFA is enabled **per user**, not with a global `[auth]` switch. Login responds with
a short-lived challenge (5 minutes) stored in the session itself —not in a global
map— and the client completes it at `/api/auth/mfa/verify`.

Self-service routes, authenticated and with CSRF:

| Route | Function |
|---|---|
| `POST /api/auth/mfa/enable` | Generates the secret and the `otpauth://` URI. |
| `POST /api/auth/mfa/activate` | Confirms the first code and activates MFA. |
| `POST /api/auth/mfa/disable` | Disables MFA for the user. |

**All three require the account password** (`password` in the body). A live cookie
is not enough to enrol another authenticator or to turn off the second factor: the
password is verified with `UserStore::verify_login` before writing anything.
`activate` additionally asks for a TOTP; `disable` asks for a TOTP or a backup
code. That way both factors are tested before changing the second one.

The URI issuer is `Ferris`. The code has 6 digits and a 30-second step by default.
Activation is two-step: a user cannot be left with MFA active without ever having
tested a code. A TOTP cannot be reused within its validity window: the last spent
step is persisted in `User.mfa_last_step` with an atomic conditional update, so the
replay protection also holds across replicas.

### The MFA secret is a `Secret`

`User.mfa_secret` is a `Secret` field: the engine encrypts it with AES-256-GCM and
only hands it to a read that requested `reveal_secrets()`. Storing it requires an
installed `[secrets]` key. **Without a key, `enable` and any MFA rotation fail
closed** (`KeyMissing`): no secret is written in clear and no row is left half
done. An inherited row with the secret in clear is still read; the next write
seals it.

## Password recovery and email verification

The service generates a 32-byte token and stores **only** its SHA-256 digest in
`User.reset_password_key` / `User.email_verification_key`, with its expiry in
`reset_password_expires_at` / `email_verification_expires_at`. The token travels
only in the body of the email the host's `MailerPort` sends; it is never logged or
returned in the response.

- `password-reset/request` always responds `204`, also for an unknown address, a
  disabled account or a storage failure. There is no user enumeration. The link is
  valid for **1 hour**.
- `password-reset/confirm` spends the token once and applies the password policy;
  afterwards it deletes the key and the expiry.
- `email/verify/request` is authenticated and CSRF-protected: the account requests
  the link for its own address. It responds `204`, even if it was already
  verified.
- `email/verify/confirm` is public and marks `email_verified`. The link is valid
  for **48 hours**.

Without a configured `MailerPort` the flow does not fail: a warning is logged and
the response is still `204`. An expired, already used or unknown token is a generic
`400`.

### Requiring the verified email

`require_email_verification` is **opt-in** and defaults to `false`, so an existing
installation does not change behaviour. With the switch on, a login with the right
password (and the second factor, if the account has one) for an account whose
`email_verified` is still `false` is rejected with `403` and the message "verify
your email address before signing in"; no session is opened. The check happens
**after** testing the credential, so it does not reveal whether the account exists.

An email verified by the OAuth provider (`email_verified: true`) satisfies the
policy: that is the IdP's proof. In that case the callback marks `email_verified`
on the local account before opening the session; if the write fails, a warning is
logged and the login continues.

## Invitations

`User Invitation` stores the token digest (`token_hash`), its expiry
(`expires_at`), who issued it (`invited_by`) and when it was accepted
(`accepted_at`). The invitation is single-use and creates the account when
accepted.

| Route | Role | Function |
|---|---|---|
| `POST /api/auth/invitations` | `System Manager` | Issues the invitation and sends the link. |
| `GET /api/auth/invitations` | `System Manager` | Lists the invitations, without the token. |
| `DELETE /api/auth/invitations/{id}` | `System Manager` | Revokes an invitation. |
| `POST /api/auth/invitations/accept` | public | Creates the account with the token. |

The default expiry is 48 hours and the maximum accepted is 30 days
(`ttl_seconds`). The list never includes the token or its digest. Accepting an
invitation is a `204`; an invalid, expired or already used token is a `400` that
does not distinguish the reason.

## API keys

Each account issues its own keys and uses them with
`Authorization: token <key>:<secret>`. The key is the public identifier; the secret
is returned **once** when it is created and stored as a `sha256:<64 hex>` digest,
never in clear or in a later response.

| Route | Function |
|---|---|
| `GET /api/auth/api-keys` | Lists the account's keys, without the digest. |
| `POST /api/auth/api-keys` | Issues a key; `201` with `{id, key, secret, expires_at}`. |
| `DELETE /api/auth/api-keys/{id}` | Revokes a key; `204`. |

A disabled or expired key is rejected on every request. Old rows with an
`$argon2...` hash are accepted and rewritten with the SHA-256 digest on the first
successful use. Another account's key responds `404`, same as a nonexistent
identifier.

A valid API key is **exempt** from CSRF: a cross-site attacker cannot attach that
header without knowing the secret. Per-key quotas —requests per minute, size— are
**not** enforced by Ferris: if you need them, they belong in the gateway or proxy
in front of the process.

## OAuth

Ferris implements **OAuth2 + userinfo**, not OpenID Connect. Providers are declared
as an array; with at least one, the server mounts `/api/oauth/*`, and with none
those routes do not exist and local login keeps working.

```toml
[[auth.oauth.providers]]
name = "google"
client_id = "1234567890.apps.googleusercontent.com"
client_secret = "provider-secret"
auth_url = "https://accounts.google.com/o/oauth2/v2/auth"
token_url = "https://oauth2.googleapis.com/token"
user_info_url = "https://openidconnect.googleapis.com/v1/userinfo"
scopes = ["openid", "email", "profile"]
require_verified_email = true
```

| Route | Function |
|---|---|
| `GET /api/oauth/providers` | Lists the mounted providers. |
| `GET /api/oauth/{provider}/login` | Starts the flow; accepts `?next=/local-path`. |
| `GET /api/oauth/{provider}/callback` | Exchanges the code and opens a session. |

Details that are not configurable:

- **PKCE S256 is forced.** There is no `plain` mode and no way to disable it.
- The `redirect_uri` is built from `server.external_url`:
  `${external_url}/api/oauth/{name}/callback`. Without `external_url`, the local
  bind is used, which the provider will reject behind a proxy.
- An `id_token` is **not validated**: there is no JWKS signature or
  `iss`/`aud`/`nonce`/`exp` check. Configuring `oidc = true` on a provider stops
  the boot instead of ignoring the token silently; the flow is OAuth2 with
  userinfo.
- `require_verified_email` defaults to `true`: if the userinfo does not bring
  `email_verified: true`, the login is rejected. A provider can only opt out of
  requiring it explicitly.
- The `email` alone does not identify an account. The provider's stable `sub` is
  bound to `User.oauth_subject` on the first login and a different `sub` for the
  same account is rejected.
- The `state` is persisted in `tab_oauth_state` (single-use, 600 s TTL) and a
  browser cookie ties it to this client. Because the state lives in the database,
  the callback can land on **another replica**. The manager's lock is not held
  during the HTTP calls to the provider.
- `next` only accepts a local path; an absolute URL is discarded.

The callback does not return provider tokens to the browser: it opens a normal
Ferris session through `AuthSession::login` (cookie + CSRF) and redirects. The
`client_secret` is redacted in `config show` and in the `Debug` impls of
`OAuthProvider`. An account with MFA cannot sign in through OAuth: the provider
only proves the first factor.

## LDAP

LDAP login is configured in the `LDAP Settings` Single (not in `[auth]`); there is
no second configuration table. At boot, `ferris serve` reads and validates that
Single. If `enabled` is off it installs no provider, so `/api/auth/login` is
strictly local. If it is on and the configuration is invalid (URL that is not
`ldap://`/`ldaps://`, empty `base_dn` or `bind_dn`, `start_tls` together with
`ldaps://`, a filter without `{0}`/`{username}` or `timeout_seconds` outside
1–300), the server **does not boot**: continuing to serve with the directory
silently off would leave the local password as an unintended fallback.

| Field | Use |
|---|---|
| `enabled` | Turns the provider on. |
| `ldap_server_url` | `ldap://host:389` or `ldaps://host:636`. |
| `bind_dn` | Per-user template with `{0}`/`{username}`, or a service account DN. |
| `bind_password` | `Secret`; only used when `bind_dn` is a service account. |
| `base_dn`, `user_search_filter`, `*_attribute` | Search and identity mapping. The filter escapes RFC 4515. |
| `default_role` | Role a `User` **created** by LDAP receives. |
| `auto_create_user` | Creates the local account on the first successful bind (default: yes). |
| `allow_local_fallback` | `0` by default: an LDAP failure does not test the local password. |
| `start_tls` | StartTLS over `ldap://`; incompatible with `ldaps://`. |
| `timeout_seconds` | Connection and per-operation limit (default 10). |

The policy is **fail-closed**: a rejected bind or an unreachable directory responds
`401` and does not fall back to local login unless `allow_local_fallback` is on.
When the bind succeeds, the provider resolves the local account by email or
username, updates `email`/`full_name` and opens the session; if the account does
not exist and `auto_create_user` is off, it rejects. **Roles are never copied from
the directory to an existing account**: `User.roles` is local. A user with MFA
still needs the second factor after the LDAP bind. The `bind_password` and the
submitted password are neither logged nor serialised. LDAP does **not** mark
`email_verified`: if `require_email_verification` is on, an account created by the
directory still needs local verification before signing in.

The suite tests the transport with a loopback LDAP server (bind, search, invalid
credentials and timeout), not against a real Active Directory or OpenLDAP; the
first connection to a specific directory is a deployment test.

## Multiple replicas

The state that decides a login does not live in the process's memory:

- The per-account lockout is persisted in the user row's
  `failed_login_attempts` / `locked_until`.
- The spent TOTP step is persisted in `mfa_last_step`, with an atomic conditional
  write.
- The OAuth `state` lives in `tab_oauth_state`.
- The `User Permission` snapshot is reloaded every **30 seconds** in each
  instance. A write in another replica takes at most that window to be seen;
  meanwhile the previous snapshot keeps applying. A failed refresh keeps the last
  good one and logs the error.

## What this section does not do

- There is no public user signup: accounts are created by invitation or from
  administration.
- There is no general per-IP rate limiting or per-API-key quotas; the only
  authentication limit is the per-account lockout (and the recovery flow limiter).
- There is no SAML SSO or OIDC with `id_token` validation; OAuth2 with PKCE and
  userinfo is the supported mechanism.
- There is no automatic eviction of the oldest session when
  `max_sessions_per_user` is exceeded: the extra login is rejected.

For the route contract and the error codes, see
[API authentication](/api/autenticacion/).
