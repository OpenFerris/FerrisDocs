---
title: Other languages
description: "C, C++, C#, Zig and any toolchain of your own: what the component must produce, how to adapt WASI and how to validate it before publishing."
---

The contract does not require a language. It requires a **component** of the
`ferris:framework@0.5.0` / `ferris-app` world. If your toolchain produces one, it
works.

A new app should target **WASI preview 3** (`wasm32-wasip3`), which is the target
`ferris new` writes. A component **of the `0.5.0` contract** compiled for preview 2
(`wasm32-wasip2`) still loads: the host links the two selective surfaces at once. A
component compiled against an earlier contract does not link with a `0.5.0` host
even if its target is valid: the bindings have to be regenerated and recompiled.
The p3 of `wasmtime-wasi` 49 is experimental and incomplete; see
[asynchrony and threads](/apps/async-y-hilos/).

## The single rule

The result must:

- export the functions of the `ferris-app` world, with their names and signatures;
  the nine exports are `async func` and must carry an asynchronous lift;
- import `ferris:framework/*` and, if needed, WASI preview 3 (or preview 2 in a
  legacy component); the 62 imported functions are also `async func` and the guest
  awaits them instead of blocking;
- treat `request.body` and `response.body` as `stream<u8>`; outbound HTTP keeps
  `list<u8>`;
- import nothing the host does not offer (SQL, proprietary sockets, host system
  APIs);
- be a component, not a core module.

## C and C++

The standard path is `wit-bindgen` for C, a compiler to wasm and `wasm-tools` to
close the component.

```bash
wit-bindgen c wit --world ferris-app --out-dir bindings
```

It generates headers and a glue file that implements the translation between the
component and your code. Your implementation fills in the exported functions and
uses the imported ones to call `data`, `http` or `platform`.

Compile with a WASI SDK:

```bash
clang --target=wasm32-wasi -O2 -I bindings \
  -o core.wasm src/*.c bindings/*.c
```

Then turn it into a component:

```bash
wasm-tools component new core.wasm -o mi-app.wasm \
  --adapt wasi_snapshot_preview1=<ruta-al-adaptador>
```

- `--adapt wasi_snapshot_preview1=…reactor.wasm` translates the WASI preview 1
  imports to the preview 2 world. Use it if your module imports
  `wasi_snapshot_preview1`.
- If your toolchain already emits a component, do **not** wrap it again.
- `wasm-tools component wit mi-app.wasm` tells you whether the result is the right
  world.

In C++ you can use `wit-bindgen c` with an `extern "C"` or generate C++ bindings if
your version offers them; the boundary is still the same component.

## C#

`componentize-dotnet` wraps `wit-bindgen` and `wasm-tools` in a NuGet package:

```bash
dotnet new install BytecodeAlliance.Componentize.DotNet.Templates
dotnet new componentize.wasi.lib -o mi-app
```

Declare the WIT and the world in the `.csproj`:

```xml
<ItemGroup>
  <Wit Update="wit/ferris.wit" World="ferris-app" />
</ItemGroup>
```

```bash
dotnet build
```

The package generates the import/export classes and produces the component. The
`.wasm` path is printed by the build and changes with the SDK version; check it
with `wasm-tools component wit`.

:::note[The binding names rule]
In C# the namespace and the name of the implementation class are fixed by the
generator from the WIT. If the compiler says `XxxImpl` is missing, the generator
is telling you exactly what it must be called.
:::

## Zig

Zig can compile to `wasm32-wasi`. The flow is the same as in C:

1. generate C bindings with `wit-bindgen c`;
2. compile your code and the glue into a core module;
3. wrap it with `wasm-tools component new` and the adapter.

```bash
zig build-lib -target wasm32-wasi -O ReleaseSmall src/main.zig
```

If your Zig version emits components directly, skip step 3 and validate the
result.

## Bring your own toolchain

Any generator works if it meets these points:

| Requirement | How to check it |
|---|---|
| correct contract | `wasm-tools component wit app.wasm` |
| complete exports | the previous output lists the nine |
| allowed imports | only `ferris:framework/*` and WASI |
| valid component | `wasm-tools validate app.wasm` |
| enough memory | the component starts and answers `describe` |

If your tool produces a core module with `wasi_snapshot_preview1`, you need an
adapter. If it produces a component of another world, you need to regenerate the
bindings with `ferris.wit`; there is no way to "rename" a world after the fact.

## WASI: what you can and cannot use

The host grants a subset of WASI and mounts the app's world:

- **filesystem**: only `/world`, with read and write. `..`, absolute paths that
  leave the root and a symbolic root are rejected;
- **clocks and randomness**: available;
- **environment and arguments**: they are not a configuration path; use
  `config::*`;
- **sockets**: no. The network goes out through `http::send` or `streams::connect`,
  with the host policy;
- **system threads**: opt-in and not publishable. The runtime brings them off, the
  scanner rejects shared memory or atomics without them and no Rust target produces
  a valid threaded component today. Design short calls and use `jobs::enqueue` for
  long work. See
  [threads](/apps/async-y-hilos/#hilos-opt-in-y-decidido-por-el-artefacto).

## Validation

```bash
wasm-tools validate mi-app.wasm
wasm-tools component wit mi-app.wasm
```

Acceptance criteria:

- [ ] the component imports `ferris:framework/*@0.5.0` and exports the functions
      of the `ferris-app` world;
- [ ] the nine exports and the 62 imported functions are `async`;
- [ ] `request.body` and `response.body` are `stream<u8>`;
- [ ] there are no imports outside the contract and WASI;
- [ ] the component reads no host paths other than `/world`;
- [ ] `describe()` answers without error when loading it;
- [ ] the file is named like the app.

## Common errors

| Symptom | Cause |
|---|---|
| `component imports instance … not found` | the adapter is missing or the host does not offer that interface |
| `no export of name 'describe'` | the bindings were generated for another world |
| the component validates but does not instantiate | an import of an interface the host does not implement |
| the host answers 404 | the `.wasm` is not in `plugins/` or the name does not match |
| the guest sees no files | you are using a path outside `/world` |
| the component exhausts the deadline | long work in one call; use `jobs::enqueue` |

## When this path makes sense

- a code base already exists in C/C++/C#/Zig and rewriting it is not an option;
- you need memory control or a minimal binary;
- your platform has a compiler to wasm but no specific toolchain for components.

In every other case, the [Rust](/apps/languages/rust/),
[Python](/apps/languages/python/), [JavaScript](/apps/languages/javascript/) and
[Go](/apps/languages/go/) pages save you the work of tying bindings, compiler and
adapter together by hand.
