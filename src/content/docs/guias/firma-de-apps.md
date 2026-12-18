---
title: Signing and app grants
description: How a package is signed, how it is verified on install and which grants the operator has to approve.
---

A manifest **requests** capabilities; `grants.toml` is the operator's
**approval**. The host checks both.

## Signing

```bash
openssl genpkey -algorithm ED25519 -out publisher.pem
ferris app sign --app apps/billing --key publisher.pem
```

The command writes the `key_id` into `plugin.toml`, the SHA-256 hash of
`<app>.wasm` and `app.sig` next to the manifest. The signature is Ed25519 over
the canonical bytes of the manifest (fields sorted and lists normalized), so
reordering a TOML does not invalidate the signature, but changing a field does.

## Verifying and installing

```bash
ferris app verify --app apps/billing --trust trusted-keys.toml
ferris app install apps/billing --trust trusted-keys.toml
```

`--trust` is a TOML or JSON file with the publishers' public keys
(`[[keys]] key_id = "..." public_key = "<base64>"`). Installation:

1. rebuilds the manifest from disk and verifies the wasm hash;
2. verifies `app.sig` against the key of the `key_id`;
3. prints publisher, version and **all** requested grants, including the
   `service_roles`;
4. requires `--yes`, one or more `--grant <item>` and/or `--grant-role <ROLE>`; a
   requested and unapproved role aborts the installation;
5. only then copies the package and writes `grants.toml`.

Without `app.sig`, the installation fails unless `--allow-unsigned` is passed,
which leaves the package without attribution and without approved grants. A
signed package without `--trust` also fails: a signature nobody verifies is not
trust.

Grants are capabilities (`process`, `raw-sockets`, …), HTTP hosts
(`http:api.example.com`), `process` binaries (`process:bin/tool`) and service
roles (`--grant-role "Sales User"`), which travel in the same `grants.toml` as
`service_roles`.

## What the host enforces

- **Primordial** (world, routes, outbound HTTP, document store, config,
  scheduler, notifications, pubsub): the manifest decides.
- **Specific** (`process`, `http-unrestricted`, `tls-*`, `streams*`,
  `raw-sockets`, `udp`, `dns-server`, `pki`, `overrides`, `threads`): both the
  manifest **and** the approved grant are required.
- **Service roles** (`service_roles`): the app requests them in `plugin.toml` and
  the operator approves them in `grants.toml`; all requested ones must be
  approved or the installation fails. They are the identity of its anonymous and
  cron jobs.
- **Outbound HTTP**: the host must be in the manifest's allow-list and in
  `approved.http_hosts`.
- **`process`**: binary allow-list, timeout, output cap and the approved grant;
  a missing `grants.toml` denies.

## Current limits

- The signature is checked at **install** time, not on every boot.
- There is no revocation or key rotation from the Desk.
- A package installed with `--allow-unsigned` requests no grants and is limited
  to the primordial capabilities and to whatever the operator grants it later.
