---
title: Go
description: componentize-go, binding generation, go mod tidy, build to main.wasm and the shape of a describe and a handler.
---

Go produces a component with the language runtime inside. It is a good choice if
the team already writes Go, if you want `go test` for the logic and if the
component size is not critical.

## Requirements

- Go 1.27.1 or higher;
- `componentize-go`;
- `wasm-tools` to validate (recommended).

```bash
go install github.com/bytecodealliance/componentize-go@latest
```

You can also declare it as a module tool:

```text
tool github.com/bytecodealliance/componentize-go
```

and use `go tool componentize-go`.

## Structure

```text
mi-app/
  go.mod
  wit/
    ferris.wit
  main.go            # your implementation
  main.wasm          # build output
```

## Bindings

```bash
componentize-go --world ferris-app bindings --format
```

It generates the binding packages for the world: the contract's types, the imports
and the export hooks. `--format` runs `gofmt` on the result, so the generated code
reads and versions like yours.

```bash
go mod tidy
```

It resolves the dependencies the generated packages declare. Without this step the
build fails with missing modules, not with a contract error.

## Implementation

The world has nine exports. The generated package defines where each one is
registered; the skeleton `bindings` produces is the reference for the exact type
and field names of each `declaration`.

```go
package main

// Shape of the descriptor: capabilities, declarations and version.
// Each declaration is a WIT variant; you only declare what you use.
func describe() (Descriptor, error) {
    return Descriptor{
        Capabilities: []Capability{},
        Declarations: []Declaration{
            Route(Route{
                ID:     "api",
                Method: "*",
                Path:   "/notas",
                Kind:   RouteKindHTTP,
                Auth:   RouteAuthSession,
            }),
        },
        Version: "0.1.0",
    }, nil
}

func handleRequest(routeID string, req HTTPRequest) (Response, error) {
    if routeID != "api" {
        return Response{Status: 404}, nil
    }
    return Response{
        Status:  200,
        Headers: [][2]string{{"content-type", "application/json"}},
        Body:    respuestaStream, // stream<u8> of the binding, not []byte
    }, nil
}
```

The identifiers (`Descriptor`, `RouteKindHTTP`, `RouteAuthSession`, …) are
representative: the generated package may add prefixes or use constructors. Do not
write them from memory; open the `bindings` code and copy its names.
`respuestaStream` is also a placeholder: in `0.4.0` the request and response
bodies are `stream<u8>` and the generated package fixes their exact type.

A DocType is **not** a `declaration`: it lives in `plugins/<app>/doctypes/*.json`
and the host applies it from the world. Each `declaration` variant is optional; if
you do not use it, it does not appear.

### An event

```go
func doctypeEvent(event, doctype, name, data string) error {
    if event == "validate" && doctype == "Nota" {
        var doc map[string]any
        if err := json.Unmarshal([]byte(data), &doc); err != nil {
            // Return the binding's typed error for an invalid JSON here.
            return err
        }
        if titulo, _ := doc["titulo"].(string); strings.TrimSpace(titulo) == "" {
            // Return the `validation-failed` variant here: 422 and the row
            // is not written. The concrete type is defined by the generated package.
            return err
        }
    }
    return nil
}
```

The way to return an `error` variant is fixed by the binding (a generated error
type). At a `before-*` point the error aborts; everywhere else, the document is
already persisted. The `return err` lines in the example are placeholders: replace
them with the typed value `bindings` generates.

## Build

```bash
componentize-go --world ferris-app build
```

Output: `main.wasm`. If the world is declared in a `componentize-go.toml`, you can
omit `--world`; if you pass `--world`, that value rules and the file's worlds are
ignored.

The build compiles the Go module and turns it into a component. A manual
`wasm-tools component new` is not needed.

## Validation

```bash
wasm-tools validate main.wasm
wasm-tools component wit main.wasm | head -20
```

The `ferris:framework/*@0.4.0` imports, the nine exports and the 62 imported
functions must appear, all declared `async func`. The `request`/`response` bodies
appear as `stream<u8>`; outbound HTTP stays as `list<u8>`.

## Notes

- **`go vet` on the generated code.** The bindings use `unsafe.Pointer` and
  represent tuples in a way the default analysis rejects. If you need `go vet` to
  pass, exclude those cases (`go vet -unsafeptr=false -composites=false ./...`) or
  limit the analysis to your packages.
- **Size.** The component includes the Go runtime. A binary of a few MB is normal;
  measure before optimising.
- **Concurrency.** You can use goroutines inside the component, but the exports and
  imports are `async` and every call has a CPU budget: do not leave unbounded work
  in the background. Enqueue jobs with `jobs::enqueue`.
- **`go mod tidy` is not optional.** The first build after `bindings` fails if the
  generated dependencies were not resolved.

## Common errors

| Symptom | Cause |
|---|---|
| `missing go.sum entry` | `go mod tidy` is missing after `bindings` |
| a missing export | the exports package was not registered in `init`/`main` |
| the component does not validate | a binary was compiled, not a component |
| the host answers 404 | the `.wasm` is not in `plugins/` or the name does not match |
| `permission-denied` | a specific capability not declared in `describe()` |

## Next step

- [Building](/apps/building/) — the command matrix.
- [Debugging](/apps/depuracion/) — what to look at when it does not load.
