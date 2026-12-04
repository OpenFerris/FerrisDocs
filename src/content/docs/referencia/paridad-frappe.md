---
title: Paridad con Frappe
description: Matriz de producto frente a Frappe Framework —característica, estado y dónde se usa— con los gaps declarados al final.
---

Esta página responde a una pregunta de producto: **qué hace Ferris hoy que
también haga Frappe, qué hace a medias y qué no hace**. La referencia es el
índice de <https://docs.frappe.io/framework/user/en/basics> (Desk, DocTypes, Form
Tours, Workspaces, Sidebar, Report Builder, Printing y Desktop).

La matriz sigue las **71 filas** de la auditoría de basics (A1–A15, B1–B7,
C1–C12, D1–D15, E1–E18, F1–F4). Hoy **70 están Implementadas** y **1 es N/A**
(multi-tenant por puerto, un mecanismo de Frappe sin equivalente porque Ferris
fija la versión por sitio). Las decisiones de producto que dejan una superficie
mínima —Print sin builder, Email sin inbox/composer, portal sin editor visual— se
marcan como **app WASM / N/A por diseño**, no como deuda del core.

Los estados significan lo mismo en todas las tablas:

| Estado | Significado |
|---|---|
| **Implementado** | Hay una ruta de producto completa: motor, API pública nativa (REST o WIT cuando aplica), cableado y prueba. |
| **Parcial** | El dato existe y hay UI para una parte, pero falta el flujo completo. Hoy no hay filas en este estado. |
| **No** | Gap declarado. No está, y esta página no lo presenta como si estuviera. |
| **N/A** | El mecanismo de Frappe no aplica; se explica el equivalente. |

«Implementado» no significa «idéntico a Frappe»: una app WASM puede añadir la
superficie visual que el core deliberadamente no trae.

El Desk es una SPA Solid: el servidor sirve el bundle y una única entrada
`index.html`, y el navegador resuelve la ruta y llama a `/api`. No hay
renderizado en servidor del Desk.

## A. Modelo y metadatos

| ID | Característica de Frappe | Estado | Dónde / nota |
|---|---|---|---|
| A1 | DocType modelo+vista, tabla generada, metadatos como datos | Implementado | Constructor de DocTypes en Ajustes y `/api/doctype`; cada campo declarado es una columna real ([modelo de datos](/arquitectura/modelo-de-datos/)). |
| A2 | DocType singular y tabla `tab<DocType>` | Implementado | La tabla se genera por convención; el Single sigue teniendo su fila propia, no `tabSingles`. |
| A3 | Módulos y agrupación | Implementado | `Module Def` agrupa DocTypes; `/api/modules`, sidebar y workspaces leen el mismo módulo. |
| A4 | `depends_on`, `mandatory_depends_on`, `read_only_depends_on`, `collapsible*` | Implementado | `mandatory_depends_on` y `read_only_depends_on` se evalúan en el servidor al escribir; `depends_on` y `collapsible_depends_on` son visibilidad y se pintan en el Desk. Una escritura directa por REST no se salta una regla de escritura. |
| A5 | Fieldtypes (38 de Frappe + extras) | Implementado | 47 tipos en `ferris_schema::fieldtype`; `Image` lee el campo de `options`, `Duration` se edita `HH:MM:SS` y `Table MultiSelect` es una lista de nombres, no una tabla hija. |
| A6 | Naming: métodos + Document Naming Rule | Implementado | Diez valores de `naming_type` (`series`, `naming_series`, `uuid`, `auto_increment`, `field`, `prompt`, `expression`, `expression_old_style`, `random`, `script`) y reglas por condición en `Document Naming Rule`. |
| A7 | Child DocType y campo Table | Implementado | Tabla hija real, CRUD con array hijo y `ChildTable` en el formulario. |
| A8 | Single DocType | Implementado | `GET/PUT /api/single/{doctype}`; una sola fila nombrada como el DocType. |
| A9 | Virtual DocType | Implementado | Proveedor Rust o app WASM por la ruta reservada `virtual-call` de `handle-request`; `count` devuelve el total real y la lista pagina con él. |
| A10 | Virtual DocField | Implementado | Proveedor Rust o app WASM por `virtual-field`; el campo se calcula al leer, nunca viaja en el payload de escritura. |
| A11 | `title_field` y `show_title_field_in_link` | Implementado | La metadata expone ambos; el selector usa el `title_field` solo si `show_title_field_in_link` lo permite y cae a `name` si no. |
| A12 | DocStatus draft/submitted/cancelled, submit/cancel/amend | Implementado | `POST .../submit|cancel|amend`; `is_submittable` se exige al enviar y el bloqueo posterior a submit respeta `allow_on_submit`. |
| A13 | Custom Field, Property Setter, Customize Form, Custom DocPerm, custom actions/links | Implementado | `Custom Field`/`Property Setter` escritos por `/api/resource` se proyectan a la tabla canónica y cambian `effective_meta`; borrar revierte. El editor de layout y la API de customización usan la misma fuente. |
| A14 | DocType Action / DocType Link / Connections | Implementado | `GET /api/doctype/actions/{doctype}` y `/connections`; `DocType Action` pinta acciones de documento, colección, fila y globales, y `GET /api/actions` lista las globales. |
| A15 | Propiedades de campo (`unique`, `in_list_view`, `non_negative`, `no_copy`, `set_only_once`, `collapsible`, …) | Implementado | `non_negative` valida, `no_copy` se omite al duplicar, `set_only_once` y `read_only_depends_on` comparan contra la fila almacenada y las secciones `collapsible` se pliegan. |

