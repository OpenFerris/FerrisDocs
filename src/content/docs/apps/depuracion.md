---
title: Depuración
description: Hot reload, logs útiles, los fallos que verás al cargar un componente y una checklist para aislar el problema sin adivinar.
---

## `ferris dev` y la recarga

```bash
ferris dev --app mi-app          # recarga de la app (por defecto), desde la raíz del bench
ferris dev --hot-reload app      # dentro de apps/mi-app/
ferris dev --hot-reload front    # solo el Desk
ferris dev --hot-reload both     # las dos cosas
```

El modo `app` está pensado para el scaffold de Ferris: recompila el componente y
**sustituye** la instancia cargada, volviendo a llamar a `describe()`. Si tu app
es de otro lenguaje, ejecuta tu propio build y reinicia el host (`ferris
serve`): el resultado es el mismo.

Lo que una recarga **no** hace:

| Cambio | ¿Necesita reiniciar? |
|---|---|
| cuerpo de `handle-request`, `doctype-event` o `handle-job` | no |
| `doctypes/`, `fixtures/`, `hooks.json`, informes y scripts del mundo | no en `dev`; en `serve`, arranque o `ferris migrate` |
| métodos, temas, workspaces, widgets | no |
| capacidades declaradas | no (pero una específica necesita `grants.toml`) |
| una **ruta nueva** en `routes` | **sí** |
| la configuración del host (`[apps]`, features) | sí |

Una ruta nueva responde el 404 de siempre hasta reiniciar: montar patrones en
caliente obligaría a validar colisiones contra la tabla viva, y un fallo ahí es
irrecuperable.

## Logs

El host escribe logs a stderr. Sube el nivel solo cuando lo necesites:

```bash
RUST_LOG=info  ferris dev
RUST_LOG=debug ferris dev
```

Al arrancar se registran, entre otras:

- cada ruta **rechazada**, con app, id y motivo
  (`declared route not mounted (fail-closed)`);
- el montaje de los espacios de la app
  (`app namespaces mounted at /api/plugins/ and /desk/<app>/`);
- un método que sustituye a otro (`app method overrides an existing API`);
- un `overrides` sin base
  (`declared an overrides method with nothing below it; not registered`);
- el aviso de que los assets se sirven en el mismo origen;
- una capacidad declarada que el host no puede satisfacer (la app sigue cargando).

Los traps del guest se registran con la app y la llamada (`handle-request`,
`doctype-event`, …) pero sin mensaje del guest: un trap no tiene mensaje. Si ves
un trap, busca la excepción no capturada en tu código.

## Los fallos de carga

### 1. El componente no instancia

El host no puede compilar o instanciar el componente. Los mensajes suelen
distinguir tres casos: el `.wasm` no es un componente, falta un export del world
o el componente importa una instancia que el host no ofrece. Las causas típicas:

- compilaste un **módulo core** en vez de un componente;
- el `wit/ferris.wit` del proyecto no es el contrato (o lo editaste);
- falta un export del world;
- el componente importa una superficie que el host no ofrece.

```bash
wasm-tools validate mi-app.wasm
wasm-tools component wit mi-app.wasm | head -20
```

### 2. El bundle de metadata no valida

El componente instancia, pero el host rechaza el árbol del mundo. El error nombra
el archivo y el campo: un JSON inválido, un DocType duplicado o reservado, un
`server_script:` inexistente o un handler de `hooks.json` que la app no publica.
`ferris migrate --verbose` o el log de arranque señalan el archivo. Un fallo deja
la app **sin publicar** (o el migrate sin aplicar nada), nunca metadata a medias.

### 3. `permission-denied("…")`

El texto **es** el nombre de la capacidad que falta. No es un error del usuario:
es la app llamando fuera de su concesión. Para una capacidad específica, no basta
con declararla en `describe().capabilities`: el operador tiene que aprobarla en
`grants.toml` (`ferris app install --grant <capacidad>` o `--yes`). Las
primordiales no se declaran porque ya están.

Si la capacidad está declarada y sigue fallando, comprueba la declaración y la
aprobación:

```bash
curl -s localhost:8000/plugins/mi-app | jq '.capabilities'
ferris app list
```

### 4. La ruta no existe

El host no la montó. Busca en el log `declared route not mounted` y comprueba:

- que el primer segmento no sea `api`, `desk`, `plugins`, `static`, `files`,
  `events`, `socket.io`, `pkg`, `health`, `login`, `logout`, `assets`,
  `favicon.ico`;
- que no sea `path = "/"` (reclama todo);
- que no colisione con otra ruta de la misma app u otra;
- que hayas **reiniciado** si la ruta es nueva;
- que el `route-id` que esperas sea el que declaraste (o `plugins`, `api`,
  `method:<name>` para los espacios del host).

