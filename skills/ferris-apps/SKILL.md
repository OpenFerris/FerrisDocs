---
name: Desarrollo de apps Ferris
description: Guía operativa para diseñar, implementar, validar y depurar apps WASM de Ferris (DocTypes, fieldtypes, campos, naming series, permisos, hooks, rutas, métodos, jobs y UI). Úsala cuando haya que crear una app, añadir o cambiar DocTypes/campos, decidir un fieldtype, definir una serie de nombres, escribir validaciones o hooks, publicar rutas/métodos, extender el Desk o investigar cómo se hace algo en la documentación de Ferris.
---

# Desarrollo de apps Ferris

**Cómo usar esta skill.** Lee esta página una vez de principio a fin; es
autosuficiente para el camino normal. Abre `references/…` solo cuando necesites
el catálogo completo de fieldtypes, las plantillas copiables o el detalle de un
contrato (naming, datos, rutas, ciclo de vida). No descargues `llms-full.txt` si
con una página concreta basta.

Ruta rápida: crear una app → §3 y §4; elegir campos → §6; condiciones → §7;
naming → §8; permisos → §9; reglas y hooks → §10; datos → §11; rutas → §12;
UI → §13; estándar y mantenimiento → §14.

## 0. Principio rector

Una app Ferris es **un componente WebAssembly + un world en disco**. El host
posee la base de datos, la red, los permisos y los sockets; la app declara y pide.
Todo lo demás se deduce de ahí:

1. **La metadata va antes que el código.** Un DocType, un campo, un permiso, una
   acción o una vista se declaran; no se programan a mano ni se meten en SQL.
2. **El servidor es la autoridad.** El Desk pinta `ViewState`; el motor revalida
   y reautoriza cada escritura. `depends_on`, un botón oculto o un Client Script
   no son reglas de negocio.
3. **La superficie mínima.** Declara solo lo que sirves. Un permiso, una ruta o
   una capability de más es deuda y superficie de ataque.
4. **No inventes APIs.** Antes de usar un campo, una clave JSON, una ruta o una
   firma WIT, léela en el código o en la página actual de la documentación.
5. **Greenfield.** Ferris es `0.x`: se renombra, se mueve y se borra sin capas de
   compatibilidad. Si cambias un contrato, actualiza todos los llamadores, la
   documentación y esta skill en el mismo cambio.

Alcance de esta skill: **apps de producto** (componentes WASM con DocTypes,
rutas, hooks y UI). Para añadir una vertical nativa al framework (un crate Rust
con `Module`), manda `FerrisFramework/AGENTS.md` y
`/arquitectura/modulos-nativos/`; no mezcles los dos caminos.

---

## 1. Cómo investigar la documentación

### 1.1 Orden de autoridad

| Orden | Fuente | Cuándo |
|---|---|---|
| 1 | **Código** de `FerrisCore` y `FerrisFramework` | Siempre que el dato sea un contrato: fieldtypes, claves JSON, firmas WIT, flags del CLI, rutas. |
| 2 | **Documentación actual** `FerrisDocs/src/content/docs/` | Para el modelo, el flujo y las recetas. |
| 3 | **Esta skill** | Como mapa y checklist. Si contradice al código o a la doc actual, gana la fuente superior y hay que corregir la skill. |
| — | `FerrisDocs/src/content/docs/0.2/` | **Archivo congelado.** No es la versión actual; no lo cites ni lo copies. |

Los tres checkouts deben ser hermanos:

```text
.../ferris/FerrisCore
.../ferris/FerrisFramework
.../ferris/FerrisDocs
```

### 1.2 Mapa de la documentación

Las rutas son de `FerrisDocs/src/content/docs/` y su URL pública es la misma sin
`.md`, con barra final.

| Necesitas | Página |
|---|---|
| Empezar una app, scaffold, cargarla | `/apps/getting-started/` (`apps/getting-started.md`) |
| Entender el world y las interfaces | `/apps/wit/` |
| Saber qué declara `describe()` | `/apps/descriptor/` |
| Capacidades y `permission-denied` | `/apps/capacidades/` |
| Ciclo de vida y hooks | `/apps/ciclo-de-vida/` |
| `/world`, rutas, métodos y auth | `/apps/mundo-y-rutas/` |
| Leer/escribir/listar/agregar documentos | `/apps/data/` |
| Botones y acciones | `/apps/acciones/` |
| Form view, widgets, dashboards, assets | `/apps/ui-extensions/` |
| Compilar por lenguaje | `/apps/building/` y `/apps/languages/` |
| Diagnosticar una app | `/apps/depuracion/` |
| DocType, flags y tabla física | `/conceptos/doctypes/` |
| Campos y fieldtypes | `/conceptos/campos-y-fieldtypes/` |
| Catálogo canónico de 47 fieldtypes | `/referencia/fieldtypes/` |
| Naming y series | `/conceptos/naming/` |
| Permisos, `if_owner`, `permlevel` | `/conceptos/permisos/` |
| `docstatus`, submit/cancel/amend | `/conceptos/docstatus/` |
| Workflows | `/conceptos/workflows/` |
| Reglas `depends_on` y compañía | `/referencia/reglas/` |
| Acciones, links y personalización | `/conceptos/actions-links-customize/` |
| Scripts (Client/Server/Script Report) | `/guias/scripts/` |
| Formularios: campo, validación, botón | `/guias/formularios/` |
| Listas, kanban, calendario, árbol | `/guias/listas-y-vistas/` |
| Jobs, cron, reintentos | `/guias/trabajos-y-scheduler/` |
| Informes e impresión | `/guias/informes-e-impresion/` |
| Ficheros y adjuntos | `/guias/archivos/` |
| Sitio público | `/guias/sitio-publico/` |
| API HTTP de recursos | `/api/recursos/` |
| Metadatos por HTTP | `/api/metadatos/` |
| Errores y permisos HTTP | `/api/errores-y-permisos/` |
| DocType builder en runtime | `/api/doctype-builder/` |
| Apps en disco, world y orden de aplicación | `/configuracion/apps/` |
| i18n de la app | `/configuracion/i18n/` |
| Distribución, versión y rollback | `/apps/distribution/` |

### 1.3 Recetas de búsqueda

Desde `FerrisDocs`:

```bash
# page index and descriptions
cat src/content/docs/index.mdx
rg -n "naming|Fieldtype|depends_on|is_submittable" src/content/docs --glob '!0.2/**'

# one page and its title
sed -n '1,220p' src/content/docs/conceptos/naming.md

# what the code says (source of truth)
rg -n "FIELDTYPES|NON_STORED_FIELDTYPES" ../FerrisCore/ferris-schema/src
rg -n "pub struct DoctypeMeta|pub struct FieldMeta" ../FerrisCore/ferris-schema/src
rg -n "world .*ferris-app|export .*describe" ../FerrisFramework/ferris-wasm/wit/ferris.wit
```

Desde `FerrisCore` o `FerrisFramework`, antepone `../FerrisDocs/`.

También hay tres vistas para agentes en el sitio publicado (o en
`http://localhost:4321` si está levantado):

```bash
curl -s https://openferris.github.io/FerrisDocs/llms.txt          # index
curl -s https://openferris.github.io/FerrisDocs/llms-full.txt     # corpus
curl -s https://openferris.github.io/FerrisDocs/apps/data.md      # one page
```

`llms.txt`/`llms-full.txt` excluyen el archivo `0.2/`. Usa el `.md` de la página
cuando solo necesites una cosa; no descargues el corpus entero por defecto.

### 1.4 Reglas de evidencia

1. **Localiza por búsqueda, confirma leyendo.** No afirmes nada por un `rg`.
2. **Los negativos se prueban por ausencia**, citando el `rg` que no encontró
   nada.
3. **No inventes APIs.** Si una clave, campo o función no está en el código ni en
   la doc actual, no existe.
4. **Marca lo no verificado.** Una comprobación que no corriste se reporta como
   tal; no se presenta como verde.
5. **No fijes números a mano.** La versión, el número de crates y la versión WIT
   se leen de `FerrisDocs/project.json`, los `Cargo.toml` y `ferris.wit`; no se
   copian a un ejemplo ni se asumen.

---

## 2. Modelo mental mínimo

- **FerrisCore** es la base: metadata, `ferris-schema`, motor de documentos
  (`ferris-document`), API (`ferris-api`), auth y tipos compartidos.
- **FerrisFramework** es el producto: Desk Solid, verticales, host wasmtime
  (`ferris-wasm`), supervisor (`ferris-appd`), servidor y CLI.
- **App** = componente + world. El componente implementa el world
  `ferris-app`; el world es `<wasm_dir>/<app>/` y el guest lo ve en `/world`.
- **Runtime vs durable.** `describe()` declara la superficie **runtime** (rutas,
  métodos, widgets, capabilities…). Los DocTypes, fixtures, hooks, informes,
  formatos y scripts son **archivos** del world; `describe()` no los declara.
