---
title: Glosario
description: Los términos que Ferris usa con un significado propio, en una frase cada uno.
---

## Modelo de datos

**DocType**
La unidad de modelado: un nombre, un módulo, campos, permisos y flags. Se declara
en Rust o en `plugins/<app>/doctypes/*.json` para una app. Es a la vez el esquema
y el formulario.

**DocField**
Un campo de un DocType: `fieldname`, `fieldtype`, `label`, `options`, `reqd`,
`permlevel`, etc. En la base de datos es una fila de la tabla `DocField`, hija de
`DocType`.

**Fieldtype**
El tipo de un DocField (`Data`, `Select`, `Table`, `Secret`, …). Son 47 nombres
canónicos; ver [fieldtypes](/referencia/fieldtypes/).

**DocPerm**
La regla de permisos de un rol sobre un DocType: `read`, `write`, `create`,
`delete`, `submit`, `select`, `if_owner`, `permlevel`. Vive en `tabDocPerm`. Una
fila `Custom DocPerm` puede sustituir las reglas del rol con
`replace_standard`; `select` es el derecho normal de ver el DocType en una lista
o picker, no el marcador de sustitución.

**DocStatus**
El estado del ciclo de vida: `0` borrador, `1` enviado, `2` cancelado. Un
documento enviado no se edita ni se borra; se cancela y se enmienda.

**Single**
Un DocType con exactamente un documento, nombrado igual que el DocType. Se sirve
por `/api/single/{doctype}` y no admite crear ni borrar.

**Child table**
Un DocType que solo existe dentro de otro (`Table`/`Table MultiSelect`). Sus
filas llevan `parent`, `parenttype`, `parentfield` e `idx`.

**Virtual (DocType o campo)**
Un DocType o campo cuyo valor no está almacenado, sino que lo sirve un proveedor
registrado. Escribirlo se rechaza con `VirtualFieldReadOnly`: el valor se calcula
al leer.

**Naming Series**
El patrón con el que se genera el `name` de un documento (`TASK-.#####`). El tipo
de naming (snake_case en el wire) puede ser `series`, `naming_series`, `uuid`,
`auto_increment`, `field`, `prompt`, `expression`, `expression_old_style`,
`random` o `script`.

**Módulo**
La sección del Desk a la que pertenece un DocType (`Build`, `Users`, `Email`,
`Printing`, …). Agrupa, no autoriza.

**Workspace**
Una entrada de navegación del Desk: enlaces, atajos, gráficas y tarjetas. Se
declara en código o en el DocType `Workspace`.

## Frontend

**Desk**
La aplicación de administración de Ferris: formularios, listas, kanban,
calendario, dashboards, permisos y personalización. Es una **SPA SolidJS 2**
(`ferris-desk-web`, CSR con Vite) sobre el núcleo Rust compilado a wasm; el
servidor la sirve en `/desk` y `/login`.

**Desk SPA / bundle**
La salida de `bun run build` en `ferris-desk-web/dist`: `index.html`, `assets/`
con hash y `pkg/*.wasm`. El servidor la resuelve desde `FERRIS_DESK_DIR`,
`./desk` o el checkout (`ferris-desk-web/dist`).

**Núcleo del Desk**
`ferris-desk-core`: estado, comandos, reducers, validación y proyección de la
vista, en Rust puro y sin I/O. Se publica al navegador como `pkg/desk_form.js` y
`pkg/desk_list.js` (+ sus `.wasm`), generados con `wasm-bindgen`.

**Desk route**
Una ruta del Desk: `/desk/{module}/{doctype}` para la lista y
`/desk/{module}/{doctype}/{name}` para el documento. El tercer segmento también
puede ser `layout`, `list`, `kanban`, `calendar`, `tree`, `gantt` o `report`.

**Effect**
La orden que el núcleo emite para que el host haga el I/O (una petición HTTP, un
toast, persistir una vista). `ferris-desk-web/src/lib/effects.ts` es el único
ejecutor y el único `fetch` del frontend.

**Client Script**
Script de navegador que escribe un administrador. El servidor lo entrega por
`GET /api/scripts/client/{doctype}` y el Desk lo carga como módulo blob (nunca
con `eval`), con una API mínima sobre el formulario y eventos de campo y fila.

**App metadata**
El bundle de archivos del mundo de una app: `doctypes/`, `fixtures/`,
`hooks.json`, `reports/`, `print_formats/`, `actions/`, `server_scripts/` y
`client_scripts/`. Es la fuente de verdad de la metadata durable; `describe()`
solo declara la superficie de runtime.

**Fixture (`create` / `upsert`)**
Una fila de referencia que viaja en `fixtures/*.json` y se identifica por
`name`. `create` es el default y deja intacta una fila existente; `upsert` es el
opt-in que actualiza los datos de referencia cuando el fichero difiere.

**DocStore**
El repositorio de documentos del **servidor** (`ferris_api::DocStore`): lee,
escribe, valida y versiona contra la base. El navegador no tiene esa fachada;
habla por efectos contra `/api`.

## Plugins y extensibilidad

**WIT**
WebAssembly Interface Types: el contrato estático entre el host y un plugin.
Ferris publica `ferris:framework@0.4.0` en `ferris-wasm/wit/ferris.wit`, con
dieciséis interfaces: `types`, `data`, `http`, `streams`, `datagrams`, `dns`,
`platform`, `config`, `cache`, `jobs`, `pki`, `process`, `events`,
`descriptor-ui`, `descriptor-network` y `descriptor`. El world `ferris-app`
importa catorce (62 funciones `async`) y exporta nueve funciones `async`.

