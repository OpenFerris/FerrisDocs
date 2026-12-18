---
title: Versioning and compatibility
description: A single version for Cargo and for the WIT contract, what each jump means and how a Ferris version is published.
---

Ferris uses **a single version number**. Both workspaces declare it in their
`Cargo.toml` (`[workspace.package] version`) and the app contract declares it in
`FerrisFramework/ferris-wasm/wit/ferris.wit`:

```toml
# FerrisCore/Cargo.toml and FerrisFramework/Cargo.toml
[workspace.package]
version = "0.5.0"
```

```wit
// ferris-wasm/wit/ferris.wit
package ferris:framework@0.5.0;
```

The two copies of the contract (`ferris-wasm/wit/ferris.wit` and
`test/wit/ferris.wit`) are **byte for byte identical**. A `ferris-wasm` test
fails if the Cargo version and the WIT package version do not match, or if the two
copies diverge. There is no "Cargo" version and a different "WIT" one that could
fall out of sync.

## What the number means

The number describes **compatibility**, not the amount of changes:

| Change | Version | Effect on an existing app |
|---|---|---|
| Fix, performance, documentation, internal refactor | `0.4.0` → `0.4.1` | None: the WIT does not change |
| New WIT capability, backward compatible (since 1.0.0) | `1.0.0` → `1.1.0` | The app keeps instantiating; it can ignore the new part |
| Break (since 1.0.0) | `1.1.0` → `2.0.0` | The app must be recompiled and adapted |
| Any change while Ferris is `0.x` | `0.4.0` → next minor | Pre-1.0: it may break; pin a tag |

In other words:

- **patch** (`x.y.Z`): nothing in the contract changes. It can be upgraded without touching
  the component.
- **minor** (`x.Y.z`): since `1.0.0`, the contract grows in a
  backward-compatible way: an app compiled against the previous version keeps
  working and a new app can use the additions. In `0.x` a minor can still
  break.
- **major** (`X.y.z`): the contract breaks. An app from the previous major does not
  instantiate until it is recompiled and adapted. The jump to `1.0.0` is the first
  stable version and can also break what existed in `0.x`.

## Current state: pre-1.0

Ferris is still at `0.x`, so **there is no compatibility guarantee between minor
versions**. The current version is the one `Cargo.toml` declares; the
next minor jump may change the API or the WIT if the design needs it. The strict
patch/minor/major rule starts at `1.0.0`, the first stable
version.

For any durable deployment, pin a tag or a specific commit. The
binary and the WIT contract of that tag are the real contract of your installation.

:::note[Why the WIT uses the same version as Cargo]
A component is linked by the full interface name, which includes the
version (`ferris:framework/data@0.5.0`). If the WIT package and the binary
declared different numbers, host and guest would be speaking about different
contracts even though the source code was the same. A single figure removes that
class of error.
:::

## What counts as a break

These changes raise the **major**:

- removing or renaming a function, a type, a field of a record, a variant
  of an enum or an entire interface;
- changing the type of a parameter or of a result;
- adding a new requirement to an existing export (for example, a
  mandatory parameter);
- changing the meaning of a value without changing its type (an `auth-mode` that
  is now interpreted the other way round).

These changes are **minor**:

- adding a new function to an existing interface;
- adding a new interface to the world;
- adding a variant to an enum marked as open or an entry to
  `platform::features()`;
- adding an optional field at the end of a record, if the contract documents it
  as additive.

A **patch** does not touch `ferris.wit` at all: only host, Desk,
CLI code, documentation or tests.

## Publishing a version

1. Bump the version in both `Cargo.toml` files, in both copies of `ferris.wit`,
   in `FerrisDocs/project.json` and in `CHANGELOG.md`.
2. Rebuild the contract fixtures with the `ferris new` scaffold and the
   three probes in `FerrisFramework/ferris-wasm/tests/fixtures/`.
3. Run the `ferris-wasm` tests (they include the version guard) and the rest
   of the gates in [Tests](/contribuir/pruebas/).
4. Archive the documentation of the previous version (see below).

## Versioned documentation

The site publishes the **current** documentation at `/` and keeps one copy per
version at `/<version>/`, for example `/0.2/`. The version selector in the
header switches between the current copy and the archived ones without losing the page you
are reading.

- The current copy is the work in progress; in the selector it appears as the version
  with the `dev` suffix.
- Each published version is archived with `starlight-versions`; the copy stays
  frozen and does not receive later changes.
- A new page automatically enters both LLM outputs
  (`/llms.txt` and `/llms-full.txt`); the archived copies are excluded from that
  index so that an agent always reads the current version.
