---
title: Email
description: Minimal email API over the DocTypes, with SMTP queue, inbound IMAP, templates, groups, permissions and limits; no composer or inbox of its own.
---

Ferris email has two directions and a **queue** in the middle: a send is queued, a
worker delivers it over SMTP and the result stays in `Email Queue`; a per-account
poller reads the mailbox over IMAP and stores each message as `Inbound Email`.

The native surface is deliberately minimal: **the DocTypes and four routes**.
There is no composer, inbox or reply dialog of its own; the generic list and form
of `Inbound Email`, `Email Template`, `Email Group` and `Email Queue` are used. An
inbox with folders, threads or drafting is a **WASM app** that reads those
DocTypes and calls these routes.

:::caution[The transport is outbound SMTP + inbound IMAP]
Ferris sends over SMTP and receives over IMAP. There is no integration with
proprietary sending APIs (SendGrid, Mailgun, SES-API…) in this version. If your
provider only offers an HTTP API, you need an SMTP relay in front.
:::

## Configuration

```toml
[features]
email = true

[email]
default_account = "notificaciones"
queue_concurrency = 4
# Read, but the handler fixes 3 attempts with its own timeout.
retry_attempts = 3
retry_delay_secs = 60

[[email.accounts]]
name = "notificaciones"
email = "no-reply@example.com"
smtp_host = "smtp.example.com"
smtp_port = 587
smtp_username = "no-reply@example.com"
smtp_password = "…"
smtp_tls = false
smtp_starttls = true
# Inbound: with `imap_host` this account's poller starts; without it, it does not.
imap_host = "imap.example.com"
imap_port = 993
imap_username = "no-reply@example.com"
imap_password = "…"
imap_tls = true
imap_starttls = false
```

| Key | Effect |
|---|---|
| `default_account` | account used when the send does not name one |
| `queue_concurrency` | parallel sends of the worker |
| `retry_attempts` / `retry_delay_secs` | the backoff base wait; the handler fixes 3 attempts and a 60 s timeout |
| `smtp_tls` | implicit TLS (usually port 465) |
| `smtp_starttls` | STARTTLS upgrade (usually 587) |
| `imap_host` | inbound server; its absence disables IMAP for the account |
| `imap_port` | 993 with implicit TLS, 143 with STARTTLS |
| `imap_username` | IMAP user; if missing, `email` is used |
| `imap_password` | IMAP password |
| `imap_tls` / `imap_starttls` | implicit TLS or STARTTLS upgrade; mutually exclusive |

`Password` is a `Secret`: `Debug` redacts it and no `ferris config show` report
prints it. The credentials the runtime uses live in `[email.accounts]`; the
`Email Account` DocType mirrors the mailbox in the Desk and declares
`smtp_password`/`imap_password` as `Secret`, but the hub and the poller are built
from the TOML.

:::note[The runtime reads `[email.accounts]`]
Creating or editing an `Email Account` row in the Desk does **not** start a poller
or change the transport live. To receive mail, configure the account in
`[email.accounts]` and restart the process.
:::

The credentials use `rustls` (backend `ring`), never `native-tls`. An account with
`imap_host` but without TLS or STARTTLS is rejected at boot: the client does not
authenticate in the clear unless explicitly asked (`allow_plaintext`, reserved for
loopback and tests), and the server does not expose that option in
`[email.accounts]`.

## Inbound: from IMAP to `Inbound Email`

With `imap_host` configured, the process that has the `worker` or `scheduler` role
starts **one poller per account**. The poller lives with the hub and shuts down
with the server's `shutdown`.

```text
connect (TLS 993 | STARTTLS 143) → LOGIN → SELECT INBOX
  → UID SEARCH UNSEEN
  → for each UID: UID FETCH <uid> (UID RFC822)
       → MIME (from/to/subject/text/html/attachments)
       → write Inbound Email
       → in-app notification
       → UID STORE +FLAGS (\Seen)
  → LOGOUT
```

| Aspect | Behaviour |
|---|---|
| Cadence | polling every 60 s; there is **no** IDLE |
| Limit per message | 25 MiB; a larger one is discarded from the cycle and left unread |
| Save failure | not marked as read; retried with backoff (10 s → 15 min) |
| Malformed message | the UID is logged and left unread; the rest continues |
| Idempotency | key `(account, mailbox, imap_uid)`; a re-fetch does not duplicate |
| Thread | `In-Reply-To` links to the `Inbound Email` whose `message_id` matches |
| Attachments | the document stores name, type and size; the bytes are not copied |

