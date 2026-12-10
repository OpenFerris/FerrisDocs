---
title: El Desk
description: Las rutas del router Solid, el shell y su barra superior única, el workspace, la sidebar y por qué los permisos son solo affordances.
---

El Desk es la aplicación que ve el usuario: un shell persistente (rail de
workspaces y barra superior) con una página en el centro. La tabla de rutas vive
en `ferris-desk-web/src/App.tsx` como **objetos de configuración** de
`@solidjs/router`; los enlaces son `<a href>` normales y las redirecciones se
hacen con `useNavigate` dentro de `onSettled`.

El Desk **no decide permisos**: pinta lo que la API y el motor permiten o niegan.

## Tabla de rutas

| Ruta | Página | Notas |
|---|---|---|
| `/login` | `LoginPage` | Sin chrome. El servidor manda aquí con `?next=`; el guard de sesión solo redirige si la sesión se perdió de verdad. |
| `/desk/reset`, `/desk/verify-email` | `PasswordResetPage`, `VerifyEmailPage` | Recuperación y verificación, fuera del chrome. |
| `/` | `DeskRedirect` | Redirige a `/desk`; no tiene pantalla propia. |
| `/desk` | `DesktopPage` | La rejilla de iconos. No lleva rail, pero sí la barra superior. |
| `/desk/console` | `ConsolePage` | Consola de sistema, solo lectura y para `System Manager`/`Administrator`. |
| `/desk/:module/:doctype` | `ListPage` | Índice del DocType. Un `Single` abre su formulario en el mismo sitio. |
| `/desk/:module/:doctype/new` | `FormPage` | Documento nuevo. Es un literal además de un `:name` válido; el router prioriza el literal. |
| `/desk/:module/:doctype/:name` | `DocRoute` | El tercer segmento es `layout`, una palabra de colección (`list`, `kanban`, `calendar`, `tree`, `gantt`, `report`) o un nombre de documento. |
| `/report/:name` | `ReportPage` | Rutas heredadas de informe. |
| `/workspace/:name` | `WorkspacePage` | Una página de workspace guardada. |
| `/kanban/:doctype`, `/calendar[/:doctype]`, `/tree/:doctype`, `/gantt/:doctype` | las vistas de colección | Rutas heredadas que siguen funcionando; el conmutador enlaza a las canónicas. |
| `/settings[/…]` | `SettingsPage` | Cada sección es una URL real: General, Permissions, DocTypes, Workspaces, Security y About. |
| `*` | `PluginPage` | Página declarada por una app. Es la última ruta a propósito: nada cae en un 404 silencioso. |

`/desk/:module/:doctype/layout` no es un documento: abre el **editor de forma**
del DocType, con campos y property setters en lugar de un registro. El precio de
la forma de URL es que un documento llamado exactamente `list`, `kanban`,
`calendar`, `tree`, `gantt`, `report` o `layout` queda tapado por la vista.

## El shell

`App.tsx` monta `SessionProvider` → `PreferencesProvider` → `ThemeProvider` →
`UiFeedProvider` → `AppFrame` (chrome, notificaciones y diálogos globales) y un
`Toaster`. `AppFrame` decide qué rodea a la ruta:

- `/login` se pinta sola, sin chrome ni guard;
- `/desk` es la rejilla: barra superior con búsqueda, notificaciones y menú de
  usuario, pero sin rail;
- el resto de páginas recibe el rail, la barra superior, los overlays y la barra
  inferior en móvil.

Si el backend no responde, la sonda de sesión informa `offline` y el shell sigue
pintándose con un aviso de "servidor no disponible": no rebota al usuario a
`/login` en bucle ni inventa datos.

## Una sola barra de acciones

La barra superior es el **único** sistema de acciones de ruta. Una vista publica
su título, badge, acción primaria e iconos secundarios a través del registro
`FormBarProvider` / `useFormBar` (alias públicos `TopBarProvider`, `TopBarState`,
`useTopBar`); las vistas de colección lo hacen con `useCollectionActions`. La
barra pinta el orden del Desk:

```text
breadcrumbs → estado → iconos secundarios → conmutador de vista → acción primaria → menú ⋯
```

No hay una segunda fila de acciones en el cuerpo de la página. La búsqueda, las
notificaciones y el menú de cuenta siguen siendo globales aunque una ruta sea
dueña del resto de la barra.

## Workspaces: `/desk` y `/workspace/:name`

- **La rejilla** (`/desk`) sale de `GET /api/modules` (los workspaces que
  declaran las apps) y de `GET /api/desk-layout` (orden, carpetas e iconos
  ocultos). Cada edición se guarda con `PUT /api/desk-layout`. Las carpetas
  contienen workspaces, nunca otras carpetas, y el modo "organizar" es un modo
  real: al moverse con el teclado o con los botones ← / → se llega al mismo
  resultado que arrastrando.
