---
title: Tests
description: How Ferris tests run in Docker, determinism rules, external services, regression and the WIT fixture.
---

The Ferris suite runs inside the development container and with limited
concurrency so as not to exhaust memory. This page explains the commands, the
rules of a valid test and the checks that are not part of `cargo test`.

## Commands

```bash
# The same gates through the Makefile
docker compose run --rm ferris make test   # full suite, serially
docker compose run --rm ferris make check  # desk + verticals + heavy crates
docker compose run --rm ferris make lint   # fmt + clippy
docker compose run --rm ferris make ci     # all gates, including the Desk
docker compose run --rm ferris make smoke  # full development flow

# Full suite: the gate
docker compose run --rm ferris cargo test --workspace -j 2

# Quick loop for one crate
docker compose run --rm ferris cargo test -p ferris-document --lib
docker compose run --rm ferris cargo test -p ferris-api --lib

# A specific test
docker compose run --rm ferris \
  cargo test -p ferris-db --lib -- sqlite_memory_does_not_become_a_file
```

`-j 2` bounds the workspace **compilation**: compiling every binary in parallel
is what exhausts memory. Each binary's tests run in parallel, and those that touch
a global registry take their crate's shared lock (`test_scope::lock()`) instead of
imposing an order. It is not a patch for flaky tests: the result must depend on
the code.

:::caution
Do not run the full suite in parallel "to go faster". Besides memory, the result
would stop being reproducible across environments.
:::

`--lib` compiles and runs only the crate's unit tests: it is the recommended inner
loop while developing. Before the PR, run the full suite.

You can also work inside a shell to avoid repeating the prefix:

```bash
docker compose run --rm ferris bash
cargo test -p ferris-document --lib
```

## What a good test is

### Determinism

- **Injected clocks**, not `Utc::now()` in the logic under test.
- **Fixed UUIDs** (v7 is already a dependency) when the identifier matters.
- **No `sleep`.** Use synchronisation (channels, barriers, `Notify`), not timeouts.
- **No network**, except `wiremock` for an HTTP client.
- No dependence on execution order or on another test's global state. If a test
  needs a `OnceLock`, that `OnceLock` must tolerate another test having filled it
  (or the test must exercise the pure logic instead).

### External services

PostgreSQL, MySQL and Redis must never point at the developer's real database or a
shared Redis. The convention for isolating them is **testcontainers**: the test
starts its own container, uses it and destroys it.

```rust
// Outline of the pattern, not a helper that exists in every crate
let container = testcontainers::core::GenericImage::new("postgres", "16")
    .with_env_var("POSTGRES_PASSWORD", "test")
    .start()
    .await?;
```

:::note[Current status]
The workspace uses `wiremock` as its only network simulation dependency; today
there is no `testcontainers` in `[workspace.dependencies]` or in `Cargo.lock`. If a
test needs a real engine, adding that dependency requires the usual dependency
justification (licence, size, compile time) and the test must still work without
access to a production database.
:::

A test that needs a missing engine must **fail clearly** or be marked as ignored
with a reason; it must not pass silently without having tested anything.

### Regression

Every fixed bug carries a test that fails **without** the fix. The name describes
the behaviour, not the ticket:

```rust
#[test]
fn a_verify_full_ssl_mode_is_not_downgraded_to_prefer() {
    // ...
}
```

No `test_bug_123`. The finding's ID goes in the commit, not in the test name.

### Assertions

- On behaviour and **error variants**, not on the log text.
- An `assert!(result.is_err())` is weak: check the specific variant
  (`matches!(err, Error::Database(DatabaseError::Constraint(_)))`).
- A test that only checks it does not panic does not prove correctness.

## Where each test lives

| Type | Location |
|---|---|
| Unit | `#[cfg(test)] mod tests` next to the code, or `foo/tests.rs` if the file is already large. |
| Integration | `<crate>/tests/<topic>.rs`. |
| WIT fixture | `test/`, a separate, git-ignored workspace. |

