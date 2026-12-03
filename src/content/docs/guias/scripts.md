---
title: Scripts
description: Client Script en el navegador, Server Script y Script Report en Rhai — cuándo usar cada uno, API, eventos, consultas, validación, límites, permisos y errores.
---

Ferris reparte la personalización ejecutable en tres piezas y decide el lenguaje
por el sitio donde corre: **JavaScript solo en el navegador, Rhai solo en el
servidor**. No hay intérprete de Python ni de JavaScript de servidor, y
`Custom Report` se lista pero no se ejecuta. La matriz completa está en
[Paridad con Frappe](/referencia/paridad-frappe/).

| Pieza | Lenguaje | Dónde corre | Para qué |
|---|---|---|---|
| `Client Script` | JavaScript | navegador, con la sesión del usuario | ajustar y validar el formulario antes de guardar |
| `Server Script` | Rhai | servidor, hooks del motor y `/api/method` | reaccionar a eventos y publicar métodos |
| `Script Report` | Rhai + SQL de solo lectura | servidor, en un hilo de bloqueo | informe con consulta y proyección propias |

Ninguna de las tres es un editor visual: la fila del DocType, editada en el
formulario genérico, es la fuente. La autoría de las tres exige `System
Manager`.

## Client Script

Un `Client Script` es una fila con `dt` (`Link` a `DocType`), `enabled` y
`script` (JavaScript). El servidor **no lo ejecuta**: lo publica y el Desk lo
carga en el navegador.

```http
GET /api/scripts/client/Tarea
```

```json
{
  "scripts": [
    { "name": "aviso-prioridad", "script": "const p = ferris.get_value(\"prioridad\"); …" }
  ]
}
```

La ruta es autenticada y devuelve solo las filas habilitadas con `script` no
vacío para ese DocType, en orden de `name`. Un DocType no registrado es un
`404`. El tope de lectura es de 500 filas.

### Cuándo se ejecuta

`FormPage` carga los scripts **una vez por apertura**, después de `form_open`,
de los efectos y del prefill de `?field=value`. La fuente se envuelve como:

```js
export default async function (ferris) {
  // el script de la fila
}
```

y se importa como **módulo blob** con `import()`; la URL se revoca en
`finally`. No se usa `eval` ni `new Function`: la CSP admite `blob:` para este
caso y sigue sin `unsafe-eval` de JavaScript.

El cuerpo del script es su **`onload`**: corre una vez al abrir el formulario.
Para reaccionar después, el script registra manejadores con `ferris.on`:

| Evento | Cuándo | Efecto de un `false` o un error |
|---|---|---|
| `validate` | al pulsar Guardar, antes de la petición | detiene el guardado y muestra el mensaje |
| `before_save` | después de `validate`, antes de la petición | detiene el guardado y muestra el mensaje |
| `after_save` | tras un guardado correcto, con el documento que devolvió el servidor | se registra en consola; no revierte nada |
| `refresh` | al releer el documento (`ferris.refresh()`, recarga de la barra o refresco tras guardar) | se registra en consola |

Los manejadores corren en orden de registro. Un `validate` o `before_save`
que devuelve `false`, que llama a `ferris.abort("mensaje")` o que lanza un error
impide la petición y pinta el mensaje en un toast; los manejadores posteriores
de ese evento no corren. Un error en `after_save` o `refresh` se captura y se
registra, porque ya no hay escritura que detener. Un script que falla al
importarse o al ejecutarse se registra con su `name` y se salta; el documento
sigue siendo usable y sus manejadores parciales se dan de baja.

Cada apertura tiene su propio registro de manejadores. Si la ruta cambia
durante la carga, la ejecución o un guardado, el registro anterior se descarta:
un script de la pantalla anterior no escribe ni bloquea la siguiente. `onload`
y los eventos son código del navegador, no una API de servidor: el servidor
sigue validando y autorizando cada escritura.

### Eventos de campo y fila

Además del ciclo de guardado, el núcleo del formulario emite hechos de campo y de
tabla hija. El script se suscribe a ellos:

