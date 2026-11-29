---
title: Paridad con Frappe
description: Matriz de producto frente a Frappe Framework —característica, estado y dónde se usa— con los gaps declarados al final.
---

Esta página responde a una pregunta de producto: **qué hace Ferris hoy que
también haga Frappe, qué hace a medias y qué no hace**. La referencia es el
índice de <https://docs.frappe.io/framework/user/en/basics> (Desk, DocTypes, Form
Tours, Workspaces, Sidebar, Report Builder, Printing y Desktop).

Los estados significan lo mismo en todas las tablas:

| Estado | Significado |
|---|---|
| **Implementado** | Hay una ruta de producto completa: datos, API, UI y permisos. |
| **Parcial** | El dato existe y hay UI para una parte, pero falta el flujo completo. |
| **No** | Gap declarado. No está, y esta página no lo presenta como si estuviera. |

El Desk es una SPA Solid: el servidor sirve el bundle y una única entrada
`index.html`, y el navegador resuelve la ruta y llama a `/api`. No hay
renderizado en servidor del Desk.

## Núcleo de datos

| Característica de Frappe | Estado | Dónde / nota |
|---|---|---|
| DocTypes, campos, tipos, child tables, Singles | Implementado | Constructor de DocTypes en Ajustes; cada campo declarado es una columna real ([modelo de datos](/arquitectura/modelo-de-datos/)). |
| DocTypes virtuales y Virtual DocField | Implementado | Registro y motor; el campo virtual se sirve desde su proveedor y nunca viaja en el payload del documento. |
| Naming series, `autoname`, `name` manual | Implementado | Motor de naming, reglas de nombrado y campo de id editable solo donde el DocType lo permite. |
| Metadatos, vistas por DocType, `title_field`, índices | Implementado | Metadata efectiva en `GET /api/doctype/meta/{doctype}`, con customizaciones y permisos del sitio aplicados. |
| Permisos por rol, DocPerm, permlevel, shares | Implementado | Motor con deny-wins, atajo de owner y niveles de campo ([permisos](/conceptos/permisos/)). |
| User Permissions (narrowing por link) | Implementado | El motor aplica las reglas; el alta y la edición son el listado/formulario genérico del DocType `User Permission`. |
| Auditoría de documentos / Version | Implementado | DocType `Version`; el historial del formulario pinta actor, fecha, tipo y diff por campo, y permite restaurar. |
| Traducciones de metadatos y UI | Implementado | Catálogos en/es y `/api/i18n`; las etiquetas de metadata se resuelven por convención, nunca traduciendo identificadores. |
| Preferencias de usuario (tema, sidebar, móvil) | Implementado | Campos del DocType `User` y `GET/PUT /api/auth/preferences`; `localStorage` es solo la caché del primer pintado. |
| REST de recursos, list, single, method | Implementado | `/api/resource`, `/api/single` y `/api/method`. |
| Realtime, jobs y scheduler | Implementado | [Realtime](/guias/realtime/) y [trabajos y scheduler](/guias/trabajos-y-scheduler/). |
| Email transaccional, plantillas y envío | Parcial | Envío por SMTP con cola, plantillas e IMAP entrante, y una API mínima (`send`, `reply`, `status`, envío a grupos) sobre los DocTypes `Inbound Email` y `Email Template`. La UI es el listado/formulario genérico: **no** hay composer, bandeja ni Reply propios. Faltan adjuntos, unsubscribe público firmado y navegación de carpetas IMAP. Ver [email](/guias/email/). |
| Web Pages y Web Forms crudos | Implementado | `Web Page` y `Web Form` guardan `html`, `javascript` y `css` y se sirven como documento propio. El HTML se entrega sin sanear (código de administrador), el CSS va en `<head>`, el JS en `<body>` y todos los `<script>` reciben el nonce CSP. El `POST` de un `Web Form` crea **un** documento; un invitado solo puede enviarlo si la fila lo permite y el destino es `Lead`/`Contact`, con límite por IP y por sesión. Faltan adjuntos, multi-paso y editor visual. Ver [sitio público](/guias/sitio-publico/). |

## Desk y navegación

| Característica de Frappe | Estado | Dónde / nota |
|---|---|---|
| Desktop con apps/workspaces | Implementado | `/desk` con iconos, carpetas y arrastre. |
| Dock de módulos y apps screen (v16) | No | La navegación actual usa workspaces y sidebar; falta el dock de la v16. |
| Sidebar por módulo, grupos y pin | Implementado | El sidebar del Desk, con grupos y pin por módulo. |
| Sidebar personalizable (reorder/hide/reset) | Implementado | Preferencia por usuario en `User.sidebar_preferences`; la definición compartida del workspace no se modifica. |
| Workspace pages con bloques | Implementado | `/workspace/:name` con shortcuts, links agrupados, charts, number cards, quick lists y HTML propio saneado. Cada bloque carga su documento; un chart pinta **un** agregado real, nunca una serie inventada. Sin editor visual ni dock. |
| Manage Workspaces, My Space, Reset to Standard | Parcial | Ajustes → Workspaces lista las páginas visibles, enlaza al formulario genérico de `Workspace` y ofrece reset solo a las `standard` y borrado solo a las que no lo son. **My Space** personal sigue pendiente. |
| Búsqueda global, notificaciones, cuenta, tema, idioma | Implementado | Paleta de búsqueda, panel de notificaciones y menú de cuenta. |
| Móvil: bottom nav, drawer, rail y formularios | Implementado | Navegación y formularios probados en móvil. |
| Atajos de teclado y tour guiado | Implementado | Diálogo de atajos y tours declarados como metadata (`Form Tour`). |

