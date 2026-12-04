---
title: Receta — listas y vistas
description: Cómo una vista de colección sale de la metadata, cómo enlazarla desde el Desk y cómo añadir filtros, columnas y acciones de colección y fila sin codificar DocTypes.
---

Una vista de colección no se escribe: se **declara**. La ruta trae el DocType y la
metadata trae columnas, filtros y modos. Esta receta cubre cómo aprovecharlo y
dónde sí hay que tocar código.

## La regla: nada codificado

```rust
// mal
let rows = store.list("Sales Invoice", &params).await;

// bien
let doctype = params.with(|p| p.get("doctype").unwrap_or_default());
let rows = store.list(&doctype, &params).await;
```

El `:module` y el `:doctype` de la URL son la única fuente. Un DocType escrito a
mano en una vista es un defecto: no cambia con la metadata, no respeta renombrados
y rompe la app en cuanto el DocType no existe en esa instalación.

:::tip
Si necesitas una vista para un DocType concreto, declara sus campos y sus modos en
la metadata. La vista genérica ya sabe dibujarlos; lo que no sabe es inventarse un
DocType que no existe.
:::

## 1. Columnas

```rust
use ferris_schema::{DoctypeMeta, FieldMeta};

DoctypeMeta::new("Proyecto", "Projects")
    .field(FieldMeta::data("titulo").label("Título").in_list_view())
    .field(FieldMeta::select("estado", "Abierto\nEn curso\nCerrado")
        .label("Estado")
        .in_list_view())
    .field(FieldMeta::date("inicio").label("Inicio").in_list_view())
```

`in_list_view` decide qué columnas ve el usuario por defecto. El orden por defecto
es `creation desc`; el usuario puede cambiarlo y su elección se guarda en la
`SavedView` de ese DocType. El selector **Columnas** de la barra de la lista
muestra u oculta cualquier columna de la metadata (también las del sistema, como
`Created`); la elección se guarda en la misma `SavedView` y «Restablecer
columnas» vuelve al conjunto declarado. Nunca se puede ocultar la última columna.

Para columnas que no son campos, declara un campo virtual (`virtual`) o deja que la
vista compuesta calcule la presentación: no añadas una columna “de mentira” a la
metadata.

## 2. Filtros

Dos conjuntos, sin pisarse:

- **rápidos**: los campos `in_standard_filter` más los `Select`/`Check`;
- **avanzados**: todos los de `filter_fields(meta)`.

```rust
DoctypeMeta::new("Proyecto", "Projects")
    .field(FieldMeta::link("cliente", "Customer").label("Cliente").in_standard_filter())
    .field(FieldMeta::check("archivado").label("Archivado").in_standard_filter())
```

Un filtro nuevo se declara una vez y aparece en las dos superficies. Filtrar
resetea la página: pedir “página 3 del filtro nuevo” devolvería filas de otro
conjunto.

## 2.1 Búsqueda, paginación y tamaño

La lista tiene buscador propio: el término viaja como `search` y el servidor lo
aplica con el mismo filtro de `Permission::Read` que el resto de la consulta, así
que no revela filas ajenas. La barra inferior ofrece página anterior/siguiente y
un selector de tamaño; `page`, `page_size` y el total salen del sobre de la
respuesta (`data`, `total`, `limit`, `offset`, `page`, `page_size`). Cambiar de
página no reinicia los filtros, y cambiar de filtro o de búsqueda vuelve a la
página 1.

La **búsqueda global** del Desk (la paleta) no es la de la lista: consulta
`GET /api/search`, agrupa los resultados en páginas, informes y documentos, y
añade comandos locales (Desk, Ajustes, Consola) filtrados por rol. Un `404` de esa
ruta significa que `[features] search = false`, no “sin resultados”.

## 3. Enlazar la vista

Desde la sidebar, un workspace declara el item:

```rust
WorkspaceSpec::new("projects", "Proyectos")
    .module("Projects")
    .item(Item::doctype("Proyecto"))
```

`Item::doctype` deja que el feed del Desk resuelva el módulo y el `href` del
DocType. Si escribes la URL a mano, un DocType movido de módulo deja el enlace
roto.

Para una vista concreta, la URL es explícita y vive bajo el propio DocType:

| Vista | Ruta |
|---|---|
| Lista | `/desk/{module}/{doctype}` o `/desk/{module}/{doctype}/list` |
| Kanban | `/desk/{module}/{doctype}/kanban` |
| Calendario | `/desk/{module}/{doctype}/calendar` |
| Árbol | `/desk/{module}/{doctype}/tree` |
| Gantt | `/desk/{module}/{doctype}/gantt` |
| Informe | `/desk/{module}/{doctype}/report` |