**World** (mundo)
El directorio propio de una app, `<wasm_dir>/<app>/`, montado en `/world` dentro
del sandbox. En un bench es `apps/<app>/`; en un sitio,
`sites/<site>/plugins/<app>/`; en un `--standalone`, `plugins/<app>/`. Contiene
`customizations/`, `data/`, `files/`, `secrets/` y el bundle de metadata que la
app declare. Es el único sitio del disco que el guest puede escribir.

**Capability**
Un permiso que la app **declara** en `describe()`. Las primordiales se conceden
con la declaración; una específica exige además la aprobación del operador en
`grants.toml`. Una llamada fuera del conjunto efectivo falla con
`permission-denied`.

**Service identity** (principal de servicio)
La identidad con la que corre un job anónimo o de cron: `User { id: "app:<name>",
roles: <service_roles aprobados> }`. La app pide los roles en `plugin.toml` y el
operador los aprueba en `grants.toml`; no puede autoconcedérselos.

**Feature**
Un subsistema compilado en el binario (`web`, `realtime`, `print`, …). Es distinto
de una capability: la feature dice qué **puede** hacer el host; la capability,
qué le **has concedido** a una app. Ver
[features del host](/referencia/host-features/).

**Descriptor / `describe()`**
La exportación con la que una app declara su superficie **de runtime**: un record
con `capabilities`, una lista plana de `declaration` (rutas, métodos, temas,
workspaces, widgets, canales…) y `version`. Los DocTypes y el resto de metadata
durable no están aquí: viven en archivos del mundo. Es un valor tipado del WIT,
no JSON libre.

**Hook**
Código que el motor ejecuta en un punto del ciclo de vida (validación, antes o
después de guardar, submit, cancel). En plugins, el export es
`doctype-event`; `hooks.json` permite además suscribirse a cualquier DocType con
un método publicado o un `server_script:`, y derivar campos con `patch`.

**`expected-version`**
El `modified` que el cliente leyó antes de escribir. `update`, `submit`, `cancel`
y `delete` lo comparan con la fila almacenada y un desajuste es `conflict` (409)
con el valor actual; `none` conserva la última escritura gana.

**Clave de idempotencia**
Clave por app que `data::apply` registra junto al hash del lote y su resultado,
en la misma transacción. Un reintento idéntico devuelve el resultado guardado y
reutilizarla con otro lote es `conflict`.

## Operación

**Site / tenant**
Una instalación con su propia base de datos, ficheros y apps. `ferris tenant`
gestiona los ficheros de tenant; `TenantConfig` guarda host, base de datos y
correo del admin.

**Feature matrix**
La comparación entre lo compilado (`host_features`) y lo pedido en
`[features]`. Un desajuste es un error de arranque, no un warning.

**Audit Event**
El DocType append-only en el que el host registra cada escritura de documento:
actor, app, DocType, nombre, acción y correlación. El cuerpo de la petición no
elige esos valores; la fila no se edita ni se borra.

**Worker stack**
La pila de cada hilo del runtime (`[runtime] worker_stack_mb`, 16 MiB por
defecto). Evita que los hooks post-commit de `data.apply` desborden la pila por
defecto de tokio; se ajusta con `FERRIS_WORKER_STACK_MB`, no con `RUST_MIN_STACK`.

**Single writer (SQLite)**
La regla de un pool SQLite: una sola conexión, porque el motor serializa las
escrituras. API, worker y scheduler de un proceso comparten esa sesión; un
segundo proceso contra el mismo fichero no es un despliegue soportado.

**bench**
En Frappe, la herramienta de línea de órdenes que crea sitios y arranca
procesos. En Ferris ese papel lo cubre el binario `ferris` (`new`, `dev`,
`serve`, `migrate`, `doctor`); `ferris benchmark` es el subcomando de medición,
no un reemplazo de `bench`.

**Acción (`DocType Action`)**
Una fila que declara un botón de documento, colección, fila o global. `context`
elige la superficie, `target` lo que recibe y `placement` el hueco;
`requires`/`visible_if`/`enabled_if` deciden si se ofrece y el servidor ejecuta
`POST /api/action/...` resolviendo la fila. Un campo `Button` la referencia por
`options`. Ver [Actions, Links y Customize](/conceptos/actions-links-customize/#doctype-action).

**Acción global**
Una `DocType Action` con `context = Global` y sin `document_type`. Se lista en
`GET /api/actions` y se ejecuta en `POST /api/action/global/{action}`; no aparece
en un formulario ni en una fila.

**DocType Link**
Una fila que añade un grupo al panel Connections: `link_doctype`,
`link_fieldname` y, si el campo vive en una tabla hija, `table_fieldname`. No es
código: es dato del sitio.

**Customize / Property Setter**
La capa de personalización en tiempo de ejecución: campos añadidos (`Custom
Field`) y propiedades sobrescritas (`Property Setter`), incluido `insert_after`
para reordenar campos efectivos.

:::tip[Dónde se define cada término]
Cada entrada apunta a una página que lo desarrolla. Si un término no aparece
aquí, busca en [DocTypes incluidos](/referencia/doctypes-incluidos/) o en la
[ruta del código](/arquitectura/crates/).
:::