## Vistas

| Característica de Frappe | Estado | Dónde / nota |
|---|---|---|
| List View: paginación, filtros, orden, columnas, selección | Implementado | Tabla virtualizada con cabecera y filas sobre la misma plantilla de columnas medida. |
| Form View: tabs, secciones, columnas, links, adjuntos, comentarios, PDF | Implementado | Formulario actual más el Print Center. |
| Form View: tours guiados | Implementado | Tours leídos del DocType `Form Tour` y pintados por el formulario. |
| Kanban, Calendar, Tree, Gantt | Implementado | Vistas de colección sobre el mismo listado. |
| Report View básico con filtros, totales, CSV y print | Implementado | Vista de informe de una colección. |
| Report Builder (List Report guardable) | Implementado | Definición versionada en `Report.query`: columnas, filtros, orden, límite, CSV y borrado. |
| Query Report (SQL guardado) | Implementado | El motor valida el SQL como una sola sentencia de solo lectura y lo ejecuta con permisos, tope de filas y deadline. El Desk solo ve los `:placeholders` declarados y no el SQL. Ver [informes e impresión](/guias/informes-e-impresion/). |
| Script Report (Rhai) | Implementado | El `script` del `Report` corre en un sandbox Rhai, sin imports, `eval` ni sistema, con límites de operaciones, pila, tamaño y 2 s. `query(sql)` pasa por el mismo runner de solo lectura. La sintaxis se valida al guardar. Ver [scripts](/guias/scripts/). |
| Custom Report | No | El panel lo lista y lo declara no ejecutable. No hay runner de JavaScript/Python; un informe dinámico se escribe como Script Report Rhai o como método de una app WASM. |
| Dashboard con widgets y edición de layout | Implementado | Dashboards declarados por apps, widgets del host y rejilla. |
| Dashboard Chart / Number Card / Quick List como catálogo | Parcial | DocTypes y widgets del host; los bloques de workspace pintan chart, number card y quick list con datos reales cuando la fila existe. Falta builder visual y series/group-by. |
| Print Center (formato, salida, preview, imprimir/descargar) | Implementado | Diálogo simple del formulario: elige un Print Format guardado o el builtin, salida PDF/HTML, previsualiza e imprime/descarga. La geometría (papel, márgenes, orientación y escala) se edita en el `Print Format` genérico; el diálogo no la duplica. Ver [informes e impresión](/guias/informes-e-impresion/). |
| Print Format Builder / editor visual | No | Sin constructor: el `Print Format` se edita en el formulario genérico (engine, plantilla, parámetros, papel y orientación). |
| Impresión HTML/PDF, papel y orientación | Implementado | Motor de plantillas con formatos guardados, preview simple y descarga. |
| Letterhead, watermark y print styles | No | Retirados a propósito del motor y de la API: no hay DocType `Letterhead`, ni cabecera/pie/logo, ni watermark ni presets. |

## Datos y colaboración

| Característica de Frappe | Estado | Dónde / nota |
|---|---|---|
| Data Import CSV/JSON | Implementado | Diálogo con asignación visual de columnas y vista previa; el servidor autoriza cada fila. |
| Data Export CSV/JSON | Implementado | Exportación en cliente y endpoint del servidor. |
| Bulk Update | Implementado | Selección → campo/valor, con autorización por documento en el servidor. |
| Bulk Delete | Implementado | Confirmación y progreso. |
| Attachments, gallery, files | Implementado | Subida, descarga y borrado de adjuntos. |
| Comments, replies, likes, assignments, shares, tags | Implementado | Panel de engagement del formulario. |
| Activity timeline | Implementado | Línea de actividad dentro del formulario. |
| Document versions / restaurar versión | Implementado | Historial con diff por campo y restauración mediada por el motor. |
| Form Tour conditions (`next_condition`) | Parcial | El contrato se lee, pero no se evalúa JavaScript arbitrario por CSP. |
| Import column mapping wizard | Implementado | Asignación columna → campo, columnas ignoradas y mapping inicial por fieldname/etiqueta. |

## CMS, portal y sitio público

El portal de cliente se construye con las mismas páginas crudas: no hay un
catálogo de vistas de documento para clientes, sino HTML/JS/CSS propio sobre
`/api`.

| Característica de Frappe | Estado | Dónde / nota |
|---|---|---|
| Web Page, Website Settings y rutas | Implementado | El sitio público resuelve rutas, metadatos, `robots.txt`/`sitemap.xml` y los ajustes de `Website Settings` (prefijo de título, HTML de cabecera con allowlist, pie, favicon, imagen social y analítica validada). El contenido se edita en el formulario genérico, sin builder visual. Ver [sitio público](/guias/sitio-publico/). |
| Blog (Blog Post) | No | No hay DocType `Blog Post`, persistencia ni rutas públicas de blog. |