The 600-line rule also applies to tests: a file contains code or tests, not both.
When a test module grows, it is split by topic into a `tests/` directory with a
thin `mod.rs` — like `ferris-document/src/engine/tests/` — instead of leaving a
`tests.rs` with thousands of lines.

## The WIT fixture

`ferris-wasm/wit/ferris.wit` is the apps contract. `test/` is the scaffold
`ferris new` generates (a WIT guest) and is **not** part of the main workspace; in
a clean clone it may not exist.

When the contract changes:

```bash
# Rebuild the fixture for wasm32-wasip2
docker compose run --rm ferris \
  cargo build --target wasm32-wasip2 --manifest-path test/Cargo.toml

# The two copies must be byte-for-byte identical
cmp ferris-wasm/wit/ferris.wit test/wit/ferris.wit
```

`cmp` with no output means identical; with a difference, it prints the first
differing byte. Copying the file by hand without compiling the fixture leaves a
scaffold that does not compile against the new contract.

## There is only one version

`Cargo.toml` (`[workspace.package] version`) and the `ferris:framework@…` package
of both WIT copies declare the same number. The
`ferris-wasm/tests/wit_version.rs` test fails if they diverge or if the two copies
are not identical; run it whenever you move the version:

```bash
docker compose run --rm ferris \
  cargo test -p ferris-wasm --test wit_version
```

The meaning of patch, minor and major is in [Versioning](/referencia/versionado/).

:::note
`test/` is in `.gitignore` and in the workspace `exclude`. Do not add it as a
submodule or wire it into the root workspace.
:::

## Frontend

The Desk is a Solid SPA and it is tested in two layers: the pure logic in Bun and
the components in jsdom.

```bash
cd ferris-desk-web
bun install --frozen-lockfile
bun run typecheck                     # tsc --noEmit
bun run test                          # vitest run (lib + .test.tsx in jsdom)
bun run test:components               # only src/components and src/pages
bun run build                         # typecheck + vite build -> dist/
bun scripts/i18n-audit.mjs            # en/es parity and every key present
```

- The `src/lib/**` tests touch neither the DOM nor the network: the effect
  executor is tested with transport doubles.
- A component test declares `// @vitest-environment jsdom` in the docblock;
  without that line it runs in Node.
- `scripts/e2e-cdp.mjs` stays **outside** `bun run test`: it needs a
  `ferris serve`, the Vite server and a browser.
- The wasm artifacts are not needed for typecheck, tests or build. Without
  `pkg/*.wasm`, the SPA paints the "engine not built" screen; no suite depends on
  them existing.

The pure core has its own architecture test
(`ferris-desk-core/tests/architecture.rs`): it fails if a dependency on Leptos,
`web-sys`, `tokio` or `reqwest` appears. If you touch the core, run it:

```bash
docker compose run --rm ferris cargo test -p ferris-desk-core
```

## Feature matrix

If you touch a Cargo `[features]` table or `ferris-cli/src/features.rs`:

```bash
docker compose run --rm ferris \
  cargo check -p ferris-cli --no-default-features --features api
docker compose run --rm ferris cargo check -p ferris-cli --features full
```

They are the two extremes: the minimal binary and the full one. A gate that only
compiles in one of the two is not tested.

## Before the PR

```bash
docker compose run --rm ferris cargo fmt --all -- --check
docker compose run --rm ferris cargo clippy --all-targets
docker compose run --rm ferris cargo check --all-targets
docker compose run --rm ferris cargo check-cli
docker compose run --rm ferris cargo test --workspace -j 2
```

And, when applicable, the feature matrix, the Desk gates
(`bun run typecheck`, `bun run test`, `bun run build`,
`bun scripts/i18n-audit.mjs`) and the docs site build.

## What cannot be verified

If a gate cannot be run (no network to download crates, no wasm target, no engine
for testcontainers), say so in the PR and in the report. Do **not** mark it as
green. The phrase "not run" is acceptable; "passes" without having run it is not.
