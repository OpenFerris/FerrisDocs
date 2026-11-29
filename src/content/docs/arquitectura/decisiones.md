---
title: Decisiones de arquitectura
description: Resumen de las catorce ADR que sostienen Ferris, con la razón de cada decisión y el límite que impone.
---

Las decisiones estructurales del proyecto se registraron como ADR en el
repositorio de FerrisFramework y se conservan en su historial de Git. Esta
página las resume en orden; cada una cabe en un párrafo, y el límite importa
tanto como la decisión.

## 0001 — Columnas, no blob

Cada `tab<DocType>` guarda una columna por campo declarado y **ningún** blob
`data`. El documento se reconstruye de las columnas de sistema y de las tablas
hijas reales. JSON sobrevive solo donde es un dato: `tab_version.data`, la
lápida de `Deleted Document` y los campos `JSON` declarados. Una base con el
blob no se migra: se recrea el esquema.

## 0002 — Extraer el Desk a `ferris-desk-*`

El Desk se separó en un núcleo puro (`ferris-desk-core`), sus puertos
(`ferris-desk-ports`) y una fachada wasm (`ferris-desk-wasm`). El núcleo decide
estado y emite efectos; el adaptador ejecuta la E/S. El límite: el núcleo no
importa UI, `web-sys`, `tokio` ni `reqwest`, y los permisos siguen siendo del
servidor.

## 0003 — Paridad del Desk en Solid

El Desk de producto se reescribió en `ferris-desk-web` conservando rutas,
chrome, claves i18n, accesibilidad y contrato de datos. La paridad es
estructural y de comportamiento, verificada con una auditoría. El límite: la
paridad pixel a pixel de color y tipografía la sustituye el tema Vega; la
geometría de la lista se conserva.

## 0004 — SolidJS 2

El Desk migró a Solid 2 por sus paquetes de runtime separados, efectos en dos
fases, stores draft-first y router de rutas como objetos. El límite: no hay
`createResource`, `batch`, `onMount` ni `classList`; `splitProps`/`mergeProps`
viven en `src/lib/solid-compat.ts` como puente explícito, no como dialecto.

## 0005 — Solid UI como capa de componentes

Las primitivas son componentes *copy-and-own* de Solid UI con el preset Vega,
no una biblioteca propia. Cuando el Desk necesita una API que el registry no
publica, extiende el componente en su mismo archivo. El límite: `.ferris-*`
sobrevive solo para geometría y superficies que no son primitivas, leyendo los
mismos tokens.

## 0006 — Lucide, movimiento y escritorio

Los iconos se resuelven con un único mapa Lucide (`src/app/icons.tsx`); un
nombre desconocido cae en `Circle`, nunca en un SVG vacío. El movimiento usa
tokens (`--motion-fast/base/slow`) y el escritorio recupera la rejilla de
iconos de Frappe. El límite: el SVG expone `data-lucide`, no `data-icon`, que
ya es la clave de drag/drop de los tiles.

## 0007 — Sin puertos de extensión (slots)

El Desk Solid es un SPA: una app ya puede tocar el DOM, así que no se portan los
slots del Desk Leptos. Se conservan las superficies que sí necesitan contrato:
páginas de app, dashboards/widgets de código y `form.view`. El límite: el resto
se hace desde el JavaScript de la app sobre los ganchos DOM documentados; no
hay `UiSlot` ni anclas `data-slot` de producto.

## 0008 — Tours guiados y datos masivos

`Form Tour`/`Form Tour Step` son metadata que el Desk pinta; importación y
actualización masiva usan los runners del servidor
(`/api/data/import/{doctype}`, `/api/data/bulk-update/{doctype}`). El límite:
la UI no reimplementa validación ni itera escrituras; el servidor autoriza cada
fila y documento. Los tours se leen de `/api/doctype/form-tours/{doctype}`.

## 0009 — DocType-first

Los datos durables son campos de un DocType y se editan con su formulario
genérico; una página dedicada solo se justifica por una operación que el
formulario no puede hacer. Las preferencias viven en `User` y se sirven por
`GET/PUT /api/auth/preferences`. El límite: `localStorage` es solo cache de
primer paint; no hay una segunda fuente de verdad.

## 0010 — Identidad Ferris Foundry

El Desk tiene identidad propia —papel de porcelana, tinta grafito, cobre
oxidado— y un rail oscuro que ancla la navegación. Los **nombres** de token son
el contrato; sus valores son la paleta del Desk. El límite: los temas built-in
pintan por CSS y solo un tema registrado por una app inyecta variables.

## 0011 — Workspace pages como documentos

Un `Workspace` es una página con shortcuts, links, charts, number cards, quick
lists y bloques, guardados en sus tablas hijas y servidos por
`/api/workspaces` y `/api/workspace/{name}`. El límite: `content` es una caché
derivada que `prepare_write` reconstruye; editar `content` a mano no cambia la
página.

## 0012 — System Console de solo lectura

`/api/console/*` y `/desk/console` permiten a `System Manager` y `Administrator`
inspeccionar la base y descubrir métodos, reutilizando
`ferris_report::ReportEngine::run`. El límite: una sola sentencia `SELECT` o
`WITH`, sin evaluación de JavaScript ni Python y sin un segundo runner SQL.

## 0013 — Scripts: Rhai en servidor, JS en el navegador

`Server Script` es Rhai y cubre eventos de documento y métodos
(`/api/method/script.<name>`); `Client Script` es JavaScript que el Desk carga
como módulo blob; un `Script Report` combina Rhai con `query(sql)` de solo
lectura. El límite: el servidor no ejecuta Python ni JavaScript, no abre
ficheros y no sale a la red; la CSP prohíbe `unsafe-eval`. Guía viva:
[Scripts](/guias/scripts/).

## 0014 — Superficies nativas mínimas

El host no lleva constructores visuales: el portal y los Web Forms son
`html`/`javascript`/`css` crudos, Print es el motor más un visor simple y Email
es la API `/api/email/*` sobre los DocTypes. Un builder es una app que usa esa
misma API. El límite: una app WASM extiende o sobrescribe métodos publicados
(`descriptor.method.overrides` + `data::call-method`), no añade una segunda
superficie al host. Guías vivas: [Sitio público](/guias/sitio-publico/) y
[Paridad con Frappe](/referencia/paridad-frappe/).

## Cómo se mantiene esta página

Cuando una ADR cambia, se actualiza su resumen aquí y las guías que la
explican. Las guías operativas mandan sobre este índice: si una decisión y el
código discrepan, el código es la verdad y ambas páginas son el bug.