## Administración

| Característica de Frappe | Estado | Dónde / nota |
|---|---|---|
| Usuarios, roles, Role Profile, invitaciones, MFA | Implementado | Ajustes → Usuarios y roles. |
| Sesiones, contraseña, API keys | Implementado | Ajustes → Seguridad. |
| Role Permissions / Custom Permissions | Implementado | Ajustes → Permisos. |
| User Permission editor | Implementado | El DocType `User Permission` es la superficie: lista y formulario genéricos; Ajustes → Permisos enlaza a ellos. |
| Constructor de DocTypes, campos, módulos, borrado seguro | Implementado | Ajustes → DocTypes. |
| Customize Form, Custom Field, Property Setter | Implementado | Editor de layout y API de customización ([actions, links y customize](/conceptos/actions-links-customize/)). |
| Workspace / Sidebar editor compartido | Implementado | El DocType `Workspace` es la fuente: su lista/formulario genéricos editan label, module, links, shortcuts y bloques, y guardar regenera el contenido para todos los usuarios admitidos. Ajustes → Workspaces es la lista de gestión, no un segundo editor. |
| Client Script | Implementado | Se crea y edita como dato, y solo `System Manager` puede hacerlo. `GET /api/scripts/client/{doctype}` devuelve los scripts habilitados y el formulario los carga una vez por apertura como módulo blob con `import()`, nunca con `eval`/`new Function`. La API `ferris` del script expone `doc`, `get_value`, `set_value`, `refresh`, `call`, `notify` y `log`; un script que falla se registra y se salta sin tumbar el documento. El servidor **no** ejecuta el JavaScript. Ver [scripts](/guias/scripts/). |
| Server Script | Implementado | Rhai en el servidor. Los eventos `DocType Event` corren en los hooks Before/After Insert/Save/Submit/Cancel/Delete, en orden de `name`; `Before Save`/`After Save` también rodean el alta porque el motor emite puntos de inserción distintos. `abort(...)` o un resultado inválido detienen la escritura con `400`; la sintaxis se valida al guardar. Los scripts `API` se publican en `/api/method/script.<script_name>`. Solo `System Manager` puede crearlo y no tiene base de datos, red, ficheros ni runtime. Ver [scripts](/guias/scripts/). |
| System Console | Parcial | `GET /api/console/methods` y `POST /api/console/query` (solo `System Manager`/`Administrator`, solo lectura): una sentencia `SELECT`/`WITH` con topes de tamaño, filas, tiempo y consultas por minuto. Pantalla `/desk/console` con editor SQL, límite, resultados dinámicos y catálogo de métodos. No ejecuta JavaScript/Python, no guarda historial y no exporta. |
| Settings generales, tema, idioma, notificaciones | Implementado | Ajustes. |
| Sistema de logs / errores / health | Implementado | `/health`, Error Log y logs de cliente. |

## Gaps declarados

Solo queda lo que el producto no ejecuta hoy. Cada punto dice qué hay y qué
falta, para que nadie lo confunda con una promesa.

1. **Dock de módulos v16 y My Space.** Hay workspaces, sidebar compartida,
   Manage Workspaces y páginas de workspace; falta el selector de módulos/apps
   del dock v16 y la página personal de My Space.
2. **Email propio.** Hay envío SMTP con cola, IMAP entrante, plantillas y una API
   mínima sobre los DocTypes. Faltan composer y bandeja propios, adjuntos
   salientes y entrantes, unsubscribe público firmado y navegación de carpetas
   IMAP ([email](/guias/email/)).
3. **Portal y CMS.** Hay portal con HTML/JS/CSS crudos, envío mínimo de
   formularios y `robots.txt`/`sitemap.xml`. Faltan subida de adjuntos,
   formularios multi-paso, editor visual de HTML y blog persistente
   ([sitio público](/guias/sitio-publico/)).
4. **Charts de workspace.** Hay bloques que pintan un agregado real desde una
   fila `Dashboard Chart`/`Number Card` configurada. Faltan series/group-by y un
   builder visual; el Desk no inventa una serie que el dato no soporta.
5. **Custom Report.** Sigue declarado no ejecutable. No hay evaluador
   JavaScript/Python y no se va a añadir uno: el camino es un Script Report Rhai
   o un método de una app WASM ([scripts](/guias/scripts/)).
6. **Form Tour conditions.** El contrato `next_condition` se lee, pero no se
   evalúa JavaScript arbitrario por CSP; un tour condicional completo no existe.
7. **Print builder, Letterhead y watermark.** Están retirados a propósito, no
   pendientes: el Print Format se edita en el formulario genérico y no habrá un
   constructor visual ni cabecera/logo/watermark en el motor.

La regla es la misma en todos: el servidor es el único que valida y escribe; la
UI no simula una feature que el backend no pueda ejecutar.
