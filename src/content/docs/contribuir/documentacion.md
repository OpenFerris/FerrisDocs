---
title: Documentation
description: How to add a page to the Ferris site, frontmatter, navigation, links and editorial rules.
---

The site is the **`FerrisDocs`** repository, independent of the two Rust
workspaces, and it uses **Astro + Starlight**. Astro provides the framework and
Vite the bundler; Starlight provides the shell: side navigation, search, dark
mode, table of contents and accessibility.

The site has **two portals**:

- **Ferris** — architecture, DocTypes, Desk, CLI, API, configuration and
  operations.
- **WASM apps** (`/apps/**`) — the WIT contract, the descriptor, the
  capabilities, the lifecycle and per-language guides. It is deliberately
  **agnostic**: an apps page does not require Rust, does not cite internal crates
  or traits and does not link to the framework architecture. Rust is one option
  among others in `/apps/languages/rust/`.

Do not mix the two: if an app page needs to explain the document engine to make
sense, it probably belongs to the Ferris portal and should be linked from there.

```text
FerrisDocs/
├── astro.config.mjs          # Starlight, sidebar, version and plugins
├── project.json              # version, crates and toolchain the site publishes
├── package.json
├── scripts/prefix-base.mjs   # prefixes links with /FerrisDocs in the build
├── src/
│   ├── content.config.ts     # `docs` and `versions` collections
│   ├── content/docs/         # the pages of the current version
│   ├── content/docs/<slug>/  # archived copies (0.2/)
│   ├── content/versions/     # frozen sidebar of each archive
│   ├── components/
│   │   ├── Footer.astro              # site footer after Starlight's
│   │   └── landing/HeroMeta.astro    # pills with the project data
│   ├── data/footer.ts        # footer links, separated from the markup
│   ├── pages/                # llms.txt, llms-full.txt and the .md files
│   ├── styles/               # theme split by responsibility
│   │   ├── custom.css        # entry: imports the layers in order
│   │   ├── tokens.css        # tokens and Starlight overrides
│   │   ├── base.css          # typography, focus, links, scrollbars
│   │   ├── shell.css         # header, search, sidebar, TOC, pagination
│   │   ├── content.css       # prose: code, tables, asides, cards
│   │   ├── landing.css       # splash template and hero
│   │   └── footer.css        # `.ferris-footer`
│   └── assets/logo.svg
└── public/favicon.svg
```

## Adding a page

1. Create the `.md` (or `.mdx`) file in `src/content/docs/`, in the folder it
   belongs to.
2. Write the mandatory frontmatter: `title` and `description`.
3. Add the entry to the `sidebar` in `astro.config.mjs`.
4. Link the page from at least one other page in the same block.
5. Check that the internal links resolve.

```markdown
---
title: My page
description: One sentence that explains what it is for and what the reader learns.
---

Content in English. Identifiers, paths, TOML keys and types go in `backticks`
and in their real form.
```

### Slugs

Starlight derives the slug from the file path:

| File | Slug |
|---|---|
| `src/content/docs/configuracion/index.md` | `configuracion` |
| `src/content/docs/configuracion/servidor.md` | `configuracion/servidor` |
| `src/content/docs/operaciones/index.md` | `operaciones` |

An `index.md` inside a folder is the cover of that block, not one more child
page.

## Navigation

The sidebar **is not auto-generated**. In `astro.config.mjs`:

```js
{
  label: 'Operaciones',
  items: [
    { label: 'Índice', slug: 'operaciones' },
    { label: 'Despliegue', slug: 'operaciones/despliegue' },
    { label: 'Producción', slug: 'operaciones/produccion' },
  ],
}
```

Rules:

- A new block needs its own object with `label` and `items`.
- The cover goes first, with `label: 'Índice'`.
- The `slug` has no leading slash and no extension.
- Do not leave a page out of the sidebar: an orphan page has no context and no
  editorial order.
- **Section `index.md` files are linked with `link`, not with `slug`.** Astro 7
  keeps the id `seccion/index` for a nested index, while Starlight only normalises
  the root `index` of the collection; a `slug: 'seccion'` fails with "specified in
  the Starlight sidebar config does not exist". The stable form is
  `{ label: 'Índice', link: '/seccion/' }`, which also produces the same href the
  reader expects.