- **La carpeta Ferris** la declara el host (`ferris_folder()` en
  `ferris_core::workspaces`) y agrupa toda la superficie del framework: System,
  Data, Desk, File, Users, Build, GEO, Print, Email, Integrations y Website. Su
  icono es el **logo de Ferris** en SVG inline (el mismo del sitio y del
  favicon), no un nombre de Lucide. Un icono de carpeta o de workspace acepta un
  id de Lucide, un `<svg>` en línea (que el Desk sanea) o una URL de imagen.
- **Una página de workspace** (`/workspace/:name`) es dato, no esquema:
  `GET /api/workspace/{name}` devuelve flags, roles y un objeto `blocks` con las
  claves `links`, `shortcuts`, `charts`, `number_cards`, `quick_lists` y
  `custom_blocks`. Cada bloque pinta lo que declara su documento y, si el destino
  no existe, lo dice en vez de inventar una serie. `PUT` guarda (acepta tanto el
  objeto `blocks` como las tablas planas `shortcuts`/`links`/…, que se normalizan
  dentro), `DELETE` borra una página no estándar y
  `POST /api/workspace/{name}/reset` reaplica la declaración de la app.

`ferris-api` reconstruye `Workspace.content` desde las tablas hijas en cada
escritura: el `content` que se lee es una caché, no un blob que se edite a mano.

## Sidebar y navegación

La sidebar está construida sobre el bloque `Sidebar` de Solid UI:
`SidebarProvider` guarda el estado expandido/colapsado y el cajón móvil,
`SidebarHeader` lleva el conmutador de workspace, `SidebarContent` las acciones
rápidas y los enlaces del workspace activo, `SidebarFooter` la tarjeta de cuenta
y `SidebarRail` el asa de colapso. En modo icono las etiquetas desaparecen y los
tooltips salen de `SidebarMenuButton`.

- El workspace activo se resuelve por la ruta: si exactamente uno contiene la
  ruta actual, esa ruta decide; si hay ambigüedad o ninguno coincide (`/desk`,
  `/settings`), manda el último elegido.
- El orden y las agrupaciones son preferencia del usuario
  (`User.sidebar_preferences`, servida por `/api/auth/preferences`);
  `localStorage` es solo caché de pintado inmediato.
- `Ctrl+K` / `Cmd+K` abre la paleta de búsqueda global: favoritos y recientes con
  la consulta vacía y resultados de `/api/search` en cuanto se escribe.
- Las notificaciones llegan por SSE desde `/api/notifications/stream`. El número
  de no leídas es **una** señal que consumen el badge de la sidebar, el punto de
  la barra y el título de la pestaña, así que la preferencia de notificaciones de
  escritorio los apaga a la vez.
- El saludo de bienvenida de un inicio de sesión (con `notify_on_login` activo)
  es un **toast** efímero, no una notificación: no se escribe en el feed. El
  servidor lo entrega una sola vez, en el cuerpo del login o en el sondeo de
  sesión que sigue a un acceso por OAuth.

## Permisos como affordances

El Desk no autoriza: **oculta lo que fallaría**. Los flags vienen del servidor en
la metadata y en la vista (`can_create` en la lista; `read_only`, acciones del
ciclo de vida y `allow_print` en el formulario; `allow_import` y `allow_export`
en la colección). El core los proyecta y la UI los pinta:

```text
metadata + permisos de la sesión  ──►  botón visible / ausente
                                        campo editable / de solo lectura
                                        acción de la barra / menú ⋯
```

Un botón ausente no es una garantía y un botón presente tampoco otorga nada: el
servidor reautoriza cada escritura y cada consulta. Un `403` o un `404` de `/api`
es la única autoridad.

:::caution
Nunca conviertas una comprobación de UI en la única comprobación. Si una acción
debe estar restringida, la restricción vive en el backend y la UI solo la
refleja.
:::

## Carga de datos al arrancar

Con sesión, el shell hace el bootstrap una vez:

1. `GET /api/auth/session` revalida la sesión y captura el token CSRF; si se
   perdió, el proveedor de sesión decide entre el diálogo de re-login o `/login`.
2. `GET /api/modules` llena la sidebar y la rejilla; `GET /api/desk-layout`
   aporta la disposición.
3. `GET /api/ui-extensions` trae dashboards, widgets y páginas de app.
4. `GET /api/themes` reconcilia el tema guardado con los que publica el servidor.
5. `GET /api/i18n/{locale}` carga el catálogo de textos; hasta que llega, las
   claves se pintan con su fallback y se re-renderizan al aterrizar.

En `/login` como invitado no se piden los endpoints que responderían `401`:
solo se pinta el tema guardado y la lista de proveedores OAuth.

## Estilos

El color y la forma salen de `src/styles/tokens.css` (nombres semánticos),
`src/styles/app.css` (paleta de Ferris Foundry y el import de Tailwind) y
`src/styles/components.css` (el catálogo `.ferris-*`). El servidor sirve un CSS
ya construido por Vite, con hash en el nombre y caché de un año; el `index.html`
va con `no-cache`.

Siguiente: [Biblioteca de componentes](/frontend/componentes-ui/) y
[el Desk SPA y su build](/frontend/ssr-hidratacion/).
