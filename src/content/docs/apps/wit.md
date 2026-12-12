---
title: The WIT contract
description: The ferris-app world, the sixteen interfaces, the nine async exports, the metadata that lives in files and the compatibility rule.
---

The contract is a WIT file with a package version and a world. Everything else —
your language, your runtime, your project structure — is irrelevant.

```wit
package ferris:framework@0.4.5;

world ferris-app {
    use types.{error, request, response, stream-event};
    use descriptor.{descriptor};

    import types;
    import data;
    import http;
    import streams;
    import datagrams;
    import dns;
    import platform;
    import config;
    import cache;
    import jobs;
    import pki;
    import process;
    import events;
    import descriptor;

    export describe: async func() -> result<descriptor, error>;
    export handle-request: async func(route-id: string, req: request) -> result<response, error>;
    export doctype-event: async func(event: string, doctype: string, name: string, data: string) -> result<_, error>;
    export handle-stream: async func(stream-id: string, chunk: list<u8>) -> result<list<u8>, error>;
    export handle-stream-event: async func(stream-id: string, event: stream-event) -> result<_, error>;
    export handle-datagram: async func(stream-id: string, data: list<u8>, peer: string) -> result<list<u8>, error>;
    export handle-job: async func(job-type: string, payload: string) -> result<string, error>;
    export ui-asset: async func(path: string) -> result<list<u8>, error>;
    export ui-widget: async func(widget: string, params: list<tuple<string, string>>) -> result<string, error>;
}
```

The package declares **sixteen interfaces**; the world imports fourteen. The
remaining two (`descriptor-ui` and `descriptor-network`) are composed by the
`descriptor` interface that `describe()` returns. The **62 functions** of the
twelve interfaces that have functions are `async func`, just like the nine
exports: the guest awaits every imported call.

## The sixteen interfaces

| Interface | What it provides | Imported | Capability |
|---|---|---|---|
| `types` | common vocabulary: `error`, `capability`, `http-policy`, TLS, `route-auth` | yes | — |
| `data` | documents, lists, writes, aggregates, naming, metadata and `call` | yes | `docstore-read`, `docstore-write` |
| `http` | `send`: one outbound request under policy | yes | `http`, `http-unrestricted` |
| `streams` | `connect`, `listen`, `send`, `close`, `describe`, `read-state`, `write-state` | yes | `streams`, `streams-listen`, `tls-server` |
| `datagrams` | `udp-connect`, `udp-listen`, `udp-send`, `udp-close`, `raw-open`, `raw-send`, `raw-close` | yes | `udp`, `raw-sockets` |
| `dns` | `serve`, `update`, `stop` of an authoritative zone | yes | `dns-server` |
| `platform` | `current-user`, `can`, `grants`, `features`, `context`, `log` | yes | — |
| `config` | `get`, `set`, `%list`, `delete` of non-secret keys | yes | `config` |
| `cache` | `get`, `set`, `delete`, `clear` of an ephemeral per-app cache | yes | — |
| `jobs` | `schedule`, `enqueue`, `enqueue-id`, `status`, `cancel`, `%list` | yes | `scheduler` |
| `pki` | `sign`, `ca`, `revoke`, `is-revoked` with the host CA | yes | `pki` |
| `process` | `run`, `spawn`, `wait`, `kill` of world programs | yes | `process` |
| `events` | `publish` to a declared channel and `notify` to a recipient | yes | `pubsub`, `notifications` |
| `descriptor-ui` | `doc-view`, themes, navigation, methods, `form-view`, widgets, dashboards, web and `config-item` | no | — |
| `descriptor-network` | `route` and `route-kind` | no | — |
| `descriptor` | `declaration` and the record that `describe()` returns | yes | — |

There is no `schema` interface and no `declaration::doctype` variant: DocTypes,
fixtures, hooks, reports, print formats and scripts **do not travel through
`describe()`**. They live as files in the app's world and the host reads and
validates them (see the next section).

