---
title: Asynchronous execution and threads
description: The 62 imported functions and nine asynchronous exports of the 0.4.0 contract, the stream<u8> bodies, the instance pool, the durable outbox and the opt-in thread policy.
---

The `0.4.0` contract is asynchronous in both directions: the 62 functions of the
imported interfaces and the world's nine exports are `async func`, and the bodies
of the app's request and response are `stream<u8>`. The default target of a new
app is still `wasm32-wasip3`; threads are still an opt-in exception that cannot be
published today.

## The whole contract is asynchronous

Since `ferris:framework@0.4.0`, the 62 imported functions —`data`, `http`,
`streams`, `datagrams`, `dns`, `platform`, `config`, `cache`, `jobs`, `pki`,
`process` and `events`— and the nine exports of the `ferris-app` world are
`async func`:

```wit
export describe: async func() -> result<descriptor, error>;
export handle-request: async func(route-id: string, req: request) -> result<response, error>;
export doctype-event: async func(event: string, doctype: string, name: string, data: string) -> result<_, error>;
export handle-stream: async func(stream-id: string, chunk: list<u8>) -> result<list<u8>, error>;
export handle-stream-event: async func(stream-id: string, event: stream-event) -> result<_, error>;
export handle-datagram: async func(stream-id: string, data: list<u8>, peer: string) -> result<list<u8>, error>;
export handle-job: async func(job-type: string, payload: string) -> result<string, error>;
export ui-asset: async func(path: string) -> result<list<u8>, error>;
export ui-widget: async func(widget: string, params: list<tuple<string, string>>) -> result<string, error>;
```

The host drives each export as a **concurrent guest task**, and each import is an
asynchronous operation the guest awaits. An implementation can suspend on a WASI
p3 file, stream or socket operation without blocking the host worker. In Rust,
every imported call is written with `.await`:

```rust
let user = platform::current_user().await?;
let filas = data::list("Nota".to_string(), query).await?;
events::publish("app:avisos".to_string(), "nota".to_string(), json).await?;
```

Your language's binding decides the exact syntax (`await`, a future or a task);
what does not change is that the call is awaited instead of blocking the thread.
`streams::send`, `http::send`, `jobs::enqueue` and the rest of the imports follow
the same rule.

The *lift* rule is part of the contract:

- implement the nine exports in their asynchronous form (`async fn` in Rust,
  whatever form your binding fixes in the other languages);
- in Rust, `wit_bindgen::generate!` does **not** take `async: true`: the WIT
  already declares the asynchronous lift of exports and imports;
- an export with a synchronous lift does not meet the contract and, if it blocks
  a p3 I/O task, it *traps*. It is not a style detail: it is the world's
  signature.

## The app's bodies are streams {#los-cuerpos-de-la-app-son-streams}

`types.request.body` and `types.response.body` are `stream<u8>`. The app reads the
request body as a stream and returns another stream for the response. The bodies
of **outbound** HTTP (`http.request.body` and `http.response.body`) do not
change: they are still `list<u8>` under the policy caps.

In Rust, `wit_stream::new::<u8>()` returns a `(writer, reader)` pair. The writer
cannot write everything and then return the export: `write_all` only makes
progress when the host reads, and the host does not receive the stream until the
export returns. The response is built by keeping the writer and returning the
reader immediately; the write happens in a child task:

```rust
fn response(status: u16, body: Vec<u8>) -> Response {
    let (mut writer, reader) = wit_stream::new::<u8>();
    wit_bindgen::spawn_local(async move {
        // A cut means the host closed the reader: it is a cancellation.
        let _leftover = writer.write_all(body).await;
        drop(writer);
    });
    Response { status, headers: Vec::new(), body: reader }
}

async fn handle_request(_route_id: String, req: Request) -> Result<Response, Error> {
    let body = req.body.collect().await;
    Ok(response(200, body))
}
```