`Inbound Email` keeps `subject`, `from`, `to`, `cc`, `body`, `html`, `raw` (the
RFC822 source), `status` (`New`, `Replied`, `Archived`, `Spam`), `message_id`,
`in_reply_to`, `references`, `thread`, `account`, `mailbox`, `imap_uid`,
`received_at`, `attachment_count` and `attachments`. The in-app notice is
addressed to the account's address.

The message is read and filed in the **generic form** of `Inbound Email`. There is
no inbox screen of its own: a list filtered by `status`, a subject column and the
document's form are the surface. An app's reply button calls the route below.

## The four routes

All of them are inside the authenticated router and the CSRF gate; the body goes
in JSON and the response too. Without a reference document they require
`System Manager`; a send with `reference_doctype`/`reference_name` requires `Email`
on that document (and being able to read it), which is what allows sending from
the form. The send routes always use the account configured as sender: the request
**does not choose** a `From`.

| Method | Route | What it does |
|---|---|---|
| `POST` | `/api/email/send` | queues a composed message |
| `POST` | `/api/email/inbox/{name}/reply` | replies to an `Inbound Email` |
| `POST` | `/api/email/inbox/{name}/status` | archives or changes the status |
| `POST` | `/api/email/groups/{name}/send` | writes to a group's members |

### Sending

```http
POST /api/email/send
Content-Type: application/json
X-CSRF-Token: 9f2c…

{
  "to": ["ana@example.com"],
  "subject": "Tu informe",
  "body": "Listo. Te paso el resumen en este mensaje.",
  "reply_to": "soporte@example.com",
  "html": false
}
```

| Field | Notes |
|---|---|
| `to` | 1–20 addresses; deduplicated case-insensitively |
| `subject` | mandatory unless the template provides it; max 200 characters |
| `body` | mandatory unless the template provides it; max 100 000 bytes |
| `reply_to` | one address |
| `in_reply_to`, `references` | message identifiers; normalized between `<>` |
| `template`, `template_context` | stored template and its variables |
| `html` | `true` if `body` is HTML; plain text by default |
| `reference_doctype`, `reference_name` | document the message is about; they must go together and the caller needs `Email` on it |
| `attachments` | `File` ids or `/api/files/<id>` URLs; the caller must be able to read each file (max 20) |

The response is `202 Accepted`:

```json
{ "queued": true, "job": "email:…" }
```

Queuing is not delivering. The worker delivers later; the final result is in
`Email Queue` (`status`, `attempts`, `error`, `sent_at`, `message_id`). With a
reference, delivery also creates the `Communication` with that
`reference_doctype`/`reference_name`, which is the row that appears in the
document's activity; without a reference, the `Communication` stays linked to its
`Email Queue`.

### Replying

```http
POST /api/email/inbox/IMAP-0001/reply
Content-Type: application/json

{ "body": "Gracias, lo revisamos.", "html": false }
```

- `to` is optional; by default it replies to the stored `from`.
- The subject comes from the original: `Re: …` (it does not duplicate the prefix
  if it already has it).
- It uses the account that received the message if it is still configured; if not,
  the default account.
- It links `in_reply_to` and `references` with the original message.
- On queueing, it marks the `Inbound Email` as `Replied`. If that save fails, the
  response is still `202` with a `warning`: the mail is already queued.

```json
{ "queued": true, "job": "email:…", "status": "Replied" }
```

### Archiving or changing the status

```http
POST /api/email/inbox/IMAP-0001/status
Content-Type: application/json

{ "status": "Archived" }
```

`status` must be `New`, `Replied`, `Archived` or `Spam`; any other value is a
`400`. The response is `{ "name": "IMAP-0001", "status": "Archived" }`. It is the
same write you would do in the DocType's generic form.

### Writing to a group

```http
POST /api/email/groups/boletin/send
Content-Type: application/json

{
  "subject": "Novedades de noviembre",
  "body": "…",
  "template": "boletin-mensual",
  "template_context": { "mes": "noviembre" }
}
```

`Email Group` stores `group_name`, `description`, `members` and `unsubscribed`,
with one address per line. The send:

- resolves `members` minus `unsubscribed`, without duplicates;
- queues **one message per member** (a shared `Bcc` would show the list and make
  it impossible to honour an opt-out);
- adds the group's unsubscribe instructions to the text;
- uses the default account;
- fails if the group does not exist or exceeds 500 recipients.

```json
{ "queued": 42, "group": "boletin" }
```

## Templates

`Email Template` is a document with `template_name`, `subject`, `html_template`,
`text_template` and `variables` (one per line). The engine substitutes
`{{ nombre }}` with the `template_context`; a missing variable leaves the gap
visible, it does not break the send.