The interfaces are always declared so that the contract is static, but a host can
be compiled without a vertical (realtime, jobs, email…). `platform::features()`
says what the binary running you contains; calling an absent surface produces the
typed `unsupported` variant (or `unimplemented` when no implementation exists at
all).

## Durable metadata lives in files

The app's world (`plugins/<app>/`, or `apps/<app>/` in development) contains,
besides `data/`, `files/` and `secrets/`:

```text
plugins/<app>/
  doctypes/*.json         one complete DoctypeMeta per file
  fixtures/*.json         reference rows, create by default and opt-in upsert (Workflow rows go here, grouped)
  hooks.json              doc_events, scheduler and patch
  reports/*.json          Report rows
  print_formats/*.json    Print Format rows
  actions/*.json          DocType Action rows
  server_scripts/*.json   Server Script rows
  client_scripts/*.json   Client Script rows
```

One file per record. The file name is informative: the record's `name` rules.
`ferris app install`, `ferris site install-app` and `ferris migrate` parse and
validate the whole bundle **before** applying anything; `serve` and `ferris dev`
apply it when loading the app. Reapplying is idempotent and removing a file stops
managing the row, but does not delete it; `actions/` is the exception, because it
reconciles and deletes the `managed` rows the app no longer declares. The details
of the formats and the application order are in
[apps on disk](/configuracion/apps/#metadata-en-archivos) and in
[lifecycle](/apps/ciclo-de-vida/#hooks-de-documento).

### Documents, lifecycle and metadata

`data` does not only read and write documents: it exposes the lifecycle and the
full metadata so that an app does not have to guess a DocType's shape.

| Function | Purpose |
|---|---|
| `list`/`get`/`count`/`aggregate` | typed queries and aggregates (`list` accepts `or-groups` and `search`) |
| `list-json` | the JSON of `POST /api/resource/<doctype>/list`, with the Desk's full filter grammar |
| `write`/`apply` | create, update, upsert, delete and change state (one transaction in the batch) |
| `next-name` | reserve the next value of a series |
| `rename` | move the primary key with `before-rename`/`after-rename` |
| `set-status` | `submit`, `cancel` or `amend` with the same rules as the REST route |
| `meta` | the **effective** metadata as JSON: fields, layout, `virtual`, `allow-on-submit`, naming, views, actions, links and permission types |
| `field-types` | the canonical fieldtype vocabulary |
| `doctypes` | every DocType known to the registry |
| `call` | run the next handler in the override chain |

`list` is `%list` in the WIT because `list` is a reserved word; your language's
binding decides the name (`list`, `list_`, …). `meta` is the way to read the
effective metadata without hardcoding fields; the Desk uses the same projection
at `GET /api/doctype/meta/{doctype}`. New operations are functions, not fields of
a record, so a guest compiled against an earlier version keeps instantiating.

Concurrent writing has two guarantees in the contract. `expected-version` is the
`modified` you read: `update`, `submit`, `cancel` and `delete` compare it with
the stored row and a mismatch is `conflict` (409) with the current value. `apply`
also takes a per-app idempotency key:

```wit
apply: async func(
    ops: list<write-op>,
    idempotency-key: option<string>,
) -> result<list<option<document>>, error>;
```

A retry with the same key and the same batch returns the stored result; reusing
it with another batch is `conflict`. The full semantics —including `none` to
disable each guarantee— are in
[documents](/apps/data/#concurrencia-optimista) and
[batch idempotency](/apps/data/#idempotencia-del-lote).

## The exports and the imports

The nine exports are `async func`, and so are the 62 imported functions. The host
drives each export as a concurrent guest task and each import as an asynchronous
operation the guest awaits, so the implementation can suspend on WASI p3 I/O
without blocking the worker. In the guest, every import is awaited (`.await` in
Rust) instead of blocking the thread. The *lift* type is part of the contract: an
export with a synchronous lift does not fit the signature and, if it blocks a p3
task, it *traps*. In Rust, `wit_bindgen::generate!` does not take `async: true`;
the WIT already declares the lift of exports and imports. The full path —
including stream bodies, the WASIp3 target and the thread policy — is in
[asynchronous execution and threads](/apps/async-y-hilos/).

| Export | Contract |
|---|---|
| `describe` | called on load; returns the `descriptor` (runtime only) |
| `handle-request` | an HTTP request dispatched with its route's policy |
| `doctype-event` | a point in the lifecycle of one of its own DocTypes |
| `handle-stream` | a chunk of bytes from a stream |
| `handle-stream-event` | `opened`, `closed` or `error` of a stream |
| `handle-datagram` | a UDP/raw/ICMP datagram, with the peer that sent it |
| `handle-job` | a job with its `job-type` and its JSON payload |
| `ui-asset` | bytes of an asset served at `/plugins/<app>/asset/<path>` |
| `ui-widget` | HTML of a widget, which the host publishes at `/plugins/<app>/widget/<name>` |

The host only calls the exports whose surface you declared: with no routes there
is no `handle-request`; with no DocTypes of your own there is no
`doctype-event`; with no widgets there is no `ui-widget`.

## The descriptor: capabilities and `declarations`

`describe()` returns a single record with three fields:

```wit
record descriptor {
    capabilities: list<capability>,
    declarations: list<declaration>,
    version: option<string>,
}
```

`capabilities` is what the app asks for. `declarations` is a **flat list** —not a
section per thing— and the host projects it by type. Each variant is optional: an
app lists only what it uses and the absence of a type is an empty section, never
an invented default value.

| `declaration` | What it mounts |
|---|---|
| `route(route)` | an HTTP endpoint or a stream listener |
| `theme(theme)` | a palette of CSS variables |
| `folder(folder)` | a group of icons in the Desk grid |
| `workspace(workspace)` | a sidebar section |
| `method(method)` | a method at `/api/method/<name>`, or the override of an existing one |
| `form-view(form-view)` | the body of a DocType's form; the only UI slot |
| `widget(widget-def)` | a definition in the global widget catalogue |
| `dashboard(dashboard)` | a board of widget instances |
| `website(website-route)` | a route of the public site |
| `config(config-item)` | a non-secret configuration key |
| `locale(string)` | a language the app translates (BCP 47) |
| `asset(string)` | a same-origin asset route |
| `subscription(string)` | a pubsub channel it publishes to |
| `auth-mode(route-auth)` | the default authentication for routes (absent = `session`) |
| `http-policy(http-policy)` | the outbound HTTP policy of the whole app |
| `tls-client(tls-client)` | the default outbound TLS values |
| `tls-server(tls-server)` | the default inbound TLS values |
| `requires-app(string)` | an app that must load first |

The details of each record and its full example are in
[descriptor and describe()](/apps/descriptor/).

## Capabilities: request and approval

The descriptor **requests** specific capabilities; `grants.toml` is the
operator's **approval**. The host checks both:

- the **primordial** ones (`routes`, `http`, `docstore-read`, `docstore-write`,
  `filesystem`, `config`, `scheduler`, `notifications`, `pubsub`) are granted with
  the declaration;
- a **specific** one (`http-unrestricted`, `tls-client`, `tls-server`, `streams`,
  `streams-listen`, `overrides`, `pki`, `udp`, `dns-server`, `raw-sockets`,
  `process`, `threads`) requires that `ferris app install` has approved it
  (`--yes` or `--grant <capability>`) and that it is written in `grants.toml`.

`platform::grants()` returns the declaration plus the primordial set. A specific
capability can appear there and still fail with `permission-denied` if the
operator did not approve it: the list is the guest's effective request, not the
approval. To diagnose it, `ferris app list` shows the approved roles and grants.
The full model is in [capabilities](/apps/capacidades/) and
[signing and grants](/guias/firma-de-apps/).

## The host executes; the app controls

| Surface | The app controls | The host owns |
|---|---|---|
| HTTP (`http`) | method, URL, headers and body | the socket, the policy, the caps and the redirects |
| Streams (`streams`) | the framing and the protocol | connecting, binding, negotiating TLS and reading/writing |
| UDP (`udp`) | the payload of each datagram and its response | the descriptor, the bind and the limits |
| Raw/ICMP (`raw-sockets`) | the full IP header of the packet | the descriptor and the policy |
| DNS (`dns-server`) | the zone: `origin`, records and SOA | the UDP+TCP sockets, the port and the answers |
| Processes (`process`) | program, arguments, environment and `cwd` | the fork, the pipes, the deadline and the cleanup |

Datagrams come in through `handle-datagram(stream-id, data, peer)`: you return the
bytes the host sends to the same `peer`, or an empty list to discard.
`streams::describe(id).protocol` says `udp`, `raw` or `icmp`. `threads` is the
only capability without a WIT function: the guest uses its own runtime and only
asks `platform::features()`/`grants()`. It is opt-in and the artifact decides it,
not the descriptor. **Today no Rust target produces a valid threaded component**,
so it is not a publishable capability; the details are in
[asynchrony and threads](/apps/async-y-hilos/#hilos-opt-in-y-decidido-por-el-artefacto).

Ports are not configured per app: a `port` of `none`/`0` is inferred and
`streams::describe` reports it next to `local-addr`/`remote-addr`. `dns::serve`
binds UDP and TCP on the same port (53 by default). `process::run`/`spawn` capture
`stdout`/`stderr` and apply `timeout-ms` (`0` = no limit); `cwd` is relative to
`/world` and cannot leave it.

## Context, identity and log

`platform::context()` returns where and for whom the call runs. It is
**informative and primordial**: it grants nothing and reveals no other tenant.

```wit
record execution-context {
    site: string,                    // the tenant configured by the host
    locale: string,                  // BCP 47 resolved for the caller (or the default)
    timezone: string,                // IANA resolved for the caller (or the default)
    request-id: option<string>,      // only if the HTTP request carries it
}
```

The record is called `execution-context` because WIT shares a single namespace
per interface and it cannot exist next to the `context()` function.
`platform::current-user()` returns the signed-in user (or the anonymous guest).
In a job it returns the principal the job was enqueued with: the request's
ambient user or `app:<name>`; the guest does not choose that principal.
`platform::can(checks)` answers several permission questions in one call and uses
the **same** identity and authorisation as `data.*`. `platform::grants()` returns
the set described above.

`platform::log(level, message)` writes a line to the host's `tracing` with your
app's name. The levels are exactly `debug`, `info`, `warn` and `error`; the
message cannot be empty or exceed 8 KiB. **Never write secrets, tokens or
passwords** in the message.

## Config, cache and jobs {#config-caché-y-trabajos}

`config` stores the app's **non-secret** keys (`get`, `set`, `%list`, `delete`). A
key declared as `secret` belongs to the operator: the guest receives
`permission-denied` and its own secrets go in `/world/secrets/`.

`cache` is an **ephemeral, primordial** text cache, with a namespace per app:

```wit
get:    async func(key: string) -> result<option<string>, error>;
set:    async func(key: string, value: string, ttl-seconds: option<u32>) -> result<_, error>;
delete: async func(key: string) -> result<bool, error>;
clear:  async func() -> result<_, error>;
```

| Limit | Value | When exceeded |
|---|---|---|
| key | 256 bytes | `validation-failed` |
| value | 64 KiB | `validation-failed` |
| `ttl-seconds` | 86 400 s (24 h); `none`/`0` = no expiry | `validation-failed` |
| entries per app | 1 024 | the oldest is discarded |
| bytes per app (key + value) | 4 MiB | the oldest is discarded |

**It is not Redis.** It lives in the host process's memory, is not shared between
processes and does not survive a restart.

`jobs` enqueues one-off work and registers cron. The worker re-enters through
`handle-job` with the `job-type` and the JSON payload, under the principal it was
enqueued with. The type must be `<your-app>.<job>` (or a name without a prefix in
a single-app installation). `status` only lets you read jobs with the `<app>.`
prefix; another app's is `permission-denied`, a nonexistent id is `not-found` and
a type without a prefix cannot be queried. With no queue backend, `enqueue-id`
and `status` fail with `unsupported`: an id that names no job is not a success.

`pki` signs CSRs with the host CA (`sign`), hands out its certificate (`ca`) and
revokes by SHA-256 fingerprint (`revoke`, `is-revoked`). The CA's private key
never crosses to the guest.

`events::publish(channel, event-type, payload)` publishes to a channel the app
must have declared with `subscription`; `events::notify(to, channel, title,
message)` delivers by `email`, `push`, `in-app`, `webhook`, `sms` or `all`.

## DocTypes and virtual fields

An app can provide the backend of a DocType or of a virtual field without a new
WIT function. Declare the DocType with `"is_virtual": true` (or the field with
`"virtual": true`) in `plugins/<app>/doctypes/*.json` and answer in
`handle-request` at a reserved route:

| Reserved route | When the host calls it |
|---|---|
| `virtual-call` | every `list`/`get`/`count`/`create`/`update`/`delete` of the virtual DocType |
| `virtual-field` | every detail read of the virtual field of `(doctype, field)` |
| `virtual-fields` | every page of a list: several fields and documents in a single call |
| `app-install` | after copying the world in `ferris app install` / `ferris site install-app` |
| `app-migrate` | in `ferris migrate` / `ferris site migrate` |
| `app-uninstall` | before `ferris app remove` / `ferris site uninstall-app` (best effort) |

An unimplemented `app-install`, `app-migrate` or `app-uninstall` is answered with
`404` (or the typed `not-found`) and the host continues. The request is `POST
/<id>` with `{"app","from_version","to_version"}`; a status other than `2xx`
makes install/migrate fail, while uninstall only logs it. They run as
`site-operator`, not as the app's service principal.

The `virtual-fields` batch receives `{"doctype","fields","docs"}` and returns an
array of objects, one per document, with the requested fields. A `404` means the
app only implements `virtual-field`; the host keeps working with one call per
field. The host registers the providers when wiring the app and rejects a
`route-id` that declares those names. `count` must be the real total ignoring
`limit`/`offset`; otherwise the paginated list would lie in `total`. The details
are in [Virtual DocTypes](/conceptos/doctypes-virtuales/) and
[Virtual fields](/conceptos/campos-virtuales/).

## Replacing a published method

An app can **replace** a method that already exists — one from a framework base
or from another app. Declare `method` with `overrides: true` (the `overrides`
capability is mandatory and must be approved) and the host does not create a new
method: it replaces the handler of that `name` in an ordered chain `base → apps`.

From the handler, `data::call(name, params)` runs the **next** implementation in
the chain. It receives and returns JSON, just like the body of `handle-request`.
The call is limited to your own entry: a method you do not override is
`permission-denied` and you cannot re-enter yourself.

## Fundamental types

### `error`

It is the only failure channel. There are no exceptions or invented status codes:
the host translates the variant into an HTTP status without reading the message.

```wit
variant error {
    not-found(string),        // 404
    permission-denied(string),// 403
    validation-failed(string),// 422
    conflict(string),         // 409
    rate-limited(u32),        // 429, the number is seconds
    timeout(string),          // 504
    unsupported(string),      // 501, the host cannot serve this shape
    unimplemented(string),    // 501, the host does not have the surface
    internal(string),         // 500
}
```

In a capability `permission-denied`, the text is the **kebab-case name of the
missing capability**, not a free-form message.

### `request` and `response`

```wit
record request {
    method: string,
    path: string,          // what follows the prefix; "/" for the prefix itself
    query: string,         // without the "?"
    headers: list<tuple<string, string>>,
    body: stream<u8>,      // the guest reads it; it is not list<u8>
    client-identity: option<client-identity>,
}

record response {
    status: u16,
    headers: list<tuple<string, string>>,
    body: stream<u8>,      // the guest returns it; it is not list<u8>
}
```

Header names arrive in lowercase. `client-identity` only appears if the host
verified a client certificate; mapping it to a device or a user is your business.
The host drops hop-by-hop headers, `content-length` and the ones the framework
owns. The outbound HTTP bodies (`http.request`/`http.response`) are still
`list<u8>` under the policy caps. The stream pattern in Rust is in
[asynchronous execution and threads](/apps/async-y-hilos/#los-cuerpos-de-la-app-son-streams).

### `document`

```wit
record document {
    name: string,
    doctype: string,
    owner: string,
    docstatus: string,  // draft | submitted | cancelled
    data: string,      // the document body as JSON
}
```

`data` is always JSON, not a type generated per DocType. The limit is stable even
when a DocType adds fields. A `Currency`/`Percent` travels as a **canonical
decimal string** (`"100.00"`), never as a floating-point number; see
[documents](/apps/data/#decimales-exactos).

### `grant-set` and `capability`

`capability` is an enum of **21 values** (nine primordial and twelve specific);
`grant-set` is the list that `platform::grants()` returns. The capabilities are
explained in [capabilities](/apps/capacidades/).

## Compatibility

- **Same package version.** The host links the interfaces of
  `ferris:framework@0.4.5`. A component compiled against an incompatible package
  does not instantiate: the import and export names do not match. While Ferris is
  on `0.x`, each minor is treated as a distinct contract and the component is
  recompiled.
- **Additions.** From `1.0.0` on, a minor adds backward-compatible surface;
  `platform::features()` is an **open** list: an entry you do not know is a new
  feature, not an error. See [Versioning](/referencia/versionado/) for the full
  rule.
- **No invented success.** If a surface is not compiled into the host, the call
  fails with the `unsupported` variant (or `unimplemented`).
- **Reserved names are contract.** The route ids `plugins`, `api`,
  `virtual-call`, `virtual-field`, `virtual-fields`, `app-install`, `app-migrate`,
  `app-uninstall` and `method:<name>` are not yours to choose; the host assigns
  them.

## How to read your own binary's contract

```bash
wasm-tools component wit mi-app.wasm
```

It must list the `ferris:framework` imports with version `0.4.5`, the nine exports
and the 62 imported functions, all with `async` signatures. If another package
appears or exports are missing, the component is not a Ferris app even if it
compiles.

```bash
wasm-tools validate mi-app.wasm
```

Validation checks the component's structure, not the semantics of your code: a
valid component can still return errors on every call.

:::note[The WIT is not optional documentation]
The host does not decode JSON to discover your surface. `describe()` returns the
typed record, and every call crosses the boundary with the contract's types. If a
type is not in the `.wit`, it does not exist.
:::

## Detail of each interface

| You want to… | Read |
|---|---|
| declare routes, methods and UI | [descriptor](/apps/descriptor/) |
| declare DocTypes, Workflow rows (as fixtures), hooks in files | [apps on disk](/configuracion/apps/#metadata-en-archivos) |
| declare document, collection or global actions | [Actions](/apps/acciones/) |
| know what the host grants you | [capabilities](/apps/capacidades/) |
| react to document changes | [lifecycle](/apps/ciclo-de-vida/) |
| read and write documents | [documents](/apps/data/) |
| serve endpoints and pages | [world, routes and methods](/apps/mundo-y-rutas/) |
| mount widgets and pages | [UI extensions](/apps/ui-extensions/) |
