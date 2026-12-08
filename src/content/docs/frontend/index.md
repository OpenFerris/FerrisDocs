---
title: El frontend de Ferris
description: Cómo se reparte el Desk entre la SPA Solid, el núcleo Rust compilado a wasm y la API, y por dónde empezar a leer.
---

El Desk de producto es una **SPA SolidJS 2** (`ferris-desk-web/`) sobre un núcleo
Rust puro (`ferris-desk-core`) compilado a WebAssembly por feature. El servidor
no renderiza el Desk: sirve un `index.html`, los assets con hash y los `.wasm`,
y el navegador resuelve la ruta y habla con `/api`. No hay SSR ni hidratación.

```text
ferris-desk-web/src/          SPA Solid 2 (CSR, Vite)
        │  import() de /pkg/desk_{form,list}.js
        ▼
pkg/desk_form.wasm  ──────►  ferris-desk-core  (estado, comandos, reglas)
pkg/desk_list.wasm  ──────►  ferris-desk-core  (el mismo, otra feature)
        │
        │  efectos (HTTP) por lib/effects.ts
        ▼
     /api/*  ──────────────►  ferris-server (axum) + ferris-api (motor)
```

## El reparto de responsabilidades

| Pieza | Responsabilidad | No hace |
|---|---|---|
| `ferris-desk-core` | Estado, comandos, reducers, validación, `depends_on`, payload, proyección de la vista. Rust puro, sin I/O ni runtime. | Red, DOM, autorización. |
| `ferris-desk-ports` | Los traits que implementa el adaptador: HTTP, persistencia local, realtime, reloj y catálogo de mensajes. Sin runtime. | Ejecutarlos. |
| `ferris-desk-wasm` | Fachada wasm-bindgen del core: dos artefactos, `form` y `list`, sobre la feature interna `rules`. | Decidir nada por su cuenta. |
| `ferris-desk-web` | Shell, rutas, componentes Solid, pintado de la vista proyectada y ejecución de efectos. | Validar, autorizar o inventar datos. |
| `ferris-server` / `ferris-api` | Autenticación, permisos, escritura, consultas y la respuesta canónica de cada endpoint. | Renderizar la interfaz. |

La dirección de dependencias es estricta: la UI depende del core compilado y de
la API; el core no conoce Solid, ni `fetch`, ni el DOM. La prueba
`ferris-desk-core/tests/architecture.rs` falla si el núcleo gana una dependencia
de Leptos, `web-sys`, `tokio` o `reqwest`.

## Qué hay dentro de `ferris-desk-web`

```text
ferris-desk-web/
├── index.html            # el único HTML: un <div id="root">
├── src/
│   ├── index.tsx         # render() de Solid; pinta el tema guardado y monta
│   ├── App.tsx           # tabla de rutas (createRouter) + shell
│   ├── app/              # sesión, preferencias, tema, sidebar, barra superior, diálogos
│   ├── pages/            # una página por ruta: Desk, lista, formulario, ajustes…
│   ├── components/
│   │   ├── ui/           # primitivas Solid UI (copy-and-own)
│   │   ├── form/         # cuerpo, pestañas, campos, layout, tours, versiones
│   │   ├── list/         # tabla virtual, filtros, columnas, importar/actualizar
│   │   ├── collections/  # kanban, calendario, árbol, gantt, informes
│   │   ├── dashboard/    # rejilla de 12 columnas, widgets, builder
│   │   ├── workspace/    # bloques de una página de workspace
│   │   └── settings/     # secciones de /settings
│   ├── lib/              # lógica pura: effects.ts, wasm.ts, meta, filtros, csv…
│   └── styles/           # tokens.css, app.css, components.css, solid-ui.css
├── scripts/              # build-wasm.sh, i18n-audit.mjs, e2e-cdp.mjs
├── package.json          # bun.lock es el lockfile
└── dist/                 # salida del build (no se commitea)
```

`ferris-desk-web` **no** es miembro del workspace de Cargo: consume el núcleo por
los dos artefactos wasm y los DTO de TypeScript que genera `ts-rs` en
`../bindings/`, y obtiene los datos por REST.

## Tres reglas que sostienen el diseño

1. **La UI pinta la vista, no la calcula.** El core devuelve la vista ya
   proyectada (campos, secciones, flags, errores, acciones disponibles) y la
   página solo la dibuja. Una comprobación de formulario en TypeScript sería una
   segunda fuente de verdad.
2. **Un solo `fetch`.** `src/lib/effects.ts` ejecuta los `Effect[]` que emite el
   core; ninguna página ni componente llama a la red por su cuenta. Ver
   [la API del Desk](/frontend/api-desk/).
3. **Descartar no es actualizar.** Cada respuesta de lista lleva una generación:
   una página lenta se tira en vez de pisar otra más nueva. El core reclama el
   token y el ejecutor lo devuelve tal cual.

## Por dónde empezar

- Si vas a **usar** el Desk: [El Desk](/frontend/desk/) y
  [Formularios](/frontend/formularios/).
- Si vas a **tocar la interfaz**: [Biblioteca de componentes](/frontend/componentes-ui/)
  y [Theming](/frontend/theming/).
- Si vas a **entender el build y el servido**: [el Desk SPA y su build](/frontend/ssr-hidratacion/).
- Si vas a **extenderlo desde una app**: [Widgets](/guias/widgets/) y
  [Temas y UI](/guias/temas-y-ui/).

## Gates del frontend

Se ejecutan dentro del contenedor de desarrollo, desde `ferris-desk-web/`:

```bash
bun install --frozen-lockfile
bun run typecheck          # tsc --noEmit
bun run test               # Vitest (lib + componentes jsdom)
bun run build              # typecheck + vite build -> dist/
bun scripts/i18n-audit.mjs # paridad en/es y claves presentes
```

Para el producto completo —los dos `.wasm`, la SPA y los binarios que la
sirven— hay una entrada única en la raíz del repositorio:

```bash
make build                 # cargo, bun y wasm-bindgen del contenedor
make desk                  # solo los wasm + la SPA
```

Los artefactos wasm se generan aparte con
`sh ferris-desk-web/scripts/build-wasm.sh`; sin ellos el build de Vite sigue
funcionando, pero las páginas muestran la pantalla de "motor no construido" en
lugar de datos.

## Versiones

Ferris `0.4.0`, SolidJS `2.0`, `@solidjs/router` `2`, Rust `1.100.0` y Bun
`1.4.5`. La edición de Rust es 2024.
