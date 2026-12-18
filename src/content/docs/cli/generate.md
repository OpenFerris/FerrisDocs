---
title: ferris generate
description: The artifacts the CLI generates —WIT, schema.json, TypeScript types and Typst templates—, where it writes them and what it cannot generate.
---

`ferris generate` writes **derived** artifacts into the project. Every generator
is real: there is no "generated" that consists of writing nothing.

```bash
ferris generate [-w WHAT] [-o OUT_DIR] [--force]
```

| Flag | Default | Effect |
|---|---|---|
| `-w`, `--what <WHAT>` | `all` | What to generate: `all`, `schema`, `api`, `models`, `routes`, `typescript`, `wit`, `templates`. |
| `-o`, `--out-dir <DIR>` | `.` | Root where the outputs are written. |
| `--force` | off | Overwrites existing files. |

`--out-dir` is relative to the project directory (the one `--dir` sets).

## Outputs by value

| `--what` | Writes | Source |
|---|---|---|
| `wit` | `<out>/wit/ferris.wit` | The framework's WIT. |
| `schema` | `<out>/config/schema.json` | The process's DocType registry. |
| `typescript` | `<out>/web/src/types/generated.ts` | The same registry. |
| `templates` | `<out>/templates/print/<stem>.typ` | The bundled Typst templates. |
| `all` | `wit`, then `templates`, `schema` and `typescript`. | — |

### `wit`

Copies `ferris-wasm/wit/ferris.wit` from the framework root. If it cannot find
it, the error says where it looked and suggests `FERRIS_HOME`. This is how to
refresh a project's contract after updating the framework; the generated file
must remain identical to the framework's, because the guest is compiled against
it.

### `schema`

Writes a JSON document with this shape:

```json
{
  "format": "ferris-schema",
  "version": 1,
  "doctypes": []
}
```

Each DocType includes name, module, description, `naming_series`, workflow,
flags (`is_submittable`, `is_tree`, `is_single`, `is_child_table`,
`track_changes`, `allow_rename`, `allow_copy`, `allow_delete`, `allow_print`,
`allow_email`, `allow_attach`) and its fields with `fieldname`, `label`,
`fieldtype`, `options`, `default`, `reqd`, `read_only`, `hidden`, `depends_on`,
`description`, `in_list_view`, `in_standard_filter`, `in_global_search`,
`unique`, `search_index`, `permlevel`, `print_hide` and `report_hide`.

### `typescript`

Writes interfaces with the standard fields (`name`, `owner`, `creation`,
`modified`, `modified_by`, `docstatus`) plus the DocType's own. The type is
inferred from the fieldtype: `Check` → `boolean`; `Int`, `Float`, `Currency`,
`Percent`, `Rating` and `Duration` → `number`; `Table`, `JSON` and
`Geolocation` → `Record<string, unknown>`; the rest → `string`. A required
field (`reqd`) does not carry `?`.

### `templates`

Writes one `.typ` template per template bundled in `ferris-print`
(`BUILTIN_TEMPLATES`) under `templates/print/`. Without `--force` it refuses to
overwrite as soon as it finds an existing file; template files earlier than that
one in the list order may already have been written.

### `api`, `models`, `routes`

These three are **not** generated and the command says so with an explicit error
(the text names the requested value; this is the one for `api`):

```text
Cannot generate API routes from the CLI. Ferris apps are WIT/WASM components:
doctypes are declared in the app (wit/ferris.wit) and registered inside the host
runtime at load time, so the CLI process has no doctype registry to generate
from.
```

A Ferris app has no Rust models or routes the CLI could derive: the DocType is
declared in the guest's descriptor and the host registers it when it loads the
component.

## The registry in the CLI process

`schema` and `typescript` read the global DocType registry. The CLI does **not**
load the framework catalogue or the apps' DocTypes: that happens when the server
boots (`serve`, `run`, `dev`) and in `doctor`. If the registry is empty, the
command warns (`doctype registry is empty in the CLI process…`) and writes the
file anyway, with an empty list and a comment explaining it.

That is why these two generators are good for dumping what the process knows,
not for discovering the metadata of a running app; for that there is the
server's metadata API.

## Examples

```bash
# everything generatable
ferris generate

# refresh the WIT contract after updating the framework
ferris generate --what wit --force

# schema and types into an artifacts folder
ferris generate --what schema --out-dir build/gen
ferris generate --what typescript --out-dir build/gen

# print templates in the project
ferris generate --what templates
```

:::caution Without `--force` nothing is overwritten
Each output checks its path before writing. An existing file produces
`<path> already exists. Pass --force to overwrite.` and leaves the original
intact.
:::

:::tip WIT and contract
`ferris generate --what wit` and the `wit/ferris.wit` that `ferris new` writes
come from the same source. If you update the framework, regenerate the WIT and
rebuild the app; the contract is the boundary between guest and host. See
[the WIT contract](/apps/wit/).
:::
