---
title: Code style
description: Rust, error, modularity, dependency and frontend rules that a change in Ferris must respect.
---

The rules on this page are not preferences: they are the repository contract. A
PR that breaks them is sent back even if it compiles.

## Language

- Code, identifiers, comments and doc comments in **English**.
- User documentation and messages on this wiki, in English.
- Module `//!` comments explain **why** the design is like this and what failure
  it prevents. A comment that repeats what the code already says is redundant.
- No commented-out code, no `TODO` without an owner and no `FIXME` that is not
  fixed in the same change.

## Greenfield, no legacy

Ferris is `0.x` and the contract cuts clean: there is no previous version to
preserve. A change **renames, moves, splits or deletes** freely:

- no aliases, `deprecated` wrappers, duplicate fields, `serde` fallbacks for old
  shapes, migration shims or "keep the name" comments;
- a breaking change updates **every** caller, fixture, doc and test in the same
  change; the old path is deleted, not left commented out or behind a flag;
- a storage migration exists to protect user data, never to keep an old API
  alive;
- the WIT, the CLI, the HTTP API and the JSON on disk are development contracts:
  they are versioned when the release policy asks for it, with no compatibility
  layer.

The pages of this wiki follow the same rule: they describe the code that exists,
not what used to exist. An "it used to be called" or a historical note is a
defect.

## Errors

- A single taxonomy in `ferris-core/src/error.rs`: `Error` with one `#[from]`
  variant per domain (`Config`, `Database`, `Tenant`, `Auth`, `Authz`,
  `Validation`, `Document`, `Schema`, `Migration`, `Job`, `Realtime`, `Email`…).
- Domain errors use `thiserror`. **`anyhow` only in the binary/orchestration
  layer**: `ferris-cli`, `ferris-server` and the wasmtime host of `ferris-wasm`.
- Library crates (`ferris-core`, `ferris-db`, `ferris-document`, `ferris-api`,
  `ferris-schema`, `ferris-auth`, `ferris-web*`) do not import `anyhow`: they
  return typed errors so the caller can `match`.
- **Every external failure is classified once, at the boundary.**
  `ferris-db/src/error.rs::classify` is the model: the driver is turned into
  `DatabaseError::{Constraint, PoolExhausted, Query}` there, and nobody else
  parses the message text.
- Context is added when it changes the meaning; an error is not wrapped just to
  wrap it again the same way.

```rust
// Good: the caller can react to the variant
match ferris_db::error::classify(&error) {
    DatabaseError::Constraint(_) => DocumentError::AlreadyExists.into(),
    other => Error::Database(other),
}

// Bad: the variant is lost and the caller only has a String
Error::Database(DatabaseError::Query(error.to_string()))
```

## No panics on library paths

No `unwrap()`, `expect()`, indexing that can go out of bounds or `panic!` in code
reachable from a request. A panic inside a `OnceLock` or an `RwLock` poisons the
process state and kills logging for the rest of its life.

- Turn the condition into a typed error.
- Validate external input at the boundary (HTTP, DB, WASM, metadata) and trust the
  invariants inside.
- Prefer fallible APIs over `chrono::Local` or `slice[i]`.
- An `unwrap()` in a test is fine when the failure is the test's failure.

## No silent success

A validator that returns `Ok(())`, a hook that does nothing, a flag that is
parsed and ignored or a "not implemented" branch that pretends to work are
defects. If a capability is missing:

- fail loudly, or
- return a typed `Unimplemented`/`Unsupported` that the caller must handle.

A `--target serverless` that printed "deployment completed" would be the silent
success this rule forbids.

## Abstractions

- Static dispatch and generics when the set of types is closed; `dyn` only for
  open extension points (hooks, backends, document traits).
- Abstract at the seam that **actually** varies: the wire contract
  (`ferris_schema::contract`), the dialect, the `Module`. Do not add a trait with
  a single implementation "just in case".
- **Never duplicate a policy across layers.** Two APIs over the same concept
  guarantee that one is skipped. Unify and delegate.

## Performance

- Avoid `clone`/`to_string`/unnecessary allocations on hot paths; use `&str` and
  borrowed data.