Si la ruta responde `404` solo en `serve` y no en `dev`, no es la ruta: es el
reenvío `/plugins/<app>/*`, que **solo existe en desarrollo**. En producción,
usa la ruta declarada (por ejemplo `/apps/<app>`) o `/api/plugins/<app>/*`.

### 5. El método no responde

```text
declared an `overrides` method with nothing below it; not registered
```

Un `overrides = true` sin base debajo no publica nada, a propósito. Si el método
es nuevo, pon `overrides: false`. Si de verdad sustituyes, declara la capacidad
`overrides` y verifica el nombre exacto.

### 6. El evento no llega

- ¿El DocType es exactamente el que declaraste en `doctypes/*.json`?
- ¿El punto es uno de los 20 de [ciclo de vida](/apps/ciclo-de-vida/)?
- ¿El `event` llega en kebab-case (`before-save`, no `before_save`)?
- Si el handler anterior abortó, los posteriores no se ejecutan.
- Si el evento viene de `hooks.json`, ¿el handler es un método publicado por la
  app (o un `server_script:<name>` que existe)? Un nombre que no resuelve aborta
  la carga del componente.
- Un `after-*` es duradero: si el guest está caído, la fila queda `pending` en
  `app_event_outbox` y se reintenta; no esperes entrega instantánea.

### 7. El job no se ejecuta

`handle-job` necesita que el rol `worker` esté activo y que la cola responda.
Comprueba el rol y la conexión con `ferris doctor`. Un job cuyo `job-type` no
maneja ninguna app cargada falla de forma visible: reintenta y acaba en la cola de
descartes, no se pierde en silencio.

### 8. Una superficie no compilada

```text
unsupported: datagrams::udp-connect (no datagram transport in this runtime)
```

El error llega con la variante tipada `unsupported` (o `unimplemented` cuando no
existe implementación alguna). El host se compiló sin ese vertical. Consulta
`platform::features()` antes de llamar y comprueba el binario con `ferris info`.
Una capacidad declarada que el host no compiló se registra y la app sigue
cargando.

## Inspeccionar sin adivinar

```bash
# descriptor proyectado: capacidades, rutas y métodos
curl -s localhost:8000/plugins/mi-app | jq .

# ¿está el componente donde el host lo busca?
ls -l apps/mi-app/mi-app.wasm apps/mi-app/plugins/mi-app.wasm 2>/dev/null
ls -l sites/acme/plugins/mi-app/mi-app.wasm 2>/dev/null

# el mundo: metadata y lo que la app ha escrito
find apps/mi-app -maxdepth 2 -type f | sort

# ¿qué compiló el binario?
ferris info

# el feed de UI
curl -s localhost:8000/api/ui-extensions | jq '.revision, [.apps[].owner]'
```

`/plugins/<app>` se genera **proyectando** el descriptor, no reenviando lo que
dijo el guest: si algo no aparece ahí, no está declarado. Redacta el material TLS
inline y no incluye valores de configuración.

```bash
# un jq que resuelve la mitad de las dudas
curl -s localhost:8000/plugins/mi-app \
  | jq '{caps: .capabilities, routes: [.routes[] | {id, method, path}],
         methods: [.methods[].name]}'

# los DocTypes vienen del bundle de archivos y del registro
curl -s localhost:8000/api/doctype | jq -r '.data[].name'
```

## `ferris doctor`

```bash
ferris doctor
```

Comprueba toolchain, layout del proyecto (bench o app), configuración, base de
datos, Redis, target WASM, la matriz de features del host y que `wit/ferris.wit`
declara la misma versión de `ferris:framework` que enlaza el binario. Un WIT
antiguo compila y produce un componente que el host no instancia; `doctor` lo
detecta antes del primer build. No inspecciona el descriptor de una app: para eso
está `/plugins/<app>`.

## Checklist de aislamiento

1. `ferris doctor` en verde.
2. El `.wasm` está en `apps/<app>/<app>.wasm` (bench) o en `plugins/<app>.wasm`
   (layout plano), y su nombre es el de la app.
3. `[apps] enabled` está vacío o contiene exactamente ese nombre.
4. `/plugins/<app>` responde 200 y el descriptor lista lo que esperas.
5. La ruta aparece en `.routes` **y** no hay línea de rechazo en el log.
6. En `serve`, usas la ruta declarada o `/api/plugins/<app>/*`, no
   `/plugins/<app>/*`.
7. `platform::grants()` contiene lo que la llamada necesita; si no, el 403 lo
   nombra.
8. Para trabajos: el rol correspondiente está activo y la cola responde.
9. El usuario con el que pruebas tiene permiso sobre el DocType; una app no es
   un administrador.

:::caution[No borres la caché de build para “arreglar” algo]
Una recompilación completa del grafo tarda mucho y no explica por qué un
componente no instancia. El diagnóstico está en `wasm-tools component wit`, en
`/plugins/<app>` y en el log del host.
:::
