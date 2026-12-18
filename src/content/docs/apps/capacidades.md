---
title: Capabilities
description: The nine primordial capabilities, the twelve specific ones, how they are requested and approved, what permission-denied returns and who owns sockets, processes and certificates.
---

A **capability** is a permission on the app, not on a person. It decides whether
the app can *call* an import. After that, the host also decides which rows the
acting user sees. The two checks are independent and both mandatory.

In the `0.5.0` contract every import is `async func`: the calls in the examples
(`platform::grants()`, `platform::features()`, …) are awaited in the guest
(`.await` in Rust).

There are no profiles and no second approval table for the primordial ones. A
**specific** capability adds a step: the operator approves it in `grants.toml`.
The app cannot grant itself either kind.

## Primordial — always granted

They are there from the moment the app is instantiated. You do not need to
declare them (listing them is redundant but harmless), they are not configured
and they cannot be withdrawn:

| Capability | What it opens |
|---|---|
| `routes` | declare routes and receive them in `handle-request` |
| `http` | outbound HTTP under `http-policy` and the host caps |
| `docstore-read` | `data::list`, `get`, `count`, `aggregate`, metadata |
| `docstore-write` | `data::write`, `apply`, `next-name` |
| `filesystem` | the app's own world, `<wasm_dir>/<app>/` mounted at `/world` |
| `config` | the app's non-secret configuration keys |
| `scheduler` | `jobs::schedule`, `enqueue`, `enqueue-id`, `status`, `cancel`, `%list` |
| `notifications` | `events::notify` |
| `pubsub` | `events::publish` on the declared channels |

The guest receives WASI preview 2 for clock, random and stdio;
`wasi:filesystem` is only linked with the world mounted, so `std::fs` sees
`/world` and nothing else. Sockets are not linked: all networking goes through
`http`, `streams`, `datagrams` and `dns`.

`filesystem` is primordial because the mount is resolved at **instantiation**,
before `describe()` can run. If it depended on a declaration, no app would have a
world. The preopen is the boundary, not a later flag.