- **DocType → tabla.** `tab<Name>` tiene columnas del sistema, una columna por
  campo declarado y tablas hijas reales para los `Table`. No hay blob JSON: un
  campo que no es columna ni tabla hija es un error de escritura.
- **Metadata efectiva.** El DocType registrado + `Custom Field` +
  `Property Setter` + `Custom DocPerm`. Es lo que ve cada request y lo que se
  sirve al Desk.
- **Dos comprobaciones independientes.** La capability decide si la **app**
  puede llamar; el permiso decide qué **filas y documentos** puede ver el
  usuario. Tener `docstore-write` no salta permisos.
- **El host ejecuta.** La app no abre sockets, no habla SQL y no lee
  certificados: pide por las interfaces del WIT y el host ejecuta con sus
  límites.

---

## 3. Elegir la superficie correcta

Antes de escribir código, decide qué pieza resuelve el problema:

| Necesitas | Usa | No uses |
|---|---|---|
| Guardar datos con permisos, formulario y lista | `doctypes/*.json` | una tabla propia en `/world` |
| Una regla que debe cumplirse siempre | hook `validate` / `Server Script` | `depends_on` o un Client Script |
| Una operación de servidor reutilizable | método publicado (`/api/method`) | una ruta nueva si basta un método |
| Un endpoint HTTP propio | fila `Route` en `fixtures/*.json` | `/plugins/<app>/*` en producción |
| Varias escrituras atómicas | `data::apply` con `ref`/`$ref` | un bucle de `data::write` |
| Trabajo largo o reintentable | `jobs::enqueue` / `jobs::schedule` | hacerlo dentro de `handle-request` |
| Un botón sobre un documento o una lista | `DocType Action` en `actions/*.json` | inyectar HTML en la barra |
| Reemplazar el cuerpo de un formulario | `form-view` + assets | parchear un componente del Desk |
| Una página propia en el Desk | `website` o `dashboard` | una ruta que devuelva HTML suelto |
| Una franja del menú lateral | `workspace` + `folder` | un DocType suelto (no aparece solo) |
| Traducir la app | `locale` + `locales/<tag>.toml` | literales en el código |
| Un dato de configuración no secreto | `config` (schema) | `localStorage` o un fichero ad hoc |
| Un secreto de la app | `/world/secrets/` | el repo, el descriptor o `config` |
| Un secreto del operador | `config` con `value-type = "secret"` | leerlo desde el guest |

---

## 4. Flujo end-to-end

### Paso 1 — Modela el dominio

Escribe, antes de tocar código:

- los **DocTypes** (nombre, propósito, flags, permisos);
- sus **campos** (fieldname, fieldtype, `options`, obligatoriedad, defaults);
- qué es **documento principal**, qué es **tabla hija** y qué es **Single**;
- la **naming strategy** de cada DocType;
- qué operaciones necesitan **servidor** (validar, calcular, integrar) y cuáles
  son solo **presentación**;
- qué debe ver cada **rol**.

Un DocType por concepto. No metas dos ciclos de vida en una tabla ni uses un
campo `Data` para algo que merece un `Link`.

### Paso 2 — Scaffold

```bash
ferris new mi-app                 # bench: apps/mi-app + config/ferris.toml + sites/
ferris new --standalone mi-app    # layout plano: mi-app/config + plugins/
ferris dev --app mi-app           # compila, carga y recarga al cambiar
```

La estructura de una app en bench:

```text
apps/mi-app/
  .cargo/config.toml   # target = wasm32-wasip3
  Cargo.toml           # cdylib + wit-bindgen (async-spawn)
  rust-toolchain.toml
  wit/ferris.wit       # copia exacta del contrato; no se edita
  src/lib.rs           # describe + los nueve exports async
  doctypes/*.json
  fixtures/*.json
  hooks.json
  reports/ print_formats/ actions/ server_scripts/ client_scripts/
  locales/en.toml
  docperm.toml
  plugin.toml
```

### Paso 3 — DocTypes

Crea `doctypes/<Name>.json`. El nombre del fichero es informativo: manda
`name`. Un `fieldtype` desconocido, un DocType duplicado o reservado, o un JSON
inválido abortan **todo** el bundle antes de aplicar nada.

```json
{
  "name": "Task",
  "module": "Projects",
  "description": "A task assignable to a person.",
  "title_field": "subject",
  "allow_rename": true,
  "allow_import": true,
  "allow_export": true,
  "fields": [
    { "fieldname": "subject", "fieldtype": "Data", "label": "Subject",
      "reqd": true, "in_list_view": true },
    { "fieldname": "status", "fieldtype": "Select",
      "options": "Open\nWorking\nDone", "default": "Open",
      "in_list_view": true, "in_standard_filter": true },
    { "fieldname": "due_date", "fieldtype": "Date", "label": "Due Date" }
  ],
  "permissions": [
    { "role": "Projects User", "read": true, "write": true, "create": true },
    { "role": "System Manager", "read": true, "write": true,
      "create": true, "delete": true }
  ]
}
```

Checklist del DocType:

- [ ] `name` único y estable; `module` agrupa en el Desk.
- [ ] `title_field` es el campo que un `Link` muestra como etiqueta.
- [ ] Los flags (`is_submittable`, `is_single`, `is_child_table`, `is_tree`,
      `is_virtual`, `track_changes`, `allow_rename`, `allow_delete`,
      `allow_import`, `allow_export`, …) son decisiones, no adornos.
- [ ] `permissions` declarados; sin regla, solo `System Manager` entra.
- [ ] `indexes`/`search_fields`/`sort_field` solo si hay consultas que los
      justifican.
- [ ] Si es `is_child_table`, no declara `parent`, `parenttype`, `parentfield`
      ni `idx`.
- [ ] Ni `is_single` ni `is_child_table` pueden ser `is_submittable`.

### Paso 4 — Permisos

Dos caminos válidos, no excluyentes:

- `doctypes/*.json` → `"permissions": [ … ]`: viaja con la metadata del
  DocType.
- `docperm.toml` junto a `plugin.toml`: `ferris site install-app` lo aplica a la
  base de datos de ese site. Es el que usa el scaffold; sus filas tienen la misma
  forma que `ferris role-permissions set`.

`docperm.toml` **no** lo aplica `ferris dev`: si necesitas que un rol no
administrador funcione en desarrollo, declara `permissions` en el DocType (viaja
en el bundle y se instala con la metadata) o escribe las filas con
`ferris role-permissions set`.

```toml
[[permissions]]
doctype = "Task"
role = "Projects User"
read = true
write = true
create = true

[[permissions]]
doctype = "Task"
role = "System Manager"
read = true
write = true
create = true
delete = true
```

Reglas:

- Los derechos son `false` por defecto: una fila que no nombra un derecho no
  concede nada.
- `if_owner = true` limita a las filas cuyo `owner` es el llamador.
- `permlevel > 0` protege campos concretos, no el documento.
- `All` significa todos los autenticados, no los anónimos.
- Prueba con un usuario **del rol declarado**. `admin@local` con
  `System Manager` no demuestra nada.

### Paso 5 — Naming

Declara la estrategia en el DocType; nunca escribas la serie a mano ni pases un
`name` “para arreglarlo”. Detalle completo en
`references/naming-series.md`.

```json
{ "name": "Task", "naming_series": "TASK-.#####" }
```

```json
{ "name": "Invoice", "naming_type": "naming_series",
  "fields": [ { "fieldname": "naming_series", "fieldtype": "Select",
                "options": "SINV-.#####\nCINV-.#####" } ] }
```

### Paso 6 — Reglas de negocio

| Dónde | Qué poner | Qué **no** poner |
|---|---|---|
| `doctypes/*.json` | `reqd`, límites, tipos, `depends_on`, `fetch_from` | invariantes de negocio |
| `hooks.json` + método publicado | validar, transformar, reaccionar | trabajo largo |
| `server_scripts/*.json` | validación/transformación Rhai pequeña | lógica que necesita estado o red |
| `client_scripts/*.json` | avisos, prefill, bloqueo de UX | seguridad o datos autoritativos |
| `patch` de `hooks.json` | campos derivados antes de validar | escribir el documento a mano |

Una regla de negocio va en `validate` (o `patch`), no en `depends_on`:
`depends_on` solo decide visibilidad en el Desk.

### Paso 7 — Rutas y métodos (solo si hacen falta)

Una app que solo aporta DocTypes, permisos y navegación **no necesita** rutas ni
métodos. Si necesita API:

- fila `Route` en `fixtures/*.json` → `handle-request` con `route-id` = su `name`.
- fila `Method` en `fixtures/*.json` → `POST /api/method/<name>` con
  `route-id = "method:<name>"`.
- El host **no interpreta placeholders**: te pasa el `path` restante y lo
  parseas tú.
- Una ruta nueva exige **reiniciar**; un hot reload no monta rutas nuevas.

### Paso 8 — Trabajo asíncrono

