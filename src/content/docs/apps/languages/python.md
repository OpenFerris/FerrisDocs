---
title: Python
description: componentize-py from the WIT to app.wasm, with bindings, an example describe and handler and the runtime import limitation.
---

Python is the fastest path if the team already writes Python and the logic does
not depend on performance. The component carries a CPython interpreter inside, so
it weighs more than a Rust one; in exchange, there is no new language to learn.

## Requirements

- Python 3.10 or higher, with `pip`;
- `componentize-py`;
- `wasm-tools` to validate (recommended).

```bash
pip install componentize-py
```

## Structure

```text
mi-app/
  wit/
    ferris.wit
  mi_app.py          # your implementation
  app.wasm           # output
```

`-d wit` points to the directory containing `ferris.wit`; the world is selected
with `-w ferris-app`.

## Bindings

```bash
componentize-py -d wit -w ferris-app bindings mi_app_bindings
```

It generates a `wit` package with the contract's types and the export classes
inside `mi_app_bindings/`. It serves two purposes: your editor autocompletes and
you can read the exact type names.

At `componentize` time, `componentize-py` provides that `wit` module to the code;
that is why the app module can `import wit` without copying anything by hand.

## A `describe()` and a handler

```python
import json
import wit
from componentize_py_types import Ok, Err


@wit.guest
class App(wit.WorldExports):
    async def describe(self):
        # The descriptor is the specific capabilities, a flat list
        # of declarations and the app's version.
        return Ok(wit.Descriptor(
            capabilities=[],
            declarations=[],
            version="0.1.0",
        ))

    async def doctype_event(self, event, doctype, name, data):
        if event == "validate" and doctype == "Nota":
            doc = json.loads(data)
            if not doc.get("titulo", "").strip():
                return Err(
                    wit.Error_ValidationFailed("the title is required")
                )
        return Ok(None)

    async def handle_request(self, route_id, req):
        if route_id != "app":
            return Err(wit.Error_NotFound(route_id))
        # `req.body` arrives as a stream: read it before answering.
        # `Response.body` is also a `stream<u8>`; the concrete helper is
        # fixed by the bindings package, not by this example.
        return Ok(wit.Response(
            status=200,
            headers=[("content-type", "application/json")],
            body=wit.stream(b'{"ok": true}'),
        ))
```

The constructor names (`Error_ValidationFailed`, `Error_NotFound`) and the record
names come from the generated module. If your `componentize-py` version writes
them differently, the `bindings` package is the reference, not this example. The
same holds for `wit.stream`: it illustrates the `stream<u8>` constructor your
binding exposes.

A `result` is returned as `Ok(value)` or `Err(variant)`. In `doctype_event` and in
the exports that return `result<_, error>`, success is `Ok(None)`.

Since the `0.5.0` contract, the nine exports **and** the 62 imported functions are
`async func`: declare the methods as `async def` and await every host call with
`await`. The `request`/`response` bodies are `stream<u8>`; outbound HTTP stays as
`list<u8>`.

## The descriptor

`describe()` returns the `descriptor` record with three fields: `capabilities`
(only the specific ones you need), `declarations` and `version`.

A minimal descriptor declares runtime surfaces such as `locale`, `asset` or
`subscription`. Routes (`Route`) and methods (`Method`), like folders,
workspaces, form views, widgets and dashboards, are **fixtures** in
`fixtures/*.json` of their framework DocTypes. Each `declaration` variant is
optional: if you do not use it, it does not appear.

The full shape, with every field, is in [descriptor](/apps/descriptor/).

## Build

```bash
componentize-py -d wit -w ferris-app componentize --stub-wasi mi_app -o app.wasm
```

| Flag | What it does |
|---|---|
| `-d wit` | WIT directory |
| `-w ferris-app` | world to implement |
| `--stub-wasi` | replaces unused WASI imports with stubs; avoids the adapter |
| `mi_app` | app module (the `mi_app.py` file) |
| `-o app.wasm` | output component |

Without `--stub-wasi`, the component may require a WASI preview 2 adapter on the
host; with it, the component is self-sufficient for the imports the host does not
use.

## Validation

```bash
wasm-tools validate app.wasm
wasm-tools component wit app.wasm | head -20
```

The `ferris:framework/*@0.5.0` imports and the nine exports must appear, declared
`async func`.

The contract requires an asynchronous lift in the nine exports and in the 62
imported functions. If your `componentize-py` version still emits synchronous
signatures, the component does not link with the host: check it with
`wasm-tools component wit` before publishing. See
[asynchrony and threads](/apps/async-y-hilos/).

## Limitations

- **Runtime imports.** Modules must resolve at the **top level** of the file. An
  import inside a function may not be found:

  ```python
  # May fail
  import paquete
  def f():
      return paquete.sub.foo()

  # Better
  from paquete import sub
  def f():
      return sub.foo()
  ```

- **Performance.** The interpreter starts with the component. For heavy loads,
  measure before optimising; if the interpreter is the bottleneck, consider Rust
  or Go.
- **Size.** The component includes CPython. It is not a problem for the host, but
  it is for network distribution.
- **Concurrency.** Do not assume system threads: they are off by default and not
  publishable with the current toolchain. Design for short calls and enqueue long
  work with `jobs::enqueue`.

## Common errors

| Symptom | Cause |
|---|---|
| `ModuleNotFoundError` on instantiation | lazy import inside a function |
| the component does not validate | a core module was generated, not a component |
| a missing export | the class does not implement a world method |
| unexpected `Err` on every call | a descriptor `declaration` is mistyped |
| the host answers 404 | the `.wasm` is not in `plugins/` or the name does not match |

## Next step

- [Building](/apps/building/) — the full command matrix.
- [Debugging](/apps/depuracion/) — logs and checklist.
