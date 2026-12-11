---
title: Contributing
description: Docker environment, mandatory gates, pull request flow and project organisation.
---

Ferris is developed in Rust 2024 with a toolchain pinned to **1.100.0**. The
canonical environment is the container defined by `Dockerfile`: it has Rust, Bun,
the WebAssembly targets and the component tools at the exact versions. Building
outside it introduces different versions and artifacts that are useless to the
rest of the team.

## Preparing the environment

The recommended route is the **devcontainer** in
`.devcontainer/devcontainer.json`, which builds the same image and mounts the
repository at `/workspace`:

1. Open the repository in VS Code.
2. Run **Dev Containers: Reopen in Container**.
3. Wait for `postCreateCommand`, which prints `cargo --version`,
   `rustc --version` and `bun --version`.

The alternative without an editor is Docker Compose:

```bash
docker compose build
docker compose run --rm ferris bash
```

Inside the shell, the working directory is `/workspace`:

```bash
rustc -V && cargo -V && bun --version
cargo check -p ferris-desk-core
```

`rustc -V` and `cargo -V` must print `1.100.0`; `bun --version`, `1.4.5`. The
detail of the image, the volumes and the permissions is in
[development environment](/contribuir/entorno/).

To avoid repeating the prefix, define a function in the host shell:

```bash
dx() { docker compose run --rm ferris sh -lc "$*"; }
dx cargo check -p ferris-desk-core
```

## Gates

A change is not finished until the gates that apply to it pass. All of them run
inside the container.

| Gate | Command | When |
|---|---|---|
| Format | `cargo fmt --all -- --check` | Always. |
| Lint | `cargo clippy --all-targets` | Always. |
| Typecheck | `cargo check --all-targets` | Always. |
| Heavy crates | `cargo check-cli` | If you touch `ferris-cli`, `ferris-server` or `ferris-wasm`. |
| Feature matrix | `cargo check -p ferris-cli --no-default-features --features api` and `--features full` | If you touch `[features]` or `features.rs`. |
| Desk SPA | `cd ferris-desk-web && bun run typecheck && bun run test && bun run build` | If you touch the product UI. |
| Desk i18n | `bun ferris-desk-web/scripts/i18n-audit.mjs` | Whenever a UI string or a Core catalogue changes. |
| Tests | `cargo test --workspace -j 2` | Always. |
| Version | `cargo test -p ferris-wasm --test wit_version` | Always; mandatory when bumping the version. |
| Native modules | `cargo test -p ferris-api --test architecture` and `cargo test -p ferris-server --lib router::tests::modules` | If you touch `ferris-api`, an `http` adapter or the module registry. |
| Docs site | `cd ../FerrisDocs && npm run build` | If you change a page, the sidebar or the theme. |
| Diff | `git diff` | Always; reread your own change. |

With the function above, each row is run as `dx '<command>'`, for example:

```bash
dx 'cargo test --workspace -j 2'
dx 'cargo test -p ferris-document --lib'
dx 'bun ferris-desk-web/scripts/i18n-audit.mjs'
```

Tests run with `-j 2` to bound workspace compilation. It is not a patch for
flaky tests: the result must depend on the code, not on how much free memory
there is. The full rules are in [tests](/contribuir/pruebas/).

## Pull request flow

1. **Start from `develop`** and create a descriptive branch (`feature/…`,
   `fix/…`). `master` is production: it only receives release or hotfix merges.
2. **Read the code and the documentation** of the crate you are going to touch
   (`AGENTS.md`, the `FerrisDocs` repository and the crate's `README.md`). Do not
   duplicate a policy that already exists in another layer.
3. **Make the smallest change** that solves the problem, with its regression test
   if it fixes a bug.
4. **Run the applicable gates.** Do not declare green what you did not run.
5. **Review the diff** before committing: no `target/`, no `node_modules/`, no
   `pkg/`, no generated artifacts.
6. **Commit** using the repository format:

```text
feat(scope): what changes
fix(scope): what is fixed
refactor(scope): what is reorganised
wip: work in progress
```

The body explains the **why** and the scope of the change.

7. **Open the PR** against `develop`. CI runs format, check, clippy
   (correctness group), the feature matrix, the Desk SPA and the tests.

:::note
This checkout may not have a remote configured. The canonical repositories are
<https://github.com/OpenFerris/FerrisFramework> and
<https://github.com/OpenFerris/FerrisCore>; do not add a remote or push unless
asked.
:::

## Branches

| Branch | Role |
|---|---|
| `develop` | Integration and default branch. Every working PR goes here. |
| `master` | Production. It only receives `release/*` and `hotfix/*` merges. |
| `feature/*`, `fix/*` | Daily work, created from `develop`. |
| `release/*` | Freeze before publishing; merged into `master` and back into `develop`. |
| `hotfix/*` | Urgent patch from `master`; merged into `master` and into `develop`. |

All three repositories use the same scheme. A change that crosses Core and
Framework is prepared on branches with the same name and opened as two linked
PRs, starting with `FerrisCore`.

## Review rules

- **Zero new warnings.** The workspace declares `unused_crate_dependencies`,
  `unused_imports`, `dead_code` and the clippy set as `warn`; a PR adds none. To
  test a crate: `cargo clippy -p <crate> --all-targets -- -D warnings`.
- **No bare `#[allow(...)]`.** If a lint is wrong for the code, the `allow` carries
  a comment next to it explaining why.
- **Files do not grow past 600 lines.** If your change pushes it over, split the
  file into a folder with a thin `mod.rs` and `pub use`.
- **No `unsafe`.** If it is truly needed: a `// SAFETY:` block per invariant, a
  test that exercises it and an explicit note in the PR.
- **No new dependencies without justification.** It goes in
  `[workspace.dependencies]` with the reason, licence, size and build impact, and
  which existing crate already did it.

The style detail —typed errors, layers, frontend and colour tokens— is in
[code style](/contribuir/estilo/).

## Verifying a claim

Before claiming that something is "not wired" or "unused", prove it with
`grep -rn "<symbol>" --include='*.rs' .` across **all** the crates and quote the
result. A text match is not proof: you have to read the trait, the
implementation and the call.

## Documentation

If the change alters a public interface —command, flag, TOML key, route, type—,
update the corresponding page of the `FerrisDocs` repository in the same change.
The editorial rules are in [Documentation](/contribuir/documentacion/).

## Before saying "done"

- [ ] Everything ran inside the container (`rustc -V` and `cargo -V` print
      `1.100.0`; `bun --version`, `1.4.5`).
- [ ] Format, clippy, check and tests are green (or the limitation is declared).
- [ ] If you touched the Desk, `bun run typecheck`, `bun run test` and
      `bun run build` pass, and `scripts/i18n-audit.mjs` reports no missing keys.
- [ ] If you touched the WIT contract, the two copies of `ferris.wit` are
      identical.
- [ ] If you moved the version, both `Cargo.toml` files, the WIT package and
      `FerrisDocs/project.json` share the number and
      `cargo test -p ferris-wasm --test wit_version` passes.
- [ ] If you touched `ferris-api` or a vertical, the architecture test confirms
      that the API did not depend on the feature again.
- [ ] If you touched a page, the site's `npm run build` passes and the sidebar
      links it.
- [ ] `git diff` reread.
- [ ] The final report says what changed, which commands were run and what was
      left unverified.
