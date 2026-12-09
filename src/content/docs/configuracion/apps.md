---
title: Apps
description: Componentes WASM en el catálogo apps/ o en plugins/, su mundo, las rutas que publica el host y las customizaciones.
---

Una **app** de Ferris es un componente WebAssembly que declara su superficie de
runtime —rutas, métodos, widgets, dashboards y capacidades— en `describe()`, y su
metadata durable —DocTypes, fixtures, hooks, informes y scripts— en archivos
dentro de su mundo. Implementa el contrato `ferris:framework@<version>` del host
(ver [El contrato WIT](/apps/wit/)). El servidor lo descubre en disco, lo publica
y lo aísla en su propio directorio, llamado **mundo**.

```toml
[apps]
wasm_dir = "apps"        # bench; un --standalone usa "plugins"
enabled = []
```

| Clave | Por defecto | Qué hace |
|---|---|---|
| `wasm_dir` | `"./plugins"` | Directorio del que se leen los componentes. El scaffold de bench escribe `"apps"`. |
| `enabled` | `[]` | Lista blanca de apps; vacío significa "todas las del directorio". |
| `plugin_tls_port` | sin definir | Puerto para rutas `tls-server` de una app. |
| `plugin_tls_ports` | `{}` | Puerto por app, con prioridad sobre el anterior. |

Una app listada en `enabled` sin componente es un **error de arranque**. Una app
que el operador pidió y desaparece en silencio es peor que un servidor que se
niega a levantar.

`wasm_dir` relativo se resuelve contra la raíz del bench (o contra el directorio
de la app en un `--standalone`). `FERRIS_PLUGINS_DIR` puede mover los mundos
fuera del proyecto; el directorio de componentes sigue siendo `wasm_dir`.

## Dos catálogos, dos layouts

El **catálogo global** de un bench es `apps/`; cada subdirectorio es un paquete
listo para instalar en un sitio:

```text
apps/
└── facturacion/
    ├── facturacion.wasm    # el componente
    ├── plugin.toml         # name + version + [config] (+ service_roles)
    ├── world/              # plantilla: customizations, data, files, secrets y metadata
    └── assets/
```

El layout **plano** sigue funcionando, y es el de un `--standalone`:

```text
plugins/
├── facturacion.wasm          # layout plano: gana si existen los dos
└── facturacion/
    ├── facturacion.wasm      # componente dentro de su mundo
    ├── customizations/
    ├── data/
    ├── files/
    └── secrets/
```

- `plugins/<app>.wasm` es lo que escribe `ferris build` y tiene prioridad. Una
  copia dentro del mundo nunca eclipsa un componente recién compilado.
- `plugins/<app>/<app>.wasm` permite publicar el mundo completo como una unidad.
- Nada más profundo se escanea: `customizations/`, `files/` o `secrets/` no se
  confunden con apps.

Con `wasm_dir = "apps"`, el descubrimiento encuentra
`apps/<app>/<app>.wasm`: el paquete de catálogo. La app se publica en el host
igual que en el layout plano, pero además puede copiarse a un sitio con su
versión fijada. Ver [Sitios](/configuracion/sites/).

```bash
ferris build --app billing             # apps/billing/billing.wasm + plugin.toml + world/
ferris app install ruta/al/paquete     # publica en el catálogo global
ferris site install-app billing --site acme
ferris app list                        # qué hay en el catálogo y en qué sitios
```

El nombre debe ser un identificador de crate: letras ASCII, dígitos, `-` y `_`,
hasta 64 caracteres. Un nombre con `/`, `.` o `..` se rechaza antes de convertirse
en componente de ruta.

## El target del componente

`ferris new` escribe `target = "wasm32-wasip3"` en `.cargo/config.toml` y fija
los targets `wasm32-wasip3` y `wasm32-wasip2` en `rust-toolchain.toml`. La app
declara así su target: `ferris build` y `ferris dev` lo respetan y no mueven una
app existente.

