---
title: Languages
description: Comparison of toolchains for writing a Ferris WASM app, minimum requirements and when to choose each one.
---

The contract is the same for all: a component of the `ferris-app` world. What
changes is the tool that generates the bindings and packages the `.wasm`.

## Comparison

| Language | Toolchain | Minimum requirement | Output | Embedded runtime |
|---|---|---|---|---|
| Rust | `wit-bindgen` 0.62 + Cargo | stable Rust with the `wasm32-wasip3` target | `target/wasm32-wasip3/…/<crate>.wasm` | no |
| Python | `componentize-py` | Python 3.10+ | `app.wasm` | yes (CPython) |
| JS/TS | `jco` + `componentize-js` | Node 22.12+ | `dist/<name>.wasm` | yes (SpiderMonkey) |
| Go | `componentize-go` | Go 1.27.1+ | `main.wasm` | yes (Go runtime) |
| C/C++/C#/Zig | `wit-bindgen` + `wasm-tools` | wasm toolchain and WASI adapter | the `.wasm` you name | no |

"Embedded runtime" means the component carries the language interpreter inside.
A JavaScript component weighs several MB before your code; a Rust or C one can be
a fraction of that. It is a trade-off, not a defect.

## When to choose each one

### Rust

- when size and startup matter;
- when you want types generated at compile time and zero runtime;
- when you already have a project with `cargo` and the `wasm32-wasip3` target (an
  app older than `0.4.0` that declares `wasm32-wasip2` keeps compiling there).

It is the option with the fewest surprises at the boundary: the compiler knows the
WIT and a misspelled field never runs.

### Python

- when the team already writes Python;
- when the logic is data, text or business rules and performance is not the
  bottleneck;
- when you prefer to iterate quickly over a component that starts an interpreter.

Known limitation: module imports must resolve at the **top level** of the module;
a lazy import inside a function may not be found. See
[Python](/apps/languages/python/).

### JavaScript and TypeScript

- when the app's UI is already JavaScript and you want to share types;
- when you need `fetch`, `URL`, `TextEncoder`, streams or the runtime's
  cryptography;
- when the component size is not critical.

`jco scaffold` generates the whole project from the WIT, with declarations and a
skeleton. See [JavaScript](/apps/languages/javascript/).

### Go

- when the team writes Go and wants `go test` for the logic;
- when you need concurrency inside the component;
- when you accept the weight of the runtime.

`componentize-go` generates bindings, resolves the module and produces the
component. See [Go](/apps/languages/go/).

### C, C++, C#, Zig or another

- when a code base already exists in that language;
- when you need fine control of memory;
- when your toolchain produces components but is not on this list.

The requirement is not the language: it is the component. See
[Other languages](/apps/languages/other/).

## What does not change

In every case:

1. you copy `wit/ferris.wit` and do not edit it;
2. you generate bindings for the `ferris-app` world;
3. you implement `describe()` and the exports you use, the nine with an
   asynchronous lift;
4. you produce a component, not a core module;
5. you validate with `wasm-tools validate` and `wasm-tools component wit`;
6. you leave the file in `plugins/<app>.wasm`.

The `0.5.0` contract declares the nine exports **and** the 62 imported functions
as `async func`: every call to the host is awaited. The `request` and `response`
bodies are `stream<u8>`; outbound HTTP stays as `list<u8>`. It is not a language
preference: the world fixes the lift and the types. See
[asynchrony and threads](/apps/async-y-hilos/).

## How to choose by constraints

| Constraint | Reasonable choice |
|---|---|
| small component and fast startup | Rust, C, Zig |
| team with no systems experience | Python, JS/TS |
| share types with the frontend | TypeScript |
| logic with unit tests in the language | Go, Rust, Python |
| there is already a C/C++ library | C/C++ with `wit-bindgen` |
| you do not want to install an extra runtime | Rust or C |

:::tip[Test the contract before choosing]
A minimal `describe()` plus a `Route` fixture that answers `ok` is enough to
validate the toolchain end to end. Do it before writing the logic: discovering a packaging
problem with a thousand lines on top is more expensive.
:::

## Pages

- [Rust](/apps/languages/rust/)
- [Python](/apps/languages/python/)
- [JavaScript and TypeScript](/apps/languages/javascript/)
- [Go](/apps/languages/go/)
- [Other languages](/apps/languages/other/)
- [Building the component](/apps/building/) — the full command matrix.
