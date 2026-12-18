---
title: Index
description: The concepts of Ferris ordered by the question each one answers.
---

This section explains the vocabulary of the framework in the order it is needed.
It is not an alphabetical list: each page assumes the previous one.

## Modeling data

**[DocTypes](/conceptos/doctypes/)** — the modeling unit. What it declares, how it
is compiled with `#[doctype]`, how it is registered at runtime and how it relates
to its table.

**[Fields and fieldtypes](/conceptos/campos-y-fieldtypes/)** — the almost fifty
properties of a field and the 47 canonical fieldtypes, grouped by family. It
includes the canonical name and what the strict allowlist rejects.

**[Naming](/conceptos/naming/)** — how the `name`, which is the primary key, is
minted. The nine Frappe methods, Ferris's own `Series`, the Document Naming Rules
and the transactional counter.

## Lifecycle

**[DocStatus](/conceptos/docstatus/)** — `0/1/2`, the valid transitions and what
each one means in the database and in JSON.

**[Controllers and hooks](/conceptos/controladores/)** — the 20 `HookPoint`
variants, the global registry, priority and how an event is forwarded to a WASM
plugin.

**[Workflows](/conceptos/workflows/)** — states and transitions with roles,
conditions and required fields, on top of DocStatus.

## Access

**[Permissions](/conceptos/permisos/)** — `PermissionRule`/DocPerm, the policy
engine with deny-wins, `if_owner`, `permlevel`, `Custom DocPerm` and `ReadScope`.

## Extensions without recompiling

**[Virtual fields](/conceptos/campos-virtuales/)** — a field that is not persisted
and is computed on read.

**[Virtual DocTypes](/conceptos/doctypes-virtuales/)** — an entire DocType whose
rows live outside the document tables.

**[Actions, Links and Customize](/conceptos/actions-links-customize/)** — document,
collection, row and global actions, the Connections panel, Custom Fields,
Property Setters and the project's stance on scripts.

## Which page to open depending on the question

| If you are asking yourself… | Open |
|---|---|
| Where do I declare a field? | [DocTypes](/conceptos/doctypes/) |
| What field types exist? | [Fields and fieldtypes](/conceptos/campos-y-fieldtypes/) |
| Why is my document called `TASK-0042`? | [Naming](/conceptos/naming/) |
| Why can't I edit a submitted document? | [DocStatus](/conceptos/docstatus/) |
| Where do I put business logic? | [Controllers](/conceptos/controladores/) |
| How do I add an approval state? | [Workflows](/conceptos/workflows/) |
| Why can't a role see a document? | [Permissions](/conceptos/permisos/) |
| How do I add a field without recompiling? | [Actions, Links and Customize](/conceptos/actions-links-customize/) |

## Where to go next

If you have just arrived, the natural path is:

```text
DocTypes → Campos y fieldtypes → Naming → DocStatus → Controladores → Permisos
```

If what you want is to understand a complete write, jump to
[lifecycle](/arquitectura/ciclo-de-vida/) and
[the journey of an HTTP request](/arquitectura/peticion-http/).

:::tip[The rule that avoids almost every mistake]
If a screen needs a piece of data that is not in the metadata, the fix is to
extend the metadata —a field, a flag, an entry in the contract—, not to write the
data in the view. Everything else is derived.
:::
