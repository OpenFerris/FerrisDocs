---
title: The Desk
description: The routes of the Solid router, the shell and its single top bar, the workspace, the sidebar and why permissions are only affordances.
---

The Desk is the application the user sees: a persistent shell (workspace rail
and top bar) with a page in the centre. The route table lives in
`ferris-desk-web/src/App.tsx` as **configuration objects** for
`@solidjs/router`; links are plain `<a href>` and redirects are done with
`useNavigate` inside `onSettled`.

The Desk **does not decide permissions**: it paints what the API and the engine
allow or deny.

## Route table

| Route | Page | Notes |
|---|---|---|
| `/login` | `LoginPage` | No chrome. The server sends users here with `?next=`; the session guard only redirects if the session was truly lost. |
| `/desk/reset`, `/desk/verify-email` | `PasswordResetPage`, `VerifyEmailPage` | Recovery and verification, outside the chrome. |
| `/` | `DeskRedirect` | Redirects to `/desk`; it has no screen of its own. |
| `/desk` | `DesktopPage` | The icon grid. It has no rail, but it does have the top bar. |
| `/desk/console` | `ConsolePage` | System console, read-only and for `System Manager`/`Administrator`. |
| `/desk/:module/:doctype` | `ListPage` | Index of the DocType. A `Single` opens its form in the same place. |
| `/desk/:module/:doctype/new` | `FormPage` | New document. It is a literal in addition to a valid `:name`; the router prioritises the literal. |
| `/desk/:module/:doctype/:name` | `DocRoute` | The third segment is a `layout`, a collection word (`list`, `kanban`, `calendar`, `tree`, `gantt`, `report`) or a document name. |
| `/report/:name` | `ReportPage` | Legacy report routes. |
| `/desk/workspace/:workspace` | `WorkspacePage` | A workspace: paints its native dashboard. Sub-routes `/desk/workspace/:workspace/:doctype` (list), `/new`, `/:name` (document) and `?view=list|kanban|calendar|tree|gantt|report` for the collection. |
| `/kanban/:doctype`, `/calendar[/:doctype]`, `/tree/:doctype`, `/gantt/:doctype` | the collection views | Legacy routes that still work; the switcher links to the canonical ones. |
| `/settings[/…]` | `SettingsPage` | Each section is a real URL: General, Permissions, DocTypes, Workspaces, Security and About. |
| `*` | `PluginPage` | Page declared by an app. It is the last route on purpose: nothing falls into a silent 404. |

`/desk/:module/:doctype/layout` is not a document: it opens the DocType's **form
editor**, with fields and property setters instead of a record. The price of the
URL shape is that a document named exactly `list`, `kanban`, `calendar`, `tree`,
`gantt`, `report` or `layout` is hidden by the view.

## The shell

`App.tsx` mounts `SessionProvider` → `PreferencesProvider` → `ThemeProvider` →
`UiFeedProvider` → `AppFrame` (chrome, notifications and global dialogs) and a
`Toaster`. `AppFrame` decides what surrounds the route:

- `/login` paints itself, with no chrome and no guard;
- `/desk` is the grid: a top bar with search, notifications and the user menu,
  but no rail;
- every other page gets the rail, the top bar, the overlays and the bottom bar on
  mobile.

If the backend does not respond, the session probe reports `offline` and the shell
keeps painting with a "server unavailable" notice: it does not bounce the user
back to `/login` in a loop and does not invent data.

## A single action bar

The top bar is the **only** route-action system. A view publishes its title,
badge, primary action and secondary icons through the
`FormBarProvider` / `useFormBar` registry (public aliases `TopBarProvider`,
`TopBarState`, `useTopBar`); collection views do it with `useCollectionActions`.
The bar paints the Desk order:

```text
breadcrumbs → status → secondary icons → view switcher → primary action → ⋯ menu
```