`jobs::enqueue` para una ejecución, `jobs::schedule` (o `hooks.json.scheduler`)
para cron. `handle-job` recibe `job_type` y `payload`; un error se reintenta y
acaba en dead-letter, no se pierde. No bloquees `handle-request` con trabajo
largo.

### Paso 9 — UI

Lo mínimo para que un DocType sea usable en el Desk:

1. Un `folder` (“Apps”, icono `package`).
2. Un `workspace` con `items` que apunten al DocType
   (`doctype: "Task"`, `route: None`).
3. Opcional: filas `UI Extension`, `Widget` y `Dashboard` en `fixtures/*.json`, y `website`/`asset` en `describe()`.

Un DocType sin workspace es accesible por URL pero no aparece en el menú.

### Paso 10 — i18n

1. Declara `Declaration::Locale("en")` (y cada locale que traduzcas).
2. Crea `locales/<tag>.toml` junto a `plugin.toml`.
3. Traduce por convención, no por identificador:
   `doctype.Task.label`, `doctype.Task.description`,
   `field.Task.subject.label`, `workspace.mi-app.label`.

### Paso 11 — Build, validación y carga

```bash
ferris dev --app mi-app       # development; reloads the worker on change
ferris build --app mi-app     # catalogue package in apps/mi-app/
wasm-tools validate apps/mi-app/mi-app.wasm
wasm-tools component wit apps/mi-app/mi-app.wasm | head -30
curl -s localhost:8000/plugins/mi-app | jq '{capabilities, routes, methods}'
ferris app install apps/mi-app --yes
ferris site install-app mi-app --site acme
ferris migrate
ferris doctor
```

Criterios de aceptación del componente:

- es un **componente**, no un core module;
- importa `ferris:framework@<versión>` y declara los **nueve exports async**;
- `request.body`/`response.body` son `stream<u8>`;
- no importa superficies fuera del contrato (WASI permitido; ni SQL ni sockets);
- los cuerpos de entrada se consumen y los de salida se cierran.

### Paso 12 — Probar y diagnosticar

Prueba siempre con un usuario real del rol declarado, y recorre: crear, editar,
listar, filtrar, submit/cancel/amend (si aplica), permiso denegado, validación
fallida, y la UI en móvil. El síntoma → causa está en §15 y en
`/apps/depuracion/`.

---

## 5. DocTypes a fondo

### 5.1 Qué genera un DocType

```text
DocType "Task" ──▶ tabTask (name, owner, docstatus, creation, modified,
                             modified_by, amended_from, workflow_state,
                             <one column per field>)
                   └─ each Table field goes to its own child table
```

- La tabla se crea en `ferris migrate` y, de forma perezosa, en la primera
  escritura (`ensure_table`).
- Un `Table` no tiene columna propia: sus filas viven en la tabla hija.
- `name` es la clave primaria y el identificador de la URL.
- `docstatus` es `0/1/2` (Draft/Submitted/Cancelled) y solo existe de verdad en
  `is_submittable`. Un campo `status` propio es estado de negocio, no sustituye
  a `docstatus`.

### 5.2 Flags que cambian el comportamiento

| Flag | Efecto |
|---|---|
| `is_submittable` | Habilita `docstatus` y `Submit`/`Cancel`/`Amend` (que además son permisos). |
| `is_single` | Un único documento, nombrado como el DocType; sin lista. |
| `is_child_table` | Solo vive dentro de un padre; sin naming propio. |
| `is_tree` | Jerarquía (nested set). |
| `is_virtual` | Sin tabla; las filas las sirve un `VirtualDoctypeProvider`. |
| `track_changes` | Historial en `tab_version`; ausente = `true`; los submittables siempre se auditan. |
| `allow_rename` | Sin él, `rename` devuelve `RenameNotAllowed`. |
| `allow_delete` | Señal de UI; el borrado real lo decide el permiso `Delete`. |
| `read_only` | El Desk no ofrece crear/editar; el motor sigue sirviendo. |
| `hidden` | Fuera de listas y búsqueda global. |

### 5.3 Metadata efectiva y runtime

- `Custom Field` añade campos; `Property Setter` cambia propiedades. El
  resultado es la metadata **efectiva**.
- `data::meta(doctype)` y `GET /api/doctype/meta/{doctype}` devuelven esa
  metadata efectiva.
- Un DocType sin registrar sigue siendo usable por la API dinámica, pero pierde
  validación declarativa, permisos de campo, virtuales y naming declarado.
- `POST /api/doctype` crea DocTypes en runtime (`custom = true`) con columnas
  reales; solo `System Manager`. Añadir un campo añade una columna nullable;
  quitar un campo **no** borra la columna ni los datos.

---

## 6. Campos: decisiones y parámetros

El catálogo canónico tiene **47 fieldtypes** en
`ferris_schema::fieldtype::FIELDTYPES`. El nombre es el de Frappe, con espacios y
mayúsculas exactas (`Small Text`, `Dynamic Link`, `Table MultiSelect`); no hay
alias camelCase ni minúsculas. Un nombre fuera de la lista se rechaza al cargar
la metadata.

### 6.1 Guía rápida por necesidad

| Necesito | Fieldtype | `options` / notas |
|---|---|---|
| Texto corto | `Data` | El tipo por defecto. `max_length` en caracteres. |
| Texto largo | `Text` / `Small Text` / `Long Text` | Elige por capacidad real, no por estética. |
| Texto enriquecido | `Text Editor` | HTML saneado. |
| Markdown | `Markdown Editor` | El Desk lo previsualiza. |
| Código | `Code` | `options` declara el lenguaje. |
| HTML de solo lectura | `HTML` | `options` es el HTML; no guarda valor. |
| HTML editable | `HTML Editor` | Extra de Ferris. |
| JSON real | `JSON` | Solo si el valor **es** JSON; se valida al escribir. |
| Entero | `Int` | No existe `Long Int`. |
| Decimal aproximado | `Float` | Solo magnitudes físicas; no dinero. |
| Dinero | `Currency` | Exacto, `NUMERIC(21,9)`; viaja como string decimal. |
| Porcentaje | `Percent` | Exacto; **no** se limita a 0–100 solo: declara `min_value`/`max_value`. |
| Valoración | `Rating` | Rango 0–5 por defecto; una cota declarada lo reemplaza. |
| Duración | `Duration` | Segundos en la base; el Desk compone `HH:MM:SS`. |
| Fecha / fecha-hora / hora | `Date` / `Datetime` / `Time` | ISO; `Datetime` acepta RFC 3339 o `YYYY-MM-DD HH:MM:SS`. |
| Semana ISO | `Week` | Extra; `YYYY-Www`. |
| Lista cerrada | `Select` | `options` separadas por `\n`. |
| Booleano | `Check` | `0`/`1`. |
| Referencia a otro documento | `Link` | `options` es el DocType destino; el motor verifica que exista. |
| Referencia cuyo destino lo dice otro campo | `Dynamic Link` | `options` es el **campo** que nombra el DocType. |
| Filas hijas | `Table` | `options` es el DocType hijo; tabla real. |
| Varios enlaces en una columna | `Table MultiSelect` | Nombres separados por comas; **no** es tabla hija. |
| Correo / teléfono / URL | `Email` / `Phone` / `URL` | Validación de formato en el motor. |
| Color | `Color` | Cadena de color con selector. |
| Contraseña irreversible | `Password` | Hash; toda lectura devuelve máscara. |
| Credencial recuperable | `Secret` | AES-256-GCM; solo `read_secret` en servidor. |
| Adjunto | `Attach` / `Attach Image` | Ruta o URL de `File`. |
| Fichero del store | `File` | Extra de Ferris. |
| Imagen derivada de otro campo | `Image` | `options` es el campo que tiene la ruta; no guarda valor. |
| Galería | `Attachment Gallery` | Los ficheros viven en el gestor de ficheros. |
| Firma | `Signature` | Data URL base64. |
| Código de barras | `Barcode` | — |
| Coordenadas | `Geolocation` | GeoJSON o `"lat,lon"`. |
| Valor calculado | `Read Only` o `virtual: true` | No editable. |
| Botón que lanza una acción | `Button` | `options` es el nombre de un `DocType Action`; no guarda valor. |
| Separador / pestaña / columna | `Heading` / `Section Break` / `Tab Break` / `Column Break` | Solo layout; no guardan valor. |
| Widget en el formulario | `Widget` | `options` = `<app>/<widget>`; no viaja en el payload. |

### 6.2 Parámetros de campo que de verdad hacen algo

