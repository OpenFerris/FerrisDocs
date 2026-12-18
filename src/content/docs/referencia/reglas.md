---
title: Metadata rules
description: The depends_on, mandatory_depends_on, read_only_depends_on and collapsible_depends_on language, with the Desk's fail-open policy and the engine's fail-closed one.
---

A metadata condition (`depends_on`, `mandatory_depends_on`,
`read_only_depends_on`, `collapsible_depends_on`, a tour's `next_condition`) is
a small subset of JavaScript, evaluated in Rust. There is no `eval`, no
`new Function`, no JavaScript interpreter: a person writing metadata
does not write executable code.

The grammar lives in `ferris-schema::rules` and is shared by the Desk and the engine. There is
**one grammar and two policies**: the Desk fails open, the server fails
closed.

## What it accepts

- references to document fields: `estado`, or `doc.estado`;
- `parent.<field>` in a child table row whose context brings the parent
  document;
- `__islocal` (the document has no stored row) and `__unsaved` (it is new or
  has unsaved changes), standalone or as `doc.__islocal`;
- text literals (`'abierta'`, `"abierta"`), number, `true`/`false`/`null`
  (and Python's `True`/`False`/`None`);
- lists (`('a', 'b')`, `['a', 'b']`) and membership (`in`, `not in`);
- `==`/`===`, `!=`/`!==`, `>`, `<`, `>=`, `<=`, `&&`, `||`, `!` (and `and`, `or`,
  `not`), parentheses and a unary minus;
- member access on a resolved value: `.length` on lists and text, and
  `.includes(x)` on lists and text — `doc.items.length`,
  `doc.estado.includes("abierta")`;
- an optional `eval:` prefix.

Dots **are** member access: a field name cannot contain them. An
unknown field resolves as an empty string (falsy), just like an
`undefined` value in JavaScript; an empty expression is `true`.

```text
estado == "abierta" && doc.prioridad === "Alta"
doc.items.length > 0
doc.etiquetas.includes("urgente")
__islocal || estado != "cerrada"
parent.pais == "ES"
```

## What it rejects

Any other construction is a typed error, **never a silent `false`**:

- a member other than `.length` or `.includes(...)`;
- `doc.field.other` or `parent` without a field;
- arithmetic (`a + b`), function calls and arbitrary methods;
- `__islocal`, `__unsaved` or `parent.x` when the context does not provide that datum.

The message names the position in the original expression, to find the typo.

## The two policies

| Context | If the expression is not understood |
|---|---|
| Desk (visibility, apparent mandatory) | **fail-open**: the field is shown |
| Engine (validation on write) | **fail-closed**: `validation-failed` |

The Desk cannot hide a control the user needs to save the
form because of a typo in the metadata. The server cannot disable a
`mandatory_depends_on` or `read_only_depends_on` rule because the expression is
wrong: that would turn a typo into a validation gap. That is why the engine
rejects the write with a message that names the field and the expression.

`depends_on` is visibility and is **not** consulted on write over REST: a
direct write does not skip `reqd` or `mandatory_depends_on`, but it is not
required that the field was visible.

### `parent.` on the server

The engine validates the whole parent document, not each child row separately, so
its context has no parent document to bind `parent.<field>` to. A server
condition that uses `parent.` is `Unsupported` and fails the write. The
Desk, which does edit the row with its parent in view, evaluates it. For a write
rule, use a field of the document itself or a `Server Script`.

### `__islocal` and `__unsaved`

The Desk provides them when it knows the form state. The engine **does not** provide
the unsaved-changes flag of a form, so a server condition that depends on
`__unsaved` is a typed error. `__islocal` can be
expressed on the server with the presence of the row; if the condition is for
writing, prefer a field check.

## Where it is evaluated

| Place | What it consumes |
|---|---|
| Desk form | `depends_on`, `read_only_depends_on`, `collapsible_depends_on`, `mandatory_depends_on` (painting), a tour's `next_condition` |
| Document engine | `mandatory_depends_on`, `read_only_depends_on` on write |
| `Form Tour` | `next_condition` with `evaluate_strict`: a tour does not advance if the condition is not understood |

The condition does not change the DocType shape or its permissions: the server keeps
reauthorizing every write and the Desk only paints `ViewState`.

An action (`requires`, `visible_if`, `enabled_if`) uses the same grammar with
its own facts —`roles`, `custom_permissions`, `can_write`, `selection_count`,
`page`, …— and the same policy: the Desk fails open when painting and the server
fails closed (`403` for `requires`, `409` for the other two). The list of
facts is in
[Actions, Links and Customize](/conceptos/actions-links-customize/#reglas-y-autoridad).

## Testing a rule

```bash
# the server validates it on save; an error names the field and the expression
curl -s -b cookies.txt -X POST http://localhost:8000/api/resource/Tarea \
  -H 'Content-Type: application/json' \
  -d '{"estado":"abierta"}'
```

If the Desk shows a field that should be hidden, check the expression in the
DocType form (or in the `Custom Field`/`Property Setter` row). If the
server rejects a write the Desk allowed, the rule uses `parent.` or
`__unsaved` in a context that does not have them, or it has a typo. The
`validation-failed` message includes the expression and the position.
