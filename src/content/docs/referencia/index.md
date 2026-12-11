---
title: Reference
description: "Index of the Ferris reference tables: included DocTypes, fieldtypes, errors, host features and environment variables."
---

These pages are catalogues, not tutorials. Each one answers a specific question
with data taken from the code, and links to the guide that explains the why.

## Tables

| Page | Answers |
|---|---|
| [Included DocTypes](/referencia/doctypes-incluidos/) | Which DocTypes does the framework bring and what is each one for? |
| [Fieldtypes](/referencia/fieldtypes/) | Which field types exist, how do they travel and which are Ferris extras? |
| [Errors](/referencia/errores/) | Which error taxonomy exists and which domain does each one belong to? |
| [Host features](/referencia/host-features/) | Which subsystems did this binary compile and how is that checked? |
| [Environment variables](/referencia/variables-entorno/) | Which variables does the process read and what defaults do they have? |
| [Glossary](/referencia/glosario/) | What do DocType, Single, World, Capability… mean? |

## Data for this version

| Datum | Value |
|---|---|
| Ferris version | the one from `[workspace.package] version` in `FerrisCore/Cargo.toml` and `FerrisFramework/Cargo.toml`, copied to `FerrisDocs/project.json` |
| Toolchain | Rust `1.100.0` |
| Plugin contract | the same number, `ferris:framework@<versión>` |
| Workspace crates | 25 |
| Canonical fieldtypes | 47 |
| WIT interfaces | `types`, `data`, `http`, `streams`, `datagrams`, `dns`, `platform`, `config`, `cache`, `jobs`, `pki`, `process`, `events`, `descriptor-ui`, `descriptor-network`, `descriptor` |

The version is not repeated here: `astro.config.mjs` reads it from `project.json` (the
datum the release syncs with the two `Cargo.toml` files and the WIT) and injects it
in the footer and in the selector.

## Versioning convention

The tables describe the current version of the repository (pre-1.0). The Cargo version
and the WIT package version are **the same figure**, and the meaning of each
jump (patch, minor, major) is in [Versioning](/referencia/versionado/).
When a table and the code disagree, the code is the truth and the table is the
bug.

## How to read a reference

- A name in `backticks` is literal: the name of a DocType, a field, a variable or
  a route. If it does not match the code, the code wins.
- The tables in this section do not repeat the tutorials. For the full flow,
  use [getting started](/getting-started/) or [HTTP API](/api/).
- The catalogues group by domain; they do not list every field of every DocType.
  For that, the source is
  `GET /api/doctype/meta/{doctype}` on a live instance, or the
  `ferris-*/src/doctypes*` files of the repository.

## What you will NOT find here

| You expect | Where it actually is |
|---|---|
| A listing of every field of a DocType | `GET /api/doctype/meta/{doctype}` |
| The HTTP route catalogue | [HTTP API](/api/) and `ferris-api/src/router/routes.rs` |
| The list of CLI commands | [CLI](/cli/) |
| The table of `ferris.toml` keys | [configuration](/configuracion/) |
| The full WIT contract | [the WIT contract](/apps/wit/) and `ferris-wasm/wit/ferris.wit` |

## How it is maintained

Each table is derived from a specific file, and that is the proof that it is not
invented:

| Table | Source |
|---|---|
| Included DocTypes | `DoctypeMeta::new` in `ferris-*/src/doctypes*` |
| Fieldtypes | `ferris-schema/src/fieldtype.rs` (`FIELDTYPES`) |
| Metadata rules | `ferris-schema/src/rules.rs` |
| Errors | `ferris-core/src/error.rs` |
| Features | `[features]` tables of `ferris-server` and `ferris-cli` |
| Environment variables | `std::env::var` in `ferris-core`, `ferris-cli`, `ferris-auth`, `ferris-server` |
| Glossary | types and concepts the code names |

If you change one of those files, update its table in the same change: a
stale reference is worse than none, because it looks authoritative.

:::tip[The reference stays short by design]
An exhaustive field catalogue ages with every commit. The names and the
categories are stable; the details are looked up in the server's own
metadata.
:::
