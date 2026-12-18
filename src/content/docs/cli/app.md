---
title: ferris app
description: Install, list, enable and remove apps from the global apps/ catalogue, with validation against the host before publishing.
---

`ferris app` manages the **global catalogue** of apps: the `apps/` directory of
a bench, where `ferris build` leaves the package and from which `ferris site
install-app` copies to a site. There is no registry and no database: the `.wasm`
component, its `plugin.toml` and its `world/` template are the app.

The command needs the `wasm` feature, which is in the default set. In a minimal
build (`--no-default-features --features api`) it does not exist.

## Subcommands

| Command | Effect |
|---|---|
| `ferris app list [--site <site>]` | Lists the catalogue with its version and which sites it is installed in; with `--site`, adds that site's instances. |
| `ferris app install <package\|wasm> [--name <app>]` | Validates and installs into `apps/<app>/`. |
| `ferris app enable <app>` | Adds the app to `[apps] enabled`. |
| `ferris app disable <app>` | Removes it from the published set. |
| `ferris app remove <app> [--purge]` | Deletes the package from the catalogue. |

```bash
ferris build --app billing
ferris app install apps/billing        # the package the build left behind
ferris app list
ferris app list --site acme
```

## What `install` installs

A **package** is a directory with `plugin.toml`, `<app>.wasm` and `world/`; it is
exactly what `ferris build` writes. A bare `.wasm` component is also accepted,
wrapped in a minimal package: the name comes from `--name` or from the file's
*stem*, the version is `0.1.0` and `world/` is created empty. If you need a
version and `[config]`, install a real package.

Before publishing, the command **instantiates the component** against an
in-memory host. `is_component` only checks the shape of the binary; a component
compiled against a WIT from another version passes that check and then aborts
the site's boot with a linker error. Instantiating it now moves the failure to
install time, before touching the catalogue and before any site copies a broken
package. The message says so:

```text
`…/billing.wasm` is not compatible with this ferris binary; rebuild it against
`wit/ferris.wit` from the same release
```

Writing to the catalogue copies only regular files: a symlink inside the package
cannot drag in a file from outside. The copy into a site instance is atomic
(temporary file and `rename` in the same directory), so an interruption halfway
does not leave an incomplete component. Reinstalling replaces the catalogue's
**template**; site instances are copies and are not touched.

## Listing

```text
global catalogue: /srv/bench/apps
  billing     0.1.0      sites: acme
  portal      1.2.0      not installed in any site
```

`app list --site <site>` adds the path of each of the site's instances, which is
what the guest mounts at `/world`.

## Enabling and disabling

`[apps] enabled = []` means **all** the apps in the directory. That is why
`disable` first materialises the names of the others: the resulting list
describes exactly what is published from that point on. `enable` only adds the
name; if the list was empty, the app was already published and the command says
so.

Disabling deletes nothing. The app stops loading and its DocTypes, routes and
jobs stop being registered on the next boot.

## Removing

`remove` deletes `apps/<app>/` from the catalogue. It refuses if any site has it
installed: first run `ferris site uninstall-app <app> --site <site>` on each one,
because the site keeps its copy and its data.

`--purge` only makes sense on a site instance; the catalogue stores a template,
not data, and the command says so instead of pretending it deleted something.

## Installations with a flat `[apps] wasm_dir`

If `wasm_dir` is **not** the catalogue (`wasm_dir = "plugins"`, the
`--standalone` layout), `install`/`remove`/`list` keep the old single-scope
contract: they copy `plugins/<app>.wasm`, create `plugins/<app>/` and there is
no `world/` template a site could install. That is the behaviour of a
self-contained project, not of a bench.

## What the command does not do

- It does not download components from a registry: `install` takes a local path.
- It does not install into a site: that is `ferris site install-app`, which
  copies and pins the version.
- It does not run the app's data migrations. `ferris migrate` applies the
  world's customizations; the app's own data is the app's responsibility.
- It does not validate `describe()` beyond instantiating the component; routes,
  capabilities and DocTypes are registered when the server boots.