| Propiedad | Efecto real |
|---|---|
| `fieldname` | Nombre en el documento y columna/clave. snake_case, estable. |
| `label` | Etiqueta visible; si falta, se usa `fieldname`. |
| `fieldtype` | Decide columna, validación y control del Desk. |
| `options` | `Select` (lista), `Link`/`Table` (DocType), `Image` (campo), `Button` (acción), `Code` (lenguaje), `Widget` (`<app>/<widget>`). |
| `default` | Valor inicial; se siembra al materializar un Single. |
| `reqd` | El motor rechaza el documento si es nulo. |
| `read_only` | El Desk no edita; el motor **no** lo impone por sí solo. |
| `hidden` | Fuera del formulario. |
| `unique` | Unicidad declarada; se materializa al crear el índice. |
| `allow_on_submit` | Único caso en que un campo puede cambiar con `docstatus = 1`. |
| `no_copy` | Se excluye al duplicar. |
| `depends_on` | Visibilidad condicional (Desk). No es regla de servidor. |
| `mandatory_depends_on` | Obligatoriedad condicional; el motor la evalúa al escribir. |
| `read_only_depends_on` | Solo lectura condicional; el motor la evalúa al escribir. |
| `fetch_from` | `"link_field.source_field"`: al cambiar el `Link`, copia el valor. |
| `fetch_if_empty` | Solo aplica `fetch_from` si el campo está vacío. |
| `in_list_view` | Columna disponible en la lista. |
| `in_standard_filter` | Filtro estándar de la lista. |
| `in_global_search` | Entra en la búsqueda global. |
| `in_preview` | Visible en la previsualización de la lista. |
| `permlevel` | Nivel de permiso de campo; `> 0` exige una regla `DocPerm` con ese nivel. |
| `precision` | Escala de `Float`/`Currency`/`Percent`; un valor con más decimales se rechaza. |
| `min_value`/`max_value`/`non_negative` | Límites numéricos. |
| `length`/`max_length` | Longitud en **caracteres**, no bytes. |
| `mask` | Enmascara la lectura salvo rol con permiso `mask` en ese `permlevel`. |
| `virtual` | Campo calculado: no se persiste y es de solo lectura. |
| `set_only_once` | El primer guardado lo fija; un update posterior lo rechaza. |
| `read_only_on_load` | Editable al crear, bloqueado al abrir uno existente. |
| `collapsible`/`collapsible_depends_on`/`hide_border` | Agrupación visual de una sección. |
| `print_hide`/`report_hide`/`print_width`/`width` | Salida impresa e informes. |
| `link_filters` | Filtro del picker de un `Link`; no amplía permisos ni salta la validación de existencia. |
| `ignore_user_permissions`/`ignore_xss_filter`/`convert_to_user_timezone` | Ajustes finos de seguridad y zona horaria. |

`depends_on`, `mandatory_depends_on` y `read_only_depends_on` **no** son reglas
de servidor: el Desk las evalúa; el motor solo aplica `reqd`, límites y tipo. Si
es un invariante, va en un hook `validate`.

### 6.3 Orden de validación del motor

1. `reqd` si el valor es nulo.
2. La regla del fieldtype (`Link`, `Select`, `Email`, `Phone`, `URL`,
   `Currency`/`Float`, `Int`, `Percent`, `Rating`, `Duration`,
   `Date`/`Datetime`/`Time`, `Check`, `JSON`, `Geolocation`, `Signature`,
   `Attach`/`Attach Image`).
3. `max_length` contando caracteres.
4. `min_value` y `max_value`.

Los tipos sin regla propia (`Text`, `Heading`, breaks) solo pasan por 1, 3 y 4.

### 6.4 Trampas frecuentes

- **Dinero en `Float`**: usa `Currency`. Un `Float` es aproximado; `Currency`
  viaja como string decimal canónico y se valida por escala.
- **`Percent` sin límites**: no se recorta a 0–100; declara `min_value` y
  `max_value`.
- **`Password` para un secreto recuperable**: se hashea y nunca se recupera. Usa
  `Secret`; el plaintext solo se obtiene con `read_secret` en servidor.
- **`JSON` como cajón de sastre**: solo si el valor es JSON de verdad. Un campo
  que no es columna ni tabla hija es error de escritura.
- **`Table MultiSelect` como si fuera `Table`**: es una lista de nombres en un
  `VARCHAR`, no filas hijas.
- **`Image` esperando un valor**: no guarda nada; muestra el fichero del campo
  que nombras en `options`.
- **`Link` a un DocType inexistente**: el motor valida la existencia al
  escribir (422 `LinkNotFound`). Un destino virtual lo decide su provider.
- **`naming_field` editable después del alta**: cuando `name == naming_field`,
  un update que cambie el campo se rechaza; se renombra el documento.

El catálogo completo, con el detalle de almacenamiento y validación, está en
`references/campos-y-fieldtypes.md` y en `/referencia/fieldtypes/`.

---

## 7. Condicionales (`depends_on` y familia)

Lenguaje propio, no JavaScript, evaluado en Rust. No hay `eval`, `new Function`
ni intérprete. Una gramática, dos políticas: el Desk **fail-open** (un error
muestra el campo), el motor **fail-closed** (un error rechaza la escritura).

Acepta:

- campos: `status`, `doc.status`;
- `parent.<field>` en una fila hija con el padre en contexto;
- `__islocal` (no tiene fila guardada) y `__unsaved` (nuevo o con cambios sin
  guardar);
- literales de texto, número, `true`/`false`/`null` (y `True`/`False`/`None`);
- listas y pertenencia (`in`, `not in`);
- `==`/`===`, `!=`/`!==`, `>`, `<`, `>=`, `<=`, `&&`, `||`, `!` (y `and`,
  `or`, `not`), paréntesis y menos unario;
- `.length` en listas y texto, `.includes(x)` en listas y texto;
- prefijo opcional `eval:`.

Rechaza (error tipado, nunca `false` silencioso): otros miembros, `doc.field.other`,
`parent` sin campo, aritmética, llamadas y métodos arbitrarios, y
`__islocal`/`__unsaved`/`parent.x` cuando el contexto no aporta el dato.

Ejemplos:

```text
status == "open" && doc.priority === "High"
doc.items.length > 0
doc.tags.includes("urgent")
__islocal || status != "closed"
parent.country == "ES"
```

En servidor no hay documento padre para las filas hijas: una condición con
`parent.` es `Unsupported` y falla la escritura. `__unsaved` tampoco existe en
servidor. Para una regla de escritura usa un campo del propio documento o un
`Server Script`.

---

## 8. Naming series

La estrategia se declara en el DocType. La resolución es una sola:

```text
1. BeforeNaming (can set `name`)
2. matching Document Naming Rule (not on a Child DocType)
3. ctx.naming_type (or the implicit one)
```

Implícito: si hay `naming_series` no vacío → `series`; si no → `uuid`.

| `naming_type` | Qué hace |
|---|---|
| `prompt` | El llamador debe enviar `name`. |
| `auto_increment` | Contador numérico puro (`1`, `2`, …). |
| `field` | El nombre es el valor de `naming_field`. |
| `naming_series` | Formatea el patrón que trae **el documento** en su campo `naming_series`. |
| `expression` | Patrón separado por puntos: `EXAMPLE-.MM.-test-.{campo}.-.#####`. |
| `expression_old_style` | Plantilla con llaves: `EXAMPLE-{MM}-{campo}-{#####}`. |
| `random` | 10 caracteres base32hex, no secuencial. |
| `uuid` | UUID v4 opaco. |
| `script` | Provider Rust registrado; no hay intérprete. |
| `series` | Patrón estático del DocType, p. ej. `TASK-.#####`. |

Diferencias que importan:

- `series` vive en la metadata; `naming_series` vive en un campo del documento,
  así que dos documentos pueden usar series distintas (`SINV-`, `CINV-`).
- `field` copia el valor al `name` al insertar. Después, `name` y el campo se
  mantienen en paso; cambiar el campo cuando coinciden se rechaza (renombra).
  Si el campo es derivado, rellénalo antes del alta: el motor no lo inventa.
- `prompt` y `field` son las dos únicas estrategias que un humano influye; el
  resto son del motor.
- En un **Single** no se acuña nombre: el nombre es el del DocType.
- Una copia enmendada es `NAME-1`, `NAME-2`, …; un número liberado no se reusa.

Plantillas:

- `series`: tras un punto, `#` (contador), `YY`, `YYYY`, `MM`, `DD`; lo demás es
  literal. El punto no se emite: `INV-.YYYY-.####` → `INV-2026-0001`.
- `expression`: separa por `.` y concatena sin separador; cada parte puede ser
  contador, token de fecha (`YYYY`, `YY`, `MM`, `DD`, `WW`, `HH`, `mm`, `ss`,
  `timestamp`), campo sin llaves o literal.
- `expression_old_style`: `{#####}` contador, `{YYYY}`/`{MM}`/… fechas,
  `{campo}` valor; un token desconocido queda literal para que el error se vea
  en el nombre generado.

Errores: `NameRequired`, `NamingFieldUndeclared`, `NamingFieldEmpty`,
`NamingSeriesMissing`, `NamingScriptUndeclared`, `NamingSeriesExhausted`.

