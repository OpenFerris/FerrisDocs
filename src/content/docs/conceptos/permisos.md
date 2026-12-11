---
title: Permissions
description: DocPerm, the policy engine with deny-wins, the owner shortcut, field levels and the site customization layers.
---

There are three layers and it is worth not confusing them: **`PermissionRule`**
(the `DocPerm` row the app declares), the **installed policy** (`PolicyStatement`s
the engine evaluates on every check) and the **site customization**
(`Custom DocPerm`, which is merged over the rules before installing the policy and
before serving the metadata). They apply in that order: the declaration, the site
override and, with both, the policy that decides each request.

## The actions

```rust
pub enum Permission {
    Read, Write, Create, Delete, Submit, Cancel, Amend,
    Print, Email, Share, Report, Import, Export,
    SetUserPermissions, Manage,
}
```

`Permission::grants(action)` returns `true` if they are equal **or** if the
granted one is `Manage`. That is: in an installed policy, `Manage` means all of
them.

In a `DocPerm` **row**, by contrast, `check(Manage)` is equivalent to
`read && write && delete`. They are two different semantics: the translation of a
row into a policy iterates only the 14 rights of `DOC_RIGHTS` (`Manage` excluded),
so a three-right row never becomes a fourteen-right one.

## The `DocPerm` row

```rust
pub struct PermissionRule {
    pub role: String,
    pub read: bool, pub write: bool, pub create: bool, pub delete: bool,
    pub submit: bool, pub cancel: bool, pub amend: bool,
    pub print: bool, pub email: bool, pub share: bool, pub report: bool,
    pub import: bool, pub export: bool, pub set_user_permissions: bool,
    pub permlevel: u8, pub if_owner: bool, pub apply_to_all_doctypes: bool,
    pub custom_permissions: Vec<String>,
}
```

`Default` is all `false`: a rule that does not name a right grants nothing.

## From the row to the policy

`doc_type_policy(doctype, rules, caps)` translates each rule and also returns
those it **could not** represent, so the caller registers them instead of losing
them silently:

| Reason | Discarded rule |
|---|---|
| `Permlevel` | `permlevel != 0`. Levels are field permissions, not document ones; granting them as document rights would give access to every field. |
| `NoRole` | Empty role: it is not in anyone's role list. |
| `OwnerOnlyCreate` | `if_owner` whose only right was `create` (the owner does not apply to a document that does not exist yet). |
| `NoRights` | No right survived the capability filters. |

Capability filters are applied as "the right is not granted", not as a deny
(because a deny in this engine is a global veto): a non-submittable DocType loses
`submit`, one without `allow_import` loses `import` and one without `allow_export`
loses `export`. `set_user_permissions` does not depend on a DocType capability: it
delegates `User Permission` management without handing over the role matrix.

Shape of the resource, doubled on purpose because Ferris identifies a document in
two ways:

```text
Resource::new(doctype, "*")       // "can this role touch this DocType?"
Resource::new("doctype", doctype) // DocType-level probe (server, realtime)
```

A single one would only reach half the framework. In a rule with
`apply_to_all_doctypes`, both are replaced by `("*", "*")`. The `All` role is not
stored on every user: it translates to `Principal::everyone()`, which matches any
**authenticated** principal.

## Evaluation

```text
check_permission(user, resource, action)
  ├─ System Manager → true
  ├─ por cada principal (roles + el propio usuario + Everyone):
  │     cualquier Deny  → false
  │     algún Allow     → true
  └─ atajo de owner para Read | Write | Amend
```

Properties: **deny always wins** (a `Deny` from one role cancels the `Allow` from
another); **without a statement there is no access** (the default engine only
grants everything to `System Manager`, there is no global read for `Everyone`);
principals **include the user itself**, not only their roles, or a per-user policy
would be unreachable; and there is a **role hierarchy** (`role_hierarchy`),
consulted when comparing a principal of type `Role`.

## The owner shortcut

After the policy, if the action is `Read`, `Write` or `Amend` and
`resource.owner == user.id`, it is granted. Never for `Delete`, `Submit`,
`Cancel`, `Import`, `Export`, `Print`, `Email`, `Share`, `Report` or `Manage`.

The owner **always comes from the stored row**, never from the body. The engine
reads the `owner` column and passes it as `trusted_owner`; a `PUT` with
`{"owner": "<me>"}` is rejected with `400` before authorizing. Reading the owner
from the merged map would allow taking control of someone else's document and
persisting the change without a trace.

A Single has no owner shortcut: its single document is global and is authorized by
role only.

## `if_owner`

`DocPerm.if_owner` cannot be expressed with role + resource, because the resource
identifies the document owner, not the requester. It is represented with a
condition in the statement:

```rust
statement.with_condition("is_owner", Value::Bool(true))
```

