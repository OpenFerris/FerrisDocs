---
title: History, retention and version anchoring
description: How document history is recorded, how to turn it off on high-frequency DocTypes, how it is purged with a chain anchor and how it is anchored outside the database.
---

Each write to a document can leave a row in `tab_version`: the full serialized
document, who changed it, when, the type of change and a hash chained to the
previous version. It is the basis of the Desk history
(`/api/resource/{doctype}/{name}/versions`), the activity feed
(`/api/activity/{doctype}/{name}`) and *restore* to a version.

That history is cheap at human rates and expensive at machine rates. A DocType
updated at 1 Hz by each device generates millions of rows a day. That is why the
policy is **per DocType**, not global.

## `track_changes`: who keeps history

`track_changes` is a DocType flag. An **absent value means `true`**: a DocType that
says nothing keeps the history, as before. Only an explicit `false` turns it off:

```json
{
  "name": "Lectura",
  "track_changes": false,
  "fields": [ ... ]
}
```

Rules:

- **Absent or `true`**: each create/update/submit/cancel/delete/restore leaves a row
  in `tab_version`.
- **`false`**: no row is written. The live document still has
  `modified`/`modified_by`, so optimistic locking and the Desk work the same; what
  disappears is the history.
- **`is_submittable` always audits**: a DocType with a
  `draft → submitted → cancelled` life cycle keeps the history even if it declares
  `track_changes: false`. The life cycle is legal audit, not telemetry.
- **Virtual fields and DocTypes are never versioned**: a virtual DocType has no
  table and its write is served by a provider; a virtual field is rejected on write
  and computed on read, so it is not part of the snapshot.

### When to turn it off

Turn it off on DocTypes written by machines at high frequency:

- telemetry and last state (`Equipo`, `Sensor`),
- logs and events that are already their own record (`EventoEquipo`,
  `Audit Event`, `View Log`),
- deduplication or *heartbeat* tables.

Do not turn it off on business documents, configuration, permissions, metadata or
anything submittable: there the history is the audit.

```json
// A telemetry DocType: the state lives in the row and the time series in
// the TSDB; a full copy per sample adds nothing.
{ "name": "Lectura", "track_changes": false, "fields": [ ... ] }
```

:::tip
If you need to audit only the state transitions of a high-frequency DocType, do not
keep the full history: write a domain event in a log DocType (for example
`EventoEquipo`) and leave `track_changes: false` on the document.
:::

## No-op updates

An `update` that only moves `modified`/`modified_by` does not add a version. The
engine compares the previous snapshot with the new one ignoring those two volatile
marks; if the rest is identical, there is no row. A real change to any business
field does add one. `create`, `submit`, `cancel`, `delete` and `restore` always
record their row (the event is the change).

## Retention

Retention is configured in `[retention]`:

```toml
[retention]
# Days of document history. 0 = keep forever (the default).
version_days = 90
# A legal hold blocks every automatic purge.
legal_hold = false
# Optional external anchoring (see below).
version_anchor_path = "private/version-anchor.ndjson"
version_anchor_key = "private/version-anchor.key"
```

The leader scheduler runs the purge once a day (and when it takes over leadership).
The purge **never deletes the last version of a document**: it keeps at least one
row so that the current snapshot keeps existing.

When a prefix is deleted, the hash chain is re-anchored. For each document a row is
written to `tab_version_anchor` with the last deleted version and its hash;
`verify_chain` starts verifying from the first retained version and checks that its
`prev_hash` matches the anchor. A deletion of the prefix stops being verifiable,
but the rest of the chain remains contiguous and consistent.

`legal_hold = true` disables the purge (and also the purge of deleted documents).
Retention updates the anchor of each purged document and does not touch the history
of deleted documents (`tab_deleted_document`).

:::caution
The chain is **tamper-evident**, not WORM: whoever can write to the database can
rewrite the last row or the whole chain, and deleting the newest rows is not
detected from the table. Non-repudiation needs the external anchoring.
:::

## Signed external anchoring

`ferris version anchor` computes the *tip* (last version and hash) of each
document, builds a SHA-256 digest of the set and signs it with an Ed25519 key. The
result is appended as a JSON line to an NDJSON file outside the database.
`ferris version verify` recomputes the digest from the database and verifies the
signature.

Run the command inside the site (or with `--site <name>`) so that it uses its
database, not the bench's.

```bash
# Generate an Ed25519 key in PKCS#8 (once, outside the database)
openssl genpkey -algorithm ED25519 -out private/version-anchor.key

# Anchor the current state. It also prints `public_key`.
ferris version anchor --key private/version-anchor.key \
  --out private/version-anchor.ndjson

# Verify the last anchor against the database with the public key the
# previous step printed (store it outside the server).
ferris version verify --anchor private/version-anchor.ndjson \
  --pubkey '<public_key en base64>'
```

The `anchor` command prints `public_key`; store it outside the server (or in the
verifier's trust store). The private key must never be in the database or in the
repository.

With `version_anchor_path` and `version_anchor_key` configured, the scheduler writes
one anchor a day. The file is local and append-only; the operator must copy it to a
WORM store (S3 Object Lock, an immutable volume, etc.) for the anchor to be truly
external. Without that copy, an attacker with access to the server can delete the
file.

## Diagnostics

- `ferris doctor` includes the **Version log** check: it counts the rows in
  `tab_version` and warns (without failing) if there are more than a million and no
  retention is configured.
- `GET /api/resource/{doctype}/{name}/versions?limit=&offset=` paginates a
  document's history.
- `GET /api/activity/{doctype}/{name}?limit=&offset=` paginates the activity feed
  (at most 500 entries per page).
- `VersionManager::verify_chain` verifies a document's chain, including the
  retention anchor if it exists.

## What it does not do

- It does not store diffs: each row is a full snapshot. It is simple and allows
  restoring without rebuilding; the cost is controlled by turning the history off
  on high-frequency DocTypes.
- It does not replace the database backup.
- It does not sign each write: the anchoring signs the set of tips at the moment it
  is run. Two consecutive anchors prove that the history did not change between
  them.
- The external anchor covers the **tips**. The retention anchor
  (`tab_version_anchor`) is local: it proves that the retained chain links to the
  purged prefix, but an unauthorized purge of the prefix is not detected from the
  external anchor. Control over who can purge is the scheduler and `legal_hold`.
