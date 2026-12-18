---
title: Sites
description: The layout of sites/<site>/, the global apps/ catalogue, site_config.json, pinned-version copies and per-site boot.
---

A **site** is Ferris's deployment unit, inherited from Frappe: a directory under
`sites/` with its own database, its files root, its Redis, its language policy and
its app **instances**. A bench can have several sites; each process serves one
(`ferris serve --site <name>`), and `--all-sites` brings up one per site behind a
dispatcher by `Host`.

The rule the design rests on is **two scopes**: an app is installed once in the
global catalogue and each site receives a **copy** of its template. That way,
updating the catalogue never overwrites the site's data, and two sites never share
data or secrets.

## Layout

```text
sites/                              # FERRIS_SITES_DIR or <bench>/sites
├── common_site_config.json         # deployment defaults (read)
├── currentsite.txt                 # site set by `ferris site use`
└── <site>/
    ├── site_config.json            # site config (0600: carries the password)
    ├── apps.txt                    # installed apps, one per line
    ├── plugins/                    # INSTANCE scope
    │   └── <app>/
    │       ├── <app>.wasm          # COPY of the component, with the pinned version
    │       ├── config.toml         # [ferris] + [config] of this site
    │       ├── customizations/
    │       ├── data/
    │       ├── files/
    │       └── secrets/
    ├── private/                    # 0700: not published
    │   ├── <db>                    # the site's SQLite database (if SQLite)
    │   └── files/                  # private attachments
    └── public/files/

apps/                               # GLOBAL scope (FERRIS_APPS_DIR)
└── <app>/
    ├── <app>.wasm
    ├── plugin.toml                 # generated from world/plugin.toml
    ├── world/                      # durable metadata source + TEMPLATE copied into the site
    │   ├── plugin.toml             # manifest source
    │   ├── customizations/
    │   ├── data/                   # runtime-only in an instance
    │   ├── files/
    │   ├── secrets/
    │   ├── doctypes/
    │   ├── fixtures/
    │   ├── hooks.json
    │   ├── locales/
    │   └── docperm.toml
    └── assets/
```

A site's SQLite database lives in `private/<db>`, inside its own directory: it
moves with the site and `site delete` does not leave the file at the bench root.
`site_config.json` stores only the name (`db_name`); the path is resolved when the
database is opened. A site from an older layout, with the file at the bench root,
adopts it on first open (its `-wal`/`-shm` too).