There is no second action row in the page body. Search, notifications and the
account menu stay global even when a route owns the rest of the bar.
On a phone the bar keeps its navigation row (back/site mark, search,
notifications, account) and paints the route row only when that row would carry
at least one real element: a crumb or full-screen title, an action, a switcher,
the menu or a shell global action. A read-only dashboard without the expand
button (or a plugin page with no action) drops that row instead of painting an
empty band.

## Workspaces: `/desk` and `/desk/workspace/:workspace`

- **The grid** (`/desk`) comes from `GET /api/modules` (the workspaces the apps
  declare) and from `GET /api/desk-layout` (order, folders and hidden icons).
  Every edit is saved with `PUT /api/desk-layout`. Folders contain workspaces,
  never other folders, and "organise" mode is a real mode: moving with the
  keyboard or with the ← / → buttons reaches the same result as dragging.
- **The Ferris folder** is declared by the host (`ferris_folder()` in
  `ferris_core::workspaces`) and groups the whole framework surface: System,
  Data, Desk, File, Users, Build, GEO, Print, Email, Integrations and Website. Its
  icon is the **Ferris logo** as inline SVG (the same one used by the site and the
  favicon), not a Lucide name. A folder or workspace icon accepts a Lucide id, an
  inline `<svg>` (which the Desk sanitises) or an image URL.
- **A workspace** (`/desk/workspace/:workspace`) keeps its identity, roles and
  navigation `links`; it no longer carries its own body (shortcuts, charts,
  number cards, quick lists or custom blocks). It gains `dashboard`: the id of
  the native dashboard painted at `/desk/workspace/:workspace` (it may be a
  dashboard declared by an app or a `Dashboard` document). `GET /api/workspace/{name}`
  returns flags, roles and a `links` collection; `Workspace Link` rows of type
  `DocType` generate `/desk/workspace/<ws>/<doctype>` and accept `filters`
  (fixed JSON filters) that travel in `?filters=` and are applied as base,
  visible, non-removable filters combined with `AND` with the user's. `link_type=URL`
  with a `url` column replaces the old `Workspace Shortcut`. `PUT` saves, `DELETE`
  removes a non-standard page and `POST /api/workspace/{name}/reset` reapplies
  the app's declaration. Inside the workspace: `/desk/workspace/:workspace/:doctype`
  (list), `/new`, `/:name` (document) and `?view=list|kanban|calendar|tree|gantt|report`
  to pick the collection. El primer item de todo workspace es siempre
  **Dashboard** (`/desk/workspace/<ws>`): `/api/modules` lo deriva, no se guarda
  en `links`, así que no puede faltar ni borrarse. El dashboard del workspace
  lleva el widget host `host.links`, que pinta los enlaces agrupados (DocTypes,
  rutas y URLs) como la antigua página; en los builtin se genera como primer
  widget del board.
- The builtin workspaces receive a host-generated dashboard (id = the workspace
  name, route `/board/<name>`) with stats of their first DocTypes and a table of
  recent items; it is editable by layout like any dashboard.

`ferris-api` rebuilds `Workspace.content` from the child tables on every write:
the `content` you read is a cache, not a blob to be edited by hand.

## Sidebar and navigation

The sidebar is built on Solid UI's `Sidebar` block: `SidebarProvider` keeps the
expanded/collapsed state and the mobile drawer, `SidebarHeader` carries the
workspace switcher, `SidebarContent` the quick actions and the links of the
active workspace, `SidebarFooter` the account card and `SidebarRail` the collapse
handle. In icon mode the labels disappear and the tooltips come from
`SidebarMenuButton`.

- The active workspace is resolved by the route: if exactly one contains the
  current route, that route decides; if it is ambiguous or none matches (`/desk`,
  `/settings`), the last one chosen wins.
- Order and groupings are the user's preference (`User.sidebar_preferences`,
  served by `/api/auth/preferences`); `localStorage` is only an instant-paint
  cache. The mobile bottom bar, its **More** screen and the settings tab editor
  apply that same overlay, so a hidden link cannot return by changing device.
