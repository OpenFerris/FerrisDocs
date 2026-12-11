---
title: Workflows
description: States and transitions with roles, conditions and required fields, on top of DocStatus.
---

A workflow adds business states to a submittable DocType. Whereas `docstatus` has
three fixed values, a workflow declares named states (`Draft`, `Pending`,
`Approved`, …) and the legal transitions between them. It is a **data** state
machine: conditions are interpreted, not evaluated as code.

## The definition

```rust
pub struct Workflow {
    pub name: String,
    pub doctype: String,
    pub initial_state: String,
    pub states: Vec<WorkflowState>,
    pub transitions: Vec<WorkflowTransition>,
}

pub struct WorkflowState {
    pub state: String,
    pub label: Option<String>,
    pub style: StateStyle,          // Default | Primary | Info | Success | Warning | Danger | Inverse
    pub doc_status: DocStatus,      // 0, 1 or 2
    pub allow_edit: Vec<String>,
    pub allowed_actions: Vec<String>,
    pub auto_assign: Option<String>,
}

pub struct WorkflowTransition {
    pub name: Option<String>,
    pub action: String,             // "Submit", "Approve", "Reject", …
    pub from_state: String,
    pub to_state: String,
    pub allowed_roles: Vec<String>, // empty = any role
    pub condition: Option<WorkflowCondition>,
    pub required_fields: Vec<String>,
    pub notify: bool,
}
```

Each state declares which `docstatus` it corresponds to. That connects the state
machine with the lifecycle: entering a state that declares `submitted` is what
makes the document submitted. `WorkflowCondition` is an equality (`field` +
`equals: Value`).

## Declaring it with `#[workflow]`

```rust
use ferris_macro::workflow;

#[workflow(
    doctype = "Invoice",
    name = "Invoice Approval",
    states = [
        { name = "Draft", doc_status = "draft" },
        { name = "Pending", style = "warning", doc_status = "draft",
          allow_edit = ["Billing Manager"] },
        { name = "Approved", style = "success", doc_status = "submitted" },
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

The macro generates `InvoiceApproval::register_workflow()` and a free helper
`register_invoice_approval_workflow()`; both call
`global_workflow_engine().register(workflow)`.

- `doctype` is required.
- `name` defaults to `"<doctype> Workflow"`.
- `initial_state` defaults to the first declared state.
- `doc_status` accepts `"submitted"`, `"cancelled"` and anything else as `draft`.
- `condition` uses the safe grammar `field == number|"text"|true`; there is no
  code evaluation.

## Registry

`WorkflowEngine` stores one workflow **per DocType** and the first registration
wins:

```rust
match workflows.entry(doctype) {
    Occupied(_) => Err(WorkflowError::AlreadyExists(doctype)),
    Vacant(slot) => { slot.insert(workflow); Ok(()) }
}
```

The check and the insertion happen under the same write guard, so two concurrent
registrations cannot both pass. Replacing a workflow is not supported: to change
it the process must be restarted.

`global_workflow_engine()` is a process-wide `LazyLock<WorkflowEngine>`, reachable
from any crate: the document engine consults it in `set_docstatus`.

## Enforcement

A workflow is not applied "only in the UI". When `set_docstatus` is about to move
the document:

```text
1. can_transition_to(target)          // la arista de DocStatus
2. enforce_workflow(ctx, doc, current, target)
3. permiso Submit | Cancel | Amend
```

`enforce_workflow` does the following. If the DocType has no registered workflow,
it does nothing: plain DocStatus is the whole rule. If it does, it computes the
source state (the document's `workflow_state` field if it exists and is not empty;
otherwise `initial_state`), maps the target to an action (`Submitted → "Submit"`,
`Cancelled → "Cancel"`, `Draft → "Amend"`), calls
`workflow.apply(from_state, action, user_roles, context)` and checks that the
target state declares exactly the requested `doc_status`. If the workflow says
that transition lands in draft, it cannot be used to submit the document.

The condition context is the whole document, so `amount == 0` compares against the
stored value.

:::caution[The source state is the `workflow_state` field]
`set_docstatus` **does not write** `workflow_state`. If your workflow does not
update that field (for example with an `OnSubmit` hook), the next transition will
start from `initial_state` again. This is the point where a workflow "gets stuck"
without the engine complaining.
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
there were none, `InvalidTransition`.

## Events

`WorkflowEngine::transition` (different from `apply`) applies the transition and
emits a `WorkflowEvent` to the `on_transition` listeners: `workflow`, `doctype`,
`action`, `from_state`, `to_state`, `notify`, `timestamp`. The listeners are
synchronous.

`set_docstatus` uses `apply`, not `transition`: a document transition does **not**
emit the event on its own. If you need to notify, do it in an `OnSubmit`/`OnCancel`
hook or call `transition` from your entry point.

## What it does not do

| Field | Real status |
|---|---|
| `allowed_actions` | Informational: what matters is the transitions. |
| `allow_edit` | Declared and transported; the engine does not enforce it. |
| `auto_assign` | Declared and transported; the engine assigns nothing. |
| `notify` | Only travels in the event; it sends nothing by itself. |

They are in the definition so that the Desk and a listener can use them, not
because the engine enforces them. A workflow with `allow_edit` does not block
editing on its own; the post-submit lock of
[DocStatus](/conceptos/docstatus/#bloqueo-post-submit) is what does that.

## Errors

| Error | When |
|---|---|
| `NotFound(doctype)` | There is no registered workflow for that DocType. |
| `NotFound(state)` | The target state does not exist in `states`. |
| `AlreadyExists(doctype)` | Second registration for the same DocType. |
| `InvalidTransition` | Nothing matches state + action + role, or the `doc_status` does not match. |
| `ConditionNotMet` | There was a candidate but the condition blocked it. |
| `RequiredField(field)` | A required field of the transition is missing. |

## When to use it

Approvals with different roles (the person who creates is not the one who
approves), documents with several states before being submitted, or any flow where
`draft → submitted` is too coarse. If the flow is linear and without roles,
`docstatus` is enough; if you need arbitrary logic, a workflow only understands
equalities and required fields, so that logic goes in a `Validate` hook, not in a
disguised condition.