- una app creada antes de `0.4.0` que declara `wasm32-wasip2` sigue compilando
  ahí; el host enlaza las superficies de preview 2 y preview 3 a la vez. Para
  cargarla en un host `0.4.0` hay que recompilarla contra el contrato `0.4.0`
  (WIT nuevo, exports e imports `async` y cuerpos `stream<u8>`): el target no
  cambia, el contrato sí;
- sin declaración, el CLI usa un único target de componente del
  `rust-toolchain.toml`, después un artefacto que ya exista en `target/`, y por
  último `wasm32-wasip3`;
- el scaffold fija `[profile.dev] opt-level = 1`, para que el perfil de
  desarrollo compile el componente con una optimización mínima.

La superficie p3 de `wasmtime-wasi` 49 es experimental e incompleta. En el
contrato `0.4.0` los nueve exports y las 62 funciones importadas son `async
func`; los cuerpos de `request`/`response` son `stream<u8>` y el HTTP saliente
sigue en `list<u8>`. El detalle está en
[asincronía e hilos](/apps/async-y-hilos/).

## El mundo

Cada app habilitada posee `<wasm_dir>/<app>/` con cuatro subdirectorios base y,
si declara metadata, el bundle de archivos:

| Directorio | Contenido |
|---|---|
| `customizations/` | Custom Fields y Property Setters exportados, un JSON por DocType. |
| `data/` | Datos propios de la app. |
| `files/` | Blobs que adjunta. |
| `secrets/` | Material sensible; nunca se sirve por HTTP. |
| `doctypes/` | Un `DoctypeMeta` JSON por archivo. |
| `fixtures/` | Filas de referencia, `create` por defecto y `upsert` opt-in por archivo. |
| `hooks.json` | `doc_events`, `scheduler` y `patch`. |
| `reports/`, `print_formats/`, `actions/`, `server_scripts/`, `client_scripts/` | Una fila del DocType homónimo por archivo; `actions/` reconcilia las filas `managed` de la app. |

En un bench el mundo es `apps/<app>/`; en un sitio instalado,
`sites/<site>/plugins/<app>/`; en un `--standalone`, `plugins/<app>/`. El CLI
crea las cuatro carpetas al arrancar `serve`, `run` y `dev`. El guest la ve
montada, lectura/escritura, en `/world` (rutas absolutas: WASI no tiene un
directorio de trabajo global).

El montaje **es** el sandbox: wasmtime rechaza `..`, rutas que salen de la raíz y
un root que sea un symlink. El montaje es por instancia, así que una app no ve el
mundo de otra. La capacidad `filesystem` es primordial y se decide al instanciar,
antes de que `describe()` pueda declarar nada.

## Customizaciones

El editor del Desk escribe las mismas propiedades que la API. El payload que se
exporta tiene esta forma:

```json
{
  "doctype": "Invoice",
  "fields": [
    { "fieldname": "centro_costes", "fieldtype": "Data", "insert_after": "customer" }
  ],
  "properties": [
    { "property": "title_field", "value": "customer" }
  ]
}
```

```bash
# Exporta el estado actual del DocType al mundo de la app
curl -X POST http://localhost:8000/api/customization/Invoice/export \
  -H 'Content-Type: application/json' \
  -b cookies.txt \
  -d '{"app": "facturacion"}'
```

La ruta escribe `<mundo>/customizations/<doctype>.json`. El nombre del fichero se
sanea, por eso el JSON lleva el `doctype` explícito: el stem no se puede
revertir.

`ferris migrate` lee `customizations/*.json` de cada mundo habilitado y hace
upsert en `tab_custom_field` / `tab_property_setter`. Es el modelo de fixtures de
Frappe: la app es dueña del payload y la base de datos es una proyección. En un
bench, `ferris build` copia esos JSON a `apps/<app>/world/customizations/` para
que viajen en el paquete; un sitio los recibe al instalarlo.

:::note
La importación de `customizations/` ocurre en **migrate**, no en cada arranque.
Una edición hecha en el Desk después del último export no se revierte al
reiniciar. Los upserts son idempotentes: ejecutar `ferris migrate` dos veces no
duplica nada. Borrar un campo del JSON **no** borra la fila; eso es una acción
explícita del Desk.
:::

## Metadata en archivos