## Versions

The version is declared in both `Cargo.toml` files
(`[workspace.package]`) and in the WIT package, and the release copies it to
`project.json`; `astro.config.mjs` reads that file and injects it as
`__FERRIS_VERSION__`, so the site does not repeat the number and builds without a
Rust checkout next to it. The same block injects `__FERRIS_CRATES__` and
`__FERRIS_TOOLCHAIN__`, which feed the hero pills. The
`FerrisFramework/ferris-wasm/tests/wit_version.rs` test fails if Cargo and
`ferris.wit` do not match or if the two copies of the WIT differ.

`starlight-versions` archives the content in `src/content/docs/<slug>/` when you
add the version to `plugins` in `astro.config.mjs`. The current copy is edited;
the archived one is a snapshot of the published version. The full policy is in
[Versioning](/referencia/versionado/).

## Content for LLMs

The site generates, at build time:

| Path | Content |
|---|---|
| `/llms.txt` | index with the title, description and `.md` link of each page |
| `/llms-full.txt` | every page concatenated |
| `/<slug>.md` | raw Markdown of a page |

All three are generated from the content collection, so a new page appears
automatically. There is no list to maintain. The index and the full corpus
exclude the archived copies (`0.2/`): an agent always reads the current version.
The Markdown must be self-contained: an agent does not run UI components or
resolve HTML.

## Links

- Internal: absolute path and **with a trailing slash**, for example
  `[Server](/configuracion/servidor/)`. Without the slash, Starlight may resolve
  a different route depending on the deployment's `trailingSlash`.
- External: full and stable URL; avoid linking to a `localhost`.
- To another page of the site: link by slug, not by file path.
- To code: path from the repo root (`ferris-cli/src/config/load.rs`), not a link
  to an editor.

## Components and styles

The shell is Starlight's; the site only rebrands it. Before writing markup, use a
component from `@astrojs/starlight/components` (`Card`, `LinkCard`, `Aside`,
`Tabs`, `Steps`, `FileTree`, `Badge`) or an existing class. A new component lives
in `src/components/` and a new CSS layer, in `src/styles/`.

| File | What it covers |
|---|---|
| `tokens.css` | colours, radii, shadows and `--sl-color-*` overrides |
| `base.css` | typography, `::selection`, visible focus and scrollbars |
| `shell.css` | header, search, sidebar, table of contents and pagination |
| `content.css` | prose: code, tables, asides, `details`, cards |
| `landing.css` | `splash` template, hero and data pills |
| `footer.css` | `.ferris-footer` |

Class rules:

- `ferris-<block>` for a standalone component (`ferris-footer`).
- `ferris-<block>__<element>` for its parts (`ferris-footer__inner`).
- `ferris-<block>--<modifier>` for variants.
- Starlight hooks (`sl-*`, `starlight-*`, `sidebar-content`, `pagination-links`,
  `starlight-toc`) are not renamed: they are the contract that `shell.css` and
  `content.css` adjust.
- A colour is always written as a token (`var(--sl-color-*)` or
  `var(--ferris-*)`), never as hex at the point of use.
- Surfaces and borders derived from the accent are declared once in `tokens.css`
  (`--ferris-surface-subtle|hover|active`, `--ferris-border-accent|hover`,
  `--ferris-focus-ring`); do not repeat `color-mix` with loose percentages in
  every component.
- The site's own CSS stays without `@layer`: it beats Starlight's global layers
  without `!important`. Some component styles are emitted without a layer; if
  they override the same property, raise specificity with a stable attribute
  (`[href]`, `[aria-label]`), never with `!important`.
- Do not add a rule that only repeats a Starlight default. A rule of your own must
  change the surface, the state or the rhythm.
- The hero and footer data come from `project.json` and `src/data/footer.ts`;
  they are not duplicated in the markup.
- CSS is organised as plain CSS + tokens. There is no Tailwind on the site.

## Typecheck

`tsconfig.json` does not extend `astro/tsconfigs/strict`: it replicates its options
(`strict`, `moduleResolution: Bundler`, `noEmit`, etc.) so the editor and
`astro check` work even when `node_modules/` is not installed. The checking
dependencies (`@astrojs/check`, `typescript`) are in `devDependencies`.

