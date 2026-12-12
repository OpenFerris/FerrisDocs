---
title: Workflows
description: States and transitions with roles, conditions and required fields, on top of DocStatus.
---

A workflow adds business states to a submittable DocType. Whereas `docstatus` has
three fixed values, a workflow declares named states (`Draft`, `Pending`,
`Approved`, …) and the legal transitions between them. It is a **data** state
machine: conditions are interpreted, never evaluated as code.

A `Workflow` is itself a **DocType** of the framework (table `tabWorkflow`, with
child tables `tabWorkflow State` and `tabWorkflow Transition`, plus the
`Workflow Capability` catalogue). The database is the source of truth; the
process-wide engine keeps an in-memory cache that is rebuilt from those rows.

## The definition

```rust
pub struct Workflow {
    pub name: String,
    pub doctype: String,          // the governed DocType
    pub initial_state: String,
    pub states: Vec<WorkflowState>,
    pub transitions: Vec<WorkflowTransition>,
}

pub struct WorkflowState {
    pub state: String,
    pub label: Option<String>,
    pub style: StateStyle,          // Default | Primary | Info | Success | Warning | Danger | Inverse
    pub doc_status: DocStatus,      // draft | submitted | cancelled
    pub allow_edit: Vec<String>,    // roles; empty = no state-level restriction
    pub allowed_actions: Vec<String>, // informational
    pub auto_assign: Option<String>,
    pub capabilities: Vec<String>,  // capability names from the catalogue
    pub color: Option<String>,      // CSS colour override
}

pub struct WorkflowTransition {
    pub name: Option<String>,
    pub action: String,             // "Submit", "Approve", "Reject", …
    pub label: Option<String>,
    pub from_state: String,
    pub to_state: String,
    pub allowed_roles: Vec<String>, // empty = any role
    pub condition: Option<WorkflowCondition>, // field == value
    pub required_fields: Vec<String>,
    pub notify: bool,
    pub capability: Option<String>, // defaults to the lowercased action
}
```

Each state declares which `docstatus` it corresponds to. That connects the state
machine with the lifecycle: entering a state that declares `submitted` is what
makes the document submitted. `WorkflowCondition` is an equality (`field` +
`equals: Value`).

A `Workflow` document (the row the engine reads) looks like this:

```json
{
  "name": "Invoice Approval",
  "doctype": "Invoice",
  "is_active": true,
  "initial_state": "Draft",
  "description": "Approval before submission.",
  "states": [
    { "state": "Draft", "label": "Draft", "doc_status": "draft", "style": "default",
      "capabilities": ["write", "delete", "rename", "submit", "print", "email", "share", "import", "export", "assign"] },
    { "state": "Pending", "label": "Pending approval", "doc_status": "draft", "style": "warning",
      "color": "#b7791f", "allow_edit": ["Billing Manager"],
      "capabilities": ["write", "print", "email", "share", "export", "assign"] },
    { "state": "Approved", "label": "Approved", "doc_status": "submitted", "style": "success",
      "color": "#2f855a",
      "capabilities": ["cancel", "print", "email", "share", "export", "assign"] },
    { "state": "Rejected", "label": "Rejected", "doc_status": "cancelled", "style": "danger",
      "capabilities": ["amend", "delete", "print", "email", "share", "export", "assign"] }
  ],
  "transitions": [
    { "action": "Submit", "label": "Submit", "from_state": "Draft", "to_state": "Pending",
      "allowed_roles": [], "capability": "submit", "notify": false },
    { "action": "Approve", "label": "Approve", "from_state": "Pending", "to_state": "Approved",
      "allowed_roles": ["Billing Manager"], "required_fields": ["approved_by"],
      "capability": "submit", "notify": true },
    { "action": "Reject", "label": "Reject", "from_state": "Pending", "to_state": "Rejected",
      "allowed_roles": ["Billing Manager"], "capability": "cancel", "notify": true }
  ]
}
```

`color` overrides the style colour in the Desk badge; `label` is the human text
shown for the state and the transition.

## The three base states

A submittable DocType with no custom `Workflow` still gets one: the engine
generates a `base_workflow` with `Draft`, `Submitted` and `Cancelled` and their
fixed capabilities:

| State | `doc_status` | Capabilities |
|---|---|---|
| `Draft` | draft | `write`, `delete`, `rename`, `submit`, `print`, `email`, `share`, `import`, `export`, `assign` |
| `Submitted` | submitted | `cancel`, `print`, `email`, `share`, `export`, `assign` |
| `Cancelled` | cancelled | `amend`, `delete`, `print`, `email`, `share`, `export`, `assign` |

