---
title: Distributing an app
description: Packaging in the apps/ catalogue, version pinned per site, upgrade with --force, rollback and what is not distributed.
---

Distributing an app is two things: a `.wasm` component with its manifest and, if
the app uses it, its **world template**. In a bench, `ferris build` produces the
package and `ferris site install-app` copies it to each site. The host installs
nothing from a registry: it reads the directory `[apps] wasm_dir` names.

## The package

```text
apps/mi-app/                 # source + global catalogue package
├── mi-app.wasm              # the component (mandatory)
├── plugin.toml              # generated from world/plugin.toml (name + version + [config])
├── world/                   # durable metadata source + TEMPLATE copied to the site
│   ├── plugin.toml          # manifest source (name, version, [config], service_roles)
│   ├── customizations/
│   ├── data/                # runtime-only, created empty in an instance
│   ├── files/
│   ├── secrets/
│   ├── doctypes/            # DocTypes (one DoctypeMeta JSON per file)
│   ├── fixtures/            # reference rows, including Workflow rows
│   ├── hooks.json
│   ├── reports/
│   ├── print_formats/
│   ├── actions/
│   ├── server_scripts/
│   ├── client_scripts/
│   ├── locales/             # the app's translations
│   │   ├── en.toml
│   │   └── es.toml
│   └── docperm.toml         # permissions of its DocTypes
└── assets/                  # UI assets
```

`ferris build --app mi-app` writes this package next to the sources, generating
the package-root `plugin.toml` from `world/plugin.toml`; metadata next to the
sources is never read. A loose `.wasm` is also accepted by `ferris app install`;
it is wrapped in a minimal package with version `0.1.0` and an empty `world/`.

`world/locales/<tag>.toml` carries the app's messages and the `locale`
`declaration` declares them; both must match and `ferris app install` checks it
(tags, TOML, keys and size). `ferris site install-app` copies the world (including
`locales/` and `docperm.toml`) to the site and startup merges it with the embedded
catalogues. Details in [i18n and locales](/configuracion/i18n/).

The flat layout (`plugins/mi-app.wasm` + `plugins/mi-app/`) is still valid for a
`--standalone`: the flat file wins if both exist, so that an old copy inside the
world never eclipses a new build. Discovery is one level deep.

The app name is the file name without `.wasm`. It must be unique and valid (ASCII
letters, digits, `-`, `_`; up to 64 characters). Changing the package name changes
the app: its URLs, its world and its configuration stop matching.

## Version

There are two numbers and they are not the same:

| Where | What it is |
|---|---|
| `world/plugin.toml` → `version` | The **package** version in the catalogue. `ferris build` copies `world/plugin.toml` to the package-root `plugin.toml` (and writes `0.1.0` into `world/plugin.toml` if missing); edit it when bumping the version. |
| `site_config.json` → `app_versions` | The version **that site** installed, captured when copying its component. |
| `describe().version` | The version the component declares live; it appears in `GET /plugins/<app>`. |

An upgrade that forgets to bump `plugin.toml` turns diagnosis into a guess, and
`site info` will show the old version. There is no separate compatibility field:
compatibility is imposed by the WIT `package`. A component compiled against an
incompatible package does not instantiate; recompile it with the host's
`ferris.wit`.

## The instance is a copy

`ferris site install-app` copies the component to
`sites/<site>/plugins/<app>/<app>.wasm` and records the version in
`site_config.json`. It is not a symlink: the site pins what it installed.

- Replacing `apps/<app>/<app>.wasm` with a new build does **not** change what an
  already installed site serves.
- `ferris site install-app <app> --site <site> --force` is the only operation that
  copies the new version and updates `app_versions`.
- On an upgrade, `secrets/` is not copied, `data/` and `files/` are not touched and
  `config.toml` is merged. `customizations/` is replaced because it is the
  template's output. The instance's world (component, manifest, metadata, locales
  and `grants.toml`) is replaced: the catalogue's `grants.toml` replaces the
  previous approval. Without `--force`, the command refuses and lists that
  replacement and what it keeps.

Before publishing, both `ferris app install` and `ferris site install-app`
**instantiate** the component against the in-memory host. A `.wasm` incompatible
with this binary fails in the command, before touching the catalogue or the site:

```text
`…/mi-app.wasm` is not compatible with this ferris binary; rebuild it against
`wit/ferris.wit` from the same release
```

## Host configuration

```toml
[apps]
wasm_dir = "apps"
enabled = []
```

- `wasm_dir` is the directory; in the bench, `apps/`; in a `--standalone`,
  `plugins/`.
- An empty `enabled` means "all it finds". With names, it is an allowlist and a
  name with no file is a **startup error**.

For the app's TLS, the host exposes its own port:

