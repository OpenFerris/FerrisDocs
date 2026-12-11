---
title: ferris init and context
description: The bench model, the structure of a site and the commands available depending on where you run the CLI.
---

Ferris organises work as a Frappe-style **bench**: a folder with one
configuration, an app catalogue and a sites tree. The CLI is sensitive to the
directory it runs from: `ferris --help` shows what can really be done there, and
a command from another zone fails before opening any database.

## Initialising the bench

`ferris init` takes a folder **that already exists** and turns it into a bench.
It does not create an application project or delete anything: if the folder
already has a `README`, a `.git` or an editor, they are kept.

```bash
mkdir acme && cd acme
ferris init
```

```text
acme/
├── config/ferris.toml          # one configuration for all apps and sites
├── apps/                       # app catalogue (`ferris new <name>`)
├── logs/                       # destination for supervisor/systemd
├── Procfile                    # documented web, worker and scheduler
└── sites/
    └── common_site_config.json # defaults shared by the sites
```

There is no `env/` or virtualenv: the binary is Rust and does not need Python.
There is no process manager either: the `Procfile` documents the commands and
`ferris` does not start them.

`ferris init` is idempotent with the structure, but it refuses to run in a folder
that is already a bench: there the right move is to create an app or a site.

```bash
ferris init /path/to/folder     # without changing directory
ferris --dir /path/to/folder init
```

## Where you are: the four zones

The zone is computed from the current directory, before interpreting the command.

| Zone | How it is recognised | What you can do |
|---|---|---|
| **Bench** | `config/ferris.toml` + `apps/` or `sites/` | Create apps (`new`), create and manage sites (`site`), install apps (`app`), build (`build`), serve (`serve --site`, `serve --all-sites`), migrate, backup, doctor, config… |
| **Site** | you are inside `sites/<site>/` (with `site_config.json`) | `serve`, `run`, `migrate`, `backup`, `restore`, `site info/enable/disable/install-app/migrate`, `shell`, `info`, `doctor`, `config`… |
| **App** | you are inside `apps/<app>/` (with `Cargo.toml` or `plugin.toml`), or in a standalone project | `dev`, `build`, `generate`, `shell`, `info`, `doctor`, `config` |
| **Outside** | there is no bench upwards | `init`, `new --standalone`, `info`, `doctor`, `config` |

Rules that apply in every zone:

- `ferris init` only works outside a bench.
- `ferris new` creates an app in `apps/<name>`; outside a bench it requires
  `--standalone` (a single-app project with its own `config/ferris.toml`).
- `ferris dev` at the bench root needs `--app <name>`; inside `apps/<app>/` it
  picks the app by itself.
- The `ferris site` subcommands that create or delete (`new`, `list`, `delete`)
  belong to the bench root; `info`, `enable`, `disable`, `migrate`,
  `install-app` and `uninstall-app` also work inside the site.
- `ferris site use <site>` (and its alias `ferris use <site>`) sets the site a
  `ferris serve` without `--site` uses. It is a bench decision, so it runs from
  the root.

A binary compiled without the `wasm` feature does not have `dev`, `build`, `app`
or `deploy`; they do not appear in the help either.

## The site takes over

Inside `sites/<site>/` you do not need to repeat the name:

```bash
cd sites/acme
ferris serve            # = ferris serve --site acme
ferris migrate          # migrates acme's database
ferris backup           # copies acme's database and files
ferris site info        # = ferris site info acme
ferris site install-app shop   # = ferris site install-app shop --site acme
```

Commands that open the database apply the site's configuration before doing so,
so `migrate`, `backup`, `restore`, `shell` and `role-permissions` work on the
site, never on the bench database.

## The whole site lives in its folder

A site is a self-contained directory:

```text
sites/acme/
├── site_config.json        # host, database, apps, languages…
├── apps.txt                # apps installed in this site
├── plugins/                # one copy of each app's world
├── private/                # 0700: none of this is published
│   ├── acme                # the site's SQLite database
│   └── files/              # private attachments
└── public/files/           # the site's public files
```

A site's SQLite database lives in `private/<name>`, not at the bench root: it
moves with the site, stays out of public reach and `ferris site delete` does not
leave an orphan file behind. `site_config.json` stores only the name; the path is
resolved when the database is opened.

A site created with an older layout (with the database at the bench root) adopts
it automatically the first time a command opens it: the file and its `-wal`/`-shm`
move to `private/` once and the move is recorded in the log.

## Complete example

```bash
mkdir acme && cd acme
ferris init

ferris new billing                     # apps/billing/
ferris build --app billing

ferris site new acme.local \
  --db-type sqlite \
  --admin-email admin@acme.local \
  --admin-password "$ADMIN_PASSWORD"

cd sites/acme
ferris site install-app billing
ferris migrate
ferris serve --api --web --port 8000
```

To serve all sites at once, from the bench root:

```bash
ferris serve --all-sites
```

## See also

- [ferris new](/cli/new/): the scaffold of an app and the standalone layout.
- [Sites](/configuracion/sites/): `site_config.json`, per-site apps and the
  process per site.
- [ferris serve and run](/cli/serve-y-run/): roles, ports and multi-site.
