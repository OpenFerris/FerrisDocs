---
title: Realtime
description: WebSocket with socket.io, document events, rooms, pubsub from an app and reconnection.
---

The `realtime` role mounts **socket.io** on the main listener, under `/socket.io`.
The Desk does **not** ship a socket.io client yet: its notifications go over SSE
and lists/forms are not refreshed by events. This engine currently serves external
clients and is the basis for the Desk's future live updating.

## Configuration

```toml
[server]
roles = ["api", "web", "realtime"]
cors_origins = ["https://desk.example.com"]

[realtime]
ping_interval_secs = 25
ping_timeout_secs = 60
```

| Key | Effect |
|---|---|
| `host` / `port` | reserved: today they do not open a listener of their own; `/socket.io` lives on the main listener |
| `ping_interval_secs` | how often the server sends a heartbeat |
| `ping_timeout_secs` | how long it waits before declaring the connection dead |
| `[server] cors_origins` | origins allowed in the handshake |

The maximum message size is fixed at **1 MiB** and is not configurable through
TOML. `[realtime] enabled` is reported by `ferris doctor`, but what decides whether
the role starts is `[server] roles` together with the compiled feature.

`realtime` is a **compile-time vertical**: a binary without the feature has no
socket.io. If `[features] realtime = true` but the binary did not compile it, boot
fails saying what to rebuild; it is not ignored.

## Connecting from the browser

```js
import { io } from "socket.io-client";

// The session travels in the cookie: the gateway resolves it and authorizes the room.
// Same origin as the site: there is no separate port 8001.
const socket = io({ withCredentials: true });

socket.on("connect", () => {
  // DocType room: requires read permission; otherwise `subscribe-error` arrives.
  socket.emit("subscribe-doc", { doctype: "Nota" });
});

socket.on("subscribed", (ack) => console.log("dentro de", ack.room));
socket.on("subscribe-error", (err) => console.warn(err.error, err.room));
socket.on("realtime", (event) => console.log("evento", event));
```

The client events the gateway understands are `subscribe-doc`, `subscribe-list`,
`subscribe-comments` (and their `unsubscribe-*`), `typing`, `stop-typing`, `ping`,
`activity`, `set-status` and `set-status-message`. Everything the server pushes
arrives through the `realtime` event.

The gateway uses `socketioxide`; the client is socket.io's. The client bundle's
route depends on how you serve it (npm, CDN or your own build), not on the
framework.

## Rooms

| Type | Name | What for |
|---|---|---|
| `User` | `user:<id>` | personal notifications |
| `Doctype` | `doctype:<name>` | changes to a document type |
| `List` | `list:<doctype>:<view>` | refreshing a list |
| `Custom` | free | whatever the app declares |

The host creates and destroys the document rooms; `Custom` ones are managed by
whoever uses them.

## Events

`ferris_realtime::EventType` covers document, list, progress, notification and
discussion:

```text
DocInsert, DocUpdate, DocDelete, DocSubmit, DocCancel, DocAmend, DocRename
ListUpdate, ListInsert, ListRemove, ListReorder
Progress, TaskStarted, TaskCompleted, TaskFailed
Notification, Alert, Message
Comment, CommentDelete
```

The engine emits the document ones through `notify_doc_insert`,
`notify_doc_update`, `notify_doc_submit`, `notify_doc_cancel`,
`notify_doc_delete` when the role is active.

:::note[An event is not a delivery guarantee]
Realtime is *best effort*: if the socket is down, the event is lost. For effects
that must happen, use a job; for "refresh what the user is looking at", use
realtime.
:::

## Publishing from an app

`events::publish` delivers to the SSE bus and to the socket.io room
`channel:<channel>`:

```rust
use ferris::framework::events;

events::publish("user:42:app:notas", "message", r#"{"texto":"listo"}"#)?;
```

Rules:

- the channel must be **declared** with `subscription` in `describe()`; the host
  rejects one that is not declared. The declaration is how the policy is applied,
  not documentation;
- `event-type` is a string the consumer interprets;
- `payload` is JSON;
- if there is no realtime broadcaster registered, the call **fails**. An
  `Ok(())` with a warning would leave the app believing it delivered something
  nobody received.