```toml
[apps]
plugin_tls_port = 8443
[apps.plugin_tls_ports]
mi-app = 8444
```

A port cannot carry two certificates: two apps with `tls-server` need different
entries. The details are in [Apps](/configuracion/apps/).

## Customizations

The field and property changes the app wants to carry with it are exported to its
world:

```http
POST /api/customization/Nota/export
Content-Type: application/json

{ "app": "mi-app" }
```

They stay in `<world>/customizations/Nota.json`; in a bench that is
`apps/mi-app/world/customizations/Nota.json`. `ferris build` packages `world/`
as the template, so they travel in the package. The host applies them in
`ferris migrate` (with upsert), not at startup.

When upgrading an app in a site, run `ferris site migrate --site <site>` again: it
applies the customizations of that site's instances.

## Permissions (`docperm.toml`)

The app's metadata bundle declares its DocTypes (in `world/doctypes/*.json`),
but the access rules can travel separately. To make the permissions go with the
package, put `docperm.toml` in `world/`:

```toml
[[permissions]]
doctype = "Task"
role = "System Manager"
read = true
write = true
create = true
delete = true

[[permissions]]
doctype = "Task"
role = "All"       # every authenticated caller
read = true
```

Rights you do not name are `false`; `All` is the special role the engine
translates to "every authenticated caller". `Guest` is a separate row and is only
evaluated when the context explicitly presents `User::guest()`; the
`allow_anonymous` paths keep their own opt-in and are not opened to everyone.
`System Manager` and `Administrator` have an explicit bypass, and every
`SystemUser` automatically receives `Desk User`. `ferris site install-app` applies
the file to **that site's database** with upsert, so reinstalling is idempotent and
removing an entry from the file does not revoke the permission already granted:
revoking is an explicit operator action (`ferris role-permissions delete`).
`ferris build` leaves the file in the package world and `ferris app install` also
mirrors it into the catalogue's runtime world.

## Secrets and operator configuration

| Where | Who controls it | What goes there |
|---|---|---|
| `platform::config-*` | the app | **non-secret** keys |
| `config` with `value-type: "secret"` | the operator | tokens, the host's TLS material |
| `/world/secrets/` | the app | its own secrets |

A key declared `secret` cannot be read or written from the guest; the operator
provisions it out of band and the guest never sees its value.

:::danger[Do not put secrets in the `.wasm`]
An inline `pem(...)` travels inside the component and, even if the host redacts it
in the projections, anyone with the file has it. Use
`tls-material.secret("secrets/clave.pem")` and leave the PEM in the world, which
rotates without recompiling.
:::

## Upgrade and rollback

The order that does not leave a site half-done:

```bash
# 1. build the new version in the catalogue
ferris build --app mi-app

# 2. update each site that has it
ferris site install-app mi-app --site acme --force
ferris site migrate --site acme

# 3. check the served version
ferris site info acme            # versions: mi-app=<version>
curl -s localhost:8000/plugins/mi-app | jq '.version'
```

Keeping the previous version **outside** the catalogue stops discovery from
publishing it by accident. A `releases/` directory with complete packages is
enough:

```text
releases/
  mi-app-1.4.1/
  mi-app-1.4.2/
```

To go back:

```bash
ferris app install releases/mi-app-1.4.1
ferris site install-app mi-app --site acme --force
# restart and check the version
```

The site's world (`sites/<site>/plugins/mi-app/`) is not touched when reverting the
component. If the new version migrated its own data in `data/`, reverting the
binary does not revert that data: version the format of what you write there too.

`ferris app remove <app>` refuses while any site has it installed: first
`ferris site uninstall-app <app> --site <site>` on each one.

## Publication checklist

- [ ] the `.wasm` validates and imports the host's `ferris:framework`;
- [ ] the package name is the app's final name;
- [ ] `plugin.toml` has the new version;
- [ ] the package includes `world/` and `assets/` when the app uses them;
- [ ] `enabled` includes the app if the host uses an allowlist;
- [ ] `customizations/` is included if the app needs them;
- [ ] the secrets are in `/world/secrets/` or in the operator's `secret` keys,
      never in the binary;
- [ ] `/plugins/<app>` returns the expected descriptor;
- [ ] the declared routes are in `.routes` and there are no rejection lines in the
      log;
- [ ] a real user (not just an administrator) can read and write what the app
      promises;
- [ ] there is a saved previous version to roll back to.

## What is not distributed

- `node_modules/`, `target/`, build caches and temporary files;
- local databases (`test.db` and the like);
- private keys outside `secrets/` (and `secrets/` is never served over HTTP);
- a copy of the world with development data if the app expects to start from
  scratch.

The practical rule: publish the component, the manifest, the world template and
what the app needs to start; leave out everything that is regenerated.
