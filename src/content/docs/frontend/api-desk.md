---
title: API del Desk
description: El único fetch del frontend, sus tres puntos de entrada, el CSRF, los tipos generados y qué endpoints consume cada superficie del Desk.
---

El Desk no habla con el servidor por su cuenta. `ferris-desk-web/src/lib/effects.ts`
es la **única** puerta de red: ejecuta los efectos que emite el núcleo, guarda el
resultado y se lo devuelve como el comando que el reducer espera. Ninguna página,
componente o helper llama a `fetch` directamente.

```text
página ──► comando ──► wasm (ferris-desk-core) ──► Effect[]
                                                      │
                                     effects.ts ──────┴──► HTTP /api/*
                                                      │
                                     comando ─────────┘  (la respuesta vuelve al core)
```

## Los tres puntos de entrada

| Función | Para qué | Firma útil |
|---|---|---|
| `apiRequest(request)` | Ejecutar un `ApiRequest` que viene de `Effect::Request`. Es el camino normal. | `{ method, path, body }` → `FetchOutcome` |
| `apiGet(path)` | Una lectura puntual fuera del contrato de reducer (metadatos, catálogos, sondeos). | `path` → `FetchOutcome` |
| `rawRequest(path, init)` | Cuerpos que el JSON no lleva: un `FormData`/`File` o un PDF de impresión. Devuelve la `Response` cruda. | `path`, `{ method, headers, body, accept, signal }` |

Alrededor de ellas, el módulo exporta `bootstrapSession` (la primera lectura de
`/api/auth/session`), `setUnauthorizedHandler` (el único observador del 401),
`errorText` (mensaje legible de un fallo), `pushToast`, y la persistencia de
vistas (`readPersisted`/`writePersisted`).

`FetchOutcome` distingue tres cosas que no deben confundirse:

```ts
type FetchSuccess = { ok: true; status: number; body: unknown };
type FetchOutcome =
  | FetchSuccess
  | { ok: false; code: "network" | "timeout"; message: string };
```

Un `500` con cuerpo JSON **no** es un fallo de transporte: es una respuesta con
estado que el core interpreta. Un `network` o un `timeout` sí lo es, y la UI lo
trata como "no se pudo contactar", no como un error de validación.

## CSRF y sesión

- La sesión es una cookie `HttpOnly`; el JavaScript no la lee.
- El token CSRF llega en la cabecera `X-CSRF-Token` de cada respuesta
  (la expone `ferris-auth`) y `effects.ts` lo guarda; cualquier respuesta lo
  refresca. En la siguiente petición mutante (`POST`, `PUT`, `PATCH`, `DELETE`)
  lo devuelve en `x-csrf-token`.
- `bootstrapSession` hace la primera lectura de `GET /api/auth/session` y captura
  el token antes de la primera escritura.
- Un `401` que no es una respuesta esperada (login fallido, segundo factor
  rechazado, sonda de sesión anónima) se reporta al manejador que instala el
  proveedor de sesión. El transporte no navega: no tiene router ni contexto.
- Timeout de 30 s para JSON y de 120 s para subidas y PDF. Una petición que
  nunca contesta no deja un skeleton para siempre.

## La generación de la lista

Cada carga de lista lleva una **generación**. El core la reclama al emitir la
petición y el ejecutor la devuelve tal cual; si mientras tanto llegó otra carga
más nueva, la respuesta vieja se descarta en vez de pintar filas de un filtro
que el usuario ya cambió. No es un detalle de rendimiento: es lo que evita que
una tabla muestre dos conjuntos mezclados.

## Tipos: `bindings/` y OpenAPI

Los DTO no se escriben a mano. `ts-rs` genera `bindings/*.ts` desde el contrato
de Rust y `tsconfig.json` los resuelve con el alias `@bindings/*`; Vite usa el
mismo alias. Renombrar un campo en Rust rompe `tsc` en vez de desincronizarse en
silencio.

