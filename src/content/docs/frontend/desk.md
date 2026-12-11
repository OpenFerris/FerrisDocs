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
| `/workspace/:name` | `WorkspacePage` | A saved workspace page. |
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

## Workspaces: `/desk` and `/workspace/:name`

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
- **A workspace page** (`/workspace/:name`) is data, not schema:
  `GET /api/workspace/{name}` returns flags, roles and a `blocks` object with the
  keys `links`, `shortcuts`, `charts`, `number_cards`, `quick_lists` and
  `custom_blocks`. Each block paints what its document declares and, if the
  target does not exist, says so instead of inventing a series. `PUT` saves (it
  accepts both the `blocks` object and the flat `shortcuts`/`links`/… tables,
  which are normalised inside), `DELETE` removes a non-standard page and
  `POST /api/workspace/{name}/reset` reapplies the app's declaration.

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
  cache.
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
