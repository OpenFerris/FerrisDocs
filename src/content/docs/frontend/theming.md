---
title: Theming
description: Los tokens de tokens.css y app.css, el catálogo components.css, el selector de temas y cómo un tema de app repinta el Desk sin tocar Rust.
---

Todo el color del Desk sale de **tokens semánticos**. Un componente nunca decide
un valor: referencia un token y el tema activo hace el resto. Eso permite dos
cosas a la vez: que un tema repinte la aplicación entera y que un plugin retoque
un componente concreto sin pelear con utilidades.

## Los ficheros

| Fichero | Papel |
|---|---|
| `src/styles/tokens.css` | La fuente única de color: `:root` y `[data-theme="dark"]` con el mismo conjunto de nombres, y el mapeo `@theme inline` a clases Tailwind. |
| `src/styles/solid-ui.css` | Los valores del preset **Vega** de Solid UI. |
| `src/styles/app.css` | El import de Tailwind, los imports anteriores y la paleta **Ferris Foundry** restated después de todos, para que gane el producto sin editar el preset. |
| `src/styles/components.css` | El catálogo `.ferris-*`: la regla de cada componente, siempre con `var(--token)`. |

El orden es deliberado: los nombres del Desk van primero, Vega decide valores y
Foundry los reescribe al final. Los **nombres** de token son el contrato; los
valores son la identidad del Desk (ADR 0010).

## Familias de tokens

| Familia | Tokens |
|---|---|
| Base | `--background`, `--foreground`, `--card`, `--popover`, `--primary`, `--secondary`, `--muted`, `--accent`, `--border`, `--input`, `--ring` |
| Estado | `--destructive`, `--success`, `--warning`, `--info` (+ cada `-foreground`) |
| Superficie | `--surface`, `--surface-foreground`, `--overlay` |
| Chrome | `--sidebar*`, `--topbar*` |
| Carpetas del Desk | `--folder-slate`, `--folder-blue`, `--folder-emerald`, `--folder-amber`, `--folder-rose`, `--folder-violet` |

Los tokens **estructurales** son medidas, no colores, y viven solo en `:root`:
`--radius`, `--sidebar-width`, `--sidebar-width-icon`, `--bottom__nav__height`.

`--radius` genera la escala (`--radius-sm` … `--radius-xl`) en `@theme inline`,
así que `rounded-md` y `rounded-lg` siguen al tema.

## Claro y oscuro

`tokens.css` declara cada token en `:root` y en `[data-theme="dark"]`. El shell
escribe `data-theme` en `<html>` y fija `color-scheme`; no hay una clase `.dark`
ni un interruptor por componente.

- Un token que falta en el bloque oscuro cae al valor claro y rompe ese rincón.
  Si añades un token, añádelo en los dos bloques **y** en `@theme inline`.
- `color-scheme` no es cosmético: scrollbars, selectores de fecha y `<select>`
  nativos lo siguen. Sin él, un tema oscuro deja controles claros.
- Un tema de app puede declarar `dark: true`; el servidor y `applyTheme` usan
  ese flag para `color-scheme`, no el id del tema.

## El tema activo

Los temas son datos: un id, una etiqueta, un flag `dark` y una lista de
variables. `GET /api/themes` compone los incorporados (`light`, `dark`) con los
que registra una app; el tipo canónico es `ThemeSpec` en el contrato de Core.

`app/theme.tsx` guarda la lista y el id activo:

1. al arrancar, lee `ferris.theme` de `localStorage` y pinta antes del primer
   render (`index.tsx`) para evitar el destello;
2. pide `/api/themes` y, si el id guardado ya no existe, cae al tema por
   defecto;
3. `select(id)` actualiza el estado, persiste y repinta.

`applyTheme` hace tres cosas sobre `<html>`: pone `data-theme`, fija
`color-scheme` según `spec.dark` y escribe las variables del tema en un único
`<style id="ferris-theme">` como `:root{--k:v;…}`.

`localStorage` es solo caché de pintado: la preferencia durable del usuario vive
en `User` y se sirve por `/api/auth/preferences`.

`ThemeDialog` es el selector: una miniatura pintada con la paleta del propio
tema, para elegir por colores y no por nombre. Lo abren el menú de usuario y el
de la sidebar.

:::note
Los temas incorporados los pinta `tokens.css`; si `/api/themes` no responde
(invitado, mantenimiento), el shell sigue con la paleta correcta y el selector
ofrece solo `light` y `dark`.
:::

## El catálogo `.ferris-*`

```text
.ferris-<componente>                    raíz
.ferris-<componente>--<variante|size>   variante o tamaño
.ferris-<componente>__<parte>           parte estructural
```

Toda regla de `components.css` lee un token. El CSS de un plugin se inyecta
**sin capa**, así que gana sobre `@layer components` y sobre las utilidades: un
tema mueve tokens para toda la instalación y un plugin apunta a `.ferris-*` para
un componente concreto.

## Añadir un token

1. Decláralo en `:root` **y** en `[data-theme="dark"]` de `tokens.css`.
2. Mapealo en `@theme inline` (`--color-marca: var(--marca);`) si necesita clase.
3. Si el producto debe imponer un valor propio, restátalo en `app.css` después
   de los imports (como hace Foundry).
4. Úsalo como `bg-marca` / `text-marca-foreground`. No escribas el valor en un
   componente.

## Construir y comprobar

No hay un pipeline aparte de Tailwind: Vite compila `src/styles/app.css` en el
build normal.

```bash
cd ferris-desk-web
bun run build     # typecheck + vite build -> dist/assets/*.css con hash
```

Un cambio de clases o de tokens no genera un fichero que se commitee: el CSS es
salida de build. Para comprobar la interfaz en caliente, `bun run dev` (Vite en
`http://localhost:5173`, proxy de `/api`).

## Colores prohibidos

:::danger
Nunca escribas `#hex`, `rgb()`, `rgba()`, `hsl()` u `oklch()` a mano en un
componente del Desk, ni `style=` para color, ni clases de paleta con tono
(`bg-zinc-200`, `text-gray-500`, `bg-blue-600`). Tampoco inventes un token en un
componente: si falta, va en `tokens.css` en los dos modos.
:::

Los únicos `style=` legítimos son datos en runtime: la geometría de una tarjeta
de dashboard, las custom properties de su estilo y la miniatura del selector de
temas, todos validados.

Siguiente: [el Desk SPA y su build](/frontend/ssr-hidratacion/) y la
[receta de temas](/guias/temas-y-ui/).