`spawn_local` comes from the `async-spawn` feature of `wit-bindgen`; the scaffold
enables it in `Cargo.toml`. `drop(writer)` closes the stream. If you return the
reader without writing and without releasing the writer, the host waits forever:
wasmtime does not run the epoch timer while the guest is suspended on a stream.
Draining the incoming body is also the guest's responsibility: the host keeps
writing the request until you read it.

### The host limit {#el-límite-del-host}

The streams are in the contract, but the host does **not** propagate them end to
end yet:

- **Input.** The server reads the body and applies the route's `body-limit`
  before crossing the boundary; the runtime moves that `Vec<u8>` into a
  `StreamReader` for the guest to read. It is not zero-copy.
- **Output.** The export returns a `StreamReader`; the host drains it into a
  `Vec<u8>` inside the instance lock and hands a single body to axum. The
  response is not forwarded live.
- **Consequence.** A component that does not close its response stream leaves the
  call parked: the epoch timer does not run while the guest is suspended on the
  stream.

## WASIp3: the target of a new app

`ferris new` writes `.cargo/config.toml` with:

```toml
[build]
target = "wasm32-wasip3"
```

It also pins `wasm32-wasip3` and `wasm32-wasip2` in `rust-toolchain.toml`, so the
same checkout can build a new app and an older one. An app created before `0.4.0`
that declares `wasm32-wasip2` **keeps building there**: the app's declaration
rules and upgrading `ferris` does not move it off its target. To load it on a
`0.4.0` host it has to be recompiled against the new contract (WIT `0.4.0`,
`async` imports and exports) and its bodies adapted to `stream<u8>`; the target
can stay preview 2. The full order in which `ferris build` and `ferris dev`
resolve the target is in [`ferris build`](/cli/build-y-deploy/).

The host links both the selective WASI preview 2 surfaces (`wasi:*@0.2.x`) and
preview 3 (`wasi:*@0.3.0`); package versions do not collide and each component
resolves only the imports it brings. In both surfaces the filesystem is linked
only if the app has its world mounted, and `wasi:sockets` is never linked: the
network goes out through `http`, `streams`, `datagrams` and `dns`.

:::caution[WASIp3 is still experimental]
The p3 surface of `wasmtime-wasi` 49 is experimental and incomplete. The host
links clocks, randomness, console/CLI and the filesystem; it does not link
sockets. A toolchain that emits a p3 import outside that set does not
instantiate. The Rust target is pinned, but the p3 ecosystem still changes.
:::

## Instance pool per app {#pool-de-instancias-por-app}

The runtime **does not expose the pool size**. The host serves one instance per
app (two if it declares `doc_events`/`patch`, because the hook re-enters the app)
and picks the *least-busy* one with a round-robin tie-break. There is no
`[wasm] instances_per_app`, no `[wasm.app_instances]` and no
`plugins.<app>.instances`: the resource configuration disappears and concurrency
scales with process replicas.

- The selection is *least-busy* with a round-robin tie-break.
- `describe()` runs **once per app** and its response is applied to every
  instance. A reload is a new pool.
- An instance that traps is replaced on its own; the others keep serving.
- A stream (byte stream or datagram) is pinned to the instance that registered
  it.
- The event outbox delivers each row **exactly once** even with several
  instances; the price is that two instances can deliver events of the same app
  out of order.
- An app with `doc_events` or `patch` in `hooks.json` has a **minimum of two
  instances**: a handler triggered by a write that starts in the app's own guest
  re-enters it and needs a free instance. Startup raises the floor without
  lowering a larger override. A re-entrant handler that finds no free instance
  returns `503 plugin-busy` (retryable) instead of waiting for the busy store;
  the `scheduler` row does not count towards that minimum because it only
  enqueues a job.

The pool is **per process**. Several server replicas still need shared sessions,
a single scheduler and no business state in a guest's memory.

## Event outbox

