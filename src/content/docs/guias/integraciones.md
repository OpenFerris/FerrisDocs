---
title: Integrations
description: Webhooks, OAuth, Google, LDAP and automation rules, with their DocTypes, secrets and delivery limits.
---

The `ferris-integrations` crate has two separate layers:

- **declarations** — the DocTypes and the Desk workspace. They are always there,
  even if the runtime is not compiled, so that the Desk knows what an integration
  *is*;
- **runtime** — behind the `runtime` feature: document hooks that fire webhooks,
  automation flows, assignment rules, milestones, auto-repeat, reminders,
  auto-email and the OAuth/Google/LDAP adapters.

`ferris-server` turns on `runtime` with its roles. A build without it shows the
DocTypes and runs nothing.

## DocTypes

| DocType | Type | What for |
|---|---|---|
| `Webhook` | list | HTTP call triggered by a document event |
| `OAuth Provider` | list | external OAuth2 provider to delegate to |
| `Connected App` | list | external application Ferris authenticates against |
| `OAuth Client` | list | OAuth2 client registered in this installation |
| `Social Login Key` | list | social login provider |
| `Google Settings` | **single** | Google credentials |
| `LDAP Settings` | **single** | LDAP directory |
| `Automation Flow` | list | event → actions rule |
| `Assignment Rule` | list | automatic document assignment |
| `Milestone` | list | milestone in a document's life cycle |
| `Auto Repeat` | list | recurring duplicate of a document |
| `Auto Email Report` | list | report emailed on a schedule |
| `Reminder` | list | scheduled reminder |
| `Push Notification` | list | queued in-app notification |
| `Google Contacts` / `Google Calendar` | list | synchronization |
| `Notification` | — | in-app feed (written by this crate, declared by `ferris-api`) |

All the metadata is `System Manager` by default: it is installation
configuration, not business data.

## Webhooks

A `Webhook` row fires when `webhook_docevent` happens on `webhook_doctype`:

| Field | Note |
|---|---|
| `webhook_doctype` | watched DocType (mandatory) |
| `webhook_docevent` | `after_insert`, `on_update`, `on_submit`, `on_cancel`, `on_trash` |
| `condition` | expression that decides whether it fires |
| `request_url`, `request_method` | destination; `POST`, `PUT`, `PATCH` or `DELETE` |
| `request_headers`, `request_body` | templates rendered against the document |
| `webhook_secret` | `Secret` field; signs the body |
| `enabled` | switch |

### Signature

With `webhook_secret`, the body is signed with **HMAC-SHA256** and sent in hex:

```text
X-Ferris-Webhook-Signature: 5f2c…9ab
```

Verify the signature at the receiver before trusting the body. Without a secret
there is no signature, and a receiver cannot tell a legitimate webhook from a
forged one.

### Delivery

```text
event → condition → render headers/body → POST → 2xx
                                            → error → logged and returned
```

On the save path, delivery is **best effort**: a slow or down endpoint must not
leave the document write waiting. The failure is logged and returned, but the hook
does not propagate it. The deliveries from `run_for_event` are sequential to
preserve per-trigger order.

:::caution[A webhook is not a transaction]
The document is already written when the webhook goes out. If the receiver needs
consistency, make it idempotent (a key in the payload) and do not assume it will
arrive exactly once.
:::

`[features] webhooks = false` disables **only** webhook dispatch: automation,
assignment, milestones and push keep working. It is a runtime gate; if the binary
did not compile `integrations`, boot fails when it is requested.

## Automation and rules

`Automation Flow` connects an event with actions; `Assignment Rule` assigns new
documents to a user or role; `Milestone` marks a point in the life cycle. All three
run in the runtime and are **not** turned off by the `webhooks` flag.

The jobs they need (auto-repeat, reminders, auto-email) are registered in the
app's queue dispatcher, so they require a process with the `worker` role. See
[jobs and scheduler](/guias/trabajos-y-scheduler/).

## Push notifications (in-app)

`Push Notification` is the SDK-like entry (title, body, user and optional
document). There is no APNs or FCM: delivery is the framework's **in-app feed**, a
`Notification` that the open session receives over SSE/socket.io without
reloading.

