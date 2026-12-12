---
title: Recipe — themes and UI
description: Create a complete theme, touch up components with app CSS and check contrast and accessibility in the Solid Desk.
---

A theme in Ferris is not a stylesheet: it is a set of **tokens**. If the theme
declares the same names as the system, the whole application repaints
—components, chrome, folders, state— without touching a single `.tsx`.

## 1. Decide the scope

| You want | Do this |
|---|---|
| Another palette for the whole installation | theme registered on the server |
| Touch up a specific component | app CSS over `.ferris-*` |
| Change the look of a dashboard | `DashboardStyle` / `StyleSpec` (not a theme) |
| A genuinely new colour | new token in `tokens.css` and in `app.css` |

The first three do not clash: a theme moves tokens, an app's CSS wins by layer
and a board style is stored data.

## 2. Declare the theme

A theme is an id, a label, a `dark` flag and the list of variables. It is
registered once, at server boot:

```rust
use ferris_core::themes::{register_theme, ThemeSpec};

let tema = ThemeSpec {
    id: "oceano".into(),
    label: "Océano".into(),
    dark: true,
    vars: vec![
        ("--background".into(), "oklch(0.18 0.03 240)".into()),
        ("--foreground".into(), "oklch(0.97 0.01 240)".into()),
        ("--primary".into(), "oklch(0.72 0.13 220)".into()),
        ("--primary-foreground".into(), "oklch(0.18 0.03 240)".into()),
        ("--card".into(), "oklch(0.23 0.03 240)".into()),
        ("--card-foreground".into(), "oklch(0.97 0.01 240)".into()),
        ("--border".into(), "oklch(1 0 0 / 12%)".into()),
        ("--ring".into(), "oklch(0.72 0.13 220)".into()),
        // …
    ],
};

let registro = register_theme(tema);
for aviso in registro.warnings {
    eprintln!("tema descartado: {aviso}");
}
```

`register_theme` returns a `Registration` with the accepted ids and the warnings:
an empty id is discarded with a message, not silently. A repeated id replaces the
previous one.

Alternative without touching Rust: declare `"themes": [...]` in an app's
`describe()`. The framework registers them when the plugin loads.

`GET /api/themes` composes the built-in ones (`light`, `dark`) with the
registered ones, and the Desk's `ThemeDialog` lists them. The chosen one is
stored in `localStorage["ferris.theme"]` as a cache; the durable preference lives
on `User` and is served by `/api/auth/preferences`.

## 3. Cover both modes

A `dark: true` theme must declare **all** the tokens the system declares, not
only the ones that seem to change. Reasons:

- the selector paints a thumbnail with the theme's own palette, and a missing
  variable falls back instead of the colour you wanted;
- `applyTheme` writes only the variables it receives; the rest keep the CSS
  value;
- a native control (scrollbar, date picker) follows `color-scheme`, which the
  `dark` flag decides.

The minimum list is the system's: base (`--background`, `--foreground`,
`--card`, `--popover`, `--primary`, `--secondary`, `--muted`, `--accent`,
`--border`, `--input`, `--ring`), state (`--destructive`, `--success`,
`--warning`, `--info` with their `-foreground`), surface (`--surface`,
`--overlay`) and chrome (`--sidebar*`, `--topbar*`).

:::tip
Compare your theme against `:root` with a name diff, not by eye. A forgotten
token gives no error: it gives an odd colour in a single corner of the interface.
:::

## 4. Reflect it in the client

The built-in ones are painted by `ferris-desk-web/src/styles/tokens.css` (blocks
`:root` and `[data-theme="dark"]`). If you add a system token, update:

1. `tokens.css` in both blocks;
2. `@theme inline` if the token needs a Tailwind class;
3. `app.css` if Ferris Foundry must impose its own value (it is restored after
   the imports).

App themes are **not** copied to the client: they arrive through `/api/themes`,
and until they do the Desk uses the built-in ones. That is correct: an app theme
is never the only way to paint the screen.

## 5. Touch up a component with app CSS

An app's CSS is injected **without a layer**, so it wins over `@layer
components` and over the Tailwind utilities. The safe way is to target the
catalogue's stable classes:

```css
/* the app's assets/theme.css */
.ferris-card {
  border-radius: var(--radius-lg);
  box-shadow: 0 1px 0 var(--border);
}

.ferris-button--accent {
  background: color-mix(in oklab, var(--primary) 85%, transparent);
}

.ferris-topbar {
  border-bottom: 1px solid var(--topbar-border);
  background: var(--topbar);
}

.ferris-desk-folder--blue {
  background: var(--folder-blue);
}
```

Rules:

- use `var(--token)`, never a colour literal;
- do not rely on Tailwind utility classes: they are not contract;
- do not style by structure (`div > span`) when a class exists;
- do not use `!important` to win on specificity: if you need it, the catalogue
  class is not doing its job.

## 6. Rebuild

There is no separate Tailwind command: the CSS is Vite output.

```bash
cd ferris-desk-web
bun run build      # typecheck + vite build; the CSS comes out hashed in dist/assets/
```

No generated CSS is committed: the stylesheet is a build artifact and the server
serves the bundle from `dist/` (or whatever `FERRIS_DESK_DIR` says). To see the
change live, `bun run dev`.

## 7. Accessibility and contrast

A pretty theme that cannot be read is a bug, not a style:

- **contrast** — normal text ≥ 4.5:1 over its background; large text and
  decorative borders, ≥ 3:1. `foreground` over `background`, `card-foreground`
  over `card`, `*-foreground` over its state colour;
- **not colour alone** — a state cannot be communicated only by hue. Pair it with
  an icon, text or shape;
- **visible focus** — do not remove the ring; if you recolour it, do it with
  `--ring`;
- **`color-scheme`** — the theme's `dark` flag decides whether the browser paints
  scrollbars and native pickers dark;
- **hover/disabled states** — a `hover` that drops contrast below the threshold is
  as bad as illegible text.

## Manual check

1. Pick the theme in the selector: it applies without reloading and survives a
   refresh.
2. Open `/login` without a session: it is painted with the saved palette, without
   requesting `/api/themes`.
3. Go through a form, a list, a dashboard and a dialog: no element is left with
   the previous theme's colour.
4. Switch themes with a dialog open and with a toast visible.
5. Force the system light mode with a dark theme active: scrollbars and date
   pickers must stay dark.
6. Run a contrast checker over `muted-foreground` and the state badges.

:::danger
Never fix contrast with `!important` over a utility class. If the token does not
give the contrast, the problem is the token: change it in the theme and in
`tokens.css`.
:::

See [Theming](/frontend/theming/) for the token system and
[Component library](/frontend/componentes-ui/) for the class catalogue.
