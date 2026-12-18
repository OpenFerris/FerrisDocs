---
title: Included DocTypes
description: "Catalogue by module of the DocTypes the framework declares: metadata, data, Desk, identity, verticals and system."
---

The framework registers its own DocTypes as data: each one lives in a crate
and is declared with `DoctypeMeta`, so the Desk can list them without a hardcoded
table. The **module** is the Desk section it belongs to.

This page groups by family. It does not list fields: for that, the source is
`GET /api/doctype/meta/{doctype}`. The exception is the shared schema of
`DocType Action` and `Widget Param`, summarized below because both the
Desk and the apps use it.

## Build — metadata and schema tools

| DocType | What for |
|---|---|
| `DocType` | The stored form of the schema registry: one row per DocType, with the full `meta_json` |
| `DocField` | Field of a DocType (child table of `DocType`) |
| `Customize Form` | Per-form customization switch |
| `Custom Field` | Field added at runtime |
| `Property Setter` | Overrides a property of a field or DocType, including `insert_after` |
| `Custom DocPerm` | Site-specific permission rule, on top of the declared one |
| `Custom Translation` | Translation that overrides the one from a file |
| `DocType Action` | Document, collection, row and global actions: placement, rules, parameters and result |
| `DocType Link` | Connections panel links, including the child-table ones |
| `Permission Type` | Declares action rights such as `approve` |
| `Module Def` | Module with which an app groups its DocTypes |
| `Global Search Settings` (Single) | Enables global search and its `max_results` |
| `Client Script` / `Server Script` | Stored scripts: `Client Script` stores JavaScript in `script` for the Desk to load; `Server Script` stores Rhai in `script` and declares `script_name`, `script_type` (`DocType Event`/`API`), `event_type` and `reference_doctype` |
| `Navbar Settings` (Single) | Announcement, help link and bar logo |
| `Report` | Saved report: a `Query Report` stores SQL in `query`; a `Script Report` stores Rhai in `script` with read-only `query(sql)`; `allowed_roles` (JSON array) gates the native endpoints |
| `Dashboard` / `Dashboard Widget` | Dashboard and its cards |
| `Widget` / `Widget Param` | Desk widget (custom element) and the parameter schema it shares with `DocType Action` |
| `Kanban Board`, `Calendar View`, `List Filter`, `Page` | Saved views and pages |
| `Dashboard Chart`, `Number Card`, `Custom HTML Block` | Definitions used by dashboards (charts, number cards and custom HTML blocks) |
| `DocType Layout` | Form layout referenced by `Workspace Link` |
| `Module Onboarding` | Onboarding flow referenced by `Workspace` |
| `Workspace` + `Workspace Link` + `Workspace Default Link` | Desk navigation and its links. A workspace keeps identity, roles, `links` and `default_links`; it no longer carries shortcuts/charts/number cards/quick lists/custom blocks and gains `dashboard` (the id of its native dashboard). `Workspace Link` admits `link_type=URL` with a `url` column, `filters` (JSON) and `roles` (a `Table MultiSelect` that limits the link to those roles). `Workspace Default Link` maps a `role` to the link the workspace opens on entry (`link` = a workspace link target or `dashboard`) |
| `Domain` | Domain a workspace or shortcut is restricted to |
| `Country`, `Currency`, `Language`, `Translation` | GEO data (`GEO` module) |

:::note[Code versus data]
`DocType` and `DocField` are normal DocTypes, but their content is synced
from the compiled registry (`DoctypeStore`). Editing the table by hand does not change
the schema the engine uses.
:::

### Actions and parameters: a shared schema

The source of each field is `GET /api/doctype/meta/{doctype}`; here only the ones a
reader needs to understand the row are grouped:

| Group | Fields |
|---|---|
| Destination | `document_type`, `context` (`Document`, `Collection`, `Document + Collection`, `Global`), `target` (`Document`, `Selection`, `Query`, `None`) |
| Execution | `action_type` (`Server Action`, `Route`, `Widget`), `action` (method, route or `app/widget`) |
| Presentation | `label`, `placement` (`Menu`, `Toolbar`, `Primary`, `Button`), `group`, `order`, `icon`, `variant`, `description`, `row_action`, `hidden` |
| Rules and result | `requires`, `visible_if`, `enabled_if`, `show_disabled`, `confirm`, `confirm_message`, `success_message`, `refresh`, `result_view` |
| Ownership | `app`, `managed` |

