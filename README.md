# Ferris documentation

The official documentation site of the **Ferris** framework, built with
[Astro](https://astro.build) and [Starlight](https://starlight.astro.build).
Published at **<https://openferris.github.io/FerrisDocs/>**.

This repository is separate from the two Rust workspaces:

| Repository | Contents |
|---|---|
| [`FerrisCore`](https://github.com/OpenFerris/FerrisCore) | Minimal base (9 crates): document engine, DB, schema, API, auth and the shared UI layer. |
| [`FerrisFramework`](https://github.com/OpenFerris/FerrisFramework) | Public facade (17 crates): `ferris-desk-core`, `ferris-desk-ports`, `ferris-desk-wasm`, `ferris-website`, `ferris-realtime`, `ferris-jobs`, `ferris-scheduler`, `ferris-files`, `ferris-email`, `ferris-print`, `ferris-report`, `ferris-script`, `ferris-integrations`, `ferris-wasm`, `ferris-appd`, `ferris-server` and `ferris-cli`. |
| **`FerrisDocs`** | This site. It only needs Node 24. |

Together the workspaces hold 26 crates; `project.json` publishes that number and
`make check-facts` in `FerrisFramework` guards it.

## Requirements

- **Docker + Docker Compose v2** (recommended path).
- **Node.js 24** only if you prefer to run the site directly on the host.

## Run with Docker

`node_modules/` lives in a named volume, so the host never ends up with a
root-owned dependency tree. `dist/` is written into the checkout:

```bash
# Exact dependencies from the lockfile
docker compose run --rm docs sh -lc 'npm ci'

# Production build (emits dist/ and prefixes links with /FerrisDocs)
docker compose run --rm docs sh -lc 'npm run build'

# Dev server at http://localhost:4321
docker compose run --rm docs sh -lc 'npm run dev -- --host 0.0.0.0'
```

## Run with local Node

```bash
npm ci
npm run dev       # http://localhost:4321
npm run check     # astro check
npm run build     # dist/
```

## Publishing

The `.github/workflows/pages.yml` workflow builds the site and publishes it with
GitHub Pages when `master` changes. `develop` only runs CI (`ci.yml`). The public
URL is <https://openferris.github.io/FerrisDocs/> and the project `base` is
`/FerrisDocs`.

## Branches

- `develop` — integration and default branch; every PR targets it.
- `master` — production; only merges from `release/*` and `hotfix/*`.

The full rules are in [`AGENTS.md`](AGENTS.md).
