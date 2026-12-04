---
title: DocTypes incluidos
description: "Catálogo por módulo de los DocTypes que declara el framework: metadatos, datos, Desk, identidad, verticales y sistema."
---

El framework registra sus propios DocTypes como datos: cada uno vive en una crate
y se declara con `DoctypeMeta`, de modo que el Desk puede listarlos sin una tabla
hardcodeada. El **módulo** es la sección del Desk a la que pertenece.

Esta página agrupa por familia. No lista campos: para eso, la fuente es
`GET /api/doctype/meta/{doctype}`. La excepción es el esquema compartido de
`DocType Action` y `Widget Param`, que se resume más abajo porque lo usan tanto
el Desk como las apps.

## Build — metadatos y herramientas de esquema

| DocType | Para qué |
|---|---|
| `DocType` | La forma almacenada del registro de esquema: una fila por DocType, con `meta_json` completo |
| `DocField` | Campo de un DocType (tabla hija de `DocType`) |
| `Customize Form` | Interruptor de personalización por formulario |
| `Custom Field` | Campo añadido en tiempo de ejecución |
| `Property Setter` | Sobrescribe una propiedad de un campo o DocType, incluido `insert_after` |
| `Custom DocPerm` | Regla de permiso específica del sitio, por encima de la declarada |
| `Custom Translation` | Traducción que sobrescribe la de un fichero |
| `DocType Action` | Acciones de documento, colección, fila y globales: colocación, reglas, parámetros y resultado |
| `DocType Link` | Enlaces del panel Connections, incluidos los de tabla hija |
| `Permission Type` | Declara derechos de acción como `approve` |
| `Module Def` | Módulo con el que una app agrupa sus DocTypes |
| `Global Search Settings` (Single) | Activa la búsqueda global y su `max_results` |
| `Client Script` / `Server Script` | Scripts almacenados: `Client Script` guarda JavaScript en `script` para que lo cargue el Desk; `Server Script` guarda Rhai en `script` y declara `script_name`, `script_type` (`DocType Event`/`API`), `event_type` y `reference_doctype` |
| `Navbar Settings` (Single) | Anuncio, enlace de ayuda y logo de la barra |
| `Report` | Informe guardado: un `Query Report` guarda SQL en `query`; un `Script Report` guarda Rhai en `script` con `query(sql)` de solo lectura; `allowed_roles` (array JSON) gatea los endpoints nativos |
| `Dashboard` / `Dashboard Widget` | Dashboard y sus tarjetas |
| `Widget` / `Widget Param` | Widget del Desk (custom element) y el esquema de parámetros que comparte con `DocType Action` |
| `Kanban Board`, `Calendar View`, `List Filter`, `Page` | Vistas y páginas guardadas |
| `Dashboard Chart`, `Number Card`, `Custom HTML Block` | Definiciones que referencian `Workspace Chart`, `Workspace Number Card` y `Workspace Custom Block` |
| `DocType Layout` | Layout de formulario referenciado por `Workspace Link` |
| `Module Onboarding` | Flujo de incorporación referenciado por `Workspace` |
| `Workspace` + `Workspace Link`, `Workspace Shortcut`, `Workspace Chart`, `Workspace Number Card`, `Workspace Quick List`, `Workspace Custom Block` | Navegación del Desk y sus bloques (`Shortcut`, `Chart`, etc. son las etiquetas de campo, no los DocTypes) |
| `Domain` | Dominio al que se restringen un workspace o un shortcut |
| `Country`, `Currency`, `Language`, `Translation` | Datos GEO (módulo `GEO`) |

:::note[Código frente a datos]
`DocType` y `DocField` son DocTypes normales, pero su contenido se sincroniza
desde el registro compilado (`DoctypeStore`). Editar la tabla a mano no cambia
el esquema que usa el motor.
:::

### Acciones y parámetros: un esquema compartido

La fuente de cada campo es `GET /api/doctype/meta/{doctype}`; aquí solo se
agrupan los que un lector necesita para entender la fila:

| Grupo | Campos |
|---|---|
| Destino | `document_type`, `context` (`Document`, `Collection`, `Document + Collection`, `Global`), `target` (`Document`, `Selection`, `Query`, `None`) |
| Ejecución | `action_type` (`Server Action`, `Route`, `Widget`), `action` (método, ruta o `app/widget`) |
| Presentación | `label`, `placement` (`Menu`, `Toolbar`, `Primary`, `Button`), `group`, `order`, `icon`, `variant`, `description`, `row_action`, `hidden` |
| Reglas y resultado | `requires`, `visible_if`, `enabled_if`, `show_disabled`, `confirm`, `confirm_message`, `success_message`, `refresh`, `result_view` |
| Propiedad | `app`, `managed` |

