---
title: Base methods
description: The methods the host publishes at /api/method, their payload, their permission and how an app invokes or replaces them with data.call.
---

Besides the CRUD of `/api/resource`, the host registers a set of **base methods**
at `/api/method`. They exist on every startup, run as the ambient user and check
the permission of the document or the DocType. An app uses them with `data::call`
and can replace them by declaring them with `overrides: true` — with the
`overrides` capability approved.

They all receive and return JSON.

| Method | Payload | Permission |
|---|---|---|
| `print.formats` | `{ "doctype": string }` | `Print` on the `DocType` |
| `print.render` | `{ "doctype": string, "name": string, "format"?: string, "print_format"?: string, "output"?: string }` | `Print` on the document |
| `email.send` | `{ "to": [string], "subject": string, "body": string, "reference_doctype"?: string, "reference_name"?: string, "attachments"?: [string] }` | `Email` on the document or `System Manager` without a reference |
| `collab.comment` | `{ "doctype": string, "name": string, "body": string, "parent"?: string }` | `Read` on the document |
| `collab.comments` | `{ "doctype": string, "name": string }` | `Read` on the document |
| `collab.share` | `{ "doctype": string, "name": string, "user": string, "read"?: bool, "write"?: bool, "share"?: bool }` | `Share` on the document |
| `collab.assign` | `{ "doctype": string, "name": string, "user": string }` | `Write` on the document |
| `collab.attachments` | `{ "doctype": string, "name": string, "action"?: "list" \| "add" \| "remove", "id"?: string, "file_name"?: string, "file_url"?: string, "file_size"?: number }` | `Read` to list; `Write` to add or remove |
| `search.query` | `{ "q": string, "limit"?: number }` | `Read` for every `DocType` visited |
| `workspace.list` | `{}` | authenticated user |
| `workspace.get` | `{ "name": string }` | authenticated user; someone else's private page is `not-found` |
| `data.export` | `{ "doctype": string, "format"?: "csv" \| "json", "limit"?: number, "filters"?: string, "order_by"?: string, "search"?: string }` | `Export` on the `DocType` |
| `data.import` | `{ "doctype": string, "rows": [object], "mode"?: "insert" \| "upsert" }` | `Import` on the `DocType` |
| `data.versions` | `{ "doctype": string, "name": string }` | `Read` on the document |
| `data.restore` | `{ "doctype": string, "name": string, "version": number }` | `Write` on the document |
| `data.activity` | `{ "doctype": string, "name": string }` | `Read` on the document |
| `tour.list` | `{ "doctype": string }` | authenticated user; returns `{ "tours": [...] }` |
| `report.list` | `{}` or `{ "doctype"?: string }` | authenticated user; each `Report` requires its `allowed_roles` |
| `report.run` | `{ "name": string, "filters"?: object }` | the `Report`'s `allowed_roles` and `Report` on its `ref_doctype` |

`report.list` is the same listing as `GET /api/report`: an array with `name`,
`report_name`, `ref_doctype`, `report_type` and the `filters` the query declares.
The optional `doctype` filters by `ref_doctype`; it does not widen the permission,
it only narrows what the user could already see.

`report.run` returns the same body as `POST /api/report/{name}/run` (`columns` and
`rows`) and goes through the same `ferris-report` engine: the report must admit the
user in `allowed_roles` (empty = `System Manager` only; `All` = any authenticated
user) and the user needs `Report` on the `ref_doctype`. A nonexistent report is
`not-found`; a `filters` key the query does not declare is `validation-failed`.
Neither the stored SQL nor the Rhai script appears in the response.

In `print.render`, `output` is the output format (`pdf`, `svg`, `png`, `html`);
when present, `format` is the `Print Format` row (and `print_format` remains the
explicit name). Without `output`, `format` is the output format, as in the HTTP
route. With no layout, the first enabled row or the generic one is used. The
result carries `bytes_base64`, `content_type`, `extension` and `size`.

`data.export` returns `{ "format", "columns", "rows" }` and, for `csv`, also
`"csv"` with the already escaped text. `data.import` returns the same report as
`POST /api/data/import/<doctype>`: `inserted`, `updated` and `errors`.

`data.versions` returns the same body as
`GET /api/resource/<doctype>/<name>/versions`:

```json
{
  "doctype": "Nota",
  "name": "N-1",
  "versions": [
    {
      "version": 2,
      "changed_by": "ana@local",
      "changed_at": "2026-01-01T10:00:00+00:00",
      "change_type": "Update",
      "comment": null,
      "changed_fields": ["titulo"],
      "changes": [{ "field": "titulo", "old": "Primera", "new": "Segunda" }]
    }
  ],
  "can_write": true
}
```

Versions arrive from newest to oldest. Each entry only includes the fields the
user can read: a `permlevel` without `Read` is omitted and a `Password`/`Secret`
is masked. `can_write` is the same `Write` check that the restore applies.

`data.restore` applies an old snapshot **through the engine** and returns the same
body as `POST …/versions/<version>/restore`:

```json
{
  "doctype": "Nota",
  "name": "N-1",
  "restored_version": 1,
  "version": 3,
  "document": { "name": "N-1", "titulo": "Primera" }
}
```

`restored_version` is the version whose snapshot was applied and `version` is the
new row the engine has just written: restoring **creates a version**, it never
rewrites the history. The payload only carries declared, editable fields; fields
that did not exist in the old version keep their current value. A nonexistent
version is `validation-failed`; a missing document is `not-found`.

`data.activity` returns the same feed as
`GET /api/activity/<doctype>/<name>`: a chronologically ordered list of
`{ "kind", "actor", "at", "detail", "fields" }`, where `kind` is `Create`,
`Update`, `Submit`, `Cancel`, `Amend`, `Delete`, `Comment`, `Reply`, `Like` or
`Email`. Read-only and virtual fields are removed from each `Update`; the feed
does not mix login counters or derived values with the user's edits.

A method that does not exist is `not-found`; an insufficient permission or a
document the user cannot read is `permission-denied` (HTTP `403`); a missing
reference is `not-found` (HTTP `404`). The app does not receive data the user
cannot read: filters, export and search go through the same engine.
