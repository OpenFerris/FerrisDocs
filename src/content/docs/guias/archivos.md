---
title: Files
description: The Desk's file service, the supported backends, byte uploads and how it differs from an app's world.
---

Ferris has **two** file stores, and confusing them is the most common mistake:

| Store | Owner | What for |
|---|---|---|
| file service | the framework | attachments, field images, the Desk picker |
| app world | the app | everything the app produces and needs to read |

The file service has an HTTP API, per-file ACLs and signed URLs. The world is a
directory (`<wasm_dir>/<app>/`; in a bench, `apps/<app>/`) that only its app can
see, mounted at `/world`.

:::caution[The app writes to its world, not to the host]
The app does not ask the host to store a blob: it writes to `/world/files/`. If it
needs a human to download it from the Desk, it either attaches it to a document or
uploads it to the file service. They are different paths.
:::

## Configuration

```toml
[features]
files = true

[files]
backend = "local"
local_path = "./files"
cdn_url = "https://cdn.example.com"
max_file_size_mb = 50
allowed_extensions = ["pdf", "png", "jpg", "csv"]
image_optimization = true
image_quality = 85
```

| Backend | When |
|---|---|
| `local` | a host volume; the simplest |
| `s3` | S3 or compatible (MinIO, R2) |
| `azure` | Azure Blob Storage |
| `gcs` | Google Cloud Storage |
| `memory` | tests; does not persist |

An empty `allowed_extensions` means **all**. The store revalidates the real size
and, on declared images, the **magic bytes**: it does not trust the
`content-type` or the extension the client sends.

:::danger[Without `files`, there are no routes]
A binary without the `files` vertical does not mount `/api/files`, and the Desk
shows the picker as available instead of failing silently. The runtime flag
`[features] files = false` also unmounts the signed download route `/files`.
:::

## Uploading

`POST /api/files` receives the **raw bytes**, not multipart: the browser sends a
`Blob`/`ArrayBuffer` and the server saves itself a parser it would have to trust.

```bash
curl -X POST localhost:8000/api/files \
  -b cookies.txt \
  -H "x-file-name: informe.pdf" \
  -H "content-type: application/pdf" \
  --data-binary @informe.pdf
```

| Header | Use |
|---|---|
| `x-file-name` | visible name (percent-decoded) |
| `content-type` | declared type; the store revalidates it |

The upload requires a session. The store's `AccessContext` records the owner and
then applies the per-file ACL: having a session does not imply being able to read
any file.

## Listing and downloading

```http
GET /api/files?search=informe&limit=100
GET /api/files/{id}
DELETE /api/files/{id}
```

`GET /api/files` is a **thin adapter** over the `files.list` method of the method
chain. That is why an app that overrides `files.list` changes what the Desk picker
shows —for example, its own Drive— without touching the frontend:

```wit
// inside descriptor.declarations
method({
    name: "files.list",
    params: [("search", "string")],
    returns: "array",
    description: "Drive de la app",
    overrides: true,
}),
```

It needs the `overrides` capability. See
[world, routes and methods](/apps/mundo-y-rutas/).

## Signed URLs

To serve a file without a session (an `<img>` in an email, a temporary link), the
service issues signed URLs under `/files`:

```text
/files/<id>?expires=<unix-seconds>&signature=<base64url-hmac-sha256>
```

The signature covers `<id>:<expires>`, so neither the file nor the deadline can be
changed. It is enabled with `FERRIS_FILES_SIGNING_SECRET`; without a secret,
signing is disabled and those routes are not issued. The deadline is controlled
by environment. A signed URL expires: it is not a permanent permission.

## Private download: `/private/files/<path>`

Besides `GET /api/files/{id}`, the server exposes the Frappe route for a
**private** file:

```http
GET /private/files/<path>
```

`<path>` is resolved against the metadata table (`file_refs.path`, for example
`uploads/<id>.pdf`) or, if it does not match, against the file's visible name. It
is not a filesystem path: `..`, absolute paths and backslashes are rejected
before querying. The route requires a session and applies the same
`AccessContext` as `/api/files/{id}`:

| Case | Response |
|---|---|
| no session | `401` |
| another user without ACL | `403` |
| owner or administrator | `200` |
| unsafe path, missing file or **public** | `404` |

A public file is not served through `/private/files`; its URL is the usual one
(`/api/files/{id}` or a signed `/files/{id}`). The response is `private, no-store`
with `X-Content-Type-Options: nosniff`, same as the Desk download.

## Backups

`ferris backup` writes a `backups/<YYYYMMDDTHHMMSSZ>/` directory with
`manifest.json`, `database.sqlite`, `files/` and `config/`. The server exposes only
the two restorable artifacts to `System Manager`/`Administrator` at
`GET /backups/<backup>/<artifact>`; the rest of the tree, including
`config/ferris.toml`, is not downloadable. See
[Backup and migrations](/operaciones/backup-y-migraciones/).

## Permissions

| Action | Who |
|---|---|
| upload | any user with a session |
| list | the `files.list` adapter, depending on the implementation |
| download/delete | the file's ACL (`AccessContext`) |
| `/private/files/<path>` | session + ACL; private files only |
| serve by signed URL | anyone with a valid, current signature |
| `/backups/<backup>/<artifact>` | `System Manager` or `Administrator` |

An app that implements its own `files.list` **inherits** the responsibility of
filtering by user. The engine does not apply it for you: the method replaces the
base one.

## Limits

| Limit | Default value |
|---|---|
| size per file | 50 MB (`max_file_size_mb`) |
| extensions | all if the list is empty |
| image optimization | **not applied**: the Desk uploads with `optimize: false`; `[files] image_optimization` is read but not used |
| upload | raw bytes, no multipart |
| resumable upload | **not implemented**: no code writes tus. In a checkout, `.part` leftovers may remain in `ferris-files/tus_uploads/` from a retired implementation; they are not an active route |

Uploading a file larger than the limit is a `validation-failed` (422), not a
silent connection cut.

## App world: what is not the service

```rust
// The app's private state. Nobody else sees it, there is no ACL to apply.
std::fs::write("/world/files/export.csv", csv.as_bytes())?;
```

Advantages: zero network latency, no permissions to model, the file travels with
the world. Limits: it is not served over HTTP and the Desk does not see it. If you
need both, write to `/world` and attach the result to a document (or upload it to
the service with the user's session).

:::tip[Rule of thumb]
If a person is going to open the file from the Desk, it belongs to the service. If
it is the app's internal input/output (cache, exports, TLS material), it belongs
to the world.
:::

## Checklist

- [ ] `files` is compiled and `[features] files = true`.
- [ ] `[files] backend` points to a destination that exists and is writable.
- [ ] `max_file_size_mb` and `allowed_extensions` are the ones you want, not the
      example ones.
- [ ] If there is a CDN, `cdn_url` is reachable from the browser.
- [ ] If you use signed URLs, `FERRIS_FILES_SIGNING_SECRET` is defined.
- [ ] An override of `files.list` filters by user.