## B. Controladores, ORM y scripts

| ID | Característica de Frappe | Estado | Dónde / nota |
|---|---|---|---|
| B1 | Métodos de controlador invocables sobre el documento | Implementado | `POST /api/method/run_doc_method` carga el documento con los permisos del llamante y ejecuta un método registrado sobre él. |
| B2 | Hooks de controlador | Implementado | 20 puntos del motor; `BeforeInsert` corre antes de validar, el submit ejecuta `validate`/`OnUpdate`/`OnChange`, `AfterDelete` sigue a `OnTrash` y `data.apply` emite ambos al borrar. `autoname` se cubre con `BeforeNaming` y `db_insert`/`db_update` no aplican: el motor es el dueño de la fila. |
| B3 | Crear/cargar/insert/as_dict/campos estándar | Implementado | `POST/GET /api/resource`, `/api/single`, `data.write`/`data.get`; el documento reconstruido expone los campos de sistema. |
| B4 | ORM y API de documento (`save`, `submit`, `cancel`, `rename`, `delete`, `db_set`, `get_doc`) | Implementado | CRUD REST, ciclo de vida, `PATCH /api/resource/{doctype}/{name}` como `db_set`, lista, agregado y `rename`. |
| B5 | Anotaciones de tipo generadas | Implementado | `bindings/` lo genera `ts-rs` y `ferris generate typescript` emite interfaces de los DocTypes compilados. No hay controlador Python que anotar; un DocType de runtime usa el formulario genérico y el contrato dinámico. |
| B6 | Client Script / Server Script | Implementado | Server Script Rhai en hooks y `/api/method/script.<name>`; Client Script con `on/off/abort`, eventos `validate`, `before_save`, `after_save` y `refresh`, y eventos de campo y fila (`on_field_change`, `on_row_add/remove/change`, `refresh_field`, `set_field_property` con lista blanca). |
| B7 | Document API REST/WASM (CRUD, lista, count, aggregate, rename, docstatus) | Implementado | Cobertura REST completa, 14/14 funciones `data`, `data.apply` en una transacción con `ref`/`$ref` y `submit`/`cancel`, `write-disposition.silent` respetado y eventos `after-*` post-commit. |

## C. Usuarios y permisos