A custom `Workflow` replaces this base set for its DocType. The initial state must
be `Draft` (see validation below).

## Capabilities

Capabilities are a **second gate**, never a replacement for `DocPerm`. A state
advertises what the document can do while it is in that state; the engine checks
the capability against the current state before the action. The base blocks of
`docstatus` are absolute and are never overridden by a capability: a submitted
document cannot be deleted or edited even if a custom state declares `delete` or
`write`, and a cancelled document cannot be submitted.

The engine enforces these capabilities directly:

| Capability | Enforced by |
|---|---|
| `write` | update body: when the state lacks `write`, only `workflow_state` and `allow_on_submit` fields on a submitted row can change |
| `delete` | delete |
| `rename` | rename |
| `submit`, `cancel`, `amend` | `docstatus` transition through `enforce_workflow` |

The remaining base capabilities (`print`, `email`, `share`, `import`, `export`,
`assign`, `create`) are declared and transported: the Desk and rules use them,
but they are not hard blocks in the engine. Custom capabilities (anything else,
usually `action` or `info` kinds) are likewise available to conditions and
actions through `__cap_<name>` and through the Desk, but the engine does not know
their semantics.

`read` is **not** a workflow capability. Visibility and field-level access stay
with `DocPerm`/`User Permission`; a workflow state never grants or revokes read.

Rules can use the capability facts `__cap_write`, `__cap_delete`, … as boolean
values in `depends_on`/`mandatory_depends_on`/`read_only_depends_on` expressions.
The Desk paints the badge, the body editability and the available actions from
the same list.

## Declaring it with `#[workflow]`

```rust
use ferris_macro::workflow;

#[workflow(
    doctype = "Invoice",
    name = "Invoice Approval",
    states = [
        { name = "Draft", doc_status = "draft",
          capabilities = ["write", "submit", "delete"] },
        { name = "Pending", style = "warning", doc_status = "draft",
          allow_edit = ["Billing Manager"], capabilities = ["write"] },
        { name = "Approved", style = "success", doc_status = "submitted",
          capabilities = ["cancel"] },
        { name = "Rejected", style = "danger", doc_status = "cancelled" },
    ],
    transitions = [
        { action = "Submit", from_state = "Draft", to_state = "Pending" },
        { action = "Approve", from_state = "Pending", to_state = "Approved",
          allowed_roles = ["Billing Manager"], required_fields = ["approved_by"],
          notify = true },
        { action = "Reject", from_state = "Pending", to_state = "Rejected",
          allowed_roles = ["Billing Manager"] },
    ]
)]
pub struct InvoiceApproval;
```

The macro generates a free helper `sync_invoice_approval_workflow(db)` and an
associated method `InvoiceApproval::sync_workflow(db)`. Both build the definition
and persist it through `ferris_document::save_workflow`, which writes the
`Workflow` row (and its child rows) and **reloads** the process-wide engine. There
is no in-memory registration: the database is the source of truth.

- `doctype` is required.
- `name` defaults to `"<doctype> Workflow"`.
- `initial_state` defaults to the first declared state.
- `doc_status` accepts `"submitted"`, `"cancelled"` and anything else as `draft`.
- `condition` uses the safe grammar `field == number|"text"|true`; there is no
  code evaluation.
- `color`, `label` and `capability` are supported on states and transitions.

Call `sync_workflow(db)` during boot or in a migration so the definition reaches
the `tabWorkflow` table; the engine cache is rebuilt by `save_workflow`.

## Declaring it from an app

A WASM app declares its workflows as durable metadata inside its world, as
**fixtures of the `Workflow` DocType** — not as a `workflows` folder:

```text
plugins/<app>/
  doctypes/Invoice.json
  fixtures/workflows.json
```

`fixtures/workflows.json` is a grouped fixture (see the note below):