Prohibido: escribir la serie a mano, reservar un nombre antes de tiempo o pasar
un `name` que la estrategia no permite. Dentro de `data::apply`, usa `ref`/`$ref`
para referenciar el nombre que el motor acuñará en la transacción.

Detalle y recetas en `references/naming-series.md` y `/conceptos/naming/`.

---

## 9. Permisos y seguridad

- **Deny by default.** Sin regla, solo `System Manager`; `All` es todo
  autenticado, no anónimo.
- La evaluación es **deny-wins**: un `Deny` de un rol cancela el `Allow` de otro.
- `if_owner` solo aplica a `Read`, `Write` y `Amend`; el owner se lee de la fila,
  nunca del body.
- `permlevel > 0` protege campos; el documento sigue autorizado por `permlevel 0`.
- `mask` enmascara la lectura salvo permiso `mask` en ese nivel.
- `select` es el derecho normal a ver el DocType en una lista o picker; el marcador
  que reemplaza reglas es `Custom DocPerm.replace_standard`, no `select`.
- Un tipo de permiso propio (`approve`, `verify`, …) se declara como
  `Permission Type` y se asigna en `Custom DocPerm.custom_permissions`; no es un
  flag booleano del `DocPerm`.
- `Custom DocPerm` es la capa del site: una fila sin `select` reemplaza la regla
  del mismo `(role, permlevel)`; con `select` reemplaza **todas** las de ese rol.
- Una capability no salta permisos: `docstore-write` no convierte a la app en
  administrador.
- Un asset (`/plugins/<app>/asset/…`) se sirve en el **mismo origen** que el
  Desk: es código de confianza, puede leer el DOM y llamar `/api/*` con la sesión
  del usuario. Instalar una app es confiar en su UI.
- No pongas reglas de autorización en el cliente: ocultar un botón o un campo es
  una affordance. El servidor reautoriza cada escritura y cada consulta.
- No guardes secretos en el repo, en `describe()` ni en `config` (salvo
  `value-type = "secret"`, que es del operador). Los de la app van en
  `/world/secrets/`.

---

## 10. Ciclo de vida y reglas de negocio

La app recibe `doctype-event(event, doctype, name, data)` de **sus** DocTypes.
`data` es el documento en JSON canónico. En un `before-*`, devolver error aborta
la escritura; en el resto, la fila ya está persistida.

Puntos que abortan (10): `before-naming`, `before-validate`, `validate`,
`before-insert`, `before-save`, `before-submit`, `before-cancel`,
`before-update-after-submit`, `before-delete`, `before-rename`.

Puntos durables (observan): `created`, `after-save`, `on-update`, `submitted`,
`cancelled`, `on-update-after-submit`, `on-change`, `trashed`, `after-delete`,
`after-rename`.

Orden por operación:

```text
insert  before-naming → before-validate → before-insert → validate → created → on-update
update  before-validate → validate → before-save → before-update-after-submit
        → after-save → on-update → on-update-after-submit → on-change
submit  before-validate → validate → before-submit → submitted → on-update → on-change
cancel  before-cancel → cancelled → on-change
trash   before-delete → trashed → after-delete
rename  before-rename → after-rename
amend   before-save → after-save
```

Consecuencias:

- Un `create` **no** emite `after-save` ni `on-change`; emite `created` y
  `on-update`.
- Un `update` **no** emite `created`.
- Un submit revalida y emite `on-update`/`on-change`; un cancel emite
  `on-change`.
- Los `after-*` van a un outbox durable y se entregan exactamente una vez; no
  esperes entrega instantánea.
- No hagas trabajo largo en un evento: encola un job.

`hooks.json` permite suscribirse a DocTypes ajenos:

```json
{
  "doc_events": {
    "Sales Invoice": {
      "validate": ["mi-app.invoice.validate"],
      "on_submit": ["server_script:Post Invoice"]
    }
  },
  "scheduler": { "daily": ["mi-app.tasks.cleanup"] },
  "patch": { "Sales Invoice": ["mi-app.invoice.derive_totals"] }
}
```

- El handler `app.mod.fn` debe ser un **método publicado** por la app.
- `server_script:<name>` solo se valida; el script se cablea por su propio
  `doctype_event`.
- `patch` recibe el documento mutable y devuelve `{campo: valor}`; se valida
  entero antes de tocar la fila.
- `write-disposition: silent` evita que la app se reentre a sí misma; no
  desactiva los hooks de otras apps ni del host.
- Un `before-*` no puede reentrar en la propia app: usa `silent` o encola.

Matriz de dónde poner código:

| Quiero | Usa | Límite |
|---|---|---|
| Validar/mutar en el ciclo del documento | `doctype-event` o `Server Script` | El motor es la autoridad. |
| Reaccionar a un DocType ajeno | `hooks.json` + método publicado | Requiere la fila `Method` del app en `fixtures/*.json`. |
| Ajustar el formulario en el navegador | `Client Script` | No es seguridad. |
| Un cálculo determinista antes de validar | `patch` | Devuelve solo campos declarados. |
| Una operación reutilizable | método publicado | Sin estado global. |

---

## 11. Documentos y datos

Dos caminos al mismo store: la interfaz `data` del WIT y
`/api/resource/<doctype>`. Ambos autorizan **como el usuario que actúa**.

- Leer: `data::list` (tipado), `data::list-json` (mismo `ListRequest` que
  `POST /api/resource/<doctype>/list`), `data::get` (posicional, lote),
  `data::count`, `data::aggregate`.
- Escribir: `data::write` con `kind` `create`/`update`/`upsert`/`delete`/
  `submit`/`cancel`.
- Lote: `data::apply` es **una transacción**; si una operación falla, todo vuelve
  atrás. `ref` es un handle local y `{"$ref": "<handle>"}` resuelve el nombre
  acuñado dentro del lote.
- Idempotencia: el segundo argumento de `apply` es una clave; reintentar con la
  misma clave y el mismo lote devuelve el resultado sin reescribir. Reusarla con
  otro lote es `conflict`.
- Concurrencia optimista: `expected-version` es el `modified` leído; si no
  coincide, `conflict` (409), no se sobrescribe.
- Paginación: `offset` para el pager del Desk; `cursor` (`next_cursor`) para
  recorridos que cambian mientras se leen.
- Decimales: `Currency`/`Percent` viajan como string decimal canónico; nunca
  `f64`.
- Errores: ramifica por **variante**, no por el texto del mensaje.

```text
rows = data::list("Note", {
    filters: [{ field: "status", op: eq, value: "open" }],
    order-by: [{ field: "title", desc: false }],
    limit: 20,
    fields: ["name", "title"],
})
```

Buenas prácticas:

- Filtra en la consulta, no en memoria; usa `count`/`aggregate` si no necesitas
  las filas.
- Usa `apply` cuando varias filas deben existir o fallar juntas.
- Usa `ref`/`$ref` en vez de adivinar un nombre que la serie aún no acuñó.
- Usa `expected-version` en escrituras interactivas y una clave de idempotencia
  en lotes reintentables.
- Para reacciones encadenadas: `silent` en la escritura propia y un job para lo
  largo.
- No leas un DocType entero para comprobar si existe una fila: `get` con un
  nombre y `none` basta.

Detalle en `references/documentos-rutas-ciclo.md` y `/apps/data/`.

---

## 12. Descriptor, rutas y métodos

`describe()` devuelve `descriptor { capabilities, declarations, version }`.
`declarations` es una **lista plana** de declaraciones de runtime:
`theme`, `website`, `config`, `locale`, `asset`, `subscription`, `auth-mode`,
`http-policy`, `tls-client`, `tls-server`, `requires-app`.

Las definiciones de **routes, methods, folders, workspaces, form views, widgets
y dashboards** son **fixtures** en `fixtures/*.json` de los DocTypes `Route`,
`Method`, `Folder`, `Workspace`, `UI Extension`, `Widget` y `Dashboard`. El
pipeline de fixtures sella el `app` de esas filas; no viajan por `describe()`.
El scaffold `ferris new` escribe `fixtures/route.json`, `fixtures/method.json`,
`fixtures/folder.json` y `fixtures/workspace.json`.

Reglas:

- `capabilities` son las **específicas** que pides; las primordiales ya están
  concedidas (`routes`, `http`, `docstore-read`, `docstore-write`, `filesystem`,
  `config`, `scheduler`, `notifications`, `pubsub`).
- Una específica se declara **y** el operador la aprueba en `grants.toml`; sin
  aprobación, `permission-denied` con el nombre de la capability.
- Una `Route` declara `name` (route id), `path`, `method`, `kind`, `auth`,
  `body_limit`, `tls_server` y `listener`. `path` es un prefijo por segmentos;
  gana el match más largo. `/` y los primeros segmentos reservados (`api`,
  `desk`, `plugins`, `static`, `files`, `events`, `socket.io`, `pkg`, `health`,
  `login`, `logout`, `assets`, `favicon.ico`) se rechazan.
