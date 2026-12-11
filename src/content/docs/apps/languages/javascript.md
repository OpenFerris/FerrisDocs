---
title: JavaScript and TypeScript
description: A project with jco scaffold, build with componentize-js, the generated structure, examples and when the embedded runtime pays off.
---

JavaScript and TypeScript produce a component with a JavaScript engine inside
(SpiderMonkey, through `componentize-js`). That gives you `fetch`, `URL`, streams,
`TextEncoder` and the runtime's cryptography in exchange for several MB of
component.

## Requirements

- Node 22.12 or higher;
- `@bytecodealliance/jco` (includes `componentize-js`);
- `wasm-tools` to validate (recommended).

```bash
npm i -D @bytecodealliance/jco
```

## Scaffold

```bash
npx jco scaffold mi-app --wit wit/ferris.wit
cd mi-app
npm install
```

`--wit` accepts the `ferris.wit` file or the directory containing it. The
generator creates a complete project:

```text
mi-app/
  package.json
  src/            # implementation skeleton
  wit/            # the contract
  types/          # generated declarations
  dist/           # the component, after the build
```

The exact names and structure may vary between `jco` versions; the `README.md`
the project itself generates rules over this list.

## Implementation

The skeleton already brings the signatures of the nine exports. Respect them: the
function name, the shape of the returned value and the asynchronous lift are fixed
by the binding, not by your judgement.

```ts
export async function describe() {
  return {
    capabilities: [],
    declarations: [
      {
        tag: "route",
        val: {
          id: "api",
          method: "*",
          path: "/notas",
          kind: "http",
          auth: { tag: "session" },
        },
      },
    ],
    version: "0.1.0",
  };
}
```

`declarations` is a flat list of tagged variants (`{ tag, val }`); a variant you do
not use is not declared. `version` is optional. A DocType is **not** a
`declaration`: it lives in `plugins/<app>/doctypes/*.json` and the host applies it
from the world.

### A handler

```ts
export async function handleRequest(routeId: string, req: HttpRequest) {
  if (routeId !== "api") {
    return { status: 404, headers: [], body: emptyStream };
  }
  // `req.body` is a stream<u8>: read it before answering.
  // `body` is also a stream; a Uint8Array is no longer a valid body.
  return {
    status: 200,
    headers: [["content-type", "application/json"]],
    body: responseStream,
  };
}
```

`emptyStream` and `responseStream` are placeholders: the `stream<u8>` binding of
`componentize-js` fixes the exact type and constructor. In the component,
`list<u8>` (for example the body of `http.send`) is still a `Uint8Array`;
`req.path` is what follows the prefix and `req.query` arrives without `?`.

The nine exports and the 62 imported functions are `async`: declare the exports as
`async function` and await every host call with `await`. Outbound HTTP keeps
`list<u8>` bodies.

The binding represents a `result` as a tagged union: the failure is returned with
the `err` branch and the matching `error` variant. The exact shape (helper or
literal) is fixed by the generated types module; check the skeleton before writing
it by hand.

### An event

```ts
export async function doctypeEvent(event: string, doctype: string, name: string, data: string) {
  if (event === "validate" && doctype === "Nota") {
    const doc = JSON.parse(data);
    if (!String(doc.titulo ?? "").trim()) {
      // To abort with 422, return the `err` branch of the generated
      // `Result` here, with the `validation-failed` variant and the message.
      // The exact shape is fixed by the project's types module.
    }
  }
  return undefined; // success: `result<_, error>` without a value
}
```

## Build

```bash
npm run build
```

The project script invokes `componentize-js` and leaves the component in `dist/`
(the exact path is printed by the build). Direct alternative, without a scaffold:

```bash
npx jco componentize src/app.js --wit wit -o app.wasm
```

Output: a component of the world that declares the WIT, ready for `plugins/`.

## Node and browser

- The **host** runs the component with its runtime; it publishes the `.wasm` as
  is.
- `jco transpile` turns a component into ES modules to run it in Node or the
  browser. That is for **testing** your app outside the host, not for publishing
  it: the host does not load JavaScript modules.
- The component's `fetch` is the embedded runtime's; to reach the network from the
  app, the contract offers `http::send`, which goes through the policy and the
  host caps. There is no direct socket access.

## Size and startup

The embedded engine weighs several MB. If the component is distributed over the
network or starts many instances, consider:

- keeping the code small and avoiding heavy dependencies;
- using `--aot` if your toolchain supports it, to precompile;
- measuring the instantiation time before optimising.

## Common errors

| Symptom | Cause |
|---|---|
| `describe` is not found | you renamed the skeleton's export |
| the component does not validate | the build produced a module, not a component |
| `TypeError` when returning the descriptor | a mistagged `declaration` or a field with the wrong type |
| the host answers 404 | the `.wasm` is not in `plugins/` or the name does not match |
| `fetch` fails | the host does not allow the destination: use `http::send` with a policy |
| the component is too heavy | a large dependency or an unoptimised build |

## Validation

```bash
wasm-tools validate dist/mi-app.wasm
wasm-tools component wit dist/mi-app.wasm | head -20
```

The `ferris:framework/*@0.4.0` imports and the nine exports must appear, declared
`async func`.

The contract requires an asynchronous lift in the nine exports and in the 62
imported functions. If your `componentize-js` version still emits synchronous
signatures, the component does not link with the host: check it with
`wasm-tools component wit` before publishing. See
[asynchrony and threads](/apps/async-y-hilos/).

## Next step

- [Building](/apps/building/) — commands and acceptance criteria.
- [UI extensions](/apps/ui-extensions/) — if the app provides widgets or pages.