```json
{
  "doctype": "Workflow",
  "mode": "upsert",
  "records": [
    {
      "name": "Invoice Approval",
      "doctype": "Invoice",
      "is_active": true,
      "initial_state": "Draft",
      "states": [
        { "state": "Draft", "doc_status": "draft",
          "capabilities": ["write", "delete", "submit", "print", "email", "share", "export"] },
        { "state": "Pending", "style": "warning", "doc_status": "draft",
          "capabilities": ["write", "print", "email", "share", "export"] },
        { "state": "Approved", "style": "success", "doc_status": "submitted",
          "capabilities": ["cancel", "print", "email", "share", "export"] }
      ],
      "transitions": [
        { "action": "Submit", "from_state": "Draft", "to_state": "Pending",
          "capability": "submit" },
        {
          "action": "Approve",
          "from_state": "Pending",
          "to_state": "Approved",
          "allowed_roles": ["Billing Manager"],
          "required_fields": ["approved_by"],
          "capability": "submit",
          "notify": true
        }
      ]
    }
  ]
}
```

The `doctype` field inside each record is the **governed** DocType (here
`Invoice`), not the fixture's DocType. The host applies the bundle in the usual
order (`doctypes/`, `customizations/`, `fixtures/`, …); the `Workflow` rows are
created/updated like any other fixture. The governed `doctype` must be declared
by the same app or already registered. There is **one active `Workflow` per
DocType**; two active rows for the same DocType make the reload fail instead of
picking one silently. Fixtures use the normal `create`/`upsert` semantics: an
`upsert` updates the row with the same `name`, a `create` leaves an existing row
alone, and removing a fixture does not delete a row. The native `#[workflow]`
path writes the same kind of row through `save_workflow`.

If the workflow uses a **custom capability** (anything outside the seeded
`write`/`delete`/`rename`/`submit`/`cancel`/`amend`/`print`/`email`/`share`/
`import`/`export`/`assign` set), declare it as a `Workflow Capability` fixture in
a file that sorts before the workflow file. The fixture loader applies files in
name order, and the `capabilities` field is a link to that catalogue.

:::caution[Workflow fixtures must be grouped]
Every `Workflow` row carries its own `doctype` field (the DocType it governs),
which collides with the `doctype` discriminator a flat fixture uses to say which
table the rows belong to. Therefore `Workflow` fixtures **must** use the grouped
form `{ "doctype": "Workflow", "records": [ … ] }` (or `{ "doctype": "Workflow", "mode": "upsert", "records": [ … ] }`). The flat array form is not
valid for `Workflow`.
:::

## Order of application, cache and validation

- Fixtures (including `Workflow` rows) are applied at boot (`serve`), on
  `ferris migrate` and on `ferris site install-app`; `ferris dev` does not
  reapply the metadata on every component reload. The host parses and validates
  the whole bundle before applying anything.
- `save_workflow` writes the row and calls `reload`, which rebuilds the
  process-wide engine from `tabWorkflow`: active rows become workflows, inactive
  ones are skipped, and submittable DocTypes without their own workflow keep
  their generated base workflow. The cache is never edited directly.
- A `Workflow` definition is validated before it reaches the engine: non-empty
  name/doctype/initial state, at least one state, no duplicate states, the
  initial state must be a draft, every transition must reference declared
  states, non-empty capability entries, non-empty condition field, non-empty
  required fields, non-empty capability on a transition.
- Insert validation: a document is always created as a draft. An insert may name
  the workflow's initial state, or a draft state reachable from it by a declared
  transition; a state declaring `submitted` or `cancelled` is refused. When the
  body omits `workflow_state`, the engine stores the workflow's initial state so
  the list and the form agree. A DocType with no workflow refuses
  `workflow_state` on insert and update alike.
- Update validation: `workflow_state` in the body is treated as a request to
  take a declared transition from the stored state. The engine validates role,
  condition, required fields and target; the persisted value is the transition's
  resulting state, never the raw string. Re-sending the current state is a
  no-op.

## Registry

The process-wide `WorkflowEngine` holds one workflow per DocType. It is a **cache**,
not the source of truth: `reload` rebuilds it from `tabWorkflow`. Native
`#[workflow]` definitions also persist to `Workflow` rows (`save_workflow`), so
there is no parallel in-memory registration path. Duplicate active rows for one
DocType are a reload error.

`global_workflow_engine()` is reachable from any crate; the document engine
consults it in `set_docstatus`, in update/delete/rename/amend and in the rules
that resolve `__cap_*`.

## Enforcement

A workflow is not applied "only in the UI". When `set_docstatus` is about to move
the document:

```text
1. DocStatus::can_transition_to(target)        // the DocStatus edge
2. enforce_workflow(ctx, doc, current, target) // the workflow edge + capability
3. permission Submit | Cancel | Amend           // DocPerm
```

