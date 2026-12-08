---
title: El Desk SPA y su build
description: Cómo se construye el bundle con Bun, qué contiene dist/, cómo lo resuelve el servidor, por qué las rutas del cliente responden index.html y por qué no hay SSR.
---

El Desk es una SPA **client-side**: el navegador descarga un `index.html`, los
assets con hash y los dos artefactos wasm, y a partir de ahí resuelve la ruta y
pide datos a `/api`. El servidor no ejecuta componentes, no inyecta estado en el
HTML y no hidrata nada: entrega ficheros y una sola entrada.

## El reparto en una frase

| Pieza | Qué aporta |
|---|---|
| `ferris-desk-web` | El shell Solid, las rutas, los componentes y el ejecutor de efectos. |
| `pkg/desk_form.{js,wasm}`, `pkg/desk_list.{js,wasm}` | `ferris-desk-core` compilado a wasm por feature; la página los importa en la ruta que los usa. |
| `ferris-server` | Sirve el bundle y monta `/api`; decide la sesión y autoriza cada operación. |

## Construir el bundle

Requisito: **Bun 1.4.5** (el `packageManager` y el `engines` de
`ferris-desk-web/package.json`). `bun.lock` es el único lockfile y se commitea.

```bash
cd ferris-desk-web
bun install --frozen-lockfile
bun run typecheck          # tsc --noEmit
bun run test               # vitest run
bun run build              # typecheck + vite build
```

`bun run build` escribe `dist/`:

```text
ferris-desk-web/dist/
├── index.html           # el único HTML
├── assets/              # JS y CSS con hash de contenido
├── pkg/                 # copia de los .wasm y su glue, si existen
├── previews/            # miniaturas de widgets (`public/previews`)
└── favicon.svg
```

En desarrollo, `bun run dev` arranca Vite en `http://localhost:5173` y proxya
`/api` a `FERRIS_API` (`http://127.0.0.1:8000` por defecto). El plugin de Vite
sirve `../pkg/` bajo `/pkg/` y responde **404** cuando un artefacto no está
construido, para que el `import()` falle como módulo ausente y no como un HTML
parseado como JavaScript.

## Los artefactos wasm

El núcleo no lo compila Vite: lo compila Cargo con `wasm-bindgen`, una variante
por feature.

```bash
sh ferris-desk-web/scripts/build-wasm.sh
```

El script construye `form` y `list` en `wasm32-unknown-unknown` con
`wasm-bindgen --target web`, comprueba que cada `.js` exporta los símbolos que el
shell llama (`form_open`, `form_dispatch`, `form_view`, `form_close` y sus
equivalentes de lista) y solo entonces mueve el par a `pkg/`. Un build fallido o
interrumpido no deja un artefacto de `form` sin sus exports.

`pkg/` es un producto de build, no fuente: está ignorado por git. **El build de
la SPA no lo necesita**: sin `.wasm`, `bun run typecheck`, `bun run test` y
`bun run build` pasan igual, y la página muestra la pantalla de "motor no
construido" con los comandos exactos para generarlo.

Para el producto completo hay una entrada única en la raíz del repositorio:

```bash
make build
```

Construye, en este orden, los dos wasm, el bundle de Vite y los binarios
`ferris` y `ferris-appd` (el segundo hospeda apps con `isolation = "process"`).
Falla si no hay `cargo`, `bun` o `wasm-bindgen`, en vez de producir un
`index.html` que no puede arrancar.

## Cómo resuelve el servidor el bundle

Con el rol `web`, `ferris-server` busca un `index.html` en este orden
(`src/router/desk.rs`):

1. `FERRIS_DESK_DIR` (despliegues empaquetados y CI);
2. `./desk` (el layout que publica el despliegue);
3. `ferris-desk-web/dist` del checkout hermano (lo que usan `ferris dev` y
   `cargo run`);
4. `FERRIS_HOME` o `FERRIS_DATA_DIR` + `ferris-desk-web/dist`.

Si no encuentra ninguno, el rol `web` avisa al arrancar pero **no tumba el
proceso**: la API sigue respondiendo y las rutas del navegador dan el 404 normal
(el Desk no está montado). Un bundle ausente o viejo no puede llevarse la API por
delante.

## Las reglas de servido

- **`index.html` va con `no-cache`**: nombra assets con hash, y una copia vieja
  tras un despliegue pediría ficheros que ya no existen.
- **`/assets/*` y `/pkg/*` van con `public, max-age=31536000, immutable`**: el
  hash del nombre es la versión.
- **Un fichero ausente con extensión es 404**, nunca el HTML del shell. Devolver
  `index.html` ante un `.js` o un `.wasm` que falta hace que el navegador parsee
  HTML como módulo y esconde el problema real del despliegue.
- **El resto de rutas responde `index.html`** y el router del cliente decide qué
  pintar: `/`, `/desk`, `/desk/:module/:doctype[/…]`, `/login`, `/settings/*`,
  `/report/*`, `/kanban/*`, `/calendar*`, `/tree/*`, `/gantt/*`, `/workspace/*`
  y la catch-all de apps.
- Una `Web Page` o `Web Form` guardada en el CMS gana en su ruta: la sirve
  `ferris-website` y no la shell.

## Sesión y datos

- El login es `POST /api/auth/login`, que abre la cookie de sesión y devuelve el
  token CSRF; a partir de ahí el token viaja en `x-csrf-token` en cada mutación.
- Toda lectura y escritura pasa por `src/lib/effects.ts`. Una vista que llame a
  `fetch` directamente rompe el contrato: se salta el CSRF, el timeout, el
  manejo del 401 y la generación que descarta respuestas viejas.
- El núcleo puro no autoriza nada: proyecta lo que el servidor decidió (campos
  de solo lectura, acciones disponibles, `can_create`) y el servidor reautoriza
  siempre.

## Por qué no hay SSR

La versión anterior del Desk se renderizaba en el servidor y se hidrataba.
Mantener dos árboles idénticos obligaba a reglas de paridad (estados iniciales,
feeds vacíos, nada de ramas por plataforma en la vista) y era la fuente de la
mayoría de los bugs de interfaz. La SPA elimina esa clase de fallo: hay un solo
árbol, se construye en el navegador y el servidor solo entrega ficheros.

La contrapartida es conocida y aceptada: el primer pintado necesita JavaScript y
los `.wasm`; el `index.html` incluye un `<noscript>` que lo dice. El Desk es una
aplicación de administración autenticada, no una página pública: el sitio
público y el CMS sí se sirven como HTML desde el servidor.

Siguiente: [la API del Desk](/frontend/api-desk/) y [Theming](/frontend/theming/).