| ID | Característica de Frappe | Estado | Dónde / nota |
|---|---|---|---|
| C1 | User y Role | Implementado | CRUD `/api/resource/User|Role` y `data.*` sobre ambos; `Desk User` se asigna automáticamente a un `SystemUser`. |
| C2 | 15 flags de permiso | Implementado | `Import`, `Export` y `Email` se consultan en sus rutas; `Select` es un derecho real del `DocPerm` que la política traduce (no el marcador de override); `set_user_permissions` delega el alta de `User Permission`; `Custom DocPerm.replace_standard` sustituye todas las reglas estándar del rol. |
| C3 | Permission Level / permlevel | Implementado | El motor aplica lectura y escritura por campo; las filas `permlevel > 0` de `Custom DocPerm` se funden en metadata y política con la misma clave que las de nivel 0. |
| C4 | Role Permission Manager | Implementado | La matriz edita roles y **todos** los `permlevel`, además de los tipos de permiso personalizados y el flag `replace_standard`. |
| C5 | User Permissions por Link | Implementado | El motor y `platform.can` aplican el narrowing por Link; un `can` verdadero no contradice un `get` denegado. Un `Link`/`Dynamic Link`/`Table MultiSelect` a una fila inexistente se rechaza con `422` (`LinkNotFound`), y `link_filters` recorta el picker con la misma política. |
| C6 | Roles automáticos Guest/All/Administrator/Desk User | Implementado | `All` y `Guest` autorizan según la regla, `Administrator` tiene el atajo de superusuario y `Desk User` se añade al `SystemUser`. |
| C7 | Restricción de módulos y permisos de Page/Report | Implementado | `User.allow_modules` filtra workspaces visibles; `Report.allowed_roles` gatea los endpoints nativos; `Page` y `Report` usan la matriz normal de `DocPerm`. |
| C8 | Password hashing | Implementado | Argon2id, máscara al leer y rehash; el cambio de contraseña pasa por `/api/auth/password`. |
| C9 | Password policy / strength | Implementado | `[auth] password_min_score` (0–4) se suma a longitud y clases; `GET /api/auth/password-policy` publica el umbral activo. |
| C10 | Throttling de login | Implementado | Contador por IP y cuenta con bloqueo persistido y `429`. |
| C11 | Third-party auth (OAuth/Google/Facebook/LDAP) | Implementado | OAuth2/PKCE genérico, Google y LDAP real: bind directo o de servicio, `ldap://`/`ldaps://`, StartTLS y fallback local opcional. |
| C12 | Sesiones por cookie | Implementado | Cookie HttpOnly/SameSite/Secure, CSRF, expiración, revocación y tope de sesiones concurrentes. |

## D. Desk y vistas

| ID | Característica de Frappe | Estado | Dónde / nota |
|---|---|---|---|
| D1 | List View: paginación, filtros, orden, columnas, selección, bulk edit | Implementado | Buscador, página anterior/siguiente, tamaño de página, filtros, orden, columnas y selección; el bulk update fija un campo por lote en el servidor. |
| D2 | Form View: layout, adjuntos, PDF, comentarios, email | Implementado | Formulario con pestañas/secciones, adjuntos, Print Center, comentarios, actividad, versiones y un diálogo mínimo de correo sobre el documento. |
| D3 | Grid / tabla hija editable | Implementado | `ChildTable` añade, quita y reordena filas; el guardado es el documento completo. |
| D4 | Tree View | Implementado | Jerarquía real, búsqueda, alta, **mover** a otro padre y borrar; cada gesto es `PATCH`/`DELETE` del documento y el servidor reautoriza. |
| D5 | Report Builder: columnas, agrupación, filtros, orden, guardado | Implementado | Definición versionada en `Report.query`, `group_by`/`aggregates` sobre `/aggregate`, edición de un informe guardado y export CSV/JSON. |
| D6 | Kanban, Calendar, Gantt | Implementado | Kanban mueve tarjetas; Calendar lee y crea por día; Gantt mueve y redimensiona barras escribiendo los campos de fecha y revierte si el servidor rechaza. |
| D7 | Sidebar assign/share/tags/attachments | Implementado | Cuatro secciones del formulario con lectura y mutación reales. |
| D8 | Timeline comentarios/emails/ediciones/eventos | Implementado | El timeline mezcla comentarios, versiones, actividad y las `Communication` de los correos enviados desde el documento. |
| D9 | Awesomebar / búsqueda global | Implementado | `GET /api/search` agrupa páginas, informes y documentos; la paleta añade comandos locales por rol y `search.query` expone el mismo runner. |
| D10 | Workspaces, desktop, sidebar | Implementado | Desktop, `/api/workspace*` con bloques, sidebar compartida y preferencias por usuario. |
| D11 | Móvil | Implementado | Bottom nav, drawer, rail, tablas y formularios adaptados; la comprobación es de código y tests, no de un dispositivo físico en esta auditoría. |
| D12 | Print preview / PDF | Implementado | Motor, formatos guardados, preview y render PDF/HTML/SVG/PNG; el visor es simple a propósito. |
| D13 | Bulk delete | Implementado | Una sola petición a `POST /api/data/bulk-delete/{doctype}` con `{names}`; el menú se gatea por `delete` y el servidor autoriza cada documento. |
| D14 | Data import/export | Implementado | Import con mapping, export filtrado CSV/JSON desde el servidor y bulk update; los flags `Import`/`Export` son la autoridad. Los lotes grandes corren como `data.import`/`data.export` con cursor keyset, checkpoint reanudable y progreso en `/api/data/jobs/{id}`. |
| D15 | Form Tour | Implementado | `Form Tour`/`Form Tour Step` como metadata; el formulario evalúa `next_condition` con el parser de reglas y no avanza si no se cumple. |