`enforce_workflow` does the following. If the DocType has no workflow, it does
nothing: plain DocStatus is the whole rule. Otherwise it computes the source
state (the document's `workflow_state` field if present and non-empty;
otherwise `initial_state`), checks that the source state allows the base
capability (`submit`/`cancel`/`amend`), maps the target to an action
(`Submitted → "Submit"`, `Cancelled → "Cancel"`, `Draft → "Amend"`), calls
`workflow.apply(from_state, action, user_roles, context)` and checks that the
target state declares exactly the requested `doc_status`. If the workflow says
that transition lands in draft, it cannot be used to submit the document.

The condition context is the whole document, so `amount == 0` compares against
the stored value.

:::caution[The source state is the `workflow_state` field]
`set_docstatus` **does not write** `workflow_state` on its own except through the
outcome returned by `enforce_workflow`; an update that moves `workflow_state`
persists the resulting state. If your workflow does not move the field (for
example with an `OnSubmit` hook), the next transition will start from
`initial_state` again. This is where a workflow "gets stuck" without the engine
complaining.
:::

## `apply`

```rust
pub fn apply(
    &self, from_state: &str, action: &str, roles: &[String],
    context: &HashMap<String, Value>,
) -> Result<TransitionOutcome>
```

It walks the transitions and keeps the first one matching state, action and role
(empty `allowed_roles` = any role). Then:

- if the condition is not met, it marks `blocked_by_condition` and keeps looking;
- with a valid candidate, it checks `required_fields`: each one must exist and be
  non-null, or `WorkflowError::RequiredField`;
- it resolves the target state; if it does not exist, `WorkflowError::NotFound`;
- it returns `TransitionOutcome { state, doc_status }`.

If there were candidates but all were blocked, the error is `ConditionNotMet`; if
there were none, `InvalidTransition`. `apply_to(from, to_state, …)` is the same
evaluator keyed on the target state, used when an update names the destination
state instead of the action.

## Events

`WorkflowEngine::transition` applies the transition and emits a `WorkflowEvent`
to the `on_transition` listeners: `workflow`, `doctype`, `action`, `from_state`,
`to_state`, `notify`, `timestamp`. The listeners are synchronous.

`set_docstatus` uses `apply`, not `transition`: a document transition does **not**
emit the event on its own. The engine exposes `emit(doctype, from_state, outcome)`
so the write path can announce the change after it commits. If you need to
notify, do it in an `OnSubmit`/`OnCancel` hook or call `transition` from your
entry point.

## What it does not do

| Field | Real status |
|---|---|
| `allowed_actions` | Informational: what matters is the transitions. |
| `allow_edit` | Enforced on ordinary updates: a state with a non-empty list restricts edits to those roles; an empty list means no state-level restriction. It never overrides the base `docstatus` blocks. |
| `auto_assign` | Declared and transported; the engine assigns nothing. |
| `notify` | Only travels in the event; it sends nothing by itself. |

A workflow with `allow_edit` does not, on its own, block editing on a submitted
document: the post-submit lock of
[DocStatus](/conceptos/docstatus/#bloqueo-post-submit) is what does that.

## Desk behaviour

- The form shows a badge with the current state's `label`, `style` and `color`.
- Custom transitions appear as actions (buttons) the caller may trigger.
- The form body respects `write` (editable fields) and `allow_on_submit`.
- The list can show and filter by `workflow_state`.
- Rules (`depends_on`, `mandatory_depends_on`, `read_only_depends_on`) can use
  `workflow_state` and `__cap_*`.

## Errors

| Error | When |
|---|---|
| `NotFound(doctype)` | There is no workflow for that DocType. |
| `NotFound(state)` | The target state does not exist in `states`. |
| `AlreadyExists(doctype)` | Second registration for the same DocType (native or another app). |
| `InvalidTransition` | Nothing matches state + action + role, or the `doc_status` does not match. |
| `ConditionNotMet` | There was a candidate but the condition blocked it. |
| `RequiredField(field)` | A required field of the transition is missing. |
| `InvalidDefinition` | The `Workflow` definition failed validation. |

## When to use it

Approvals with different roles (the person who creates is not the one who
approves), documents with several states before being submitted, or any flow where
`draft → submitted` is too coarse. If the flow is linear and without roles,
`docstatus` is enough; if you need arbitrary logic, a workflow only understands
equalities and required fields, so that logic goes in a `Validate` hook, not in a
disguised condition.