---
title: Component library
description: The Desk's Solid UI primitives, the class catalogue, the cn and class rules, and the accessibility every view must meet.
---

The Desk's visual layer lives in `ferris-desk-web/src/components/ui/`. They are
**Solid UI primitives** generated with `solidui-cli@1.0` (the **Vega** preset,
declared in `components.json`), copied into the repository and maintained here:
there is no dependency that brings them in at runtime. Editing a primitive means
editing it in its file, and that is deliberate (**copy-and-own**): when the Desk
needs an API the generated component does not have, it is extended in place
instead of being wrapped in a new layer.

## Catalogue by family

| Family | Files in `src/components/ui/` |
|---|---|
| Surface | `card`, `separator`, `skeleton`, `empty`, `page` (`PageHeader`, `PageLoading`, `Notice`) |
| Overlays | `dialog` (`Dialog` + `AppDialog`), `sheet` (`Sheet` + `AppSheet`), `popover`, `tooltip`, `dropdown` (`DropdownMenu`, `Dropdown`), `command` |
| Inputs | `input`, `input-group`, `textarea`, `native-select`, `combobox`, `checkbox`, `switch`, `field`, `label`, `button`, `button-group` |
| Data | `table` (`Table`, `TableViewport`, `TableRow`, `TableCell`), `badge`, `avatar`, `progress`, `spinner` |
| Navigation | `breadcrumb`, `tabs`, `sidebar` (`SidebarProvider` and parts), `kbd` |
| Feedback | `alert`, `toast` (`Toaster`; `pushToast` is imported from `lib/effects`) |

On top of the primitives live the Desk's own components: `AppDialog` and
`AppSheet` (`open` is a signal and closing via ESC, backdrop or button writes to
it), the list's virtual `Table`, `FormBar` (the top bar registry), `WidgetHost`
(the body of a widget), `CodeWidget` (an app widget mounted as a custom element)
and `DocViewHost` (the `form.view` declared by an app).

## `cn`, `cva` and class merging

- `cn(...)` in `src/lib/utils.ts` is `twMerge(clsx(...))`: it resolves Tailwind
  utility collisions and keeps the last one. It is the canonical way to accept
  an outside `class`.
- A component's variants are declared with `cva` from
  `class-variance-authority`, as `button.tsx` does with `buttonVariants`. A new
  variant is **added to the component**, not improvised in the view or composed
  by concatenating classes at runtime.
- The caller's `class` is for layout, size or position. It is not used to
  recolour a variant: colour belongs to the token.

## Virtual table

The list does not use a table of real rows: it uses a measured grid.

- `TableViewport` is the scroll container that reads `lib/virtual.ts`
  (`createVirtualizer`), a local fixed-height windowing because the Solid adapter
  of TanStack still targets 1.x.
- Each column's width is measured once and turned into
  `minmax(<measured>px, 1fr)`. **The same template** is passed to the header and
  to every row (`TableRow columns={gridTemplate()}`): if each grid resolved its
  own `max-content`, the header and the body would misalign on a phone.
- The first column is capped on mobile so the title stays visible, and the
  header is sticky and stays outside the virtual window.

## JSX rules (Solid 2)

- JSX types and `render` come from `@solidjs/web`.
- Lowercase HTML attributes: `tabindex`, `readonly`, `colspan`.
- ARIA and boolean attributes are written as text with `ariaBool`/`boolAttr`
  (`lib/aria.ts`); a raw boolean serialises badly in Solid 2.
- `class` accepts a string, object or array. Never `classList` or `class:`.
- Props are lazy memos: do not read a prop for the first time inside a tracked
  effect or `onSettled`; do it in the compute phase or during render.
- New effects use the split form `createEffect(compute, apply)`. The remaining
  `createTrackedEffect` calls are the documented bridge of the migration from 1.x
  (ADR 0004); no new ones are added.

## Tokens, not colours

Allowed: `bg-background`, `text-foreground`, `bg-card`, `text-muted-foreground`,
`bg-primary`, `text-primary-foreground`, `border-border`, `ring-ring`,
`bg-success`, `text-warning-foreground`, `bg-sidebar`…

Forbidden in the Desk code: hand-written `#hex`, `rgb()`, `hsl()`, `oklch()`,
`style=` for colour and tinted palette classes (`bg-zinc-200`, `text-gray-500`,
`bg-blue-600`). The detail is in [Theming](/frontend/theming/).

The `.ferris-*` catalogue in `src/styles/components.css` is kept for the chrome
and the components that emit it:

```text
.ferris-<component>                    root
.ferris-<component>--<variant|size>    variant or size
.ferris-<component>__<part>            structural part
```

Every rule reads `var(--token)`. A theme repaints the token and the component
follows; a plugin can target `.ferris-*` with its own CSS (injected without a
layer, so it wins) to tweak a specific component.

:::tip
Adding a primitive means three things: the file in `src/components/ui/`, its
export from wherever the Desk consumes it and, if it has a colour of its own, the
rule in `components.css` with the matching token.
:::

## Accessibility

Accessibility is part of "done":

- Every interactive control is a real `<button>` or `<a>`, with `type`,
  `disabled`, `aria-*` and a visible focus ring. No `onClick` on a `<div>` to
  simulate a button.
- Overlays trap focus, close with Escape and return focus to the trigger.
- A button that only carries an icon needs an accessible name (`aria-label` or
  hidden text). An empty `aria-label` is worse than none.
- A state is not communicated by colour alone: badge with text, icon or `role`.
- Every data view covers **loading**, **empty** and **error**, with a real retry
  when the error is recoverable.

Next: [Forms](/frontend/formularios/).