- `auth`: `none` (anónimo), `session` (401 antes de despachar) o
  `capability:<name>` (`x-ferris-capability` contra `route.<name>.token`).
- Una `Method` se publica en `/api/method/<name>`; llega a `handle-request` con
  `route-id = "method:<name>"`. `overrides = true` no crea: reemplaza el handler
  de ese nombre y exige la capability `overrides` y un método debajo.
- Un `config` es **schema**, no valor. `value-type`: `string`, `number`, `bool`
  o `secret`.
- `requires-app` son dependencias entre apps; si falta una o hay ciclo, el
  arranque/instalación falla.
- Un cambio de declaración exige recargar; una **ruta nueva** exige reiniciar.

En producción, el entry point es la ruta definida en `fixtures/route.json` o
`/api/plugins/<app>/*`; `/plugins/<app>/*` (forward genérico) solo existe en
`ferris dev`.

---

## 13. UI y extensiones

No hay slots de extensión. Las cinco superficies soportadas:

| Superficie | Qué aporta |
|---|---|
| Página de app (`website`) | Ruta propia con el elemento de la app, con o sin chrome. |
| Dashboard | Página de rejilla con instancias de widgets. |
| Widget de código | Un `ferris-*` con script y CSS en el DocType `Widget`. |
| `form-view` | Reemplaza el **cuerpo** del formulario de un DocType; la barra, el guardado y los permisos siguen siendo del host. |
| `DocType Action` | Botón de documento, colección, fila o global, con reglas, parámetros y confirmación. |

- Un `Workspace` (fixture) declara sus `links` y `dashboard`: el id del
  dashboard nativo que pinta `/desk/workspace/:workspace`; `folder` apunta a una
  fila `Folder`. No lleva shortcuts,
  charts, number cards, quick lists ni custom blocks. Los items DocType generan
  `/desk/workspace/<ws>/<doctype>` y admiten `filters` (JSON) que viajan en
  `?filters=` como filtros base, visibles y no removibles. `/api/modules` añade
  siempre **Dashboard** como primer item, sin guardarlo en `links`.
- Para reproducir la antigua página de enlaces dentro del dashboard, declara el
  widget host `host.links` con `params: [["workspace", "<ws>"], ["title", "Links"]]`;
  pinta la navegación agrupada del workspace (DocTypes, rutas y URLs).
- `host.container` es un widget envoltorio: su cuerpo es un mini grid de
  instancias normales (`children` en el layout guardado de cada escenario). El
  contenedor se mueve/redimensiona/estiliza como cualquier tile (fondo, borde,
  radio, padding, sombra en `style`); sus hijos se añaden desde el catálogo con
  el contenedor seleccionado y se mueven/redimensionan/editan dentro de su grid
  interna con las mismas reglas y mínimos. El grid interno usa las mismas
  celdas que el escenario (columnas = `span` del contenedor, filas = `rows`) y
  admite contenedores anidados hasta 8 niveles; al redimensionar el contenedor
  los hijos se renormalizan o se descartan si no caben. Los hijos viajan en
  `WidgetInstance.children` por escenario; un widget que no es contenedor
  descarta `children`. En el fixture `Dashboard`, las filas `Dashboard Widget`
  llevan `parent_widget` con el `widget_id` del contenedor (el padre antes;
  referencia huérfana o futura pasa a primer nivel; el host reconstruye
  `children` en orden hasta 8 niveles). Tamaño por defecto 32 × 12 escritorio y
  18 × 21 móvil (mínimo 11 × 6 / 6 × 11) y padding de 8 px sin superficie.
- Todo widget puede ocultarse del catálogo del editor visual con
  `visible_in_editor = false` en su fila del DocType `Widget` (o en un fixture
  `fixtures/*.json` con `doctype: "Widget"`). La definición sigue en el feed y
  se resuelve por referencia para dashboards declarados, fixtures, documentos
  `Dashboard` y layouts guardados; solo desaparece de la paleta **Add widget**.
  Un seed de app sin valor explícito no pisa la elección del administrador.
- Todo widget acepta el parámetro reservado `visible_when` (pestaña
  **Avanzado** del inspector): árbol JSON `all`/`any`/`not` con hojas
  `{"doc":"campo","op":"equals","value":"…"}` (documento actual del dashboard),
  `{"method":"app.metodo","args":{…},"field":"…"}` (POST `/api/method/…`; por
  defecto compara el resultado con `true`) y `{"query":"nombre",…}` con
  `{"queries":{…},"visible_when":…}`. Mismos operadores que `host.action`.
  Oculto conserva siempre su celda y tamaño (`visibility: hidden` en vista); en
  edición se muestra para poder seleccionarlo; JSON/consulta/método fallido
  hace fail-open visible.
- `host.action` pinta un botón que llena su tile: `params` incluye `label`
  (texto o clave del catálogo; con `title` se sustituye `{title}` en la
  traducción), `action` (`navigate`, `url` o `method`),
  `route`/`href`/`method`, `args` (JSON), `icon`, `variant` (`default`/
  `primary`, `outline`, `secondary`, `ghost`, `destructive`/`danger`, `accent`,
  `warning`, `success`, `info`, `muted`, `bordered`, `link`), `disabled`
  (booleano estático) y `conditions` (JSON) para reglas según datos. El texto
  y el icono escalan con el tile.
- `host.action.conditions` declara `queries` con nombre (cualquier DocType,
  `filters`, `order_by`, `limit`, `fields`, u `operation`/`field` agregado) y
  reglas `disabled_when`, `hidden_when` y `variant_when` con `all`/`any`/`not`
  y hojas `{query, field, op, value}` (`equals`, `not_equals`, `contains`,
  `not_contains`, `in`, `not_in`, `gt`, `gte`, `lt`, `lte`, `exists`, `empty`,
  `matches`). Las consultas list exponen `count`, `exists` y el último
  documento (`field: "workflow_state"`); las agregadas exponen `value`,
  `count`, `total` y `exists`. Un fallo de consulta o JSON deja el botón
  usable (fail-open).
- `host.stat` es el KPI: llena el tile y escala el número con su altura
  (container queries), así que su tamaño de letra cambia al redimensionarlo.
  Acepta `docstatus` (`all`/`draft`/`submitted`/`cancelled`), `filters` (JSON
  `[[campo, operador, valor]]` o `{campo: valor}`), `aggregate`
  (`count`/`sum`/`avg`/`min`/`max`) y `field` (campo numérico de la
  agregación); formatea el resultado con el locale de la cuenta.
- `host.table` acepta `filters` (mismo JSON) para listar solo los documentos
  que cumplen la condición y `columns` (array JSON de campos o `{field, label}`)
  para declarar las columnas visibles y su orden; vacío mantiene
  Nombre/Creado/Estado. La declaración fija la proyección `fields` del listado,
  usa las etiquetas del DocType o el override, formatea números/monedas con el
  locale y la precisión del campo, pinta Checks como ✓/— y `status`/`docstatus`
  como badge. `host.trend` acepta `date_field`, `aggregate`, `field` y `filters`
  para pintar tendencias por fecha de trabajo o importe además del recuento por
  `creation`.
- La navegación móvil tiene dos capas: los defaults del Single `Mobile
  Navigation` y el override por cuenta en `User.mobile_preferences.tabs`. La
  barra inferior, su pantalla **More** y `host.links` aplican el mismo
  `User.sidebar_preferences` que el rail; un enlace oculto no reaparece al
  cambiar de dispositivo. La app puede sembrar esas preferencias por usuario
  (por ejemplo al vincular un empleado), pero son presentación, no permisos.
- Una pestaña no tiene por qué ser un workspace: las claves admiten
  `doctype:<Name>` (o `doctype:<module>/<Name>` fuera de un workspace),
  `route:/desk/...`, `url:https://...` y, en la barra global,
  `workspace:<name>`. Una clave sin prefijo se resuelve siempre como un enlace
  del workspace, así que ocultar ese enlace quita la pestaña en vez de
  convertirla en una ruta suelta.
- Un DocType elige la vista de colección inicial con `default_view` (`list` por
  defecto; `kanban`, `calendar`, `tree`, `gantt`, `report` si están habilitadas).
  El Desk recuerda además la última vista abierta por cuenta en
  `User.view_preferences` y la usa al entrar al índice del DocType mientras siga
  habilitada; las rutas explícitas (`.../list`, `.../calendar`, `?view=list`) no
  se redirigen.
- `Workspace Link.roles` (Table MultiSelect sobre `Role`) limita un enlace a
  quienes tienen alguno de esos roles; vacío = todos los admitidos por el
  workspace, y un grupo sin hijos visibles no se pinta. `Workspace.default_links`
  (`Workspace Default Link`: `role` + `link`) decide qué enlace abre el
  workspace al entrar: gana la primera fila cuyo rol tenga el usuario, luego la
  fila sin rol, luego el dashboard. El servidor resuelve y envía `default_route`;
  el cliente no replica la regla.