Las formas cortas (`/kanban/:doctype`, `/calendar/:doctype`, `/tree/:doctype`,
`/gantt/:doctype`, `/report/:doctype`) siguen existiendo para enlaces externos y
marcadores guardados; el selector de vistas de la barra superior navega siempre a
la forma canónica.

La vista que abre el índice la declara el DocType (`default_view`). La primera
visita de la sesión a `/desk/{module}/{doctype}` redirige a esa vista; `…/list`
sigue siendo la forma explícita de abrir la lista y no se redirige.

## 4. Ajustes por vista

Las vistas leen su configuración de la metadata. Se edita en **Ajustes del
DocType** (menú `⋯` del editor de diseño), pestaña por pestaña, y cada valor se
guarda como `Property Setter`. El servidor valida el campo y su tipo al guardar:
un nombre inexistente o un tipo que el renderizador no sabe usar se rechaza con
un error, no se guarda para ignorarse después.

| Vista | Ajustes |
|---|---|
| Lista | `sort_field`, `sort_order`, `search_fields` |
| Kanban | `kanban_group_field`, `kanban_card_fields` |
| Calendario | `date_field`, `calendar_end_field`, `calendar_title_field` |
| Árbol | `tree_parent_field`, `tree_label_field`, `tree_expanded_levels` |
| Gantt | `gantt_start_field`, `gantt_end_field`, `gantt_dependency_field`, `gantt_progress_field` |
| General | `default_view` |

## 5. Kanban

El tablero agrupa por `kanban_group_field`: un `Select` **multi-valor** (las
columnas son sus opciones, en el orden declarado) o un `Link` (las columnas son
los valores presentes en los documentos). Si el DocType no declara ninguno, se
mantiene la regla histórica —el primer `Select` con varias opciones— y, si
tampoco hay, los grupos salen de solo lectura sobre `docstatus`: un `docstatus`
se cambia con submit/cancel, nunca con un `update`.

```rust
DoctypeMeta::new("Tarea", "Projects")
    .in_kanban()
    .kanban_group_field("estado")
    .kanban_card_fields(["prioridad", "due_date"])
    .field(FieldMeta::select("estado", "Pendiente\nEn curso\nHecha\nCancelada")
        .label("Estado"))
```

Mover una tarjeta es una escritura real: se aplica de forma optimista, se espera
la respuesta y, si el servidor la rechaza, la tarjeta vuelve a su columna y el
error se muestra. Las flechas de la tarjeta son la alternativa de teclado al
arrastre.

## 6. Calendario

`date_field` es el día del documento; `calendar_end_field` (opcional) lo
convierte en un evento de varios días y `calendar_title_field` cambia el texto de
la tarjeta. Sin `date_field` se usa `creation` y la vista lo **dice**. La
navegación es por mes o por semana, con «Hoy» y creación por día.

## 7. Árbol

`tree_parent_field` debe ser un `Link` a este mismo DocType. La vista anida los
documentos, expande los niveles de `tree_expanded_levels` en la primera apertura,
guarda la expansión por DocType y filtra por búsqueda mostrando el camino a cada
coincidencia. Un padre desconocido o un ciclo no hace desaparecer filas: el
documento se pinta como raíz. Sin campo padre, la vista explica qué falta y
enlaza a los ajustes.

El menú de cada fila permite **mover** el documento a otro padre o al nivel
superior (permiso `write`) y **borrarlo** (permiso `delete`). No es una API de
árbol: el movimiento es `PATCH /api/resource/{doctype}/{name}` con el campo padre
y nada más, y el borrado es `DELETE /api/resource/{doctype}/{name}`. El
movimiento pide confirmación con un selector que excluye el propio documento y
todo su subárbol, y la jerarquía local solo cambia **después** de que el servidor
acepte la escritura; si la rechaza, el árbol queda donde estaba. El borrado no
cascada: los hijos conservan el enlace roto y se pintan como raíces, así que la
rama nunca se oculta. El servidor sigue autorizando cada escritura.

## 8. Gantt

Una rejilla de días con una barra por documento entre `gantt_start_field` y
`gantt_end_field`. `gantt_progress_field` (Percent, Int o Float) rellena la barra
y `gantt_dependency_field` muestra «después de …». No dibuja flechas de
dependencia.

Con permiso `write`, las fechas se editan desde la propia vista: arrastrar la
barra la mueve, arrastrar un borde cambia el inicio o el fin, y pulsar la barra
abre un diálogo con las dos fechas (el camino de teclado). Cada gesto escribe
`PATCH /api/resource/{doctype}/{name}` con los dos campos de fecha; un `Datetime`
conserva su hora. La barra se mueve de inmediato y, si el servidor rechaza la
escritura, vuelve a las fechas anteriores y la vista explica el motivo. El rango
nunca queda invertido: el borde que se arrastra se detiene en el opuesto. El
zoom y la ventana de 120 días se mantienen; una barra recortada por la ventana
escribe su fecha real, no el recorte.

