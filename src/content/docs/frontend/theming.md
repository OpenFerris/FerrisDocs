---
title: Theming
description: The tokens of tokens.css and app.css, the components.css catalogue, the theme picker and how an app theme repaints the Desk without touching Rust.
---

All Desk colour comes from **semantic tokens**. A component never decides a
value: it references a token and the active theme does the rest. That allows two
things at once: a theme repaints the whole application and a plugin tweaks a
specific component without fighting utilities.

## The files

| File | Role |
|---|---|
| `src/styles/tokens.css` | The single source of colour: `:root` and `[data-theme="dark"]` with the same set of names, and the `@theme inline` mapping to Tailwind classes. |
| `src/styles/solid-ui.css` | The values of Solid UI's **Vega** preset. |
| `src/styles/app.css` | The Tailwind import, the previous imports and the **Ferris Foundry** palette restated after all of them, so the product wins without editing the preset. |
| `src/styles/components.css` | The `.ferris-*` catalogue: the rule for each component, always with `var(--token)`. |

The order is deliberate: the Desk's names go first, Vega decides values and
Foundry rewrites them at the end. Token **names** are the contract; values are the
Desk's identity (ADR 0010).

## Token families

| Family | Tokens |
|---|---|
| Base | `--background`, `--foreground`, `--card`, `--popover`, `--primary`, `--secondary`, `--muted`, `--accent`, `--border`, `--input`, `--ring` |
| State | `--destructive`, `--success`, `--warning`, `--info` (+ each `-foreground`) |
| Surface | `--surface`, `--surface-foreground`, `--overlay` |
| Chrome | `--sidebar*`, `--topbar*` |
| Desk folders | `--folder-slate`, `--folder-blue`, `--folder-emerald`, `--folder-amber`, `--folder-rose`, `--folder-violet` |

The **structural** tokens are measurements, not colours, and live only in
`:root`: `--radius`, `--sidebar-width`, `--sidebar-width-icon`,
`--bottom__nav__height`.

`--radius` generates the scale (`--radius-sm` … `--radius-xl`) in `@theme inline`,
so `rounded-md` and `rounded-lg` follow the theme.

## Light and dark

`tokens.css` declares each token in `:root` and in `[data-theme="dark"]`. The
shell writes `data-theme` on `<html>` and sets `color-scheme`; there is no `.dark`
class and no per-component switch.

- A token missing from the dark block falls back to the light value and breaks
  that corner. If you add a token, add it in both blocks **and** in
  `@theme inline`.
- `color-scheme` is not cosmetic: scrollbars, date pickers and native `<select>`
  follow it. Without it, a dark theme leaves light controls.
- An app theme can declare `dark: true`; the server and `applyTheme` use that
  flag for `color-scheme`, not the theme id.

## The active theme

Themes are data: an id, a label, a `dark` flag and a list of variables.
`GET /api/themes` composes the built-in ones (`light`, `dark`) with the ones an
app registers; the canonical type is `ThemeSpec` in the Core contract.

`app/theme.tsx` keeps the list and the active id:

1. at startup, it reads `ferris.theme` from `localStorage` and paints before the
   first render (`index.tsx`) to avoid the flash;
2. it requests `/api/themes` and, if the saved id no longer exists, falls back to
   the default theme;
3. `select(id)` updates the state, persists and repaints.

`applyTheme` does three things on `<html>`: it sets `data-theme`, sets
`color-scheme` according to `spec.dark` and writes the theme variables into a
single `<style id="ferris-theme">` as `:root{--k:v;…}`.

`localStorage` is only a paint cache: the user's durable preference lives in
`User` and is served by `/api/auth/preferences`.

`ThemeDialog` is the picker: a thumbnail painted with the theme's own palette, to
choose by colours and not by name. It is opened by the user menu and the sidebar
menu.

:::note
The built-in themes are painted by `tokens.css`; if `/api/themes` does not respond
(guest, maintenance), the shell keeps the correct palette and the picker offers
only `light` and `dark`.
:::

## The `.ferris-*` catalogue

```text
.ferris-<component>                    root
.ferris-<component>--<variant|size>    variant or size
.ferris-<component>__<part>            structural part
```

Every rule in `components.css` reads a token. A plugin's CSS is injected
**without a layer**, so it wins over `@layer components` and over utilities: a
theme moves tokens for the whole installation and a plugin targets `.ferris-*` for
a specific component.

## Adding a token

1. Declare it in `:root` **and** in `[data-theme="dark"]` of `tokens.css`.
2. Map it in `@theme inline` (`--color-brand: var(--brand);`) if it needs a
   class.
3. If the product must impose its own value, restate it in `app.css` after the
   imports (as Foundry does).
4. Use it as `bg-brand` / `text-brand-foreground`. Do not write the value in a
   component.

## Building and checking

There is no separate Tailwind pipeline: Vite compiles `src/styles/app.css` in the
normal build.

```bash
cd ferris-desk-web
bun run build     # typecheck + vite build -> dist/assets/*.css with a hash
```

A change to classes or tokens does not generate a committed file: CSS is build
output. To check the interface live, `bun run dev` (Vite on
`http://localhost:5173`, `/api` proxy).

## Forbidden colours

:::danger
Never write `#hex`, `rgb()`, `rgba()`, `hsl()` or `oklch()` by hand in a Desk
component, nor `style=` for colour, nor tinted palette classes (`bg-zinc-200`,
`text-gray-500`, `bg-blue-600`). Do not invent a token in a component either: if
it is missing, it goes in `tokens.css` in both modes.
:::

The only legitimate `style=` uses are runtime data: the geometry of a dashboard
card, the custom properties of its style and the thumbnail of the theme picker,
all validated.

Next: [the Desk SPA and its build](/frontend/ssr-hidratacion/) and the
[themes recipe](/guias/temas-y-ui/).
