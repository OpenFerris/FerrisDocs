---
title: Recipe — widgets
description: Declare a widget in describe(), give it parameters and code, mount it on a dashboard and debug why it does not appear.
---

A widget is a **reusable definition**; a dashboard holds *instances* of it. N
instances of `acme.ventas` mount N copies of the same element with different
parameters: that is what makes a widget reusable.

## 1. Declare it

A widget is declared in the app's `describe()` and the host migrates it to the
`Widget` DocType row on the first read of the feed. From then on the row wins: its
label, its parameters or its JavaScript can be edited from the Desk without
recompiling the app.

```json
{
  "widgets": [{
    "name": "ventas-mes",
    "label": "Ventas del mes",
    "component": "ventas-mes",
    "type": "stat",
    "category": "Ventas",
    "icon": "📈",
    "version": "1",
    "params": [
      { "name": "doctype", "label": "DocType", "value-type": "doctype",
        "required": true },
      { "name": "moneda", "label": "Moneda", "value-type": "string",
        "default": "EUR", "options": ["EUR", "USD"] },
      { "name": "limite", "label": "Límite", "value-type": "number",
        "default": "30", "group": "Datos" }
    ],
    "size": { "span": 3, "rows": 2 },
    "min":  { "span": 2, "rows": 2 },
    "code_path": "ui/widgets/ventas.js",
    "script": "export default class extends HTMLElement { connectedCallback(){ /* … */ } }",
    "stylesheet": ":host { display: block; padding: 0; }"
  }]
}
```

Fields that matter:

| Field | Effect |
|---|---|
| `name` | id inside the app; the global reference is `owner.name` |
| `component` | the host mounts `<ferris-{component}>` |
| `type` | `stat`/`chart`/`table` decide the default span and the frame |
| `params` | what an instance can configure |
| `size`/`min` | starting size and minimum for the builder |
| `requires` | permission or capability to mount it |
| `category` | group in the palette |
| `preview` | image for the catalogue card |
| `code_path` | original module path, so relative `import`s resolve |
| `script`/`stylesheet`/`ssr` | source stored in the DocType row |

:::note
`kind` is an open string. A type the app invents does not fail: the Desk frames it
as a generic body. What is not open is the element contract, which is the one in
point 3.
:::

## 2. Parameters

Parameters are edited with the **same** field system as a document:
`WidgetParam` is translated to `FormField`, so `depends_on`, `read_only`,
`hidden` and `group` work the same in the properties panel as in a form.

Value resolution, in order:

1. the instance's value;
2. the definition's `default`;
3. the renderer's fallback (`number_param` falls back to a default number).

The host only transports **strings**; each widget converts according to
`value-type`. A missing mandatory `doctype` is not guessed: the body shows which
parameter is missing and the rest of the board keeps rendering.

## 3. The element

The contract is small and stable:

- the host mounts `<ferris-{component}>` inside the card;
- it receives `data-params` (JSON of pairs), `data-label`, `data-widget` (the
  reference) and `data-instance`;
- the definition's CSS is applied **inside the shadow root**;
- the widget supplies only the **body**: the frame, padding, border and title
  belong to the card. If you paint your own card, you will have two.

```js
export default class extends HTMLElement {
  connectedCallback() {
    const params = JSON.parse(this.getAttribute('data-params') || '[]');
    const mapa = Object.fromEntries(params);
    this.attachShadow({ mode: 'open' }).innerHTML =
      `<span class="valor">${this.getAttribute('data-label') ?? ''}</span>`;
    this.dataset.moneda = mapa.moneda ?? 'EUR';
  }
}
```

If the widget needs data from the engine, ask for it through the API with the
user's session; the host does not hand it a privileged client. And if it depends
on an optional capability, check `platform::features()` before showing the
control.

## 4. Mount it

On a dashboard, an instance is a reference plus its parameters:

```json
{
  "id": "ventas-abril",
  "widget": "acme.ventas-mes",
  "label": "Abril",
  "params": [["doctype", "Sales Invoice"], ["moneda", "EUR"]],
  "span": 3,
  "rows": 2
}
```

It is added from the builder's palette (`category` groups them), or written by
hand in the `Dashboard Widget` table. The `id` must be unique inside the
dashboard; if missing, the feed uses `row-{idx}`.

The same definition can appear on several dashboards and several times on one:
each instance has its own `id`, its parameters and its style.

## 5. Styles

Three levels and only three: the definition declares a default `style`, the
instance overlays it field by field, and the Desk theme provides the base. A
semantic token (`"card"`, `"muted"`) becomes `var(--token)`; a free colour is
validated before being written to the card's `style`. No `style=` from the
widget: if you want a surface, declare it in the definition's `style`.

## 6. Debugging

If a widget does not appear, the order of suspicion is:

1. **It is not in the feed.** `/api/ui-extensions` is the source. A `Widget` with
   `enabled = 0` is saved but drops out of the feed; deleting a seeded row only
   makes the next migration recreate it.
2. **The reference does not resolve.** `host.stat` exists; `acme.ventas` needs
   the app to be loaded. The dashed placeholder with the reference is exactly
   that.
3. **A mandatory parameter is missing.** The body says so by name.
4. **The module does not load or the element is not defined.** Check the console:
   a 404 on the script or a `customElements.define` with another name leaves the
   anchor empty.
5. **The element is defined late.** Mounting happens in an effect; if the module
   registers the element asynchronously, wait until it is defined before
   mounting.
6. **Late mounting.** The host mounts the element in an effect, when the feed and
   the document are available; if the widget appears and disappears, check the
   dashboard generation and the module load, not a server render (the SPA has no
   SSR).

```bash
# The feed the Desk sees
curl -s localhost:8000/api/ui-extensions | jq '.apps[].widgets[].name'

# The specific definition
curl -s localhost:8000/api/widgets/acme/ventas-mes/script.js | head
```

## Limits

- The widget runs in the browser with the user's session: it is not a place for
  privileged logic or for secrets.
- The data it paints must come from the API; do not read the DOM of other cards.
- The card owns the size: do not assume a fixed width, because the builder
  changes `span` and `rows`.
- An unsatisfied `requires` is not an app error: it is an instance that is not
  mounted.

See [Dashboards and widgets](/frontend/dashboards-y-widgets/) and
[UI extensions](/apps/ui-extensions/).
