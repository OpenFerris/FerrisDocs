---
title: Documentation for LLMs
description: llms.txt index, full version and raw Markdown of each page for agents and models.
---

The site publishes three views meant for agents and language models. They do not
require authentication and are generated at build time alongside the HTML.

| Route | Content | `Content-Type` |
|---|---|---|
| `/llms.txt` | index of pages with title, description and link to the Markdown | `text/plain` |
| `/llms-full.txt` | all pages concatenated, with a `<!-- page: slug -->` comment per page | `text/plain` |
| `/<slug>.md` | raw Markdown of one page | `text/markdown` |

## Index

```bash
curl -s http://localhost:4321/llms.txt | head -40
```

The format follows the `llms.txt` convention: a `# Ferris`, a quote with the
summary and sections with a list of links. If the site has `site`
configured, the links are absolute; if not, they are same-host paths.

## Individual page

```bash
curl -s http://localhost:4321/apps/wit.md | head -40
curl -s http://localhost:4321/getting-started/instalacion.md
```

The body is the source Markdown (without frontmatter), preceded by the page's `title` and
`description`. It is the recommended way for an agent to read only
what it needs instead of downloading the whole site.

## Full context

```bash
curl -s http://localhost:4321/llms-full.txt > ferris-docs.md
```

Use it when the agent needs the full corpus. For bounded context,
prefer `/llms.txt` and then the relevant `.md` pages: the index includes the
description of each page, which is usually enough to choose.

## Conventions

- The routes are the same as the site's, without `.html`: `/conceptos/naming.md`
  corresponds to `/conceptos/naming/`.
- The root index is served as `/index.md`.
- The Markdown includes no UI components or rendered HTML; it is the text the
  author wrote.
- The app documentation (`/apps/…`) is independent of the framework: an agent
  that only implements a component does not need to read `/arquitectura/`.
- The index and the full corpus exclude the archived copies (`/0.2/…`).
  For a specific version, request its `.md` directly
  (`/0.2/apps/wit.md`).

## Adding a page

Any new page under `src/content/docs` appears automatically in the
three endpoints: there is no list to maintain. It only has to be linked in the
sidebar for it to be navigable by humans as well.