- `form-view` **debe** nombrar su `doctype`; sin él nunca coincide. El elemento
  se monta como `<ferris-<component>>` en un shadow root abierto; recibe
  `data-doctype`, `data-name`, `data-module`, `data-owner`, `data-component`,
  `data-label`, `data-props`, `data-doc` (JSON) y `data-docstatus`; después se
  emite `ferris-document` con `{ doctype, name, module, document }`.
- Si la app falla al montar el `form-view`, **no** hay fallback al formulario de
  metadata: es un reemplazo explícito.
- Un `Dashboard` (fixture) separa `widgets` (escritorio 64 × 36) y
  `mobile_widgets` (móvil 36 × 64), en celdas exactas de cada escenario; vacío
  en `mobile_widgets` deriva proporcionalmente la vista móvil de `widgets`.
  Los hijos de contenedores van aplanados con `parent_widget` dentro de cada
  lista.
- Un widget tiene definición (`Widget`, `name` = `app.widget`, `widget_name`
  kebab-case) e instancia (fila `Dashboard Widget`). El host pinta el marco y,
  en los widgets host, el cuerpo; la app pinta el cuerpo de sus widgets. Los
  widgets host no llevan fondo, borde ni sombra por defecto: solo padding; una
  instancia puede declarar su propio `style` (fondo, borde, radio, padding,
  sombra). El DocType `Widget` añade `visible_in_editor` (por defecto visible)
  para ocultar el widget de la paleta del editor sin dejar de resolverlo en
  layouts explícitos de fixtures o documentos.
- La rejilla es un escenario fijo: **64 × 36** celdas en desktop (16:9,
  1280 × 720) y **36 × 64** en móvil (9:16, 360 × 640). Todo se declara en
  celdas exactas del escenario: `span`/`rows`/`col`/`row` de cada fila y
  `span`/`rows`/`min_span`/`min_rows` (escritorio) y `mobile_span`/`mobile_rows`/
  `mobile_min_span`/`mobile_min_rows` (móvil) del `Widget`. No existe la unidad
  histórica 12 × 12 ni escalado. Un widget que no cabe en el escenario no se
  pinta y el escenario no crece. Cada dashboard guarda una colocación desktop y
  otra móvil.
- Una acción se declara en `actions/*.json`, no en `describe()`. `action` es un
  método, una ruta o `app/widget`; el servidor solo ejecuta `Server Action`.
- Los assets se sirven en `/plugins/<app>/asset/<path>`; el host no compila
  TypeScript, SCSS ni bundles: eso es responsabilidad de la app.
- Los iconos son ids de Lucide, SVG inline o URL; el host sanea el SVG.
- No hay `UiSlot` ni `data-slot` de producto. Para un cambio visual que no sea
  acción ni `form-view`, la app usa su JavaScript contra los hooks DOM estables
  (`#root`, `[data-slot="…"]`, `[data-name="FormField"]`, `#field-<fieldname>`,
  `ferris-document`).
- Accesibilidad: etiquetas, roles, `aria-*`, teclado, foco atrapado, nada solo
  por color; toda vista debe tener estados de carga, vacío y error.

---

## 14. Estándar de desarrollo y prácticas saludables

Estos son los estándares del proyecto. `MUST` = obligatorio; `SHOULD` =
esperado salvo justificación escrita; `NEVER` = prohibido. El catálogo completo,
con IDs y método de comprobación, está en `references/estandares.md`.

### 14.1 Idioma e i18n (confirmado)

- **El idioma base es el inglés.** Código, identificadores, comentarios, logs,
  mensajes de error técnicos, nombres de tests, commits y comentarios de
  configuración se escriben en inglés. La documentación pública es la excepción:
  su prosa es española por el contrato de `FerrisDocs`.
- **Todo texto visible sale de una clave i18n.** Labels, placeholders, ayudas,
  botones, títulos, `aria-label`, `alt`, toasts, estados vacíos y errores de
  usuario. Nada de literales **sin clave** en la UI, la metadata, las acciones o
  los assets: el `label` inglés de la metadata es el fallback y su clave se
  deriva por convención.
- **La app se construye desde la base con claves**, no se traduce “después”:
  `en` es el locale base y debe existir `locales/en.toml`; los demás idiomas se
  añaden encima. Cada locale declarado en `describe()` tiene su
  `locales/<tag>.toml`, y ninguna locale declarada queda sin catálogo.
- **Paridad de claves entre locales.** El instalador valida formato y
  correspondencia declaración/fichero; la paridad es responsabilidad tuya. Una
  clave ausente cae al fallback y se ve en pantalla.
- **La metadata usa la convención del host:**
  `doctype.<Name>.label` / `.description`,
  `field.<DocType>.<field>.label` / `.placeholder` / `.description`,
  `workspace.<name>.label`, `workspace.folder.<name>.label`,
  `workspace.<workspace>.item.<text>.label`, `theme.<id>.label`,
  `dashboard.<id>.label`, `widget.<name>.label`.

Un workspace ya no es una página de bloques: conserva identidad, roles y `links`
y pinta su dashboard nativo (`Workspace.dashboard`, que puede ser un dashboard
declarado por la app o un documento `Dashboard`). Si necesitas una página con
bloques, usa `dashboard` o `website`.
- **Las claves propias de la app llevan `app.<app>.`** (label de acción,
  descripción de método, label de extensión, parámetro): el host las traduce si
  existen y muestra el texto si no.
- **Los identificadores nunca se traducen:** `name`, `fieldname`, DocType,
  rutas, claves de configuración, roles y permisos. Solo cambia la etiqueta. Un
  `Select` traduce sus labels, no sus valores almacenados.
- **No concatenes fragmentos traducidos** ni construyas frases con `format!` o
  template strings para la UI: usa una clave con placeholders.
- En assets propios, lee el catálogo efectivo de `GET /api/i18n/{locale}` o pide
  el texto ya resuelto; no incrustes literales ni detectes el idioma a mano.

Comprobación: `ferris app install` (formato y correspondencia),
`GET /api/i18n/{locale}`, `GET /api/doctype/meta/{doctype}` con
`Accept-Language`, y un `rg` de literales en la UI.

### 14.2 Naming e identidad (confirmado)

- **El `naming_type` se elige por semántica:**
  `series` para un patrón estático del DocType; `naming_series` cuando el patrón
  lo elige el documento; `field` cuando la clave natural la aporta un campo;
  `prompt` solo si el llamador debe teclear el id; `uuid`/`random` para
  identificadores opacos; `auto_increment` para un contador simple;
  `expression`/`expression_old_style` para compuestos; `script` solo con un
  provider Rust registrado.
- **No se duplica el identificador.** `name` es la clave primaria. No añadas un
  `id`, `code`, `uuid` o `key` que repita el mismo valor. Si necesitas una clave
  natural editable, usa `naming_type: "field"` + `naming_field`; si necesitas
  una etiqueta humana, usa `title_field`.
- **`naming_field` no es un segundo identificador:** el motor copia su valor a
  `name` al insertar. Cuando `name == naming_field`, un update que cambie el
  campo se rechaza; se renombra el documento.
- **No acuñes nombres a mano** ni reserves una serie antes de tiempo. En un lote
  usa `ref`/`$ref`; el motor acuña el nombre dentro de la transacción.
- `fieldname` en `snake_case`, inglés, estable y sin prefijos decorativos;
  DocType en `PascalCase`, singular y por concepto; tabla hija
  `<Padre> <Parte>`; app/widget/rutas propias en `kebab-case`.
- No renombres un `fieldname` con datos sin migración explícita; en `0.x` se
  cambia la forma y se migran los datos, sin alias ni campos “viejos”.

### 14.3 Resto de estándares obligatorios

| Área | `MUST` |
|---|---|
| DocTypes | Un concepto y un ciclo de vida por DocType; flags solo si son reales; permisos explícitos y de mínimo privilegio. |
| Campos | Fieldtype por semántica: `Currency` para dinero (nunca `Float`), `Secret` para credencial recuperable, `Password` para hash, `Table` para filas hijas, `Link` para referencias. `JSON` solo si el valor es JSON. |
| Metadata | La app lee la metadata efectiva (`data::meta`, `/api/doctype/meta`) en vez de duplicar campos, opciones o permisos en código. |
| Servidor | Todo invariante en `validate`/`patch`/`Server Script`/método; el cliente solo pinta. Errores tipados, mensajes técnicos en inglés. |
| Datos | `apply` para atomicidad; `expected-version` en escrituras interactivas; idempotencia en lotes reintentables; `ref`/`$ref` para nombres acuñados. |
| Jobs | Idempotentes, acotados y reintentables: deduplicación/`job_id`, payload pequeño, sin efectos duplicados. |
| Dinero | `Currency`/`Percent` como string decimal canónico; nunca `f64`. |
| Secretos | Nunca en repo, logs, descriptor o `config` (salvo `secret` del operador); `/world/secrets/` para los de la app. |
| Rutas | Solo lo que sirves; `auth` explícito; prefijo propio; `/` y prefijos reservados prohibidos; ruta nueva exige reinicio. |
| UI | Metadata-driven; barra superior y acciones del host; estados de carga/vacío/error; accesibilidad; assets same-origin sin `eval`. |
| Pruebas | Regresión para cada bug; probar con un rol real; gates de formato/lint/check/test. |
| Operación | `ferris migrate` tras metadata; `ferris doctor`; versión en `plugin.toml`; hooks de instalación idempotentes; sin datos de site en git. |
| Documentación | Página afectada + esta skill en el mismo cambio; si el código y la skill discrepan, gana el código. |