`OWNER_CONDITION` is `"is_owner"`, and the check context fills it with
`owner == user.id && !owner.is_empty()`. A condition whose key is not in the
context **does not match**: the context must fill `is_owner` on every call, or
every conditioned rule becomes unreachable.

## Field levels (`permlevel`)

`permlevel` is a **field** permission level, not a document one, resolved by
`has_permlevel_access(rules, user, action, permlevel)`:

- `permlevel == 0` → the document: if the caller passed the document check, it
  passes this one.
- `permlevel > 0` → a `DocPerm` row is required with **that** `permlevel`, the
  requested right and one of the caller's roles (or `All`). Those rows can come
  from the declaration, from `tabCustomDocPerm` or from `tabDocPerm`; the Role
  Permission Manager writes to the last one and `effective_meta` merges it, so a
  level > 0 row created through API/CLI/UI really restricts the field.
- `System Manager` and `Administrator` reach every level.

Effects in the engine:

| Situation | What it does |
|---|---|
| Read-restricted field | `redact_read` **removes** it from the returned document. |
| Write-restricted field | `apply_field_permissions_write` **drops** it from the body; the stored value survives. |
| `Password` | Masked on every HTTP read, including System Manager. |
| `Secret` | Masked **always**; the plaintext only through `read_secret` in a server context. |
| Field with `mask` | Returned masked unless a role has the `mask` permission at that `permlevel` (`All` included). |

## `Custom DocPerm`

It is the site layer: the app brings its `DocPerm` rows, and a permissions edit
stores an override in `tabCustomDocPerm`. Two readers must agree or the Desk and
the engine would grant different things: `effective_meta` merges the overrides
into the metadata payload, and `install_policies_with_role_permissions` merges
them into the runtime policy. Both go through `merge_rules`, the only definition
of what an override means: without `select`, the row replaces the rule for the
same `(role, permlevel)`; with `select`, it replaces **all** the rules for that
role. A malformed `custom_permissions` is a serialization error, never a silent
empty grant.

## Visible modules and pages/reports per role

`User.allow_modules` is an optional JSON array. Empty means "all"; with values,
`/api/modules`, `/api/workspaces` and `/api/workspace/{name}` only return the pages
whose `Workspace.module` is in the list. It is a visibility filter, never an
authorization: the server still checks every document. `System Manager` and
`Administrator` keep the full view.

`Page` and `Report` are DocTypes with the normal `DocPerm` matrix, so the Role
Permission Manager already grants read access per role to a page. A stored report
adds `Report.allowed_roles` (JSON array): empty means `System Manager` only,
`All` opens it to every authenticated user and a list names the roles. The native
`/api/report/*` endpoints check that list and respond `403` before running
anything; the SQL and the script remain unpublished.

## Permission Type and custom_permissions {#permission-type-y-custom_permissions}

A `Permission Type` declares a right with its own name (`approve`, `verify`, …)
for a DocType. The **declaration** lives in `tabPermissionType`; the **assignment**
to roles lives in `Custom DocPerm.custom_permissions`, as a list of strings, and is
queried with `has_custom_permission(pool, user, doctype, perm_type)` or
`has_custom_permission_on(…, Some(owner), …)`.

The first one is DocType-level and therefore **ignores** `if_owner` rules (it
cannot know the owner). The second receives the owner and applies the full
semantics. `System Manager` returns `true` in both. Name comparison is by trimmed
text, because the type is defined by the app.

## `ReadScope`: which rows it can list

`Decision` answers for one resource; a list needs the answer **before** the first
row, because applying `LIMIT` before filtering would shorten the page and make
`total` count invisible rows.

```rust
pub enum ReadScope { All, Owner, PerRow, None }
```

`PermissionEngine::read_scope` analyzes the statements that could reach the
DocType: a `Deny` covering all rows → `None`; a universal `Allow` → `All`; any
partial allow/deny → `PerRow` (evaluated row by row, like `check`); and if there
is nothing universal → `Owner` (`WHERE owner = ?`), because the owner shortcut
grants read access to one's own rows.

A statement with a concrete `name`, or with a condition other than
`is_owner = true`, always falls into `PerRow`: there is no portable SQL expression
for it. Shared rows (`tab_share`) are loaded once per page as a set of names, not
with a query per row.

## Metadata vs installed policy

The Desk receives `DynPermissionRule`s to decide what to **offer**
(`DynMeta::offers_create`). That is an affordance rule, not an authorization one:
if it says `true` too often, the request ends in `403`. The real authorization is
decided by the engine with the **installed** policy, which is installed at startup
with `set_global_engine` before serving requests; a check before that sees the
default engine (System Manager only). The state is process-wide, so tests that
install their own engine must be serialized with each other.
