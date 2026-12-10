---
title: UI extensions
description: Cómo una app añade páginas, dashboards, widgets y una vista de documento propia al Desk Solid, con los ganchos DOM estables y el límite de confianza.
---

El Desk define el **marco**: la rejilla, el chrome, la barra superior y el
guardado del formulario. La app aporta definiciones desde `describe()` y el punto
de encuentro es un único feed. No hay puntos de montaje con nombre: el Desk es
una SPA y una app que quiere tocar una vista lo hace desde su propio JavaScript
sobre el DOM, con los ganchos estables de más abajo. Las acciones no son un punto
de montaje: se declaran como metadata (`DocType Action`) y el Desk las pinta en
el hueco que cada fila elige.

## El feed

```http
GET /api/ui-extensions
```

```json
{
  "revision": "9c1f0a7be2d34c55",
  "apps": [{
    "owner": "mi-app",
    "extensions": [
      { "slot": "form.view", "doctype": "Nota", "component": "nota-vista",
        "label": "Vista de nota", "props": [["$titulo", "titulo"]] }
    ],
    "dashboards": [],
    "widgets": [],
    "assets": ["assets/nota.js", "assets/nota.css"]
  }]
}
```

`revision` es una huella del payload: el Desk puede saltarse el refetch mientras
no cambie y detectar una recarga, un dashboard guardado o un widget editado
cuando sí cambia.

Los widgets se siembran en el DocType `Widget` y los dashboards guardados se
añaden aparte; un fallo de lectura se registra y el resto sigue sirviendo.

La `declaration` `form-view` no lleva nombre de slot: es el único **slot** que el
contrato define y el feed lo publica con `slot: "form.view"`. No existe un
catálogo de anclas ni un loader de assets por slot. Las acciones —un botón de
documento, de selección, de fila o global— no viajan en este feed: son filas
`DocType Action` en la metadata del DocType o en `GET /api/actions`, y se
declaran en `actions/*.json`. Para un cambio visual que la metadata no cubre, la
app usa su JavaScript sobre los ganchos DOM, no un slot que el Desk no pinta.

## Qué puede extender una app

| Superficie | Qué aporta | Quién dibuja |
|---|---|---|
| Página de app (`website`) | Una ruta propia con su elemento, con o sin chrome | El Desk monta el componente en la ruta |
| Dashboard | Una página de rejilla con instancias de widgets | El Desk pinta el marco; el widget dibuja su cuerpo |
| Widget de código | Un `ferris-*` con script y CSS guardados en el DocType `Widget` | La app, dentro de la tarjeta del host |
| `form-view` | Sustituye el **cuerpo** del formulario de un DocType | La app; el chrome y el guardado siguen siendo del host |
| Acción (`DocType Action`) | Un botón de documento, colección, fila o global, con reglas, parámetros y confirmación | El Desk, en el hueco que declara `placement` |

Todo lo demás —una columna en la lista, un panel en el formulario, un control que
no es una acción— no tiene hueco reservado: la app lo inserta desde su JavaScript
sobre el DOM del Desk. No existe `UiSlot`, ni un contrato de anclas por DocType,
ni un loader de assets por slot.

## Acciones