`describe()` es runtime: no declara DocTypes. La metadata durable vive en el
mundo, un archivo por registro:

```text
plugins/mi-app/
  doctypes/Factura.json
  fixtures/divisas.json
  hooks.json
  reports/ventas.json
  print_formats/carta.json
  actions/acciones.json
  server_scripts/valida.json
  client_scripts/aviso.json
```

| Archivo | Contenido |
|---|---|
| `doctypes/*.json` | El JSON completo que acepta `DoctypeMeta`: `name`, `fields`, `permissions`, `is_submittable`, `is_child_table`, `is_single`, `is_virtual`, naming, índices. |
| `fixtures/*.json` | Un array `[{ "doctype", "name", … }]` o `{ "doctype", "mode", "records": [ … ] }`; identidad por `name`, `create` por defecto y `upsert` opt-in. |
| `hooks.json` | `{ "doc_events": { "<DocType>": { "<event>": ["app.mod.fn"] } }, "scheduler": { "daily": ["app.mod.fn"] }, "patch": { "<DocType>": ["app.mod.fn"] } }`. |
| `reports/*.json` y el resto | Una fila del DocType homónimo (`Report`, `Print Format`, `DocType Action`, `Server Script`, `Client Script`). |

El orden de aplicación es fijo: `doctypes/`, `customizations/`, `fixtures/`,
`reports/`, `print_formats/`, `actions/`, `server_scripts/`, `client_scripts/` y
`hooks.json`. El bundle completo se parsea y valida **antes** de aplicar nada; un
JSON inválido, un DocType duplicado, reservado o de otra app, o un
`server_script:` inexistente aborta y nombra el archivo y el campo. Reaplicar es
idempotente y quitar un archivo deja de gestionar la fila sin borrarla; la
excepción es `actions/`, que reconcilia sus filas `managed` y borra las que la
app ya no declara. Las entradas `scheduler` de `hooks.json` se registran como
filas de `schedules` con un id determinista por `(app, handler, cadencia)`;
quitarlas del archivo las poda.