```text
Push Notification (Queued)
  → `integrations_push_delivery` sweep (every minute)
  → Notification (owned by the user) + publish to the feed
  → Sent
  → failure: Failed + attempts + next_attempt_at → retry with backoff
```

| Field | Use |
|---|---|
| `title`, `body` | content of the notice |
| `user` | recipient (`Link` to `User`) |
| `document_type`, `document_name` | Desk route (`/app/<doctype>/<name>`) |
| `status` | `Queued`, `Sent`, `Failed` |
| `attempts` | attempts made; the sweep stops retrying once the budget is spent |
| `next_attempt_at` | when the next attempt is due |
| `error` | last failure, visible in the Desk |

A failure does **not** leave the row stuck in an intermediate state: it stays
`Failed` with the error and the date of the next attempt. Backoff starts at 60 s
and doubles per attempt up to one hour; after 5 attempts the row is kept for
inspection and is not delivered again. Delivery is **at-least-once**: a restart
between the `Notification` and the write of `Sent` can repeat the notice;
consumers must tolerate it.

The sweep runs in one of two ways, never both: with the `scheduler` role, the
`integrations_push_delivery` schedule queues it every minute; in a `worker`-only
process (no scheduler), the worker itself runs the sweep inline at the same
cadence. Without either role the rows wait.

:::note[The notice reaches a session, not a phone]
`push` is the name of the channel, not a device transport. Without APNs/FCM, a
user without the Desk open does not receive the notice; they will see it in their
`Notification` the next time they sign in.
:::

## OAuth, Google and LDAP

- `OAuth Provider` describes an external provider; `OAuth Client` a client
  registered here; `Connected App` the external app Ferris authenticates against.
  The OAuth2/PKCE dance is implemented by `ferris-auth`, not by the integrations
  runtime.
- `Google Settings` stores `client_secret` and `refresh_token` in `Secret` fields.
- `LDAP Settings` stores `bind_password` in a `Secret` field and authenticates
  users against an `ldap://`/`ldaps://` directory. With `bind_dn` as a template
  (`uid={0},ou=people,dc=example,dc=com`) login binds directly with the password
  sent; with a service DN (`cn=service,...`) it uses `bind_password` to search the
  configured filter and then binds again with the DN found and the user's
  password. `start_tls` enables StartTLS over `ldap://` and `timeout_seconds`
  bounds the connection and each operation. The server validates the
  configuration at boot and does not install the provider if `enabled` is off:
  without configuration, `/api/auth/login` does not try LDAP.
- The directory is authoritative for the first factor. `allow_local_fallback` is
  `0` by default: a rejected bind does not fall back to the local password. If
  enabled, the local password is only tried after a directory failure.
  `auto_create_user` creates the `User` on the first successful bind;
  `default_role` is applied **only on creation**. On an existing account `email`
  and `full_name` are updated, never `roles`: the local `User` remains the source
  of truth for permissions. An LDAP bind does not resurrect a disabled local
  account.

:::danger[Secrets are never printed]
`Debug` for these types redacts the value, and `ferris config show` masks it. If
you copy a row to a log or a ticket, you are leaking the credential: `Secret`
fields exist so that you do not have to do it by hand.
:::

## Security

- Webhooks go out from the host, not from the guest: the app does not open
  sockets.
- A webhook secret is operator material; do not put it in an app's `config` (the
  `secret` keys belong to the operator, not to the guest).
- Webhook URLs should be trusted ones: there is no destination allow-list at this
  layer. If you need one, put it in front (container egress or a proxy).
- Always sign when the receiver is going to act on the body.

## Checklist

- [ ] `integrations` compiled and the runtime turned on.
- [ ] `[features] webhooks = true` if you expect deliveries.
- [ ] `webhook_doctype` and `webhook_docevent` match the real event.
- [ ] `condition` does not over-filter (a badly written condition fires nothing).
- [ ] The receiver verifies `X-Ferris-Webhook-Signature`.
- [ ] There is a `worker` consuming the auto-repeat/reminder jobs.
- [ ] The same `worker` runs `integrations_push_delivery`; without it the
      `Push Notification` rows stay `Queued`.
- [ ] `Secret` fields are not copied outside the database.