The **ephemeral cache** (`cache::get/set/delete/clear`) is primordial: it is
available from the moment the app is instantiated, without declaring it and
without the operator's approval. It adds no variant to the `capability` enum —
that would be a wire change incompatible with already compiled guests — and it
does not appear in `grants()`; its boundary is the app's namespace and its caps
(256-byte key, 64 KiB value, 24 h TTL, 1 024 entries and 4 MiB per app), not a
permission. It is not Redis: it lives in the process's memory and does not survive
a restart. It is documented in
[the WIT contract](/apps/wit/#config-caché-y-trabajos).

## Specific — declare and approve

They are requested in `describe().capabilities` and the operator approves them at
install time:

```bash
ferris app install apps/mi-app --yes
ferris app install apps/mi-app --grant tls-client --grant process
```

The approval is stored in `grants.toml`, next to the manifest; the host checks the
declaration **and** the grant. Without `grants.toml`, or with an unapproved
capability, the call fails with `permission-denied` naming the app and the file
the host looked for. `ferris app list` shows what was approved.

| Capability | What it widens |
|---|---|
| `http-unrestricted` | ignores `allowed-hosts` and `allow-private`; keeps size, timeout and redirects |
| `tls-client` | outbound TLS with a client certificate, own CA, SNI and ALPN |
| `tls-server` | serve TLS/mTLS with the app's material |
| `streams` | open outbound streams and receive accepted inbound ones |
| `streams-listen` | bind a listener of your own (`streams::listen`) |
| `overrides` | replace an existing method (a host base or another app) |
| `pki` | sign CSRs with the host CA, read its certificate, revoke your own |
| `udp` | open UDP sockets (`datagrams::udp-connect`, `udp-listen`) and receive datagrams |
| `dns-server` | serve an authoritative zone (`dns::serve`) over UDP and TCP |
| `raw-sockets` | open raw/ICMP sockets (`datagrams::raw-open`) and build whole packets |
| `process` | run programs from the world (`process::run`/`spawn`) |
| `threads` | use the guest's own threads (WebAssembly threads proposal) |

```wit
// In describe()
capabilities: [tls-client, overrides, pki],
```

`tls-server` and `streams-listen` open host ports; that is why they stay visible
at `/plugins/<app>` and in the log when the app is installed. `tls-client` and
`http-unrestricted` are **egress** grants: the operator can also restrict them
with the host policy.

## Datagrams, DNS, raw, processes and threads

The specific networking and execution capabilities follow the usual rule: **the
host executes; the app controls**. The app declares the capability, decides the
protocol and the payload; the host owns the descriptor, the socket, the process
and the limits. None of them is configured per app in the operator.

| Capability | The app controls | The host owns |
|---|---|---|
| `udp` | each datagram and its response | the socket, the bind, the size and the timeouts |
| `dns-server` | the zone: `origin`, records and `soa` | the UDP and TCP sockets, the port and the answers |
| `raw-sockets` | the IP headers of the whole packet | the descriptor and the egress policy |
| `process` | program, arguments, environment, `cwd` and `stdin` | the fork, the pipes, the deadline and the cleanup |
| `threads` | the guest's own threads | only reports whether the engine supports them |

`udp` and `raw-sockets` receive the datagrams in `handle-datagram`, never in
`handle-stream`:

```wit
// A datagram comes in with its peer; the returned bytes go out to the same peer.
export handle-datagram: async func(stream-id: string, data: list<u8>, peer: string)
    -> result<list<u8>, error>;
```

`streams::describe(id).protocol` says `udp`, `raw` or `icmp`, and
`local-addr`/`remote-addr` the effective pair. On a raw socket the app builds the
full IP header; the host only moves the bytes and applies its caps.

`dns-server` is the deliberate exception: the app hands over the zone and **never
sees a query or a socket**. The host answers the questions with the declared
records, binds UDP and TCP on the same port (53 by default) and applies
`dns::update` atomically.

`process` runs programs that live in the app's world, without a shell: the
arguments arrive literally and the environment is the declared one (the host adds
only `PATH` and a `HOME` inside the temporary working directory). `process::run`
waits and returns the captured `stdout`/`stderr`; `process::spawn`/`wait`/`kill`
cover the long cycle. A process that exceeds the output cap is killed and the call
fails with `validation-failed` naming the cap: it is never truncated silently.

`threads` has no WIT function: the guest starts its threads with its runtime and
the host only announces it in `platform::features()` and `platform::grants()`. If
the engine does not support the proposal, the entry does not appear and the
capability is not granted.

### Ports and configuration

Ports and addresses are not configured per app: each call carries
`address`/`port`, `none`/`0` means **inferred** and `streams::describe` reports the
effective pair. `dns::serve` uses 53 when the host can bind it and an inferred
port otherwise; `0` always asks for an inferred one. There is no per-app limits
table: the host's global caps apply to all of them equally, so a new app does not
need thirty parameters to start.

## `permission-denied` names the capability

A call outside the grant returns:

```wit
permission-denied("http-unrestricted")
```

The text is the capability's kebab-case name, not a free-form message. The host
translates it to **403**. If the grant exists in the declaration but the approval
is missing, the message names `grants.toml` and the app. Branch on
`platform::grants()` instead of trying calls and catching failures:

```text
grant-set = platform::grants()
puede_pki = "pki" in grant-set.capabilities
```

`grants()` answers "what did this app declare, plus the primordial ones?". It does
not answer "what did the operator approve?": a specific capability can appear in
the list and still be denied if it is not in `grants.toml`. For the approval, look
at `ferris app list` or the file. To know what the host compiled, there is another
call.

## `platform::features()` is not a grant

| Question | Answers | Meaning |
|---|---|---|
| `platform::grants()` | what can this app do? | the effective grant |
| `platform::features()` | what did this host compile? | which surfaces exist |

An app needs **both**. `features()` returns names such as `api`, `web`, `realtime`,
`jobs`, `scheduler`, `email`, `files`, `print`, `report`, `integrations`, `wasm`
and `full`, sorted. The list is open: an unknown entry is a new feature, not an
error.

```text
features = platform::features()
puede_pki = "pki" in platform::grants().capabilities
```

When the host did not compile the subsystem, the surface does not exist: calling
it returns the typed `unsupported` variant (or `unimplemented` if there is no
implementation at all). That is the signal for "this binary does not have the
surface", deliberately different from a request error.

## The host owns the socket

The app **never** resolves a name, opens a socket or performs a handshake. It
declares policy and material; the host connects:

```wit
record http-policy {
    allowed-hosts: list<string>,   // exact host or "*.suffix"; empty = any
    allow-private: bool,           // loopback, RFC 1918, link-local
    max-body: option<u64>,
    timeout-ms: option<u32>,
    redirects: redirect-policy,    // none | limited(u8) | follow
    allow-credentials: bool,       // forwards Authorization/Cookie
}
```

The effective policy is the **strictest** among the app's declaration, the one of
the specific call and the host caps. A call can only tighten, never widen.
`max-body`, `timeout-ms` and `redirects` are not bypassed even with
`http-unrestricted`.

The same holds for TLS: the material has two forms.

```wit
variant tls-material {
    pem(string),      // inline; the host redacts it in every JSON projection
    secret(string),   // path inside the world, e.g. "secrets/client.pem"
}
```

`secret` is the recommended form for any private key: it rotates without a new
`describe()`, it does not appear at `/plugins/<app>` and the file lives in your
world, which is yours.

:::danger[`verify: false` needs `http-unrestricted`]
Disabling peer verification widens a security limit. Without
`http-unrestricted`, the call is `permission-denied`, even if you have
`tls-client`.
:::

## `secret` keys belong to the operator

A key declared with `config-item.value-type = "secret"` cannot be read or written
from the guest:

```wit
permission-denied("config key `route.ingest.token` is `secret`")
```

The host resolves it itself when it needs it (TLS material behind
`tls-material.secret`). The **app's** secrets go in `/world/secrets/`, which is its
own directory and does not go through configuration.

## What a capability does not do

- It does not bypass role permissions: a read the user cannot perform is still
  `permission-denied` with `docstore-read`.
- It does not add a vertical to the binary: `print` in `grants()` does not create
  the surface if `features()` does not list it.
- It does not authorise another app: each grant is tied to the app that declared
  it.
- It is not a secret: `/plugins/<app>` publishes the declared capabilities.

## Check it

```bash
curl -s localhost:8000/plugins/mi-app | jq '.capabilities'
```

What appears there is what the app **asked for**. The approval lives in
`grants.toml` and is reported by `ferris app list`; `platform::grants()` returns
the declaration plus the primordial ones. A specific capability needs both
things: appearing in the descriptor and being approved.
