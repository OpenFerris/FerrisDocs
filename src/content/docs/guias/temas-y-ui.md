---
title: Receta — temas y UI
description: Crear un tema completo, retocar componentes con CSS de app y comprobar contraste y accesibilidad en el Desk Solid.
---

Un tema en Ferris no es una hoja de estilos: es un conjunto de **tokens**. Si el
tema declara los mismos nombres que el sistema, la aplicación entera se repinta
—componentes, chrome, carpetas, estado— sin tocar un solo `.tsx`.

## 1. Decide el alcance

| Quieres | Haz esto |
|---|---|
| Otra paleta para toda la instalación | tema registrado en el servidor |
| Retocar un componente concreto | CSS de app sobre `.ferris-*` |
| Cambiar el aspecto de un dashboard | `DashboardStyle` / `StyleSpec` (no un tema) |
| Un color nuevo de verdad | token nuevo en `tokens.css` y en `app.css` |

Los tres primeros no se pisan: un tema mueve tokens, el CSS de una app gana por
capa y un estilo de tablero es dato guardado.

## 2. Declarar el tema

Un tema es un id, una etiqueta, un flag `dark` y la lista de variables. Se
registra una vez, en el arranque del servidor:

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

`register_theme` devuelve un `Registration` con los ids aceptados y los avisos:
un id vacío se descarta con un mensaje, no en silencio. Un id repetido reemplaza
al anterior.

Alternativa sin tocar Rust: declarar `"themes": [...]` en el `describe()` de una
app. El framework los registra al cargar el plugin.

`GET /api/themes` compone los incorporados (`light`, `dark`) con los
registrados, y el `ThemeDialog` del Desk los lista. El elegido se guarda en
`localStorage["ferris.theme"]` como caché; la preferencia durable vive en
`User` y se sirve por `/api/auth/preferences`.

## 3. Cubre los dos modos

Un tema `dark: true` debe declarar **todos** los tokens que declara el sistema,
no solo los que parece que cambian. Motivos:

- el selector pinta una miniatura con la paleta del propio tema, y una variable
  ausente cae al fallback en vez del color que querías;
- `applyTheme` escribe solo las variables que recibe; el resto se queda con el
  valor del CSS;
- un control nativo (scrollbar, selector de fecha) sigue `color-scheme`, que el
  flag `dark` decide.

La lista mínima es la del sistema: base (`--background`, `--foreground`,
`--card`, `--popover`, `--primary`, `--secondary`, `--muted`, `--accent`,
`--border`, `--input`, `--ring`), estado (`--destructive`, `--success`,
`--warning`, `--info` con sus `-foreground`), superficie (`--surface`,
`--overlay`) y chrome (`--sidebar*`, `--topbar*`).

:::tip
Compara tu tema contra `:root` con un diff de nombres, no a ojo. Un token
olvidado no da error: da un color raro en un solo rincón de la interfaz.
:::

## 4. Reflejarlo en el cliente

Los incorporados los pinta `ferris-desk-web/src/styles/tokens.css` (bloques
`:root` y `[data-theme="dark"]`). Si añades un token del sistema, actualiza:

1. `tokens.css` en los dos bloques;
2. `@theme inline` si el token necesita una clase de Tailwind;
3. `app.css` si Ferris Foundry debe imponer un valor propio (se restata después
   de los imports).

Los temas de app **no** se copian al cliente: llegan por `/api/themes`, y
mientras no lleguen el Desk usa los incorporados. Eso es correcto: un tema de
app nunca es la única forma de pintar la pantalla.

## 5. Retocar un componente con CSS de app

El CSS de una app se inyecta **sin capa**, así que gana sobre `@layer
components` y sobre las utilidades de Tailwind. La forma segura es apuntar a las
clases estables del catálogo:

```css
/* assets/theme.css de la app */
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

Reglas:

- usa `var(--token)`, nunca un literal de color;
- no dependas de clases de utilidad de Tailwind: no son contrato;
- no estilices por estructura (`div > span`) cuando existe una clase;
- no uses `!important` para ganar una especificidad: si hace falta, la clase del
  catálogo no está haciendo su trabajo.

## 6. Reconstruir

No hay un comando de Tailwind aparte: el CSS es salida de Vite.

```bash
cd ferris-desk-web
bun run build      # typecheck + vite build; el CSS sale con hash en dist/assets/
```

No se commitea ningún CSS generado: el fichero de estilos es un artefacto de
build y el servidor sirve el bundle de `dist/` (o el que diga
`FERRIS_DESK_DIR`). Para ver el cambio en caliente, `bun run dev`.

## 7. Accesibilidad y contraste

Un tema bonito que no se lee es un fallo, no un estilo:

- **contraste** — texto normal ≥ 4.5:1 sobre su fondo; texto grande y bordes
  decorativos, ≥ 3:1. `foreground` sobre `background`, `card-foreground` sobre
  `card`, `*-foreground` sobre su color de estado;
- **no solo color** — un estado no puede comunicarse únicamente por tono.
  Acompaña con icono, texto o forma;
- **foco visible** — no elimines el anillo; si lo recoloreas, hazlo con `--ring`;
- **`color-scheme`** — el flag `dark` del tema decide si el navegador pinta
  scrollbars y selectores nativos en oscuro;
- **estados de hover/disabled** — un `hover` que baja el contraste por debajo del
  umbral es tan malo como un texto ilegible.

## Comprobación manual

1. Elige el tema en el selector: se aplica sin recargar y sobrevive a un refresh.
2. Abre `/login` sin sesión: se pinta con la paleta guardada, sin pedir
   `/api/themes`.
3. Recorre formulario, lista, dashboard y un diálogo: no queda ningún elemento
   con el color del tema anterior.
4. Cambia de tema con un diálogo abierto y con un toast visible.
5. Fuerza el modo claro del sistema con un tema oscuro activo: scrollbars y
   selectores de fecha deben seguir oscuros.
6. Pasa un verificador de contraste sobre `muted-foreground` y los badges de
   estado.

:::danger
Nunca arregles un contraste con `!important` sobre una clase de utilidad. Si el
token no da el contraste, el problema es el token: cámbialo en el tema y en
`tokens.css`.
:::

Ver [Theming](/frontend/theming/) para el sistema de tokens y
[Biblioteca de componentes](/frontend/componentes-ui/) para el catálogo de clases.
