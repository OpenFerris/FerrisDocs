---
title: Listas y tablas
description: La lista sobre el núcleo wasm, columnas y filtros por metadata, la tabla virtual, la selección múltiple y las vistas de colección.
---

La lista es la vista índice de un DocType (`/desk/:module/:doctype`). Todo lo que
muestra sale de la metadata: columnas, filtros rápidos, campos del filtro
avanzado y modos de vista. La página no filtra ni ordena en memoria: manda los
comandos al núcleo y pinta la `ListView` que vuelve.

## Composición

```text
ListPage (pages/ListPage.tsx)
  ├── use-list-view        handle del core: list_open, comandos, efectos, vista guardada
  ├── ListToolbar          filtros rápidos, columnas, orden, importar/exportar
  ├── ListTable            cabecera sticky + cuerpo virtualizado
  └── ListBanners          error, lote en curso, fallo de lote
```

El núcleo (`ferris-desk-core`) posee la máquina de estados: `list_open` recibe la
metadata y la primera página; `list_dispatch` recibe los comandos (`SetFilters`,
`SetQuickFilters`, `SetOrder`, `Select`, `LoadMore`, …) y devuelve `ListView` más
los efectos. El ejecutor (`lib/effects.ts`) hace las peticiones y le devuelve el
resultado como el comando que el reducer espera.

## Columnas por metadata

`list_columns(meta)` propone las columnas y la lista guardada decide cuáles se
ven. Sin nada guardado se usan las de `in_list_view`.

- El menú **Columnas** (`ColumnPicker`) es el único escritor: materializa el
  "todas" implícito antes de ocultar una y nunca deja la tabla sin columnas.
- El orden por defecto es `creation desc`; el orden viaja al servidor en la
  petición, no se aplica sobre la página ya cargada.
- El ancho de cada columna se mide una vez y se convierte en una plantilla
  `minmax(<medido>px, 1fr)`. Cabecera y filas reciben **la misma** plantilla: con
  `max-content` cada grid resolvería por su cuenta y la tabla se desalinearía en
  un móvil. La primera columna se limita en móvil para que el título siga
  visible.

## Filtros

| Origen | Dónde se edita | Qué los guarda |
|---|---|---|
| Filtros rápidos | fila sobre la tabla (`QuickFilters`) | la vista guardada |
| Filtro avanzado | panel con borrador y "Apply filters" (`FilterBuilder`) | la vista guardada |
| Orden | menú de columna (`OrderBy`) | la vista guardada |
| Solo favoritos | corazón de la cabecera | estado de la sesión |

Rápidos y avanzados son estados **distintos** a propósito: aplicar uno no borra
el otro. El borrador del avanzado existe para que una fila a medio escribir no
llegue al core; solo se envía al aplicar. Los operadores son los siete del
contrato: `equals`, `like`, `in`, `gt`, `gte`, `lt` y `lte`, con el flag `or`
para empezar un grupo nuevo.

Un cambio de filtro entra en la misma petición que la paginación, así que
filtrar **resetea** la página: "página 3 del filtro nuevo" devolvería filas de
otro conjunto.

La vista guardada (orden, columnas y filtros) se persiste en el almacén local
con la clave `ferris.view.<module>.<doctype>.<view>` y se restaura al abrir.

## Paginación y scroll virtual

- La tabla virtualiza el cuerpo (`lib/virtual.ts`): solo construye las filas
  alrededor del viewport y, al acercarse al final del conjunto cargado, pide la
  página siguiente.
- La cabecera es sticky y queda **fuera** de la ventana virtual.
- El total y la página se leen de la respuesta (`rows`, `total`). No se cuentan
  filas en el cliente.

## Selección y operaciones masivas

La selección es un conjunto de nombres. Con filas marcadas, la barra ofrece:

- **recargar** la página actual (una consulta nueva, no un `location.reload()`);
- **exportar** la página o la selección con las columnas visibles (cliente), o el
  conjunto **filtrado** CSV/JSON por `GET /api/data/export/{doctype}` (servidor);
  ambas exigen `allow_export` y `Export`;
- **importar** desde CSV o JSON (`DataImportDialog`), si declara `allow_import` y
  el rol tiene `Import`;
- **actualizar en bloque** (`BulkUpdateDialog`, `POST /api/data/bulk-update/{doctype}`);
- **eliminar** la selección con `POST /api/data/bulk-delete/{doctype}` y
  confirmación; el servidor exige `Delete` por documento.

Importar y actualizar son operaciones **del servidor**: la UI manda el lote y el
servidor autoriza fila a fila y devuelve un informe con los fallos. La UI no
escribe en bucle ni reintenta por su cuenta. Los diálogos se cargan con `lazy()`
para no meter sus editores en el chunk de la lista.

## Engagement

Los "me gusta" y los comentarios se piden **una vez por página** a
`POST /api/engagement/{doctype}` con los nombres recién cargados; un append pide
solo el sufijo. Pedirlo por fila sería un N+1 sobre la tabla entera. El corazón
solo refleja el resultado que devuelve el servidor.

## Estados

Toda lista pinta tres estados y no los confunde:

1. **cargando** — `ListSkeleton`, con `role="status"` y texto para lectores;
2. **vacío** — distingue "no hay documentos" de "el filtro no devuelve nada";
3. **error** — banner con el mensaje del servidor y un reintento real.

`loading` empieza en `true`: una lista que arranca en "vacío" y salta a filas
parpadea y, en una ruta con `restore`, pisa la selección restaurada.

## Otras vistas de colección

El mismo DocType y el mismo módulo, una URL por modo; el conmutador de la barra
solo ofrece los modos que la definición enciende.

- **Kanban** (`/kanban/:doctype` o `/desk/:module/:doctype/kanban`): agrupa por
  un campo `Select`; mover una tarjeta espera la escritura y solo después
  recarga. Un `docstatus` no se mueve por `update`, así que ese grupo sale de
  solo lectura.
- **Calendario** (`/calendar[/:doctype]`): agrupa por el campo de fecha
  declarado, con `creation` como fallback y un aviso cuando ocurre.
- **Árbol** (`/tree/:doctype`): exige `is_tree` y un `tree_parent_field` que sea
  `Link` al mismo DocType; sin esa configuración lo dice, no dibuja un árbol
  vacío.
- **Gantt** (`/gantt/:doctype`): barras sobre las fechas declaradas.
- **Informe** (`/report/:name` y el modo `report`): filtros declarados y tabla de
  resultados; los informes de script se ejecutan en el servidor con Rhai.

Ninguna codifica un DocType: el `:doctype` de la ruta y su metadata lo deciden
todo.

Siguiente: [Dashboards y widgets](/frontend/dashboards-y-widgets/) y la
[receta de listas](/guias/listas-y-vistas/).