El detalle, los `SHOULD` y la lista de verificación por PR están en
`references/estandares.md`.

### Diseño (SHOULD)

- Un DocType = un concepto y un ciclo de vida. Si necesitas dos ciclos, son dos
  DocTypes.
- Identificadores en `snake_case`; nombres de DocType en `PascalCase`; nombres
  de app con letras ASCII, dígitos, `-` y `_`, hasta 64 caracteres.
- No dupliques un identificador: si usas `field` naming, el campo fuente es el
  identificador; no añadas un `ID` sintético.
- Elige el fieldtype por semántica, no por el control que pinta el Desk.
- Metadata primero; código solo para lo que la metadata no puede expresar.

### Correctitud (MUST)

- Toda regla que deba cumplirse siempre vive en el servidor (hook, `patch` o
  `Server Script`).
- Valida Links y referencias; el motor lo hace al escribir, pero no inventes
  referencias que no existan.
- Usa `apply` para atomicidad y claves de idempotencia para reintentos.
- En escrituras interactivas envía `expected-version`.
- No escribas el mismo DocType desde su propio `after-save` con `emit-events`:
  `silent` o un job.

### Seguridad (MUST)

- Permisos explícitos y probados con un usuario real del rol.
- Ningún secreto en el repo, en el descriptor, en logs o en `config` (salvo el
  `secret` del operador).
- No confíes en el cliente para autorizar, validar ni ocultar datos.
- Los assets son código de confianza en el origen del Desk: trátalos como parte
  de la app.

### Operación (MUST/SHOULD)

- `ferris migrate` tras cambiar metadata; no escribas SQL a mano para añadir
  columnas.
- `ferris doctor` antes de diagnosticar; `/plugins/<app>` para ver el descriptor
  proyectado.
- No borres el target ni el cache para “arreglar” un fallo de carga: el
  diagnóstico está en `wasm-tools component wit`, `/plugins/<app>` y el log.
- Versiona la app en `plugin.toml`; una instalación en site queda fijada hasta
  reinstalar con `--force`.

### Documentación y continuidad (MUST)

- Si cambias un contrato público (DocType JSON, fieldtype, naming, API de datos,
  WIT, CLI, descriptor, UI), actualiza en el **mismo cambio**:
  1. la página de `FerrisDocs/src/content/docs/` que lo describe;
  2. esta skill (`FerrisDocs/skills/ferris-apps/`);
  3. los ejemplos y plantillas que lo usen.
- No dejes una página o una skill “para después”: una superficie desactualizada
  es un defecto.
- Si la skill y el código discrepan, gana el código; corrige la skill y anota la
  evidencia (`archivo:línea`, comando).

Matriz de mantenimiento:

| Si cambias… | Actualiza también… |
|---|---|
| El catálogo de fieldtypes o la validación | `/referencia/fieldtypes/`, `/conceptos/campos-y-fieldtypes/`, §6 y `references/campos-y-fieldtypes.md` |
| Naming, plantillas o contador | `/conceptos/naming/`, §8 y `references/naming-series.md` |
| Flags o claves de `DoctypeMeta` | `/conceptos/doctypes/`, `/configuracion/apps/`, §5 y `references/plantillas.md` |
| API de datos, `apply`, errores | `/apps/data/`, `/api/recursos/`, §11 y `references/documentos-rutas-ciclo.md` |
| Descriptor, rutas o métodos | `/apps/descriptor/`, `/apps/mundo-y-rutas/`, §12 y la referencia de documentos/rutas |
| Ciclo de vida u `hooks.json` | `/apps/ciclo-de-vida/`, §10 y la referencia de documentos/rutas |
| WIT, builds o toolchains | `/apps/wit/`, `/apps/building/`, `/apps/languages/`, §4 y §12 |
| UI: form-view, widgets, acciones | `/apps/ui-extensions/`, `/apps/acciones/`, `/guias/formularios/`, §13 y `references/plantillas.md` |
| Scaffold o flags del CLI | `/cli/new/`, `/apps/getting-started/` y `references/plantillas.md` |
| Permisos, `if_owner`, `permlevel` | `/conceptos/permisos/`, `/api/errores-y-permisos/` y §9 |

---

## 15. Diagnóstico rápido

| Síntoma | Causa habitual | Acción |
|---|---|---|
| `404` en `/plugins/<app>` | el `.wasm` no está en `wasm_dir` o el nombre no coincide | `ferris build`, revisa `[apps] enabled` |
| `404` en `/plugins/<app>/algo` con `serve` | el forward genérico solo existe en `dev` | usa la ruta declarada o `/api/plugins/<app>/*` |
| no instancia | es un core module o el world no es el contrato | `wasm-tools component wit`; copia el WIT exacto |
| `403` con `permission-denied("…")` | falta una capability específica o su aprobación | declara y aprueba en `grants.toml`; `ferris app list` |
| la ruta responde `404` | no hay fila `Route` en `fixtures/*.json`, choca con un prefijo o falta reiniciar | revisa el log `declared route not mounted` |
| el evento no llega | DocType distinto, punto inexistente, kebab-case incorrecto o un handler abortó | revisa el DocType y `/apps/ciclo-de-vida/` |
| `422` al escribir desde un hook | un `before-*` no puede reentrar en la propia app | usa `write-disposition: silent` o encola |
| `409` al guardar | `expected-version` desactualizado o clave de idempotencia reusada | recarga el documento; no reuses la clave con otro lote |
| `422 LinkNotFound` | un `Link` apunta a una fila inexistente | crea la fila antes o corrige el valor |
| el job no corre | rol `worker` inactivo, cola caída o tipo sin handler | `ferris doctor`; revisa `handle-job` |
| `unsupported`/`unimplemented` | el binario no compiló esa vertical | `platform::features()`; `ferris info` |
| el formulario no muestra un campo | `depends_on` falso, `hidden`, permiso de campo o el DocType no está en el workspace | revisa metadata y permisos |

---

## 16. Checklist de entrega

- [ ] El dominio está modelado: DocTypes, campos, flags, naming y permisos.
- [ ] El código, los identificadores, comentarios, logs y tests están en inglés.
- [ ] El `naming_type` es el correcto y no hay un identificador duplicado.
- [ ] `doctypes/*.json` valida; no hay fieldtypes desconocidos ni duplicados.
- [ ] Los permisos están declarados y probados con un usuario del rol.
- [ ] Las reglas de negocio están en servidor, no en `depends_on` ni en el
      cliente.
- [ ] Las rutas/métodos declaran solo lo que existe y no pisan prefijos
      reservados.
- [ ] Los hooks referencian métodos publicados; `hooks.json` valida.
- [ ] Las escrituras por lote son atómicas; los reintentos son idempotentes.
- [ ] La UI tiene workspace/folder si debe aparecer en el Desk.
- [ ] Todo texto visible tiene clave; `en.toml` existe y cada locale declarado
      tiene catálogo con las mismas claves.
- [ ] `wasm-tools validate` y `component wit` son correctos.
- [ ] `/plugins/<app>` devuelve el descriptor esperado.
- [ ] `ferris doctor` en verde y `ferris migrate` aplicado.
- [ ] La documentación afectada y esta skill están actualizadas.
- [ ] `git diff` releído; sin artefactos, secretos ni datos de site.

---

## 17. Referencias internas

| Fichero | Contenido |
|---|---|
| `references/estandares.md` | Catálogo normativo `MUST`/`SHOULD`/`NEVER` por área, con método de comprobación y checklist de PR. |
| `references/campos-y-fieldtypes.md` | Catálogo completo de los 47 fieldtypes, propiedades de `FieldMeta`, validación y recetas. |
| `references/naming-series.md` | Los diez métodos, resolución, plantillas, contador, enmienda y errores. |
| `references/documentos-rutas-ciclo.md` | API de datos, `apply`, concurrencia, descriptor, rutas, auth y ciclo de vida. |
| `references/plantillas.md` | JSON/TOML copiables: DocType, hijo, hooks, acción, locale, `docperm.toml`, `plugin.toml`. |

Cuando una referencia y la documentación actual discrepen, gana la documentación
actual; cuando la documentación y el código discrepen, gana el código. En ambos
casos, corrige lo obsoleto en el mismo cambio.