- But **measure before optimising**: `ferris benchmark` exists.
- Algorithmic wins rule: do not load N rows to filter in Rust if a query, an index
  or a `GROUP BY` does it.
- Watch for N+1 (one query per DocType or per row) and per-request initialisation
  (`CustomizationStore::init()` on every request is a defect).
- A cache without real invalidation and without idempotent re-init is an extra
  failure, not an optimisation.

## Concurrency

- Never hold a `std::sync` guard across an `.await`. Use `tokio::sync` or
  `parking_lot` on purpose and say so in a comment.
- Shared state goes through `Arc`, initialised once in `OnceLock`/`LazyLock`.
- The first `install` wins; a second attempt is rejected and logged, not panicked.

## `unsafe`

Forbidden by default. If it is indispensable:

1. a `// SAFETY:` block per invariant,
2. a test that exercises that invariant,
3. an explicit note in the PR.

## Size and modularity

- **No file exceeds 600 lines.** If your change pushes it over, split it in the
  same change.
- The split is a folder + `mod` + `use`:

```rust
// ferris-<crate>/src/foo/mod.rs
mod bar;
mod baz;

pub use bar::{Bar, bar_helper};
pub use baz::*;
```

- A `mod.rs` declares and re-exports; it does not contain the implementation. An
  800-line `mod.rs` is the anti-pattern.
- A file's tests go to `foo/tests.rs` with `#[cfg(test)] mod tests;`. A file
  contains code **or** tests, not both.
- The split keeps the public API, module paths and visibility, with no new
  `#[allow]`.
- Apply the same criterion to non-Rust assets: CSS by `@layer`/`@import`, WIT by
  interface.

## Dependencies

- They are added only in `[workspace.dependencies]`, with written justification:
  what it replaces, licence, size and compile-time impact, and whether another
  crate already does it.
- Prefer **rustls**. Nothing that drags in `native-tls`/OpenSSL.
- Do not raise the pinned toolchain or edit `rust-toolchain.toml` so it compiles
  without saying it very loudly.

## Frontend (Desk)

The Desk is a **SolidJS 2** SPA (`ferris-desk-web`) over a pure Rust core compiled
to wasm. The UI code rules:

- Reuse the primitives in `src/components/ui/`. They are **copy-and-own**: if you
  need an API they do not have, extend the component in place. A new primitive
  goes inside that folder and is exported from wherever the Desk consumes it,
  never inline in a page.
- Variants are declared with `cva` inside the component (`button.tsx`). Classes
  are not concatenated at runtime and a variant is not restyled from outside.
- `cn(...)` (`clsx` + `tailwind-merge`) is the way to accept a `class`; it is for
  layout or size, not for recolouring.
- Only semantic tokens (`bg-background`, `text-foreground`, `bg-primary`…).
  Forbidden: `#hex`, `rgb()`, `oklch()`, inline colour styles and tinted palette
  classes (`bg-zinc-200`).
- Colour states live in `src/styles/components.css` with `var(--token)`, not in
  the component.
- Data is read **only** through `src/lib/effects.ts`; no page calls `fetch` or a
  client HTTP of its own.
- No hardcoded DocTypes or fields: they are read from the contract (`bindings/`,
  `/api/*`).
- Solid 2 JSX: types from `@solidjs/web`, lowercase HTML attributes,
  `ariaBool`/`boolAttr` for ARIA and booleans, `class` but never `classList` or
  `class:`. New effects use `createEffect(compute, apply)`.
- Accessibility and the loading/empty/error states are part of "done".
- If you change UI strings, run `bun scripts/i18n-audit.mjs`; if you change
  classes or tokens, `bun run build` must still pass.

## Tests

- Unit tests next to the code, in `#[cfg(test)] mod tests`; integration tests in
  `<crate>/tests/`.
- External services with `testcontainers`; never against the developer's database
  or Redis.
- Deterministic: injected clocks, fixed UUIDs, no `sleep`. Network only through
  `wiremock`.
- Every fix carries a regression test that fails without it.
- Assert on behaviour and **error variants**, not on the log text.