`params` is a **`Widget Param`** child table, the same one used by
`Dashboard Widget.params`; `parenttype` separates the two. The row declares
`param_name`, `label`, `value_type`, `default`, `options` (JSON array),
`required`, `description`, `group`, `placeholder`, `depends_on`, `read_only` and
`hidden`. The contract and the execution are in
[Actions, Links and Customize](/conceptos/actions-links-customize/#doctype-action).

## Data — import, export and naming

| DocType | What for |
|---|---|
| `Document Naming Rule` / `Document Naming Rule Condition` | Renaming rules by condition |
| `Document Naming Settings` (Single) | Global naming settings |

Import, export and bulk update are actions, not
documents: they live in `POST /api/data/import/{doctype}`,
`GET /api/data/export/{doctype}` and `POST /api/data/bulk-update/{doctype}`, with
`POST /api/data/export/{doctype}` and `as_job: true` for large batches.

## Desk — notifications, panels and collaboration

| DocType | What for |
|---|---|
| `Notification` | In-app notification for a user |
| `Notification Settings` | The user's notification preferences |
| `Event` | Activity feed event |
| `Desk Layout`, `Dashboard Layout`, `Dashboard Settings` | Icon positions, per-dashboard layout and global style |
| `Desired State` | Configuration published per entity for edge agents |
| `ToDo` | Quick task associated with a document |
| `Tag` | Label; `Tag Link` is its internal join table |

## Users — identity and permissions

| DocType | What for |
|---|---|
| `User` | Account: email, username, roles, MFA, status, Desk preferences and `allow_modules` (whitelist of visible modules) |
| `Role`, `Has Role`, `User Type` | Role model. `Has Role` is the child table of `Workspace.roles`; the effective authority is `User.roles` and `User.allow_modules`. `Role Profile` and `Module Profile` were retired because they duplicated those fields |
| `User Group` | Grouping of users |
| `User Permission` | Per-user restrictions |
| `DocPerm` / `Custom DocPerm` | Rights per role and DocType, with `permlevel`, `set_user_permissions` and custom types (the second overrides the first) |
| `API Key` | `Authorization: token <key>:<secret>` key |
| `Activity Log`, `Access Log` | Log of actions and accesses |
| `Audit Event` | Append-only evidence of committed writes: actor, app, DocType, document, action and `request_id`/`job_id`; the host writes it and its only read rule is `System Manager` |
| `User Invitation` | Pending invitation |

The permission diagnosis ("who sees what", the role builder and the
per-page permissions) comes from the permissions panel and its endpoints; it is not stored
as a report DocType.

## Email — mail

| DocType | What for |
|---|---|
| `Email Account` | SMTP/IMAP account with TLS/STARTTLS |
| `Inbound Email` | Message received over IMAP: headers, bodies, source and status |
| `Email Domain` | Sending domain |
| `Email Queue` | Outbound queue |
| `Email Template` | Reusable template |
| `Email Settings` (Single) | Hub settings |
| `Email Group` | Recipient list |
| `Communication` | Message linked to a document |
| `Auto Email Report` | Report sent by email (`Integrations` module) |

## Printing — print

| DocType | What for |
|---|---|
| `Print Format` | Template of a DocType: engine (`Jinja`/`Typst`), source, parameters, sample data and page geometry |
| `Print Settings` (Single) | Page fallback for the formats |

## File — files

| DocType | What for |
|---|---|
| `File` | Metadata of a stored file; the binary lives in the backend |

## Integrations — integrations and automation

| DocType | What for |
|---|---|
| `Webhook` | HTTP dispatch on document events |
| `OAuth Client` / `OAuth Provider` / `Connected App` / `Social Login Key` | Outbound OAuth and SSO |
| `LDAP Settings` | LDAP directory |
| `Google Settings`, `Google Calendar`, `Google Contacts` | Google integration |
| `Push Notification` | Queued in-app notification, with retries and backoff |
| `Automation Flow` / `Automation Trigger Queue` | Declarative automation and its queue |
| `Reminder`, `Milestone`, `Assignment Rule`, `Auto Repeat` | Reminders, milestones and automatic assignment/recurrence |

## Website

| DocType | What for |
|---|---|
| `Website Settings` (Single) | Title, home page and site settings |
| `Website Theme`, `Website Script` | Site theme and scripts |
| `Web Page`, `Web Form` | Public page and signup form with raw `html`, `javascript` and `css`; `Web Page` also declares `published_on`, `template` and `meta_image` (currently with no reader on the server); no generated fields or builder |

## System — operation

| DocType | What for |
|---|---|
| `System Settings` (Single) | Installation switches |
| `Error Log`, `API Request Log`, `View Log`, `Path Log`, `SMS Log` | Diagnosis and traces; `SMS Log` records each delivery of the `sms` channel |
| `Version` | Change history of a document (timeline) |
| `RQ Job`, `RQ Worker`, `Scheduled Job Type`, `Scheduled Job Log` | Queue and scheduler |

:::caution[The catalogue depends on the features]
`Email*` only exists if `email` was compiled, `Print*` with `print`, and so on for each
vertical. A DocType missing from
`GET /api/doctype/meta/…` may mean "feature turned off", not "does not exist in
Ferris".
:::