| Miembro | Cuándo |
|---|---|
| `on_field_change(field, handler)` | el campo tomó un valor confirmado |
| `on_row_add(table, handler)` | se añadió una fila |
| `on_row_remove(table, handler)` | se quitó una fila |
| `on_row_change(table, handler)` | cambió una celda |

Solo se entregan cambios reales; un handler corre como máximo una vez por pasada
causal (un `set_value` dentro de `on_field_change` no puede provocar un bucle) y
un throw se registra sin tumbar el formulario. `refresh_field(field)` vuelve a
proyectar un campo desde el núcleo sin releer el documento, y
`set_field_property(field, props)` cambia `label`, `read_only` o `hidden` **solo
en la vista**; el servidor revalida cada escritura con la metadata guardada, así
que no es un permiso.

Un comportamiento que dependa de la base de datos o de otros documentos sigue
perteneciendo a `Server Script`; una operación reutilizable, a un método de app
WASM.

### La API `ferris`

| Miembro | Qué hace |
|---|---|
| `doc` | instantánea de solo lectura del documento almacenado |
| `get_value(field)` | texto del campo, o el flag booleano de un `Check`; un campo inexistente devuelve vacío |
| `set_value(field, value)` | escribe por los comandos del core del formulario; un campo desconocido avisa y no escribe |
| `refresh()` | relee el documento con la recarga del formulario; dispara `refresh` |
| `refresh_field(field)` | re-proyecta un campo desde el núcleo, sin releer el servidor |
| `set_field_property(field, props)` | cambia `label`, `read_only` o `hidden` en la vista (lista blanca) |
| `on_field_change(field, handler)` | suscribe a un cambio de campo; devuelve la función para desuscribirse |
| `on_row_add/remove/change(table, handler)` | suscribe a un cambio de fila de tabla hija |
| `call(method, params)` | `POST /api/method/{method}`; devuelve `null` si falla |
| `on(event, handler)` | suscribe a `validate`, `before_save`, `after_save` o `refresh`; devuelve la función para desuscribirse |
| `off(event, handler)` | quita un manejador registrado |
| `abort(message)` | lanza y detiene el guardado desde `validate`/`before_save`; el texto llega al usuario |
| `notify(level, message)` | toast del Desk: `info`, `success`, `warning` o `error` |
| `log(message)` | consola del navegador, etiquetada con el nombre del script |

El script se ejecuta como función `async`, así que puede usar `await` en el
nivel superior. Los manejadores reciben el documento del momento del evento
(la respuesta del guardado en `after_save`, la lectura nueva en `refresh`); para
el valor actual de un campo se usa `get_value`. Las escrituras pasan por el
reducer del formulario: no mutar `doc` directamente.

```js
// Client Script sobre el DocType Tarea
const prioridad = ferris.get_value("prioridad");
const responsable = ferris.get_value("responsable");

if (prioridad === "Alta" && !responsable) {
  ferris.notify("warning", "Una tarea de prioridad alta necesita responsable.");
}

const resumen = await ferris.call("script.resumen_tarea", {
  name: ferris.doc.name,
});
if (resumen) {
  ferris.set_value("resumen", resumen.texto);
}
```

```js
// El mismo Client Script, ahora con el ciclo de guardado.
ferris.on("validate", () => {
  if (
    ferris.get_value("prioridad") === "Alta" &&
    ferris.get_value("responsable") === ""
  ) {
    ferris.abort("Una tarea de prioridad alta necesita responsable.");
  }
});

ferris.on("before_save", (doc) => {
  // Devolver false también detiene el guardado, sin mensaje propio.
  if (doc.docstatus === 1) {
    return false;
  }
});

ferris.on("after_save", (doc) => {
  ferris.notify("success", `Tarea ${doc.name} guardada.`);
});

ferris.on("refresh", () => {
  ferris.log("documento releído");
});

ferris.on_field_change("prioridad", () => {
  if (ferris.get_value("prioridad") === "Alta") {
    ferris.set_field_property("responsable", { read_only: false });
  }
});
```

:::caution[No es un sandbox]
`Client Script` es código del sitio en la sesión del usuario, y el navegador no
puede impedir que llame a `fetch` directamente. La API `ferris` es la vía
soportada y la única que mantiene las escrituras dentro del formulario. Sus
llamadas a `/api/resource` o `/api/method` se autorizan como cualquier petición
de esa sesión; esconder un botón no sustituye al permiso del servidor.
:::