## E. Plataforma

| ID | Característica de Frappe | Estado | Dónde / nota |
|---|---|---|---|
| E1 | Realtime pub/sub | Implementado | socket.io en `/socket.io` y SSE en `/events`; el Desk consume SSE para notificaciones y el backend emite los eventos de documento. |
| E2 | Background jobs / workers / scheduler | Implementado | Cola con reintentos, dead-letter, timeout y `created_by` auditable; roles `worker`/`scheduler`, `jobs.enqueue`/`jobs.schedule` para apps, `service_roles` aprobados en `grants.toml` y jobs nativos `report.prepare`, `data.export` y `data.import`. |
| E3 | Email envío/recepción/vinculación | Implementado | Envío SMTP con cola, IMAP entrante, plantillas, `reference_doctype`/`reference_name` y adjuntos; la `Communication` se archiva bajo el documento. Sin inbox/composer propios: es app WASM. |
| E4 | Printing Jinja/Typst/PDF/builder | Implementado | Motor MiniJinja→Typst, formatos, preview y render. El builder visual es app WASM; el core edita la fila `Print Format`. |
| E5 | Sites/multitenancy/resolución por Host | Implementado | `ferris site *`, `serve --site/--all-sites`, resolución por `Host`, `X-Frappe-Site-Name`, `currentsite.txt` y `default_site`. |
| E6 | Site config/common config/precedencia/env | Implementado | `common_site_config.json` se lee; precedencia entorno > sitio > común > default; `extra_config` y claves arbitrarias se conservan. |
| E7 | Apps: crear, estructura, hooks, modules, patches, public/templates/www, install | Implementado | `ferris new/build/app/site install-app`; el equivalente a hooks/patches son WIT, Rhai y `customizations/` aplicadas por `ferris migrate`. |
| E8 | Directory structure bench | Implementado | `ferris init` crea `config/`, `apps/`, `sites/`, `logs/` y `Procfile`; `env/` no aplica porque no hay Python. |
| E9 | Static assets/public/private/backups | Implementado | `/files`, `/api/files`, `/private/files/<path>` con ACL y `/backups/<backup>/<artifact>` para administradores. |
| E10 | Asset bundling build/watch/hash/npm/helpers | Implementado | El host sirve los assets de la app con `ETag` débil, `304` y `Cache-Control` inmutable para nombres con hash. El bundling es de la app (Vite/Bun/esbuild), no del servidor. |
| E11 | Architecture/bench init | Implementado | `ferris init/serve/dev` y `compose.yaml`; no hay virtualenv ni Redis propio del bench, se usan servicios externos. |
| E12 | Multi-tenant por puerto | **N/A** | Frappe lo usa para servir versiones distintas en puertos distintos; Ferris fija la versión por sitio (wasm) y despacha por `Host`/`--all-sites`. |
| E13 | Deployment nginx/supervisor | Implementado | `ferris deploy --target binary` escribe `nginx.conf` y `supervisord.conf` como ejemplos; Docker/Kubernetes son los otros targets. |
| E14 | Cache Redis / sesiones | Implementado | Caché de texto por app en memoria del proceso (`cache.get/set/delete/clear`, TTL y topes) y sesiones en la base de datos. **No es Redis**: no se comparte entre procesos ni sobrevive a un reinicio. |
| E15 | SMS | Implementado | Canal `sms` de `events.notify`, proveedor por webhook HTTP y `SMS Log`; sin URL el canal falla cerrado. |
| E16 | Web Pages | Implementado | `Web Page`/`Web Form` crudos con HTML/JS/CSS, nonce CSP y un `POST` de alta; sin builder, adjuntos ni multi-paso (app WASM). |
| E17 | Extensibilidad por apps | Implementado | `descriptor.method.overrides` + `data.call`, DocTypes/campos virtuales por `virtual-call`/`virtual-field` y assets de UI. |
| E18 | RAD/batteries/easy deployment | Implementado | CLI amplia, WIT amplio, matriz de features, init/serve/dev/deploy y sitios; la capa operativa que faltaba en la auditoría (E6/E8/E10/E11/E13/E15) está cerrada. |