A SQLite site opens **a single connection**: the effective configuration derived by
`ferris site new` sets `max_connections = 1` and the driver trims any greater
value. That site's worker and scheduler share the process pool; see
[database](/configuracion/base-de-datos/#un-solo-escritor-un-solo-proceso).

## The two scopes

| Scope | Where it lives | What it is |
|---|---|---|
| Global | `apps/<app>/` | Single installation: component, manifest and `world/` template. Written by `ferris build` or `ferris app install`. |
| Instance | `sites/<site>/plugins/<app>/` | The only thing the guest mounts at `/world`. It belongs to the site: data, files, secrets and `config.toml`. |

`ferris site install-app` copies the template and applies two rules that make an
update safe:

- `secrets/` is created **empty** and never copied: sensitive material belongs to
  the site, not the app.
- On a reinstall (`--force`) `data/` and `files/` are not touched.
  `customizations/` **is** replaced, because it is the template's output.

Without `--force`, an already installed app is rejected and the message explains
what the flag would do:

```text
app `billing` is already installed in site `acme`; pass `--force` to replace the
instance's world (component, manifest, metadata, locales and grants.toml) and
re-apply its metadata and fixtures. The site's data, files and secrets are kept
and `config.toml` is merged; the catalogue's grants.toml replaces the instance's
approval.
```

On an update with `--force` the **instance world** is replaced (component,
manifest, metadata, locales and `grants.toml`) and metadata and fixtures are
reapplied; the catalogue's `grants.toml` replaces the instance's approval. The
site's data, files and secrets are kept. `config.toml` is **merged**, not replaced:
a value the operator edited for this site survives the update and the new defaults
come in anyway.

## Pinned-version copy

The instance stores a **real copy** of the `.wasm`, not a symlink. The site pins
the version it installed in `site_config.json`:

```json
{ "apps": ["billing"], "app_versions": { "billing": "0.1.0" } }
```

Consequences, all deliberate:

- Replacing `apps/billing/billing.wasm` (a new build) does **not** change what an
  already installed site serves. The copy is its contract.
- `ferris site install-app billing --site acme --force` is the only operation that
  copies the new version and updates the registry.
- `ferris site info acme` prints `versions:` with `app=version`, or `?` for an
  installation predating the registry.
- `ferris site uninstall-app` deletes the entry from `apps.txt` and from
  `app_versions`; without `--purge` the instance is kept.

### Sites created before the copy model

An older installation stored `sites/<site>/plugins/<app>/<app>.wasm` as a symlink
to the catalogue. Boot (`serve`/`run`/`dev --site`) and `ferris site migrate`
detect that link, replace it with a real copy and record the catalogue version if
the site did not have it yet. There is nothing to reinstall by hand: the site's
first boot or migration operation does the conversion.

## `site_config.json`

It is the site's base configuration. It keeps Frappe's **flat** keys alongside
Ferris's, because a file written by Frappe (or by hand) must also load; every
missing key takes its documented value.

```json
{
  "name": "erp.example.com",
  "host_name": "erp.example.com",
  "enabled": true,
  "redis_url": "redis://127.0.0.1:6379",
  "files_path": "/srv/app/sites/erp.example.com/private/files",
  "apps": ["facturacion"],
  "app_versions": { "facturacion": "0.1.0" },
  "plugins": { "facturacion": { "currency": "USD" } },
  "default_locale": "es",
  "supported_locales": ["es", "en"],
  "db_name": "erp_example_com",
  "db_type": "postgres",
  "db_host": "127.0.0.1",
  "db_port": 5432,
  "db_user": "erp_example_com",
  "db_password": "",
  "db_ssl_mode": "prefer"
}
```

| Key | Meaning |
|---|---|
| `name` | Name of the directory under `sites/`. If missing, the directory rules. |
| `host_name` | The `Host` this site answers. Empty means the site name. |
| `enabled` | A disabled site keeps its data, but `--site` rejects it. |
| `redis_url` | This site's Redis (job queue and realtime). |
| `files_path` | Files root. Empty means `<site>/private/files`. |
| `apps` | Installed apps; kept in step with `apps.txt`. |
| `app_versions` | Version of each app at the time its component was copied. |
| `plugins` | Per-app `[config]` overrides, applied when writing `config.toml`. |
| `default_locale` | The site's default locale. Empty means `en`. |
| `supported_locales` | Advertised locales. Empty means `["en", "es"]`. |
| `db_name` | Database name. Empty is derived from the site. |
| `db_type` | `postgres`, `mysql`/`mariadb` or `sqlite`. An unknown value is an error, not a fallback. |
| `db_host`, `db_port`, `db_user`, `db_password`, `db_ssl_mode` | Connection. `db_ssl_mode` takes `disable`, `allow`, `prefer` (default), `require`, `verify-ca` or `verify-full`. |

`db_name` and `db_user` default to the site name with everything that is not a
letter, digit or `_` replaced: `erp.example.com` creates the database
`erp_example_com`.

The file is written with `0600` permissions and its directory with `0700`, because
it carries the database password. `site_config.json` and the site `config.toml`
files are operator material: they are not served over HTTP.

A `host_name` already served by another site is rejected: two sites with the same
`Host` would make resolution answer with an arbitrary one.

`ferris site new` inherits `default_locale` and `supported_locales` from the
bench's `[i18n]`. The detail of catalogues and endpoints is in
[i18n](/configuracion/i18n/).

### Arbitrary keys and `common_site_config.json`

`site_config.json` does **not** discard keys this build does not know. Every
undeclared key is kept as is (the equivalent of `frappe.conf`) and is written back
when the site is updated. An `extra_config` object is also accepted, whose keys are
applied after the first-level ones:

```json
{
  "timezone": "Europe/Madrid",
  "extra_config": { "feature_flag": true }
}
```

`ferris site info <site>` shows the result of `conf(key)` with the `config:` line,
and redacts any value whose key looks like a credential (`password`, `secret`,
`token`, …).

`sites/common_site_config.json` is the deployment's defaults layer and **is read**
in every `SiteManager::get`. A `site_config.json` that omits a key inherits it from
the common one; a key it defines wins. The common one's arbitrary keys are merged
too, but they are **not** copied into the site's `site_config.json`.

The effective precedence is, from highest to lowest:

1. environment variables (`DATABASE_URL`, `REDIS_URL`, `FERRIS_*`);
2. `sites/<site>/site_config.json`;
3. `sites/common_site_config.json`;
4. the documented defaults of this build.

The environment always wins: `apply_site` does not rewrite the database or Redis
when the loader already applied `DATABASE_URL`/`REDIS_URL`. If `DATABASE_URL`
cannot be mapped, a warning is emitted and the site does not override it either.

Of the known Frappe keys, this engine implements:

| Key | Effect |
|---|---|
| `host_name` | The site's `Host` and an entry in the process allowlist. |
| `allow_cors` | Enables/disables CORS (`[server] enable_cors`). The origins still come from `[server] cors_origins`. |
| `max_file_size` | Limit in **bytes**; rounded up to `[files] max_file_size_mb`. |

The following are kept but have **no** effect today (there is no equivalent
engine): `maintenance_mode`, `mute_emails`, `ignore_csrf`, `danger` and
`allowed_referrers`. They are supported as arbitrary configuration and visible in
`site info`; they do not change the server's behaviour.

## `apps.txt`

List of apps installed in the site, one per line (`#` starts a comment). It is the
source boot reads; `site_config.json` keeps its copy in `apps` and `app_versions`
so that `ferris site info` can show them. A line that is not a valid app name
(ASCII letters, digits, `-`, `_`) is an error, not an ignored entry.

## `plugins/<app>/config.toml`

Each instance carries its own configuration in two tables:

```toml
[ferris]
site = "erp.example.com"
app = "facturacion"
version = "0.1.0"

[config]
currency = "EUR"
retries = 3
```

`[ferris]` is instance metadata and the host ignores it. `[config]` is the
**effective** configuration of that app in that site. The precedence, from lowest
to highest, is:

1. the `[config]` of `apps/<app>/plugin.toml`;
2. the `plugins.<app>` override of `site_config.json`;
3. the values the instance's `config.toml` already had.

The operator's edit is the most specific one and therefore wins.

On every boot, before loading the component, the host projects `[config]` onto
`tabAppConfig` (`plugin`, `key`, `value`), the table the guest reads with
`config-get` and writes with `config-set`. Writing is additive and idempotent: a
key the plugin wrote and the file does not name is kept. The `secret` key is the
exception: a `secret` of table or array type fails that app's boot instead of being
serialised in clear.

If the TOML does not parse, that app's boot **fails** with a message naming the
file.

:::note
Customizations are applied in `ferris migrate` and `ferris site migrate`, not at
boot: an edit made in the Desk without exporting is not reverted on restart.
`config.toml`, on the other hand, is applied on every boot.
:::

## `plugin.toml`

It is the global catalogue's manifest and the only place where the app declares its
name, its version and the configuration defaults:

```toml
name = "facturacion"
version = "0.1.0"

[config]
currency = "EUR"
```

A package is a directory with `plugin.toml`, `<name>.wasm` and `world/`.
`world/plugin.toml` is the manifest source; `ferris build` generates the
package-root `plugin.toml` from it. `world/locales/` and `world/docperm.toml`
travel inside the template: `ferris site install-app` copies them with the rest
of the instance world and applies the permissions to that site.

## Commands

### Sites

```bash
FERRIS_ADMIN_PASSWORD=... ferris site new erp.example.com \
  --host erp.example.com --admin-email admin@example.com

ferris site list
ferris site info erp.example.com
ferris site use  erp.example.com      # sets the default site
ferris use       erp.example.com      # alias of `ferris site use`
ferris site enable  erp.example.com
ferris site disable erp.example.com
ferris site migrate --site erp.example.com
ferris site delete  erp.example.com [--force]  # deletes the configuration, not the data
```

`site use` writes `sites/currentsite.txt` and rejects a missing or disabled site.
The name becomes the default site without changing isolation: there is still one
process (and one database) per site. It can also be declared in the common one:

```json
{ "default_site": "erp.example.com", "serve_default_site": true }
```

`serve_default_site: false` disables the fallback without deleting `default_site`.
`currentsite.txt` takes priority over the common one.

`site new` validates the name and the `Host`, **creates the operator** (`System
Manager`) in the site's database and writes the layout. A duplicate host is
rejected before touching any database. `--db-type` accepts `postgres`, `mysql` or
`sqlite`; the rest of the connection comes from `[database]`.

`site delete` deletes only the configuration. The database and the files root
remain, because neither can be undone without a verified copy.

### Apps

```bash
ferris build --app billing                 # package in apps/billing/
ferris app install apps/billing            # global catalogue
ferris app list --site erp.example.com

ferris site install-app billing --site erp.example.com           # first time
ferris site install-app billing --site erp.example.com --force   # new version
ferris site uninstall-app billing --site erp.example.com
ferris site uninstall-app billing --site erp.example.com --purge # deletes the instance
```

Both `app install` and `site install-app` **instantiate the component** against the
host before publishing. A `.wasm` compiled against an incompatible WIT fails at
that moment, not on the site's next boot. `uninstall-app` removes the app from
`apps.txt`, so the next boot stops loading it; without `--purge` the instance is
kept for a reinstall.

`ferris app remove` refuses while any site has the app installed: first uninstall
it from each site.

## Serving a site

```bash
ferris serve --site erp.example.com
ferris serve                     # uses `ferris site use` or `default_site`
ferris run   --site erp.example.com
ferris dev   --site erp.example.com
```

Without `--site` or `--tenant`, `ferris serve` uses the site from
`currentsite.txt` and, if it does not exist, `default_site` from the common one.
With neither, it keeps the previous behaviour: it serves the project's
configuration.

`--site` rewrites the process's data paths **before** building any pool: database,
files root, Redis, `[apps] enabled`, `apps.wasm_dir` (which becomes
`sites/<site>/plugins`) and `[i18n]`. It also installs the site's `host_name` in
the `Host` allowlist: a request with another `Host` gets `421 Misdirected Request`.
A disabled site is rejected at boot.

`serve` uses `[server] roles` when you pass no role flag, just like `ferris run`.

`--all-sites` brings up all enabled sites, one process each, behind a dispatcher on
a single port. The site is chosen by `X-Frappe-Site-Name` if the header is present,
and by `Host` otherwise; only enabled sites are accepted. An unknown header or
`Host` gets `421 Misdirected Request` (it never falls back to another site). TLS
terminates in front of the dispatcher and, if the process is public, the proxy must
strip `X-Frappe-Site-Name` from untrusted clients: the header chooses among the
sites the deployment already serves. The limits (TLS in front, HTTP/2) are in
[ferris serve and run](/cli/serve-y-run/).

:::note[Desk bundle]
The Desk is the Solid SPA of `ferris-desk-web/dist`: `index.html`, `assets/` and
`pkg/*.wasm`. The server resolves the directory from `FERRIS_DESK_DIR`, then
`./desk` next to the binary and finally the checkout (`ferris-desk-web/dist`); in a
packaged deployment copy the content as `desk/` or set the variable. If it is
missing, the API and the CMS keep responding, but the Desk routes do not serve the
interface.
:::

## Environment variables

| Variable | Effect |
|---|---|
| `FERRIS_SITES_DIR` | Root of `sites/`. Defaults to `<bench>/sites`. |
| `FERRIS_APPS_DIR` | Global `apps/` catalogue. Defaults to `<bench>/apps`. |
| `FERRIS_PROJECT_DIR` | Project the two roots are resolved against. Defaults to the working directory. |

## See also

- [Apps](/configuracion/apps/): component discovery, world and customizations.
- [i18n](/configuracion/i18n/): the site's language policy.
- [ferris serve and run](/cli/serve-y-run/): boot flags and `--all-sites`.
