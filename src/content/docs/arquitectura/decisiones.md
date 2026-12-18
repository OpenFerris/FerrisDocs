---
title: Architecture decisions
description: A summary of the fourteen ADRs that underpin Ferris, with the reason for each decision and the limit it imposes.
---

The structural decisions of the project were recorded as ADRs in the
FerrisFramework repository and are preserved in its Git history. This page
summarizes them in order; each one fits in a paragraph, and the limit matters as
much as the decision.

## 0001 — Columns, not blob

Each `tab<DocType>` stores one column per declared field and **no** `data` blob.
The document is reconstructed from the system columns and the real child tables.
JSON survives only where it is data itself: `tab_version.data`, the tombstone of
`Deleted Document` and declared `JSON` fields. A database with the blob is not
migrated: the schema is recreated.

## 0002 — Extract the Desk into `ferris-desk-*`

The Desk was split into a pure core (`ferris-desk-core`), its ports
(`ferris-desk-ports`) and a wasm facade (`ferris-desk-wasm`). The core decides
state and emits effects; the adapter performs the I/O. The limit: the core does
not import UI, `web-sys`, `tokio` or `reqwest`, and permissions remain the
server's job.

## 0003 — Desk parity in Solid

The product Desk was rewritten in `ferris-desk-web` preserving routes, chrome,
i18n keys, accessibility and the data contract. Parity is structural and
behavioral, verified with an audit. The limit: pixel-perfect parity of color and
typography is replaced by the Vega theme; list geometry is preserved.

## 0004 — SolidJS 2

The Desk migrated to Solid 2 for its separated runtime packages, two-phase
effects, draft-first stores and object-based router. The limit: there is no
`createResource`, `batch`, `onMount` or `classList`; `splitProps`/`mergeProps`
live in `src/lib/solid-compat.ts` as an explicit bridge, not as a dialect.

## 0005 — Solid UI as the component layer

The primitives are *copy-and-own* Solid UI components with the Vega preset, not
an in-house library. When the Desk needs an API the registry does not publish, it
extends the component in its own file. The limit: `.ferris-*` survives only for
geometry and surfaces that are not primitives, reading the same tokens.

## 0006 — Lucide, motion and desktop

Icons are resolved through a single Lucide map (`src/app/icons.tsx`); an unknown
name falls back to `Circle`, never to an empty SVG. Motion uses tokens
(`--motion-fast/base/slow`) and the desktop recovers Frappe's icon grid. The
limit: the SVG exposes `data-lucide`, not `data-icon`, which is already the
drag/drop key of the tiles.

## 0007 — No extension slots

The Solid Desk is an SPA: an app can already touch the DOM, so the Leptos Desk
slots are not ported. The surfaces that do need a contract are preserved: app
pages, code dashboards/widgets and `form.view`. The limit: everything else is
done from the app's JavaScript against the documented DOM hooks; there is no
`UiSlot` and no product `data-slot` anchors.

## 0008 — Guided tours and bulk data

`Form Tour`/`Form Tour Step` are metadata the Desk paints; import and bulk update
use the server runners (`/api/data/import/{doctype}`,
`/api/data/bulk-update/{doctype}`). The limit: the UI does not reimplement
validation or loop writes; the server authorizes every row and document. Tours
are read from `/api/doctype/form-tours/{doctype}`.

## 0009 — DocType-first

Durable data is a DocType field and is edited with its generic form; a dedicated
page is only justified by an operation the form cannot do. Preferences live on
`User` and are served by `GET/PUT /api/auth/preferences`. The limit:
`localStorage` is only an instant-paint cache; there is no second source of
truth.

## 0010 — Ferris Foundry identity

The Desk has an identity of its own —porcelain paper, graphite ink, oxidized
copper— and a dark rail that anchors navigation. Token **names** are the
contract; their values are the Desk's palette. The limit: built-in themes paint
through CSS and only an app-registered theme injects variables.

## 0011 — Workspace pages as documents

A `Workspace` keeps its identity, roles and navigation `links`; it no longer
carries its own body (shortcuts, charts, number cards, quick lists or custom
blocks) and gains `dashboard`, the id of the native dashboard painted at
`/desk/workspace/:workspace` (a dashboard declared by an app or a `Dashboard`
document; builtin workspaces get a host-generated one). It is stored in its child
tables and served by `/api/workspaces` and `/api/workspace/{name}`. The limit:
`content` is a derived cache that `prepare_write` rebuilds; editing `content` by
hand does not change the page.

## 0012 — Read-only System Console

`/api/console/*` and `/desk/console` let `System Manager` and `Administrator`
inspect the database and discover methods, reusing
`ferris_report::ReportEngine::run`. The limit: a single `SELECT` or `WITH`
statement, with no JavaScript or Python evaluation and no second SQL runner.

## 0013 — Scripts: Rhai on the server, JS in the browser

`Server Script` is Rhai and covers document events and methods
(`/api/method/script.<name>`); `Client Script` is JavaScript the Desk loads as a
blob module; a `Script Report` combines Rhai with a read-only `query(sql)`. The
limit: the server does not execute Python or JavaScript, does not open files and
does not reach the network; the CSP forbids `unsafe-eval`. Living guide:
[Scripts](/guias/scripts/).

## 0014 — Minimal native surfaces

The host carries no visual builders: the portal and Web Forms are raw
`html`/`javascript`/`css`, Print is the engine plus a simple viewer and Email is
the `/api/email/*` API over the DocTypes. A builder is an app that uses that same
API. The limit: a WASM app extends or overrides published methods
(`descriptor.method.overrides` + `data::call`), it does not add a second surface
to the host. Living guides: [Public site](/guias/sitio-publico/) and
[Frappe parity](/referencia/paridad-frappe/).

## How this page is maintained

When an ADR changes, its summary here and the guides that explain it are updated.
Operational guides take precedence over this index: if a decision and the code
disagree, the code is the truth and both pages are the bug.