`params` es una tabla hija **`Widget Param`**, la misma que usa
`Dashboard Widget.params`; `parenttype` separa las dos. La fila declara
`param_name`, `label`, `value_type`, `default`, `options` (array JSON),
`required`, `description`, `group`, `placeholder`, `depends_on`, `read_only` y
`hidden`. El contrato y la ejecución están en
[Actions, Links y Customize](/conceptos/actions-links-customize/#doctype-action).

## Data — importación, exportación y naming

| DocType | Para qué |
|---|---|
| `Document Naming Rule` / `Document Naming Rule Condition` | Reglas de renombrado por condición |
| `Document Naming Settings` (Single) | Ajustes globales de naming |

La importación, la exportación y la actualización masiva son acciones, no
documentos: viven en `POST /api/data/import/{doctype}`,
`GET /api/data/export/{doctype}` y `POST /api/data/bulk-update/{doctype}`, con
`POST /api/data/export/{doctype}` y `as_job: true` para los lotes grandes.

## Desk — notificaciones, paneles y colaboración

| DocType | Para qué |
|---|---|
| `Notification` | Notificación in-app para un usuario |
| `Notification Settings` | Preferencias de notificación del usuario |
| `Event` | Evento del feed de actividad |
| `Desk Layout`, `Dashboard Layout`, `Dashboard Settings` | Posición de iconos, layout por dashboard y estilo global |
| `Desired State` | Configuración publicada por entidad para agentes de borde |
| `ToDo` | Tarea rápida asociada a un documento |
| `Tag` | Etiqueta; `Tag Link` es su tabla de unión interna |

## Users — identidad y permisos

| DocType | Para qué |
|---|---|
| `User` | Cuenta: email, username, roles, MFA, estado, preferencias de Desk y `allow_modules` (whitelist de módulos visibles) |
| `Role`, `Has Role`, `User Type` | Modelo de roles. `Has Role` es la child table de `Workspace.roles`; la autoridad efectiva es `User.roles` y `User.allow_modules`. `Role Profile` y `Module Profile` se retiraron porque duplicaban esos campos |
| `User Group` | Agrupación de usuarios |
| `User Permission` | Restricciones por usuario |
| `DocPerm` / `Custom DocPerm` | Derechos por rol y DocType, con `permlevel`, `set_user_permissions` y tipos personalizados (el segundo los sobrescribe) |
| `API Key` | Clave `Authorization: token <key>:<secret>` |
| `Activity Log`, `Access Log` | Registro de acciones y accesos |
| `Audit Event` | Evidencia append-only de escrituras confirmadas: actor, app, DocType, documento, acción y `request_id`/`job_id`; la escribe el host y su única regla de lectura es `System Manager` |
| `User Invitation` | Invitación pendiente |

El diagnóstico de permisos («quién ve qué», el constructor de roles y los
permisos por página) sale del panel de permisos y de sus endpoints; no se guarda
como DocType de informe.

## Email — correo

| DocType | Para qué |
|---|---|
| `Email Account` | Cuenta SMTP/IMAP con TLS/STARTTLS |
| `Inbound Email` | Mensaje recibido por IMAP: cabeceras, cuerpos, fuente y estado |
| `Email Domain` | Dominio de envío |
| `Email Queue` | Cola de salida |
| `Email Template` | Plantilla reutilizable |
| `Email Settings` (Single) | Ajustes del hub |
| `Email Group` | Lista de destinatarios |
| `Communication` | Mensaje vinculado a un documento |
| `Auto Email Report` | Informe enviado por correo (módulo `Integrations`) |

## Printing — impresión

| DocType | Para qué |
|---|---|
| `Print Format` | Plantilla de un DocType: motor (`Jinja`/`Typst`), fuente, parámetros, datos de muestra y geometría de página |
| `Print Settings` (Single) | Fallback de página para los formatos |

## File — archivos

| DocType | Para qué |
|---|---|
| `File` | Metadatos de un fichero almacenado; el binario vive en el backend |

## Integrations — integraciones y automatización

| DocType | Para qué |
|---|---|
| `Webhook` | Envío HTTP ante eventos de documento |
| `OAuth Client` / `OAuth Provider` / `Connected App` / `Social Login Key` | OAuth saliente y SSO |
| `LDAP Settings` | Directorio LDAP |
| `Google Settings`, `Google Calendar`, `Google Contacts` | Integración con Google |
| `Push Notification` | Notificación in-app encolada, con reintentos y backoff |
| `Automation Flow` / `Automation Trigger Queue` | Automatización declarativa y su cola |
| `Reminder`, `Milestone`, `Assignment Rule`, `Auto Repeat` | Recordatorios, hitos y asignación/recurrencia automáticas |

## Website

| DocType | Para qué |
|---|---|
| `Website Settings` (Single) | Título, página de inicio y ajustes del sitio |
| `Website Theme`, `Website Script` | Tema y scripts del sitio |
| `Web Page`, `Web Form` | Página pública y formulario de alta con `html`, `javascript` y `css` crudos; `Web Page` declara además `published_on`, `template` y `meta_image` (hoy sin lector en el servidor); sin campos generados ni builder |

## System — operación

| DocType | Para qué |
|---|---|
| `System Settings` (Single) | Interruptores de instalación |
| `Error Log`, `API Request Log`, `View Log`, `Path Log`, `SMS Log` | Diagnóstico y trazas; `SMS Log` registra cada entrega del canal `sms` |
| `Version` | Historial de cambios de un documento (timeline) |
| `RQ Job`, `RQ Worker`, `Scheduled Job Type`, `Scheduled Job Log` | Cola y scheduler |

:::caution[El catálogo depende de las features]
`Email*` solo existe si se compiló `email`, `Print*` con `print`, y así con cada
vertical. Un DocType ausente en
`GET /api/doctype/meta/…` puede significar "feature apagada", no "no existe en
Ferris".
:::
