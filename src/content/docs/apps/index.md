---
title: Apps WASM
description: Qué es una app de Ferris, qué declara el componente, dónde vive en el host y qué superficie obtiene sin escribir Rust.
---

Una **app** de Ferris (también *plugin*) es un **componente WebAssembly** que
implementa el world `ferris-app`. El host lo carga, lo instancia en un sandbox y
le entrega exactamente los servicios que la app declaró. La app no enlaza el
framework, no abre sockets, no habla SQL y no lee certificados: pide, y el host
ejecuta en su nombre.

:::tip[No necesitas Rust]
El contrato es WIT, no un lenguaje. Puedes escribir la app en Python,
JavaScript/TypeScript, Go, C/C++, C#, Zig o cualquier toolchain que produzca un
componente del world `ferris-app`. Rust es una opción más, con su propia página
en [lenguajes](/apps/languages/).
:::

## El contrato en una frase

El paquete `ferris:framework@0.4.0` define dieciséis interfaces; el world importa
catorce (`types`, `data`, `http`, `streams`, `datagrams`, `dns`, `platform`,
`config`, `cache`, `jobs`, `pki`, `process`, `events` y `descriptor`) y exporta
nueve funciones **`async func`**. Las 62 funciones importadas también son
`async func`: el guest espera cada llamada. Todo lo que la app puede hacer entra
por ahí, y todo lo que el host le pide sale por ahí; los cuerpos de
`request`/`response` son `stream<u8>`. El detalle está en
[asincronía e hilos](/apps/async-y-hilos/).

| Export | Cuándo lo llama el host |
|---|---|
| `describe` | al cargar la app, para conocer su superficie |
| `handle-request` | una petición HTTP de una ruta de la app |
| `doctype-event` | un evento del ciclo de vida de un DocType |
| `handle-stream` | un fragmento de un stream abierto |
| `handle-stream-event` | apertura, cierre o error de un stream |
| `handle-datagram` | un datagrama UDP, raw o ICMP con el peer que lo envió |
| `handle-job` | un trabajo en segundo plano |
| `ui-asset` | el Desk pide un asset de la app |
| `ui-widget` | el host pide el HTML de un widget para `/plugins/<app>/widget/<name>` |

## Qué declara una app

`describe()` devuelve un `descriptor` tipado. No es un JSON que el host
interprete a ciegas: es el registro del contrato, así que un campo mal escrito no
compila en tu lenguaje. Con él la app declara su superficie **de runtime**:

| `declaration` | Efecto |
|---|---|
| `route` | endpoints HTTP que el host monta y te entrega |
| `method` | handlers en `/api/method/<name>` |
| `workspace`, `folder`, `theme` | navegación y paleta del Desk |
| `form-view`, `dashboard`, `widget`, `website` | superficie visual (`form-view` es el único slot de UI del Desk) |
| `config` | esquema de ajustes que el Desk renderiza |
| `subscription` | canales de pubsub a los que publica |
| `locale`, `asset` | idiomas que traduce y ficheros que sirve `ui-asset` |
| `requires-app` | apps que deben cargarse antes |
| `capabilities` | capacidades **específicas** que la app pide (fuera de `declarations`) |
| `version` | versión de la app |