`ferris app install` **valida** el bundle del paquete; `ferris site install-app`
y `ferris migrate` lo aplican, `serve` lo aplica al arrancar (y falla si no
valida) y `ferris dev` lo reaplica en cada recarga. Los
handlers de `hooks.json` se cablean después de publicar el componente, porque el
host necesita el descriptor para distinguir un método real de una errata. El
detalle está en [ciclo de vida](/apps/ciclo-de-vida/#hooks-de-documento).

### Fixtures: `create` por defecto

Un fixture es una fila de referencia; su identidad es `name`. En la forma
agrupada, el archivo declara qué hacer con una fila que ya existe:

```json
{
  "doctype": "Currency",
  "mode": "upsert",
  "records": [
    { "name": "EUR", "currency_name": "Euro", "currency_symbol": "€", "fraction_units": 100 }
  ]
}
```

| `mode` | Si la fila existe |
|---|---|
| `create` (default) | No la toca. Es lo que impide que `serve` pise un dato vivo al reaplicar el bundle. |
| `upsert` | La actualiza solo cuando el fichero difiere; es el opt-in para divisas, unidades y estados. |

La forma plana (`[{ "doctype", "name", … }]`) no tiene cabecera donde declarar
`mode`, así que siempre crea. Un valor distinto de `create`/`upsert` aborta la
carga nombrando el archivo. Los campos de sistema se ignoran: los pone el motor.

## Rutas y métodos

Con la feature `wasm`, el servidor publica:

| Ruta | Función | ¿Producción? |
|---|---|---|
| Rutas declaradas (`path`) | `handle-request` con el `route-id` de la ruta. | Sí. |
| `/plugins/{app}` | Descriptor proyectado de la app. | Sí. |
| `/plugins/{app}/asset/{*path}` | Assets estáticos, same-origin. | Sí. |
| `/plugins/{app}/widget/{widget}` | HTML de un widget renderizado por el guest. | Sí. |
| `/api/plugins/{app}/{*rest}` | Superficie de API declarada por la app. | Sí. |
| `/plugins/{app}/{*rest}` | Reenvío directo al guest. | **Solo en `ferris dev`.** |
| `/api/method/{method}` | Método del registro; una app puede sustituir uno base. | Sí. |

Las rutas que declara `describe()` se montan en la **raíz** del router y cada una
lleva su método, su `auth` y su límite de cuerpo. `/` se rechaza: reclamaría todo
el namespace. El scaffold declara `/apps/<app>` y un stream `/ws`.
`/plugins/<app>/*` es una superficie de desarrollo con sesión opcional: en
producción expondría el guest sin la política por ruta que sí aplican las rutas
declaradas y `/api/plugins`, así que `serve` responde `404` ahí. La entrada de
producción es la ruta declarada (por ejemplo `/apps/<app>`) o
`/api/plugins/<app>/*`.

El detalle de autorización, prefijos reservados y `%stream` está en
[Mundo, rutas y métodos](/apps/mundo-y-rutas/).

Las capacidades específicas (egress que amplía un límite, TLS, streams, PKI y
`overrides`) se **piden** al declararlas en `describe()` y el operador las
**aprueba** en `grants.toml` con `ferris app install --grant <capacidad>` o
`--yes`; el host rechaza la llamada si falta cualquiera de las dos. Las
primordiales no necesitan aprobación. Ver
[firma y grants](/guias/firma-de-apps/).

```toml
# Dos apps con rutas TLS necesitan un puerto cada una:
# un puerto no puede llevar dos certificados.
[apps]
enabled = ["portal", "kiosco"]
plugin_tls_port = 8443

[apps.plugin_tls_ports]
kiosco = 8444
```

## Pool de instancias

El runtime **no expone el tamaño del pool**: no hay `[wasm] instances_per_app`
ni `[wasm.app_instances]`. El store del host **no conserva instancias en reposo**: una app solo-metadata se
proyecta y se libera; una app con handlers ejecuta en `ferris-appd` y el host
suelta también su copia de metadata/UI en cuanto arranca el worker. La única
excepción son los DocTypes/campos virtuales, que necesitan un proveedor vivo.
El suelo automático de dos instancias para `doc_events` ya no se aplica, porque
esos eventos los ejecuta el worker. Para más concurrencia se escala el proceso
con réplicas, que siguen necesitando sesiones compartidas y un único
scheduler. `site_config.json` ignora un
`plugins.<app>.instances` heredado.

## Aislamiento por proceso (automático)

El host decide si una app necesita su propio proceso POSIX. **No hay que
configurarlo**:

- Una app que declara **handlers** — rutas, métodos, widgets, dashboards,
  website, un listener TLS, o `hooks.json`/DocTypes virtuales en su mundo —
  corre en `ferris-appd`. Los `assets/*` declarados son ficheros estáticos y no
  arrancan un worker; solo un asset dinámico servido por `ui-asset` lo necesita.
- Una app que solo declara **metadata o fixtures** — temas, carpetas,
  workspaces, form views, config, locales, DocTypes normales, fixtures, informes,
  print formats — se proyecta desde `describe()` y se libera: no arranca
  `ferris-appd` y no conserva una instancia viva.

El host conserva la base de datos, la red y los permisos: el worker carga el
componente y atiende `describe`/`handle-request`, pero cada import (`data`,
`http`, `config`, `cache`, `schema`, `scheduler`, `process`, `pki`, …) viaja por
un socket Unix al `RealHostApi` del host con el usuario del request. El servidor
registra los métodos en `/api/method/<name>` y monta las rutas declaradas con su
auth (`none`/`session`/`capability`), reutilizando las capas de sesión, CSRF e
identidad.

`[wasm.apps.<app>]` ya no selecciona el modo; solo afina el supervisor de las
apps que el host detecta como handler:

```toml
[wasm.apps.facturacion]
# opcionales: nice, call_timeout_ms, cgroup_root
```

- `nice` baja la prioridad del worker; el host conserva la suya.
- `call_timeout_ms` es el watchdog de liveness: una llamada que no contesta
  mata y reinicia solo esa app.
- `cgroup_root` crea un cgroup v2 por app (`cpu.weight`, `memory.max`, …).

### Autorización y supervisor

El worker recibe el usuario del request y llama al `RealHostApi` del host por
RPC; sus DocTypes y metadatos se aplican a la base del host al arrancar. Las
rutas declaradas se montan con su auth (`none`/`session`/`capability`) y las
capas de sesión, CSRF e identidad son las del host, no las del worker. El
supervisor es `ferris-appd`, resuelto junto al binario actual o por
`FERRIS_APPD_BIN`; arranca un proceso por app con cola FIFO y reinicia solo
esa app si falla o se cuelga.

### Límites y superficies fuera de esta fase

Las rutas `%stream` **WebSocket** de proceso están cubiertas: el host abre el
stream, reenvía chunks a `handle-stream` y cierra con `handle-stream-event`; los
datagramas también se tunelan. Los conectores salientes
(`streams.connect/listen/send/close`, `udp_*`, `raw_*`, `dns_*`) se reenvían por
RPC al `RealHostApi` del host, y el transporte del host entrega los chunks al
worker de la app.

La UI de una app de proceso no viaja por la copia del host: `ui-asset`,
`ui-widget` y `handle-job` se piden por RPC al worker. Los `assets/*` que son
ficheros se sirven estáticamente; los embebidos/dinámicos los devuelve el
worker.

Los hooks de proceso se instalan para los `DocType` que la app registra en su
módulo. Una escritura `EmitEvents` hecha **por la propia app** no reentrega sus
eventos de documento al worker: el worker está dentro de la llamada y el host
omite el evento reentrante con un aviso, en vez de encolarlo detrás y bloquear
ambos lados. Las escrituras que origina el host (Desk, API, otro worker) sí
llegan al worker. La metadata/UI declarada (temas, workspaces, config) se proyecta antes de
soltar la instancia; los assets, widgets y jobs se piden al worker por RPC.

`ferris dev` arranca la app de proceso en su worker y mantiene el store solo
como metadata/UI. Al cambiar el componente, el watcher reconstruye, recarga la
metadata/UI y arranca un worker nuevo, sustituyendo la cola de la app sin
reiniciar el host. Los métodos o rutas que solo declare el componente nuevo
siguen necesitando un reinicio de `ferris dev`, porque la tabla del router se
construye una vez al arrancar.

### Requisitos operativos

- `ferris-appd` debe resolverse (junto al ejecutable actual o mediante
  `FERRIS_APPD_BIN`); si no, el arranque falla cuando hay apps con handlers.
  `make build` compila ambos binarios.
- `cgroup_root` debe existir y ser escribible; si no, se desactivan los
  cgroups (aviso).
- `ferris dev`, `ferris run` y `ferris serve` arrancan las apps con handlers en
  su worker; no hay que cambiar de comando para desarrollo.
- `ferris doctor` reporta estos requisitos junto al resto de checks.

## Arranque y diagnóstico

El orden importa: el CLI construye el `PluginStore` **antes** de `Server::run`,
porque `build_router` monta `/plugins` y registra un handler por método
declarado. Un store creado después no publicaría nada hasta el siguiente
reinicio. El reloj de épocas de wasmtime se arranca antes de ejecutar
`describe()`, para que incluso el trabajo de boot esté limitado.

```bash
ferris serve
ferris doctor      # layout, config, WIT y target wasm
ferris info
```

`doctor` comprueba, dentro de una app, que `wit/ferris.wit` declara la versión del
host, que hay un target WASM instalado (`wasm32-wasip3`, `wasm32-wasip2`,
`wasm32-wasip1` o `wasm32-unknown-unknown`) y acepta tanto el layout de bench
(`apps/` + `sites/`) como el de app (`src/` + `wit/`). Si un componente no
aparece:

1. comprueba que el fichero está en `wasm_dir` y termina en `.wasm`;
2. comprueba `[apps] enabled` (una entrada sin fichero falla al arrancar);
3. ejecuta `ferris build` y vuelve a mirar el nombre del paquete, no el del
   binario;
4. revisa el log de `plugin_boot`: nombra el directorio y la app que no encontró.