## F. APIs públicas

| ID | Característica de Frappe | Estado | Dónde / nota |
|---|---|---|---|
| F1 | REST `/api/resource`, `/list`, `/api/method`, `/api/single` | Implementado | `/api/resource` (GET/POST/PUT/PATCH/DELETE), `/list`, `/api/method` (incluido `run_doc_method`) y `/api/single`; `/api/data/*` para import/export/bulk. |
| F2 | WIT `data` completo | Implementado | 14/14 funciones `data` y métodos base (`print.*`, `email.send`, `collab.*`, `search.query`, `workspace.*`, `data.export/import`, `tour.list`) invocables con `data.call`. |
| F3 | WIT de datos, red y plataforma | Implementado | Los DocTypes y su metadata se declaran en `plugins/<app>/` (no en `describe()`); `http`, `streams`, `datagrams` y `dns` cubren la red; `events.notify` entrega email/push/in-app/webhook/SMS; `cache`, `jobs`, `pki` y `process` son interfaces propias y `descriptor` declara la superficie de runtime de la app. |
| F4 | Contrato `Module` nativo | Implementado | Todas las verticales implementan `Module`: files, print, report, email, integrations, website, realtime, jobs, scheduler y script; `boot`/`shutdown` existen y el host compone el registro antes del router. |

## Gaps declarados

Solo queda lo que el producto no ejecuta hoy o lo que es **deliberadamente una
app**, no una deuda del core. Cada punto dice qué hay y qué falta.

1. **Dock de módulos v16 y My Space.** Hay workspaces, sidebar compartida,
   Manage Workspaces y páginas de workspace; falta el selector de módulos/apps
   del dock v16 y la página personal de My Space.
2. **Builder de impresión, composer/inbox de email y editor visual de portal.**
   Son apps WASM sobre los DocTypes y las APIs existentes: `Print Format`,
   `/api/email/*` y `Web Page`/`Web Form`. El core no promete un constructor que
   no tiene; una app lo añade sin duplicar el motor.
3. **Custom Report.** El panel lo lista y lo declara no ejecutable. No hay
   evaluador JavaScript/Python y no se va a añadir uno: el camino es un Script
   Report Rhai o un método de app WASM ([scripts](/guias/scripts/)).
4. **DocTypes declarados que no amplían una fila de esta matriz.** `Role
   Profile` y `Module Profile` se retiraron: ningún código los expandía y
   duplicaban `User.roles`/`allow_modules`. La autoridad es `User.roles` y
   `Has Role` (la child table de `Workspace.roles`); `Customize Form` se conserva
   como interruptor y el editor real es la API de customización.

La regla es la misma en todos: el servidor es el único que valida y escribe; la
UI no simula una feature que el backend no pueda ejecutar.