The `after-*` points of `doctype-event` do not live in an in-memory queue: each
one is written to `app_event_outbox` before delivery is attempted. The row
survives a restart, a reload or a trap and is claimed atomically
(`pending → delivering`). Acceptance is unlimited —a confirmed write does not
lose its event—; the caps are on delivery (batch per app and pass, `delivering`
rows per app and a backlog warning). A failure is retried with backoff and ends
up in `dead` with its `last_error`, reprocessable. The details are in
[lifecycle](/apps/ciclo-de-vida/#puntos-síncronos-y-duraderos).

## Threads: opt-in and decided by the artifact {#hilos-opt-in-y-decidido-por-el-artefacto}

The policy is **threads opt-in**. The engine is not turned on by a guest
declaration: it is turned on in the runtime, and only afterwards can the
descriptor and `grants.toml` approve the capability. These are the steps:

1. **The runtime is off by default.** `RuntimeConfig::wasm_threads` is `false`
   and the `ferris` binary builds `RuntimeConfig::default()`, so today there is
   no `ferris.toml` key or environment variable that turns the threaded engine
   on. Turning it on requires a host that builds
   `RuntimeConfig { wasm_threads: true, .. }`; the ordinary engine rejects a
   shared memory at validation.
2. **The artifact decides, before compiling.** The host scans the `.wasm`
   (`sandbox::scan_component`) before creating the engine. A shared memory or an
   atomic instruction with threads off fails with `ThreadsDisabled`. A shared
   memory with no maximum, or whose declared maximum exceeds the cap, is
   rejected before running any guest code.
3. **The cap is 64 MiB.** `RuntimeConfig::max_shared_memory_bytes` defaults to
   `64 * 1024 * 1024`; it counts the declared sum of all instantiations and `0`
   rejects any component with shared memory. The engine does not see a shared
   memory grow, so the declared maximum is the only real ceiling.
4. **After instantiating, two keys.** The descriptor must declare the `threads`
   capability **and** the operator must have approved it in `grants.toml`; if the
   declaration is missing the error is `ThreadsNotDeclared`, and if the approval
   is missing, `ThreadsNotApproved`. `ferris app install` writes the approved
   grants (`--yes` approves all of them; `--grant` one at a time) and a missing
   `grants.toml` approves no specific capability.

`platform::features()` includes `threads` when the engine supports the proposal,
and `platform::grants()` says whether this app has it. `threads` is the only
capability without a WIT function: the guest starts its own threads in its
runtime and the host only answers whether the engine allows it.

### What cannot be done today

- **There is no Rust target that produces a valid threaded component.** With the
  pinned toolchain, no target emits a component with the canonical non-shared
  memory and a shared memory at the same time. The threaded path is exercised in
  tests by forcing the engine over a normal artifact, not with a real app. Do not
  publish an app with threads: it is not a supported scenario.
- **An `atomic.wait` with no timeout can park a system worker.** A shared memory
  also does not go through `StoreLimits` as it grows. That is why threads are
  reserved for trusted, out-of-band artifacts, and not for apps that are
  installed like any other.
- **Approval does not create the support.** Even if you declare `threads` and
  the operator approves it, the artifact has to pass the scan and the engine has
  to exist; otherwise the host fails closed instead of degrading to an ordinary
  component.

## What to check

| Symptom | Cause |
|---|---|
| `ThreadsDisabled` | the `.wasm` uses shared memory or atomics and the runtime has no threads |
| `SharedMemoryLimit` | the declared maximum exceeds `max_shared_memory_bytes` |
| `ThreadsNotDeclared` | the descriptor does not ask for `threads` |
| `ThreadsNotApproved` | `grants.toml` does not include `threads` |
| a p3 component does not instantiate | it imports a p3 surface the host does not link (for example, sockets) |
| an export with a synchronous lift blocks a p3 task and traps | the WIT requires an asynchronous lift and the binding emitted a synchronous one |
| the guest hangs on a stream | the writer was not released or the incoming body was not read |

Continue in [The WIT contract](/apps/wit/) for the rest of the interfaces and in
[Capabilities](/apps/capacidades/) for the difference between a feature and a
grant.