Los **DocTypes no se declaran aquí**. Viven en `plugins/<app>/doctypes/*.json`,
junto a `fixtures/`, `hooks.json`, `reports/`, `print_formats/`, `actions/`,
`server_scripts/` y `client_scripts/`. El host lee el árbol del mundo, lo valida
completo y lo aplica; `describe()` es solo runtime. El detalle, campo por campo,
está en [descriptor y describe()](/apps/descriptor/) y en
[apps en disco](/configuracion/apps/#metadata-en-archivos).

## Dónde vive

En un bench, el **catálogo global** está en `apps/`: `ferris build` deja allí el
paquete (`<app>.wasm`, `plugin.toml`, `world/` y `assets/`) y `ferris site
install-app` lo copia a un sitio. El host lee los componentes de
`[apps] wasm_dir`, que en el bench es `"apps"`.

Un `--standalone` conserva el layout plano, y el host acepta las dos
disposiciones. La plana gana cuando existen las dos:

```text
plugins/
  mi-app.wasm          # componente suelto — tiene prioridad
  mi-app/
    mi-app.wasm        # el componente dentro de su propio mundo
    customizations/
    data/
    files/
    secrets/
    doctypes/          # metadata durable: DocTypes, fixtures, hooks, …
    hooks.json
```

El **nombre de la app** es el nombre del fichero sin `.wasm`. Se publica en
`/plugins/<app>`, da nombre a sus espacios de URL propios y a su mundo. Un nombre
con puntos, barras o espacios no es válido: no se sanea, se rechaza.

## Qué obtiene

Una app cargada consigue, sin configurar nada:

- **DocTypes** desde `doctypes/*.json`, con lista y formulario en el Desk y su
  API en `/api/resource/<doctype>`;
- **rutas** propias en la raíz, en el `path` que declare, más
  `/api/plugins/<app>/*` y `/desk/<app>/*`;
- **métodos** en `/api/method/<name>`;
- **ciclo de vida** sobre sus DocTypes y los hooks que declare en `hooks.json`;
- **un mundo** en disco, `<wasm_dir>/<app>/`, montado en `/world` con lectura y
  escritura;
- **capacidades** primordiales (rutas, HTTP saliente, document store, config,
  scheduler, notificaciones, pubsub, mundo) y las específicas que declare y el
  operador apruebe —`threads` es específica y hoy no se puede publicar, ver
  [hilos](/apps/async-y-hilos/#hilos-opt-in-y-decidido-por-el-artefacto);
- **widgets, dashboards, workspaces y páginas** dentro del Desk;
- **una vista de documento propia** (`form.view`) que sustituye el cuerpo del
  formulario sin tocar su chrome ni su guardado.

`/plugins/<app>/*` (el reenvío directo al guest) solo existe en `ferris dev`; en
producción se sirven el descriptor, los assets y los widgets. La entrada es la
ruta declarada o `/api/plugins/<app>/*`.

## La superficie visual no tiene slots

El Desk es una SPA Solid, así que no hay anclas de extensión declaradas por el
host. Una app extiende el producto por cinco vías:

| Vía | Qué consigue |
|---|---|
| Página de app (`website`) | Una ruta propia con su elemento, con o sin chrome. |
| Dashboard | Una página de rejilla con widgets. |
| Widget de código | Un `ferris-*` con script y CSS guardados en el `Widget` DocType. |
| `form-view` | Sustituye el **cuerpo** del formulario de un DocType; la barra, el guardado y los permisos siguen siendo del host. |
| Acción (`DocType Action`) | Un botón de documento, colección, fila o global, con reglas, parámetros y confirmación. |

Para un cambio visual que no es una acción ni `form-view` —una columna, un panel—
la app escribe su propio JavaScript sobre el DOM del Desk, con los ganchos
estables (`#root`, `[data-slot="…"]`, `[data-name="…"]`, `ferris-document`) que
documenta [UI extensions](/apps/ui-extensions/#ganchos-dom-estables). No hay
`UiSlot` ni un punto de montaje que el host deba mantener. Las acciones no se
inyectan: se declaran en `actions/*.json` y el Desk las pinta; ver
[Acciones](/apps/acciones/).

## El recorrido de una petición

```text
cliente
  │  GET /api/plugins/mi-app/informes/2026
  ▼
host ── resuelve la app ── aplica la política ── limita el cuerpo
  │
  └─ handle-request("api", { path: "/informes/2026", … })
        │
        └─ la app responde { status, headers, body }
```

El host no interpreta tus rutas: te entrega el `route-id` que resolvió y el
`path` que sigue al prefijo. Analizar el resto es tu trabajo. Si la ruta está
declarada como `route` en `describe()`, el `route-id` es el `id` de esa ruta y el host
la monta en la raíz, con su `auth` y su límite.

## Los assets son código de confianza

`ui-asset` devuelve bytes que el navegador ejecuta **en el mismo origen** que el
Desk. Ese JavaScript puede leer el DOM, usar la cookie de sesión y llamar a
`/api/*` como el usuario. El sandbox cubre los imports del componente, **no** el
JavaScript que la app pide ejecutar al navegador.

:::caution[Instalar una app es confiar en su UI]
Sirve scripts propios solo desde una app que controlas. El host lo advierte en el
log al arrancar y sirve los assets con el origen del Desk a propósito.
:::

## Mapa de esta sección

| Página | Qué resuelve |
|---|---|
| [Primeros pasos](/apps/getting-started/) | del WIT a un componente cargado |
| [El contrato WIT](/apps/wit/) | world, interfaces, tipos y compatibilidad |
| [Ejecución asíncrona e hilos](/apps/async-y-hilos/) | imports y exports `async`, cuerpos stream, WASIp3 experimental y la política de hilos |
| [descriptor](/apps/descriptor/) | qué declara `describe()`, campo por campo |
| [Capacidades](/apps/capacidades/) | primordiales, específicas y `permission-denied` |
| [Ciclo de vida](/apps/ciclo-de-vida/) | eventos, orden, abortos y `write-disposition` |
| [Mundo, rutas y métodos](/apps/mundo-y-rutas/) | `/world`, namespaces y cadena de métodos |
| [Documentos](/apps/data/) | leer, escribir, listar, contar y agregar |
| [Métodos base](/apps/metodos-base/) | los métodos de `/api/method` y su `data.call` |
| [Acciones](/apps/acciones/) | botones de documento, selección, fila y globales desde `actions/` |
| [UI extensions](/apps/ui-extensions/) | páginas, dashboards, widgets, `form-view` y ganchos DOM |
| [Construir](/apps/building/) | comandos exactos por toolchain |
| [Distribuir](/apps/distribution/) | empaquetado, versión, actualización y rollback |
| [Lenguajes](/apps/languages/) | comparativa y guía por lenguaje |
| [Depuración](/apps/depuracion/) | logs, endpoints y checklist de aislamiento |