## Server Script

Un `Server Script` declara `script_name` (obligatorio), `script_type`
(`DocType Event` o `API`), `event_type`, `reference_doctype`, `enabled` y
`script` con opciones `Rhai`. `event_type` y `reference_doctype` se ignoran en
una fila `API`.

### Eventos del documento

| `event_type` | Punto del motor | Cuándo |
|---|---|---|
| `Before Insert` | `BeforeInsert` | alta, después de `BeforeValidate` y antes de la validación de esquema |
| `After Insert` | `AfterInsert` | alta ya escrita |
| `Before Save` | `BeforeSave` + `BeforeInsert` | edición; también rodea el alta |
| `After Save` | `AfterSave` + `AfterInsert` | edición; también rodea el alta |
| `Before Submit` | `BeforeSubmit` | antes del submit |
| `After Submit` | `OnSubmit` | submit aplicado |
| `Before Cancel` | `BeforeCancel` | antes de cancelar |
| `After Cancel` | `OnCancel` | cancelación aplicada |
| `Before Delete` | `BeforeDelete` | antes de borrar |
| `After Delete` | `OnTrash` | después de borrar; el motor emite después `AfterDelete` para hooks Rust/WASM |

Frappe trata `Before Save`/`After Save` como el envoltorio de **toda** escritura,
incluido el alta. Este motor emite puntos de inserción distintos, así que el
mismo script se instala además en `Before Insert`/`After Insert`. No corre dos
veces en la misma escritura: son puntos distintos del mismo alta.

Varias filas del mismo `reference_doctype` y `event_type` corren en orden de
`name`; la siguiente ve los campos que cambió la anterior. Un error detiene la
escritura.

### Rhai: lo mínimo que hay que saber

- Las cadenas van con **comillas dobles**: `"Abierta"`, no `'Abierta'`.
- Un mapa se escribe `#{ clave: valor }` y un array `[1, 2, 3]`.
- Los comentarios son `//` o `/* … */`.
- `doc` es un mapa con los campos del documento. También hay
  `get_value(field)`, `set_value(field, value)`, `log(value)` y
  `abort(message)`.
- La asignación directa (`doc.estado = "Cerrada"`) se acepta y se compara al
  final; devolver un mapa también es un conjunto de cambios.
- No existen `eval`, `import`, `export`, `Fn`, `call`, `curry`, `this`,
  `is_def_fn`, `is_def_var`; `sleep` se rechaza.

```text
// Server Script · DocType Event · Before Save · Tarea
if doc.prioridad == "Alta" && doc.responsable == "" {
    abort("Una tarea de prioridad alta necesita responsable");
}

if doc.estado == "Abierta" && doc.revisada == false {
    set_value("revisada", true);
    log("tarea marcada para revisión");
}

// También vale devolver el cambio:
// return #{ estado: "Pendiente" };
```

### Métodos de API

Una fila con `script_type = "API"` se registra como el método
`script.<script_name>`. El script recibe `params` (el objeto de la petición) y
devuelve el valor de su última expresión. No recibe documento, base de datos ni
usuario; la autorización, el CSRF y los límites de `/api/method` son los del
host.

```text
// Server Script · API · script_name = saludo
let nombre = params.nombre;
if type_of(nombre) == "()" {
    abort("falta `nombre` en params");
}

#{ saludo: "Hola, " + nombre }
```

```bash
curl -s -b cookies.txt -X POST http://localhost:8000/api/method/script.saludo \
  -H 'Content-Type: application/json' -H "X-CSRF-Token: $CSRF" \
  -d '{"nombre": "Ada"}'
```

```json
{ "saludo": "Hola, Ada" }
```

El owner del método es `server-script:<documento>`, lo que distingue su origen
en el catálogo de métodos. Un nombre desconocido responde `404`; no hay un
registro de scripts aparte del catálogo de filas.

### Catálogo y recarga