```wit
// inside descriptor.declarations
subscription("user:42:app:notas"),
```

### How it reaches the browser

`events::publish` fans out over two paths:

- **SSE**: `GET /events?channel=<channel>` with `EventSource`. It requires a
  session and the channel must be in the caller's namespace: `user:42` or
  `user:42:…`. Publishing to `app:test` does **not** reach a browser; you have to
  publish to `user:42:app:test`;
- **socket.io**: the `realtime` event is emitted to the `channel:<channel>` room,
  with the same envelope as the document events.

```js
const events = new EventSource("/events?channel=user:42:app:notas");
events.addEventListener("message", (e) => console.log(e.data));
```

:::caution[The channel name is not a capability]
The SSE feed filters by the `user:{id}` namespace precisely because the payload is
the app's raw JSON: if the channel name were enough, anyone could listen to
`app:produccion`. Publish inside the recipient's namespace.
:::

## Notifications

`events::notify` is different from pubsub: it does not go to a room, it goes to a
recipient through a host delivery channel.

```rust
events::notify(
    &user.id,
    "in-app",
    "Reindexado",
    "Tus notas están al día",
)?;
```

Channels: `email`, `push`, `in-app`, `webhook`, `sms`, `all`. The delivery
infrastructure belongs to the host; the app never manages a server. `in-app` and
`push` end up in the same Desk feed: a `Notification` is written for the recipient
and the server publishes it over SSE/socket.io. **There is no APNs or FCM**; a
`push` does not wake a phone, only an open session (and it stays in the feed for
the next one).

### SMS

`sms` sends `message` to the recipient through the configured provider. The host
includes an HTTP webhook; there is no Twilio SDK:

```rust
events::notify("+34600000000", "sms", "Alerta", "Tu pedido está listo")?;
```

Configuration through the environment (no secrets in `ferris.toml`):

| Variable | Use |
|---|---|
| `FERRIS_SMS_WEBHOOK_URL` | Mandatory. `POST` with `{"to","message","from"?}`; 2xx = delivered. |
| `FERRIS_SMS_WEBHOOK_TOKEN` | Optional; sent as `Authorization: Bearer …`. |
| `FERRIS_SMS_FROM` | Optional; sender the provider expects. |
| `FERRIS_SMS_TIMEOUT_SECS` | Optional; default 10. |

The response body may carry `id` or `message_id`; it is stored as `provider_id`.
**Without a URL the channel fails closed**: `events::notify(..., "sms", ...)`
returns an error and does not simulate a delivery. Each attempt (success or
failure) is logged in the `SMS Log` DocType (`sms_to`, `title`, `message`,
`status`, `provider`, `provider_id`, `error`), readable by `System Manager`.

An installation with another provider registers its own `SmsPort`
(`ferris_wasm::set_sms_port`) and the host uses it without changing the app.

## Reconnection

socket.io retries with backoff and emits `connect` again; the client must **rejoin
its rooms** in that handler, because a reconnection is a new server session:

```js
socket.on("connect", () => {
  socket.emit("subscribe-doc", { doctype: "Nota" });
  refetch(); // what changed while you were away does not arrive over the socket
});
```

`ping_interval_secs`/`ping_timeout_secs` decide how long the server takes to
declare a connection dead. A ping value greater than an intermediate proxy's
timeout produces ghost disconnections.

## Orderly shutdown

When draining the process, upgrade connections are closed with the socket.io
handshake (`SocketIo::close()`), not by waiting for the browser to close the tab.
That is what lets a deployment avoid getting stuck in `shutdown`.

## Checklist

- [ ] The binary compiled `realtime` (`ferris info`).
- [ ] The `realtime` role is in `[server] roles`.
- [ ] The proxy allows WebSocket *upgrade* on `/socket.io/`.
- [ ] A published channel is declared with `subscription`.
- [ ] The client re-subscribes (`subscribe-doc`) after reconnecting.
- [ ] The pubsub channels are declared with `subscription` and inside
      `user:<id>` to reach the browser.