- The mobile bar's installation defaults are the `Mobile Navigation` Single
  (`global_tabs`, `workspace_tabs`); each account layers its own
  `mobile_preferences.tabs` over them. Home is always the first global tab.
- A tab key is not limited to a workspace: the settings card adds DocTypes,
  Desk routes and external URLs. The stored key carries its type:
  `doctype:<Name>` (optionally `doctype:<module>/<Name>` outside a workspace),
  `route:/desk/...`, `url:https://...`, `workspace:<name>` (global bar only), or
  a bare workspace name / workspace-link key. A bare key is always resolved as
  one of the workspace's own links, so hiding that link removes the tab instead
  of turning it into an unrelated route.
- `Workspace Link.roles` (`Table MultiSelect` over `Role`) limits a link to the
  users holding one of those roles; empty means everyone the workspace admits.
  A group whose every child is filtered out is not drawn. The filter runs on the
  server (`/api/modules`, `workspace.list`, the page read), so a restricted link
  is never shipped to a browser that could render it.
- `Workspace.default_links` (`Workspace Default Link`: `role` + `link`) chooses
  the link opened when entering the workspace. Rows are evaluated in order: the
  first role the viewer holds wins, then the role-less row, then the workspace
  dashboard. `link` is the target of one of the workspace's links (its route or
  URL) or the literal `dashboard`; an unknown target falls back to the
  dashboard. The resolved route travels as `default_route` in `/api/modules`
  and the workspace read, and the Desk uses it for the grid tile, the workspace
  switcher and the global mobile tab.
- `Ctrl+K` / `Cmd+K` opens the global search palette: favourites and recents with
  an empty query and results from `/api/search` as soon as you type.
- Notifications arrive over SSE from `/api/notifications/stream`. The unread
  count is **one** signal consumed by the sidebar badge, the dot in the bar and
  the tab title, so the desktop notification preference turns them all off at
  once.
- The welcome greeting of a login (with `notify_on_login` on) is an ephemeral
  **toast**, not a notification: it is not written to the feed. The server
  delivers it once, in the login body or in the session poll that follows an
  OAuth login.

## Permissions as affordances

The Desk does not authorize: **it hides what would fail**. The flags come from
the server in the metadata and in the view (`can_create` in the list; `read_only`,
lifecycle actions and `allow_print` in the form; `allow_import` and `allow_export`
in the collection). The core projects them and the UI paints them:

```text
session metadata + permissions  ──►  visible / absent button
                                     editable / read-only field
                                     bar action / ⋯ menu
```

An absent button is not a guarantee and a present button grants nothing either:
the server reauthorizes every write and every query. A `403` or a `404` from
`/api` is the only authority.

:::caution
Never turn a UI check into the only check. If an action must be restricted, the
restriction lives in the backend and the UI only reflects it.
:::

## Data loading at startup

With a session, the shell bootstraps once:

1. `GET /api/auth/session` revalidates the session and captures the CSRF token;
   if it was lost, the session provider decides between the re-login dialog or
   `/login`.
2. `GET /api/modules` fills the sidebar and the grid; `GET /api/desk-layout`
   provides the arrangement.
3. `GET /api/ui-extensions` brings dashboards, widgets and app pages.
4. `GET /api/themes` reconciles the saved theme with the ones the server
   publishes.
5. `GET /api/i18n/{locale}` loads the text catalogue; until it arrives, keys are
   painted with their fallback and re-rendered when it lands.

On `/login` as a guest the endpoints that would answer `401` are not requested:
only the saved theme and the list of OAuth providers are painted.

## Styles

Colour and shape come from `src/styles/tokens.css` (semantic names),
`src/styles/app.css` (the Ferris Foundry palette and the Tailwind import) and
`src/styles/components.css` (the `.ferris-*` catalogue). The server serves CSS
already built by Vite, with a hash in the name and a one-year cache; the
`index.html` goes with `no-cache`.

Next: [Component library](/frontend/componentes-ui/) and
[the Desk SPA and its build](/frontend/ssr-hidratacion/).
