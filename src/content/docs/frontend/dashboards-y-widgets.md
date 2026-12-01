---
title: Dashboards y widgets
description: La rejilla de 12 columnas, el layout efectivo por app o por documento, el builder de arrastrar y redimensionar, y cómo se monta cada widget.
---

Un dashboard es una rejilla de **12 columnas** de instancias de widget. La misma
rejilla sirve para lo que una app declara en `describe()`, para un documento
`Dashboard` y para un dashboard que *es* un documento. En el Desk Solid la
montan `/` (el dashboard por defecto o el índice de los declarados) y
`/desk/:module/:doctype/:name` cuando la metadata del DocType dice que es un
dashboard.

## La rejilla

Las reglas viven en `src/components/dashboard/` y en
`ferris_schema::contract::layout`, compartidas con el servidor: lo que el usuario
ve es lo que la siguiente carga reproduce.

| Constante | Valor |
|---|---|
| `COLUMN` | 12 columnas |
| `CELL_HEIGHT_PX` | 72 px por fila |
| `MAX_ROWS` | 64 filas |
| Tamaño por tipo | `stat` → 3 columnas, `table` → 12, el resto 6 |

El tamaño de una referencia se resuelve contra el catálogo (`resolveSizing`): el
builder nunca deja encoger por debajo de `min`. `normalize` rellena huecos,
recorta y recoloca solapes, y `placementOf` traduce una instancia a su caja. La
caja se escribe como estilo inline con geometría —la excepción a "nunca
`style=`"—, porque "empieza en la columna 3 y mide 4×2" no es una clase que
Tailwind pueda purgar.

## Layout efectivo: por app o por documento

```text
App      →  GET|PUT|DELETE /api/dashboard-layout/{owner}/{dashboard}
Document →  GET|PUT         /api/dashboard-layout/doc/{doctype}/{name}
Global   →  GET|PUT         /api/dashboard-settings
```

- En un dashboard de app, el servidor responde el **override guardado** o, si no
  existe, la semilla declarada. Se guarda con `PUT` de la lista completa y la
  respuesta —ya normalizada— es lo que se dibuja. Un `DELETE` vuelve a la
  semilla.
- En un dashboard de documento no hay override por usuario: el layout son los
  campos del propio documento y lo que guarda uno lo ve todo el mundo.
- El catálogo de dashboards y widgets no tiene un `/api/dashboards`: es la mitad
  `dashboards` de `GET /api/ui-extensions`.

El conjunto se edita solo si el servidor responde `editable` (derecho de edición
del dashboard o `Write` sobre el documento). Si no, la rejilla se pinta de solo
lectura y no aparece ni la paleta ni el asa de arrastre.

## Estilo en tres niveles

El aspecto se resuelve en un único sitio (`components/dashboard/appearance.ts`):

1. estilo global del Desk (`/api/dashboard-settings`);
2. estilo declarado por el dashboard (app o documento `Dashboard`);
3. override guardado por el usuario.

Los valores se emiten como **custom properties** (`--ferris-board-*`,
`--ferris-tile-*`), no como clases: un token semántico se convierte en
`var(--token)` y un color libre en su propio valor, ambos validados antes de
entrar en el atributo `style`. Un valor como
`"red; background-image: url(…)"` se descarta. Así un tema que repinta `--card`
repinta todas las tarjetas que pidieron `"card"`.

La tarjeta es el **único** marco: un widget que no declara nada se dibuja como el
elemento desnudo, sin padding ni superficie añadidos por el host.

## Builder: arrastrar, redimensionar, configurar

- Un `DashboardBoard` pinta cada instancia una sola vez; en edición añade el
  chrome (arrastrar, ajustes, quitar) y la esquina de redimensionado. El gesto se
  confirma en `pointerup` y mientras tanto solo mueve la *preview*.
- Los mismos movimientos están disponibles con el teclado (← / → y el menú), así
  que organizar no exige arrastrar.
- `WidgetPalette` lista el catálogo agrupado por `category`; `WidgetSettings`
  edita título, subtítulo, tamaño y parámetros; `BoardSettings` edita la
  geometría y la superficie del tablero con un borrador en vivo: "Cancelar"
  cierra sin tocar lo guardado.
- Pantalla completa es un modo de la visita, no parte del estilo: no se persiste.

## Cómo se monta un widget

`WidgetHost` resuelve la referencia contra el catálogo del feed (`owner.name`, o
`name` contra el owner del tablero) y decide el cuerpo:

| Owner | Cuerpo |
|---|---|
| `host` | renderer nativo: `host.stat`, `host.trend`, `host.table` |
| cualquier otro | `CodeWidget`: carga el módulo de la app y monta su custom element |
| sin resolver | marcador que nombra la referencia; el resto del tablero sigue |

Los tres cuerpos nativos leen datos como la sesión actual
(`POST /api/resource/{doctype}/list`) y nunca por `/plugins/*`. El host pinta el
marco y el encabezado (título y subtítulo según `show_title`/`show_subtitle`); el
cuerpo del widget es solo contenido.

Un widget de app se monta desde un efecto, con `data-params`, `data-label` y
`data-widget`; su CSS se aplica dentro del shadow root del elemento. Un
`host.*` sin el parámetro obligatorio (`doctype`) no intenta adivinar: pinta un
mensaje que dice qué falta.

## Parámetros

`params` es una lista de pares `(nombre, valor)`; el host transporta cadenas y
cada widget las convierte según su `value-type`. `param_or` resuelve "valor de la
instancia, si no el `default` de la definición", y `number_param` cae a un valor
por defecto si el texto no es número.

El panel de propiedades usa el **mismo** sistema de campos que un documento
(`ParamField`): `depends_on`, `read_only`, `hidden`, `Link` con buscador y
`Attach` que sube por `/api/files`.

:::caution
Un catálogo mal declarado debe verse, no fallar en silencio: un widget sin
definición, una referencia que no resuelve o un parámetro obligatorio ausente se
pintan como un aviso explícito.
:::

## Páginas de workspace

`/workspace/:name` no es un dashboard de widgets: es una página guardada por
bloques. `GET /api/workspace/{name}` devuelve flags, roles y un objeto `blocks`
con `links`, `shortcuts`, `charts`, `number_cards`, `quick_lists` y
`custom_blocks`. El `PUT` acepta ese objeto o las tablas planas con los mismos
nombres; el servidor las mueve a `blocks` antes de escribir. Cada bloque pinta lo
que declara su documento:

- atajos → tiles que abren `link_type`/`link_to`/`url`;
- enlaces → tarjetas agrupadas por sus `Card Break`;
- gráficas → `Dashboard Chart` con un agregado real sobre su filtro;
- números → `Number Card` y su agregado;
- listas rápidas → una tabla acotada de `/api/resource/{doctype}/list`;
- custom → `Custom HTML Block.html` saneado (nunca un script).

Siguiente: [Theming](/frontend/theming/) y las recetas de
[dashboards](/guias/dashboards/) y [widgets](/guias/widgets/).