Una app declara sus acciones en `plugins/<app>/actions/*.json`, no en
`describe()`: son metadata durable y el host las reconcilia al aplicar el bundle.
`action` puede ser un método de la app, una ruta de la app o `app/widget`; el
servidor solo ejecuta `Server Action`, porque `Route` y `Widget` son de cliente.
La guía práctica, con las recetas de selección, fila y `Button`, está en
[Acciones](/apps/acciones/); el contrato de campos y el sobre de respuesta, en
[Actions, Links y Customize](/conceptos/actions-links-customize/#doctype-action).

## `form-view`: la vista de documento declarada

Es la única declaración de extensión que el Desk consume hoy. Sustituye el
cuerpo del formulario, no la ruta: la barra superior, el guardado, el historial y
los permisos siguen siendo del host.

- Debe nombrar su `doctype`; sin `doctype` nunca casa.
- `component` es el nombre del custom element que la app define:
  `nota-vista` se monta como `<ferris-nota-vista>`, dentro de un shadow root
  abierto, con el CSS de la app adoptado y sin escaparse al resto del Desk.
- `component: "iframe"` monta un `<iframe>` del **mismo origen**; sus `props`
  llevan `src` (o `url`) y solo se acepta una ruta relativa a la raíz, sin `..`.
- Los props viajan como `data-props` (pares en JSON); un valor que empieza por
  `$` se proyecta desde el documento (`"$titulo"` → campo `titulo`).
- El hueco lleva `data-slot="form.view"` y `data-doctype`; el elemento montado
  recibe además `data-doctype`, `data-name`, `data-module`, `data-owner`,
  `data-component`, `data-label`, `data-props`, el documento completo como
  `data-doc` (JSON) y su `data-docstatus`.
- Tras montarlo, el host emite `ferris-document` sobre el elemento con
  `{ doctype, name, module, document }`; es el evento que la app escucha para
  pintar. Un `iframe` del mismo origen no recibe eventos del padre: lee el mismo
  payload de `window.frameElement` (`data-doc`/`data-props`).

Un `form-view` que la app no define deja un nodo de error visible y etiquetado,
nunca un hueco silencioso. `requires` limita quién lo ve, pero no es una frontera
de seguridad: los datos siguen pasando por los permisos del servidor.

## Widgets

Un widget tiene dos niveles:

1. **definición** (`widget-def`): se publica al catálogo global bajo
   `owner.name` y cualquier dashboard puede instanciarla;
2. **instancia** (`widget-instance`): una colocación con parámetros y tamaño en
   la rejilla `grid-12`.

```wit
record widget-def {
    name: string,
    label: string,
    component: string,
    code-path: option<string>,
    script: option<string>,
    stylesheet: option<string>,
    ssr: option<string>,
    renderer: option<string>,
    kind: string,
    params: list<widget-param>,
    events: list<string>,
    size: option<grid-size>,
    min: option<grid-size>,
    style: option<style-spec>,
    // …
}
```

`name` es kebab-case (minúsculas, dígitos y guiones). La definición posee el
custom element: N instancias montan N copias independientes. `events` enumera
los eventos que la definición declara, y el hueco publica `data-widget` y
`data-instance` para correlacionar cada copia con su colocación.

```wit
record widget-instance {
    id: string,
    widget: string,               // "mi-app.tareas" o "tareas"
    label: option<string>,
    params: list<tuple<string, string>>,
    span: option<u8>,             // 1..=12
    col: option<u8>,
    row: option<u16>,             // 0 = primera celda libre
    rows: option<u8>,             // 1..=64 filas de 72 px
    style: option<style-spec>,
}
```

### Qué hace el host con un widget

El host posee la tarjeta: el título, el subtítulo y el marco son suyos. Si la
referencia no resuelve, pinta un marcador explícito que nombra el widget; si
resuelve, deja el hueco con `aria-busy` mientras carga y luego monta el cuerpo,
que depende de la definición:

- **Widget nativo** (`host.stat`, `host.trend`, `host.table`): lo dibuja el Desk
  con datos reales del endpoint de listas, como el usuario firmado. No hay
  módulo que cargar (`renderer` en la fila).
- **Widget de código**: el Desk carga el módulo `code_url` y monta el
  `ferris-<componente>` en el shadow root del hueco, con `data-widget`,
  `data-component`, `data-label` y `data-params`. El módulo y la hoja de estilo
  salen de la fila del DocType `Widget`, no del manifiesto de la app.
- Un `component` vacío, una URL fuera de `/api/widgets/…` o `/plugins/…`, o un
  elemento que la app nunca define dejan un error visible con botón de
  reintento. Nunca se monta un `iframe` haciéndose pasar por widget.

### De dónde salen los bytes

| URL | Qué sirve |
|---|---|
| `/plugins/<app>/asset/<path>` | `ui-asset(path)` |
| `/api/widgets/<app>/<name>/script.js` | el `script` guardado en la fila `Widget` |
| `/api/widgets/<app>/<name>/style.css` | el `stylesheet` guardado |
| `/plugins/<app>/widget/<widget>?params=…` | `ui-widget(...)`: el HTML que devuelve la app |

Si `code-path` está declarado, el módulo se sirve en esa ruta original
(`/plugins/<app>/asset/…`) para que sus `import` relativos resuelvan; sin
`code-path`, el módulo se sirve desde `/api/widgets/…/script.js` y debe ser
autocontenido. En la ruta `ui-widget`, los parámetros viajan como un array JSON
de pares en la query; en una tarjeta, la instancia pasa esos mismos pares al
elemento en `data-params`, con su referencia en `data-widget`.

La exportación `ui-widget` sigue en el contrato y el host la publica en
`/plugins/<app>/widget/<widget>`: es HTML completo, no un fragmento para la
rejilla. Un `DocType Action` con `action_type = Widget` navega a esa ruta. Las
tarjetas de dashboard, en cambio, montan el custom element; no consumen ese HTML.

## Workspaces y folders

`folder` agrupa iconos en la rejilla del Desk y `workspace` es una sección del
sidebar. Sus `items` son filas planas con `id` y un `parent` opcional (el grupo
debe aparecer antes); el host reconstruye el árbol. `icon` es un **id de Lucide
del catálogo completo** —no una lista cerrada, así que cualquier icono de
<https://lucide.dev/icons> vale—, un SVG inline o una URL de imagen; el Desk
resuelve el id directamente y sanea el SVG antes de montarlo. Las carpetas de la
rejilla y los botones aceptan las tres formas, y el editor de carpetas tiene un
campo «Icono personalizado» para pegar el id, el SVG o la URL. En un enlace
`doctype` gana sobre `href`.

## Assets

La `declaration` `asset` enumera los scripts y hojas de estilo que el Desk carga
para definir tus custom elements. Se sirven en `/plugins/<app>/asset/<path>` con el
content-type deducido de la extensión (`js`, `css`, `json`, `html`, `svg`, `png`,
`jpg`, `webp`, `woff2`, `wasm`; el resto cae a `application/octet-stream`).

```wit
asset("assets/nota.js"),
asset("assets/nota.css"),
```

Un asset `.js` que coincida con un `code-path` de un widget puede servirse desde
la fila editada del DocType `Widget`, para que una edición del Desk gane sobre la
copia embebida y los imports relativos sigan resolviendo.

**El build de la app es responsabilidad de la app.** El servidor no compila
`.ts`/`.vue`/`.scss`, no ejecuta un bundler ni vigila los assets: `ui-asset`
devuelve los bytes que el guest tenga bajo `assets/`. Lo que sí garantiza el
host es la caché del navegador:

- Toda respuesta lleva un `ETag` débil (SHA-256 de los bytes), así que un `GET`
  con `If-None-Match` se contesta `304` sin cuerpo.
- Un nombre con hash (`app.3f2a1b9c.js`, `app-3f2a1b9c.js`) o un query
  `?v=`/`?hash=`/`?version=`/`?digest=` con un digest se sirve
  `Cache-Control: public, max-age=31536000, immutable`.
- Un nombre sin hash se sirve `public, max-age=300, must-revalidate`: el
  navegador revalida barato en vez de quedar con una copia vieja.

El `plugin.toml` actual no trae hashes por asset, así que el host los calcula de
los bytes; si tu pipeline ya emite nombres con hash, úsalos y la respuesta será
inmutable sin configuración extra.

## Dashboards

```wit
record dashboard {
    id: string,
    label: string,
    route: string,
    default: bool,
    style: option<dashboard-style>,
    widgets: list<widget-instance>,
}
```

`route` no puede ser `/` ni empezar por un prefijo reservado del Desk (`/api`,
`/plugins`, `/desk`, `/dashboard`, `/app`, `/settings`, …). El dashboard marcado
`default` es el que se muestra en la raíz del dashboard. Una ruta inválida o
duplicada se descarta con un aviso en el log.

## Website

```wit
record website-route {
    path: string,
    component: string,
    kind: string,      // "page" (con chrome) | "bare" (sin chrome)
}
```

```json
{
  "website": {
    "routes": [
      { "path": "/mi-app/blog/:slug", "component": "pagina-post", "type": "page" }
    ]
  }
}
```

En la proyección JSON el campo `kind` se llama **`type`**. El `path` admite
`:param` para un segmento y `*rest` para el resto, y se sirve como página del
Desk. `bare` renderiza sin barra lateral ni cabecera.

## Ganchos DOM estables

El Desk no ofrece huecos de extensión, pero sí una API de facto sobre el DOM
para los scripts de una app instalada. Son los selectores e IDs que se mantienen
(no son CSS de producto):

- `#root`, `#desk-main`, `#desk-search-results`, `#form-tabs`.
- `[data-slot="sidebar"]`, `[data-slot="sidebar-trigger"]`, `[data-slot="button"]`,
  `[data-slot="dialog-content"]`, `[data-slot="sheet-content"]`,
  `[data-slot="table"]`.
- `[data-name="FormField"]`, `#field-<fieldname>`, `[data-name="ListRow"]`,
  `[data-name="DesktopIcons"]`, `[data-name="DocPicker"]`.
- Los eventos propios del host: `ferris-document` en la vista custom y el canal
  `data-*` de un widget (`data-widget`, `data-component`, `data-label`,
  `data-params`).

Un cambio incompatible en estos ganchos es un cambio de contrato y se anuncia en
el `CHANGELOG.md`.

## El límite de confianza

:::danger[Los assets son código de confianza, no guest arenado]
Los scripts de `/plugins/<app>/asset/…` se sirven **en el mismo origen** que el
Desk. Pueden leer el DOM, usar la cookie de sesión y llamar a `/api/*` como el
usuario. El sandbox cubre los imports del componente WASM, **no** el JavaScript
que la app pide ejecutar al navegador. Instalar una app es confiar en su UI; el
host lo avisa en el log al arrancar.
:::

- **SVG** de iconos se sanea antes de renderizar;
- los **colores** de `style-spec` nombran un token semántico (`card`, `muted`,
  `accent`, …), nunca una clase ni un valor crudo; `*-custom` se inyecta como
  custom property;
- **`requires`** limita la visibilidad, no el acceso: los datos pasan por los
  permisos del host.

## Depurar el feed

```bash
curl -s localhost:8000/api/ui-extensions | jq '.revision, [.apps[].owner]'
curl -s localhost:8000/plugins/mi-app | jq '.widgets, .dashboards, .assets'
```

Si un widget no aparece: comprueba que la app está cargada, que la definición
tiene nombre kebab-case, que la fila del DocType `Widget` está habilitada y que
`revision` cambió tras la recarga. Si no se monta, mira que `code_url` apunte a
`/api/widgets/…` o `/plugins/…` y que la app defina de verdad el custom element.
