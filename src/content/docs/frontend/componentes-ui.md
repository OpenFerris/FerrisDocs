---
title: Biblioteca de componentes
description: Las primitivas Solid UI del Desk, el catálogo de clases, las reglas de cn y class, y la accesibilidad que se exige a cada vista.
---

La capa visual del Desk vive en `ferris-desk-web/src/components/ui/`. Son
**primitivas Solid UI** generadas con `solidui-cli@1.0` (preset **Vega**,
declarado en `components.json`), copiadas al repositorio y mantenidas aquí: no
hay una dependencia que las traiga en tiempo de ejecución. Editar una primitiva
es editarla en su fichero, y eso es deliberado (**copy-and-own**): cuando el
Desk necesita una API que el componente generado no tiene, se extiende en su
sitio en vez de envolverlo en una capa nueva.

## Catálogo por familia

| Familia | Ficheros en `src/components/ui/` |
|---|---|
| Superficie | `card`, `separator`, `skeleton`, `empty`, `page` (`PageHeader`, `PageLoading`, `Notice`) |
| Overlays | `dialog` (`Dialog` + `AppDialog`), `sheet` (`Sheet` + `AppSheet`), `popover`, `tooltip`, `dropdown` (`DropdownMenu`, `Dropdown`), `command` |
| Entradas | `input`, `input-group`, `textarea`, `native-select`, `combobox`, `checkbox`, `switch`, `field`, `label`, `button`, `button-group` |
| Datos | `table` (`Table`, `TableViewport`, `TableRow`, `TableCell`), `badge`, `avatar`, `progress`, `spinner` |
| Navegación | `breadcrumb`, `tabs`, `sidebar` (`SidebarProvider` y partes), `kbd` |
| Feedback | `alert`, `toast` (`Toaster`; `pushToast` se importa de `lib/effects`) |

Encima de las primitivas viven los componentes propios del Desk: `AppDialog` y
`AppSheet` (el `open` es una señal y el cierre por ESC, backdrop o botón escribe
en ella), la `Table` virtual de la lista, `FormBar` (el registro de la barra
superior), `WidgetHost` (el cuerpo de un widget), `CodeWidget` (un widget de app
montado como custom element) y `DocViewHost` (el `form.view` declarado por una
app).

## `cn`, `cva` y la fusión de clases

- `cn(...)` en `src/lib/utils.ts` es `twMerge(clsx(...))`: resuelve colisiones de
  utilidades Tailwind y conserva la última. Es la forma canónica de aceptar una
  `class` de fuera.
- Las variantes de un componente se declaran con `cva` de
  `class-variance-authority`, como hace `button.tsx` con `buttonVariants`. Una
  variante nueva se **añade al componente**, no se improvisa en la vista ni se
  compone concatenando clases en runtime.
- La `class` del llamante sirve para layout, tamaño o posición. No se usa para
  recolorear una variante: el color es del token.

## Tabla virtual

La lista no usa una tabla de filas reales: usa un grid medido.

- `TableViewport` es el contenedor con scroll que lee `lib/virtual.ts`
  (`createVirtualizer`), un windowing local de altura fija porque el adaptador
  Solid de TanStack todavía apunta a 1.x.
- El ancho de cada columna se mide una vez y se convierte en
  `minmax(<medido>px, 1fr)`. **La misma plantilla** se pasa a la cabecera y a
  cada fila (`TableRow columns={gridTemplate()}`): si cada grid resolviera su
  propio `max-content`, la cabecera y el cuerpo se desalinearían en un móvil.
- La primera columna se limita en móvil para que el título siga visible, y la
  cabecera es sticky y queda fuera de la ventana virtual.

## Reglas de JSX (Solid 2)

- Los tipos de JSX y `render` vienen de `@solidjs/web`.
- Atributos HTML en minúscula: `tabindex`, `readonly`, `colspan`.
- Los atributos ARIA y booleanos se escriben como texto con
  `ariaBool`/`boolAttr` (`lib/aria.ts`); un booleano crudo se serializa mal en
  Solid 2.
- `class` acepta cadena, objeto o array. Nunca `classList` ni `class:`.
- Las props son memos perezosos: no leas una prop por primera vez dentro de un
  efecto rastreado o de `onSettled`; hazlo en la fase de cálculo o en el render.
- Los efectos nuevos usan la forma dividida `createEffect(compute, apply)`. Los
  `createTrackedEffect` que quedan son el puente documentado de la migración
  desde 1.x (ADR 0004); no se añaden nuevos.

## Tokens, no colores

Permitido: `bg-background`, `text-foreground`, `bg-card`, `text-muted-foreground`,
`bg-primary`, `text-primary-foreground`, `border-border`, `ring-ring`,
`bg-success`, `text-warning-foreground`, `bg-sidebar`…

Prohibido en el código del Desk: `#hex`, `rgb()`, `hsl()`, `oklch()` escritos a
mano, `style=` para color y clases de paleta con tono (`bg-zinc-200`,
`text-gray-500`, `bg-blue-600`). El detalle está en [Theming](/frontend/theming/).

El catálogo `.ferris-*` de `src/styles/components.css` se conserva para el chrome
y los componentes que lo emiten:

```text
.ferris-<componente>                    raíz
.ferris-<componente>--<variante|size>   variante o tamaño
.ferris-<componente>__<parte>           parte estructural
```

Toda regla lee `var(--token)`. Un tema repinta el token y el componente sigue;
un plugin puede apuntar a `.ferris-*` con su propio CSS (inyectado sin capa, así
que gana) para retocar un componente concreto.

:::tip
Añadir una primitiva significa tres cosas: el fichero en `src/components/ui/`,
su exportación desde donde la consuma el Desk y, si tiene color propio, la regla
en `components.css` con el token correspondiente.
:::

## Accesibilidad

La accesibilidad forma parte de "hecho":

- Todo control interactivo es un `<button>` o un `<a>` real, con `type`,
  `disabled`, `aria-*` y anillo de foco visible. Nada de `onClick` en un `<div>`
  para simular un botón.
- Los overlays atrapan el foco, se cierran con Escape y devuelven el foco al
  disparador.
- Un botón que solo lleva icono necesita nombre accesible (`aria-label` o texto
  oculto). Una `aria-label` vacía es peor que ninguna.
- Un estado no se comunica solo por color: badge con texto, icono o `role`.
- Cada vista de datos cubre **carga**, **vacío** y **error**, con un reintento
  real cuando el error es recuperable.

Siguiente: [Formularios](/frontend/formularios/).