- Solo se cargan filas `enabled` con `script` no vacío.
- La lectura usa contexto de sistema: el catálogo no depende del usuario que
  disparó el evento.
- Guardar o borrar una fila recarga el catálogo con un hook de prioridad alta.
  La recarga es best-effort: un fallo de base deja la instantánea anterior y no
  tumba el guardado.
- El catálogo tiene un tope de 1 000 filas. Una fila inválida heredada se omite
  con un `warn`; no se lleva por delante al resto.
- Un DocType registrado después del arranque también recibe sus hooks al
  recargar.

## Script Report

Un `Report` con `report_type = "Script Report"` lleva la fuente en `script`; su
`ref_doctype` sigue siendo obligatorio. El script corre en `spawn_blocking`
porque Rhai es síncrono, y ve:

- `params`, los filtros que envió el llamante;
- `query(sql)`, que devuelve un array de mapas (una fila por mapa, con una clave
  por columna);
- `log(value)` y `abort(message)`.

`query(sql)` construye un `QueryReport` sintético con el `ref_doctype` del
informe y pasa por el mismo motor: **una sola sentencia `SELECT`/`WITH`**, solo
lectura, tope de 10 000 filas, deadline de 30 s y permiso `Report` sobre el
DocType de origen. El script no cambia el `ref_doctype` que autoriza la lectura
ni abre otra conexión. El lexer de solo lectura no es un sandbox por tabla: una
consulta que nombre otra tabla puede leerla, y por eso la fila `Report` es de
administrador.

```text
// Report · Script Report · ref_doctype = Tarea
let rows = query(
    "SELECT name, estado, prioridad FROM tabTarea ORDER BY modified DESC"
);

let abiertas = [];
for fila in rows {
    if fila.estado != "Cerrada" {
        abiertas.push(fila);
    }
}

#{
    columns: [
        #{ fieldname: "name", label: "Tarea", fieldtype: "Link" },
        #{ fieldname: "estado", label: "Estado", fieldtype: "Data" },
        #{ fieldname: "prioridad", label: "Prioridad", fieldtype: "Data" }
    ],
    rows: abiertas
}
```

El resultado es `#{ columns: [...], rows: [...] }` o un array de filas. Una
columna puede ser un nombre (`"estado"`) o un mapa con `fieldname`, `label` y
`fieldtype`; sin `label`, se usa el nombre. Una fila puede ser un mapa (las
columnas se leen por nombre) o un array posicional.