| Tipo generado | Quién lo produce |
|---|---|
| `ApiRequest`, `ApiResponse` | El sobre de una petición y su respuesta. |
| `Effect`, `FormCommand`, `ListCommand`, `Intent` | Lo que el core emite y espera. |
| `FormView`, `FormSection`, `FormActions`, `FieldState` | La vista proyectada del formulario. |
| `ListColumn`, `ListFilter`, `ListFilterOp` | Columnas y filtros de la lista. |

El contrato HTTP del servidor sale del OpenAPI que publica cada `Module`
(`ferris-api`); los verticales contribuyen con las rutas que montan.

## Superficies y endpoints

| Superficie | Endpoints | Dónde se consume |
|---|---|---|
| Sesión | `POST /api/auth/login`, `GET /api/auth/session`, `POST /api/auth/logout`, `/api/auth/preferences`, MFA y recuperación | `app/session.tsx` |
| Navegación | `GET /api/modules`, `GET/PUT /api/desk-layout` | `lib/modules.ts`, `lib/desktop.ts` |
| Páginas de workspace | `GET/PUT/DELETE /api/workspace/{name}`, `POST …/reset`, `GET /api/workspaces` | `lib/workspaces.ts` |
| Extensiones | `GET /api/ui-extensions` (dashboards, widgets, páginas) | `lib/ui-feed.tsx` |
| Datos | `POST /api/resource/{doctype}/list`, `/api/doctype/{doctype}` y las rutas de documento | `effects/form.ts`, `effects/list.ts`, `lib/meta.ts` |
| Import y actualización masiva | `POST /api/data/import/{doctype}`, `POST /api/data/bulk-update/{doctype}` | `components/list/DataImportDialog.tsx`, `BulkUpdateDialog.tsx` |
| Client Script | `GET /api/scripts/client/{doctype}` | `lib/client-scripts.ts` |
| Tours | `GET /api/doctype/form-tours/{doctype}` | `lib/form-tours.ts` |
| Temas e idioma | `GET /api/themes`, `GET /api/i18n/{locale}` | `app/theme.tsx`, `lib/translate.ts` |
| Métodos de app | `POST /api/method/{name}` | La cadena de overrides la resuelve el servidor (`MethodRegistry`). |
| Impresión | `GET /api/print/formats/{doctype}`, `POST /api/print/preview/{doctype}` y el render | `lib/print.ts`, `components/form/PrintDialog.tsx` |

Importar y actualizar en bloque son operaciones del **servidor**: la UI manda el
lote, el servidor autoriza fila a fila y devuelve un informe; la lista no escribe
en bucle desde el navegador.

## Client Script

`Client Script` es la única lógica de navegador que un administrador puede
escribir. El servidor entrega el texto por
`GET /api/scripts/client/{doctype}` y el Desk lo envuelve en un módulo
(`export default async function (ferris) { … }`) que carga con `import()` de un
**blob**, nunca con `eval` ni `new Function`. El CSP permite `blob:` justo para
esto.

El objeto `ferris` que recibe el script es pequeño y estable: `doc` (snapshot de
solo lectura), `get_value`, `set_value` (pasa por el reducer del core),
`refresh`, `call(method, params)`, `notify` y `log`. Un error del script se
registra y se salta; no puede llevarse el formulario por delante.

## Lo que no existe

- **No hay un `DocStore` de frontend.** `ferris_api::DocStore` es el repositorio
  del servidor; el navegador no tiene esa fachada ni la necesita: habla por
  efectos.
- **No hay un objeto global tipo `frappe`.** La API de Frappe no se reproduce
  como un intérprete que lee y escribe un DOM ajeno; cada superficie es un
  componente o un endpoint con su contrato.
- **No se evalúa código almacenado.** Ni `eval`, ni `new Function`, ni scripts
  inline: el único camino es el módulo blob de Client Script.
- **No hay `localStorage` como almacén de datos.** Las preferencias durables
  viven en `User` y se sirven por `/api/auth/preferences`; `localStorage` es solo
  caché de pintado inmediato.

Siguiente: [Formularios](/frontend/formularios/) y
[el Desk SPA y su build](/frontend/ssr-hidratacion/).