```json
{
  "template_name": "bienvenida",
  "subject": "Hola {{ nombre }}",
  "html_template": "<h1>Bienvenido, {{ nombre }}</h1>",
  "text_template": "Bienvenido, {{ nombre }}",
  "variables": "nombre"
}
```

The template registry is loaded **once when the hub boots**: creating or editing an
`Email Template` row does not change the process live. A template that does not
exist in `/api/email/send` is a `400`; in the worker, the job fails and stays in
`Email Queue` as a failure.

## Full flow

```text
Inbound Email ──(reply)──→ queue ──→ worker ──→ SMTP
      ▲                        │
      │                        └──→ Email Queue (status, attempts, error)
      │
IMAP poller ──→ Inbound Email

Email Template ──(send/group)──→ queue
Email Group ──(members − unsubscribed)──→ one queue per member
```

| DocType | Role |
|---|---|
| `Inbound Email` | received message, its thread and its status |
| `Email Template` | subject and bodies with `{{ variables }}` |
| `Email Group` | member list and opt-outs |
| `Email Queue` | durable record of each delivery |
| `Email Account` | mirror of the mailbox in the Desk; the runtime uses the TOML |
| `Email Settings` | Single with the default outbound account and the sending flag |

The UI is the **generic list and form** of those DocTypes. There is no
`ReplyDialog`, no `/desk/email/inbox` alias and no composer of its own.

## Permissions

- The four routes require `System Manager`, the same role the email DocTypes
  declare.
- The sender is always the configured account; a `From` in the body is not
  accepted.
- Headers reject CR/LF and recipients are validated one by one.
- With `[features] email = true` on a binary without `email`, boot fails saying
  what to rebuild.

## Limits

| Limit | Value |
|---|---|
| recipients per `/send` | 20 |
| subject | 200 characters |
| header value | 900 bytes |
| body | 100 000 bytes |
| sends per user | 20 per minute |
| group sends per user | 5 per minute |
| recipients of a group | 500 |
| rate limit window | 60 s |

A send above the budget responds `429`. If the process does not have the email hub
(it does not run the `worker` role), the send routes respond `503`: they do not
pretend to have queued.

## Failures and retries

```text
queue → worker → SMTP accepts          → sent
               → SMTP 5xx              → permanent failure
               → SMTP 4xx              → temporary: retry with backoff
               → timeout / connection  → temporary: retry with backoff
               → 3 attempts            → final failure, visible in Email Queue
```

The final state lives in `Email Queue`, not in a log. A permanent failure is not
retried: that is the difference between "the mailbox does not exist" and "the
server does not respond". SMTP only confirms acceptance; a bounce or a rejection
arrives later, over IMAP or outside the system. Do not promise delivery in your
UI.

## Security

- **Never** put SMTP credentials in a DocType the guest can read: use the `Secret`
  field or the TOML with `SecretValue`.
- The host does not log the message body in failure logs, only the account and the
  recipient.
- An app can ask for `events::notify(..., "email", ...)` without managing SMTP: the
  transport belongs to the host.
- There is no public unsubscribe with a signed token; the opt-out is stored in
  `Email Group.unsubscribed` and the application offering it must authenticate who
  requests it.

## An inbox of your own is a WASM app

The core keeps the engine and the routes; the visual composition belongs to the
app. An inbox with folders, threads, drafting or attachments is published as an
app page and uses these routes plus `/api/resource` over the DocTypes. No second
mail engine is added and no native `ReplyDialog` is reopened.

Still out of scope, also for an app that wants to implement them on its own:
outbound and inbound attachments, public unsubscribe with a signed token, IMAP
folder navigation and a dedicated composer in the host.

## Checklist

- [ ] `email` compiled and `[features] email = true`.
- [ ] `default_account` exists in `[[email.accounts]]`.
- [ ] Port and TLS mode match (`465` + `smtp_tls`, or `587` + `smtp_starttls`).
- [ ] A process with the `worker` role consumes the queue.
- [ ] The template exists and was loaded at boot before being used.
- [ ] The caller has `System Manager` and sends `X-CSRF-Token`.
- [ ] The group has `members` and its `unsubscribed` is up to date.
- [ ] For inbound: `imap_host` + credentials and `imap_tls`/`imap_starttls`
      consistent with the port.
- [ ] The receiving process has the `worker` or `scheduler` role.
- [ ] The remote mailbox keeps the unread messages Ferris could not save; do not
      delete them by hand before the next cycle.