## 9. Acciones de colección

La barra de la colección es del host: recargar, exportar página, exportar
selección y eliminar. No hay un slot `list.toolbar.bulk`, así que una app no
inyecta un botón: declara una fila `DocType Action` con `context = Collection` o
`Document + Collection` en `actions/*.json` y el Desk la pinta según su
`placement`. La receta está en [Acciones](/apps/acciones/#acción-de-selección).

El `target` decide qué recibe la acción:

- `Selection` exige una selección no vacía; el Desk envía `selection` en **una**
  petición a `POST /api/action/{doctype}/{action}` y el servidor la limita a
  **500** nombres; el método autoriza cada documento;
- `Query` recibe `filters` y el método debe paginar el conjunto filtrado; no
  depende de filas marcadas.

`placement` se respeta también en la barra de colección: `Menu` va al “⋯”,
`Toolbar` se pinta como botón etiquetado y `Primary` ocupa la primaria solo si la
página no tiene ya la suya (“New” o el menú de selección); si la tiene, cae a
`Toolbar`. En la lista se envían la selección y los filtros activos; en informe y
calendario, sus filtros propios. Kanban, árbol y Gantt no exponen un modelo de
filtros de lista ni selección múltiple, así que allí una acción `Selection` no se
ofrece y una `Query` recibe `filters` vacío hasta que esa vista los publique.

Mientras haya filas marcadas, el menú de selección de la top bar aparece; sin
selección, el mismo botón no se dibuja. Reglas:

- una acción de colección es una petición al servidor, no N escrituras desde el
  navegador; el borrado nativo sigue yendo a
  `POST /api/data/bulk-delete/{doctype}` con `{ "names": [...] }` y el servidor
  autoriza `Delete` por documento;
- la opción de borrar solo aparece con `canDelete`; un `403` del servidor sigue
  siendo la autoridad, igual que `requires`/`visible_if`/`enabled_if`;
- confirma antes de destruir y anuncia el resultado en un toast; `refresh: "List"`
  recarga la colección al terminar.

Hay dos exportaciones y el diálogo las distingue. **Página/selección** se genera
en el navegador con las columnas visibles y es deliberadamente pequeña.
**Filtrado** respeta el filtro, la búsqueda y el orden activos, no solo la página
visible: CSV o JSON salen de `GET /api/data/export/{doctype}` con esos mismos
parámetros, pagina el conjunto completo y exige `Export` y `allow_export`. El
servidor autoriza cada fila; la exportación no esquiva `User Permission`.

## 10. Acciones por fila

Una acción de documento con `row_action: true` aparece en el menú de cada fila.
Sigue siendo una acción de documento: el Desk llama a
`POST /api/action/{doctype}/{action}` con `context: "document"` y el `name` de esa
fila, y comparte reglas, parámetros y confirmación con la acción del formulario.
La tabla está virtualizada: solo existen las filas del viewport, así que la
acción debe ser barata.

No hay un slot `list.row.actions`. Una app que necesite un control distinto del
menú —una columna propia, un panel— lo hace en su página o desde su JavaScript
sobre los ganchos DOM, no inyectando un control arbitrario en la fila; para una
acción, usa `row_action`.

## 11. Estados y honestidad

Toda colección pinta **cargando**, **vacío** y **error**, y los distingue:

- vacío por falta de documentos ≠ vacío por un filtro que no devuelve nada;
- error con el mensaje del servidor y un botón de reintento;
- truncado cuando la página se corta, en lugar de mostrar una lista incompleta
  como si fuera todo.

`loading` arranca en `true`: la SPA pinta el estado de carga antes del primer
`fetch` y no muestra una tabla vacía como si ya hubiera respondido.

## Comprobación manual

1. Abre `/desk/{module}/{doctype}` con dos DocTypes distintos: columnas y filtros
   cambian, no hay estado residual del anterior.
2. Ordena por una columna, recarga: el orden persiste.
3. Marca tres filas, exporta la selección y elimina: el total baja en tres.
4. Filtra hasta cero resultados: el mensaje dice que el filtro no devuelve nada.
5. Entra por `/kanban/{doctype}` y mueve una tarjeta a un estado sin permiso de
   escritura: el movimiento debe fallar visible, no “volver sola”.

Ver [Listas y tablas](/frontend/listas/) para el modelo interno.