Un `Script Report` **declara filtros** en el campo JSON `filters` de la fila
`Report`; el servidor los valida al guardar y publica en `GET /api/report/{name}`.
Los valores resueltos llegan al script en `params`. Un Query Report los deriva de
sus `:placeholders`; un List Report no los declara aparte. El detalle está en
[Informes e impresión](/guias/informes-e-impresion/#script-report).

La ejecución y la exportación reutilizan el runner y `export_rows`, así que
`GET /api/report/{name}/export?format=csv` produce el mismo CSV que un Query
Report. Los detalles de los informes están en
[Informes e impresión](/guias/informes-e-impresion/).

## Validación al guardar

`ferris-server/src/router/scripts/hook.rs` valida la sintaxis con el mismo
parser y la misma lista de símbolos prohibidos que la ejecución, en
`BeforeInsert` y `BeforeSave` de `Server Script` y de `Report`.

| Caso | Resultado |
|---|---|
| error de sintaxis en `Server Script` | `400` en el guardado |
| `Report` de tipo `Script Report` con error | `400` en el guardado |
| fila deshabilitada | no se valida |
| script vacío | campo requerido |
| nombre de función no resuelto | no se detecta al guardar; es error de ejecución |
| `Report` que no es `Script Report` | su `script` no se valida |

Validar al guardar convierte una errata en un `400` inmediato, no en el fallo de
la siguiente escritura o del siguiente informe.

## Sandbox y límites

Cada ejecución crea un `rhai::Engine` nuevo. No hay imports, resolución de
módulos, ficheros, proceso ni red. Los presupuestos son parte del motor:

| Límite | Valor | Qué evita |
|---|---:|---|
| fuente | 256 KiB | una fila gigante |
| operaciones | 1 000 000 | bucles infinitos baratos |
| profundidad de llamada | 32 | recursión desbordante |
| profundidad de expresión | 64 | árboles patológicos |
| cadena | 1 MiB | `"x" * 100000000` |
| array | 100 000 | acumuladores sin fin |
| mapa | 10 000 | mapas sin fin |
| reloj de pared | 2 s | bucles lentos en agregado |
| logs por ejecución | 1 000 | un `log` en bucle |

Un timeout o un límite se mapea a `Error::Validation` (`400`). Un
`abort(message)` también es un `400`. Un fallo del driver SQL se queda como
error de base de datos, no como validación.

## Permisos y frontera de confianza

| Pieza | Autoría | Ejecución |
|---|---|---|
| `Client Script` | `System Manager` | sesión del usuario; sus llamadas se autorizan como cualquier petición |
| `Server Script` de evento | `System Manager` | autoridad del hook sobre el documento que recibe; no recibe usuario ni comprueba permisos de campo |
| `Server Script` de API | `System Manager` | pipeline normal de `/api/method`; el script no añade autorización |
| `Script Report` | `System Manager` | identidad del llamante; `Report` sobre el `ref_doctype` se comprueba antes y `query(sql)` usa el mismo read guard |

Un `Server Script` de evento no puede leer nada que no esté en el documento que
el motor le entrega. Un `Client Script` no es una frontera de seguridad: su
única garantía es que el servidor vuelve a autorizar cada petición.

## Errores que verás

| Síntoma | Causa |
|---|---|
| `400` al guardar el script | sintaxis Rhai inválida |
| `400` al ejecutar | `abort(...)`, límite, timeout o resultado inválido |
| la escritura falla con el mensaje del script | un `Before*`/`After*` devolvió error; se detiene la escritura |
| `404` en `/api/method/script.x` | la fila no está habilitada, se borró o no es de tipo `API` |
| `404` en `/api/scripts/client/{doctype}` | el DocType no está registrado |
| el script de cliente no hace nada | lanzó al importar o al ejecutar; mira la consola con su nombre |
| el guardado no ocurre y sale un aviso | un `validate`/`before_save` devolvió `false`, llamó a `ferris.abort(...)` o lanzó |
| `after_save` no actualiza el formulario | el servidor rechazó la escritura: el evento solo corre tras un guardado correcto |
| una fila heredada se ignora | no compila; el catálogo la omite con un aviso |

## Qué usar en cada caso

1. **Cambiar el formulario al abrirlo y validarlo en el navegador** (avisos,
   valores iniciales, un botón que llama a un método, un `validate` que bloquea
   el guardado): `Client Script`.
2. **Validar o mutar un documento en su ciclo de vida**: `Server Script` con
   `DocType Event`.
3. **Publicar una operación pequeña como API**: `Server Script` con `API`; si
   necesita estado, ficheros o una superficie mayor, un método de app WASM.
4. **Combinar SQL y una proyección propia**: `Script Report`.
5. **Un informe dinámico en JavaScript/Python**: no existe; se reescribe como
   Script Report Rhai o como método de app WASM.

El formulario y sus efectos se explican en [Formularios](/guias/formularios/).

## Checklist

- [ ] La fila está `enabled` y el `script` no está vacío.
- [ ] En `Server Script`, `script_type`, `event_type` y `reference_doctype`
      describen el caso correcto.
- [ ] Las cadenas Rhai usan comillas dobles y no se usan símbolos prohibidos.
- [ ] El script de evento no asume un usuario ni permisos de campo.
- [ ] El `Script Report` declara `ref_doctype` y devuelve `columns`/`rows`.
- [ ] La SQL de `query(sql)` es una sola sentencia de solo lectura.
- [ ] El `Client Script` no muta `doc`, no usa `eval` y da de baja sus
      manejadores cuando ya no aplican.
- [ ] Un `validate`/`before_save` que bloquea explica el motivo con
      `ferris.abort("…")`; el servidor sigue siendo la autoridad.
- [ ] El autor tiene `System Manager`.
- [ ] El script se probó abriendo el formulario, guardando con y sin error,
      ejecutando el método o lanzando el informe, no solo guardándolo.