```bash
npm ci
npm run check     # 0 errors, 0 warnings, 0 hints
```

## Admonitions

Starlight renders `:::` blocks:

```markdown
:::note
Information that complements the text.
:::

:::tip
A recommended practice.
:::

:::caution
Something that can go wrong if ignored.
:::

:::danger
Risk of data loss or security loss.
:::
```

A `danger` for "this deletes the key and it cannot be recovered", not for anything
that sounds scary. If everything is urgent, nothing is.

## Code blocks

- Label the language: ` ```toml `, ` ```bash `, ` ```rust `, ` ```text `.
- A configuration example must be **copyable**: real keys, valid values, no `...`
  in the middle of a table.
- A shell example must state the directory or the context if it matters.
- Do not invent flags or keys. If it does not exist in the code, it does not go on
  the page.

## Site commands

The site does not need the Rust workspace: Node 24 is enough. If you work inside
the `FerrisFramework` container, run the commands with the host's Node or publish
the sibling repository into the container; `FerrisDocs` has no `Dockerfile` of its
own.

```bash
cd FerrisDocs
npm ci            # installs exactly package-lock.json
npm run dev       # development server; prints the real URL
npm run build     # builds the static site into dist/ and prefixes /FerrisDocs
npm run preview   # serves dist/ to check the build
npm run check     # validates types and content
```

Astro 7 may leave the server in the background. If the browser loads an old port,
`/@vite/client` is served by another process with `text/html` and the browser
blocks it by MIME type:

```bash
npm run dev:status   # real port and PID
npm run dev:logs
npm run dev:stop     # stops the previous daemon
npm run dev:bg -- --port 4321
```

Always open the URL the command prints; do not hardcode `4322`.

Do not delete `node_modules/` while the daemon is running: Vite keeps open paths
and the next request fails with `ENOENT` on
`@astrojs/starlight/dist/routes/...`. To reinstall: `npm run dev:stop`, `npm ci`
and start again.

Node 22.23 or higher (required by Astro 7); the dev container ships Node 24.

## Editorial rules

0. **Current system, not history.** Explain how it works today. No "it used to be
   done this way", "it was retired", audit IDs, past bugs or version tables. If
   something is a current limit, describe it as a limit, not as debt.
1. **Clear English.** Short sentences, active voice, no unnecessary jargon.
2. **Real identifiers in `backticks`**: `[server]`, `enable_cors`,
   `session_timeout_minutes`, `ferris migrate`.
3. **No future promises.** If something is not implemented, say "it is not
   implemented" or "it is not wired today". Not "coming soon".
4. **No invented APIs.** Every endpoint, flag or field must exist in the code.
   When in doubt, grep and read before writing it.
5. **No builds or tests run on the host.** The operations pages may describe
   commands; the documentation does not run them for you.
6. **Verifiable data.** Workspace version (the one in both `Cargo.toml` files and
   `project.json`), Rust `1.100.0`, the same number in the WIT package and 25
   crates. If a datum changes, it is updated on every page that cites it; the
   site reads it from `project.json` (or from `__FERRIS_VERSION__` in a
   component), it is never duplicated by hand.
7. **80–220 lines per page.** A page that needs 400 is two pages or a pruning.
8. **Links with a trailing slash.** A broken link is a page failure.

## Updating the documentation with the code

A change that alters a public interface must update its page in the **same PR**:

| Change | Page |
|---|---|
| `ferris.toml` key or section | `configuracion/*` |
| CLI flag or subcommand | `cli/*` |
| API route or contract | `api/*` |
| Desk component or behaviour | `frontend/*` |
| WIT contract or capability | `apps/*` |
| Cargo feature | `configuracion/features` and `referencia/host-features` |

## Before publishing

- [ ] Frontmatter with `title` and `description`.
- [ ] Page in the sidebar, in the right block.
- [ ] Internal links absolute and with a trailing slash.
- [ ] TOML/bash examples copyable and with real keys.
- [ ] No unverified claims; limitations are explicit.
- [ ] `npm run build` with no broken links.

## Where each topic fits

Each block of the site has a purpose: getting started, architecture, concepts,
guides, CLI, configuration, API, Desk, plugins, reference, operations and
contributing. If a page fits none of them, it is probably two pages.
