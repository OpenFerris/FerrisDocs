---
title: Campos virtuales
description: Campos que no se persisten, se calculan al leer y son de solo lectura por construcción.
---

Un **campo virtual** (Virtual DocField en Frappe) existe en la metadata pero no en
el almacenamiento. Su valor se calcula cada vez que se lee el documento. Es la
forma de exponer un dato derivado —un total, un estado calculado, una fila de otra
fuente— sin duplicarlo en una columna ni mantenerlo sincronizado a mano.

## La declaración

```rust
FieldMeta::data("full_name")
    .label("Nombre completo")
    .virtual_field()
```

El flag es `virtual` en la metadata y viaja al Desk como `DynField.r#virtual`
(serializado como `"virtual"`, porque `virtual` es palabra reservada en Rust). El
formulario lo pinta de solo lectura; no es una sugerencia de UI, el motor lo
impone.

## Qué hace el motor

En cada lectura (`get`, `list`, `get_single`, y el final de un write) se llama a
`virtual_read`/`virtual_read_many`:

```text
1. redact_read(documento)          // quita Password/Secret y campos de permlevel alto
2. selecciona los campos virtuales:
     - en `list`, solo los que aparecen en `ListQuery::fields`
     - en detalle, todos
3. por cada campo (y por página, no por fila):
     - si el llamante no puede leer ese permlevel → se elimina
     - si falta el proveedor → VirtualFieldProviderMissing
     - computed = provider.compute_many(&documentos_redactados)
     - documento[campo] = computed
4. redact_read(documento) otra vez // un virtual Password o restringido no filtra
```

El proveedor recibe los documentos **ya redactados**: nunca ve un hash de
contraseña ni un campo que el llamante no pueda leer. Y la segunda redacción existe
porque un proveedor podría devolver un valor sensible bajo un nombre que sí se lee.

## El proveedor

```rust
pub type VirtualFieldProvider = fn(&Value) -> Result<Value>;
```

Es una función síncrona y pura a propósito. Una firma `async` necesitaría
`async_trait` o `Pin<Box<dyn Future>>`, que hace cada implementación más ruidosa que
el dato que calcula. Un proveedor que necesite I/O tiene su propio puente: bloquea
en su runtime, o precalcula en memoria y devuelve eso.

Registro, idempotente (re-registrar el mismo par sustituye):

```rust
use ferris_document::register_virtual_field;
use ferris_core::{Result, Value};

fn full_name(doc: &Value) -> Result<Value> {
    let first = doc.get("first_name").and_then(Value::as_str).unwrap_or("");
    let last = doc.get("last_name").and_then(Value::as_str).unwrap_or("");
    Ok(Value::from(format!("{first} {last}").trim().to_string()))
}

register_virtual_field("Contact", "full_name", full_name);
```

`register_virtual_field` y `register_virtual_doctype` se re-exportan desde la raíz
de `ferris_document`.

### Proveedor con contexto

La firma `fn(&Value)` no sabe de qué `DocType` ni de qué campo se trata. Un host
que necesita enrutar cada declaración a una instancia distinta —el host WASM, por
ejemplo— registra un proveedor con contexto:

```rust
use std::sync::Arc;
use ferris_document::{
    EngineContext, VirtualFieldContextProvider, register_virtual_field_with_context,
};
use ferris_core::{Result, Value};

struct Upper;

impl VirtualFieldContextProvider for Upper {
    fn compute(&self, ctx: &EngineContext<'_>, field: &str, doc: &Value) -> Result<Value> {
        // `ctx.doctype`, `field` y `ctx.user` están disponibles; `doc` ya viene
        // redactado por el motor.
        Ok(Value::from(field.to_uppercase()))
    }
}

register_virtual_field_with_context("ProbeField", "upper", Arc::new(Upper));
```

Ambas formas comparten el mismo registro y la misma idempotencia: re-registrar el
par `(doctype, field)` sustituye al anterior, que es lo que permite recargar una
app sin apilar proveedores. `register_virtual_field` sigue siendo válido y se
adapta internamente a la forma con contexto.

### Batch por campo

El trait tiene un segundo método que el motor llama **una vez por campo y
página**, no una vez por fila:

```rust
fn compute_many(
    &self,
    ctx: &EngineContext<'_>,
    field: &str,
    documents: &[Value],
) -> Result<Vec<Value>> {
    documents.iter().map(|doc| self.compute(ctx, field, doc)).collect()
}
```

El `default` conserva el comportamiento histórico; un proveedor remoto lo
sobrescribe para hacer una sola llamada. El vector es posicional: la entrada *i*
es el valor de `documents[i]`, y su longitud debe coincidir con la de la página.

### Batch por DocType

Un runtime que posee **todos** los campos virtuales de un DocType —el host WASM,
cuya app los declara juntos— registra además un `VirtualFieldBatchProvider`. El
motor le entrega en una sola llamada los campos que cubre:

```rust
use std::sync::Arc;
use ferris_document::{
    EngineContext, VirtualFieldBatchProvider, register_virtual_field_batch,
};
use ferris_core::{Result, Value};

struct Batch;

impl VirtualFieldBatchProvider for Batch {
    fn covers(&self, field: &str) -> bool {
        matches!(field, "full_name" | "initials")
    }

    fn enrich(
        &self,
        _ctx: &EngineContext<'_>,
        documents: &mut [Value],
        fields: &[&str],
    ) -> Result<()> {
        // Una llamada remota para toda la página; asigna cada campo.
        for document in documents {
            for field in fields {
                document.set((*field).to_string(), Value::from("…"));
            }
        }
        Ok(())
    }
}

register_virtual_field_batch("Contact", Arc::new(Batch));
```

El registro por DocType **complementa** al registro por `(doctype, field)`: los
campos que el batch no cubre siguen yendo por el camino por campo. Re-registrar el
mismo DocType sustituye al batch anterior, como el resto de registros.

### Memo por petición

`cacheable()` (por defecto `false`) declara que el valor es una función pura del
documento redactado. El motor memoiza esos valores durante **una petición**, con
una clave que incluye DocType, campo, usuario y una clave estable del documento
(`name` + `modified`, o un hash canónico cuando no existen). Así la lista llena el
memo y el detalle de la misma fila no repite el cálculo. Un
proveedor que lea un reloj, un servicio remoto o cualquier estado fuera del
documento debe dejarlo en `false`: el memo no sustituye al batch, solo evita
repetir una respuesta pura.

## Desde una app WASM

Una app declara el campo con `"virtual": true` en su DocType dentro de
`plugins/<app>/doctypes/*.json` y responde en `handle-request` a una de las dos
rutas reservadas: `virtual-field` (un documento) o `virtual-fields` (una página y
varios campos). El host registra ambos proveedores al cablear la app; no hay
registro en Rust ni un export WIT nuevo, igual que `virtual-call` para los
DocTypes virtuales.

La petición de detalle es `POST /virtual-field`:

```json
{"doctype": "ProbeField", "field": "upper", "doc": { "title": "ada" }}
```

| Parte | Contrato |
|---|---|
| `doc` | Documento **ya autorizado y redactado**: `Password`/`Secret` enmascarados, campos por encima del `permlevel` del llamante ausentes. |
| Respuesta `2xx` | El valor JSON del campo, tal cual (un array si es una child table virtual). |
| `404` | El campo está declarado pero la app no sirve proveedor → `VirtualFieldProviderMissing`. |
| `403`/`401` | `PermissionDenied` de la regla propia de la app. |
| `400`/`422` | `ValidationFailed` con el mensaje del body. |
| Otro estado, trap o deadline | `VirtualFieldProviderFailed`, nunca un valor persistido. |

### Batch: `POST /virtual-fields`

Una lista resuelve la página entera en **una** llamada al `route-id` reservado
`virtual-fields`:

```json
{
  "doctype": "ProbeField",
  "fields": ["upper", "lower"],
  "docs": [{ "title": "Ada" }, { "title": "Grace" }]
}
```

`docs` son los documentos ya autorizados y redactados, en el orden de la página.
La respuesta `2xx` es un array con la misma longitud: la entrada *i* es un objeto
con todos los campos pedidos para `docs[i]`. Cada campo debe estar presente.

| Parte | Contrato |
|---|---|
| `fields` | Los campos que el host ya autorizó para esta página. |
| `docs` | Documentos redactados, en orden; el host valida la longitud de la respuesta. |
| Respuesta `2xx` | `[{"upper":"ADA","lower":"ada"}, …]`, un objeto por documento. |
| `404` | La app solo implementa `virtual-field`; el host cae a una llamada por campo (sigue funcionando, con más round trips). |
| `403`, `400`/`422`, `5xx`, trap o deadline | Igual que en `virtual-field`; no se persiste ningún valor parcial. |

Un `route-id` declarado igual a `virtual-field`, `virtual-fields` o `virtual-call`
se rechaza al cargar la app: el host es dueño de esos identificadores. La llamada
toma el lock de la instancia; reentrar en la misma app desde `handle-request`
devuelve un error tipado en vez de bloquearse. En recarga en caliente el host
vuelve a registrar los proveedores con una referencia débil a la instancia nueva,
así que una instancia reemplazada no queda retenida ni sigue calculando campos.

El contrato completo está documentado en `handle-request` de
`ferris-wasm/wit/ferris.wit`.

## Escritura: rechazada, no ignorada

Un body que trae un campo virtual se rechaza con
`DocumentError::VirtualFieldReadOnly`, nombrando el campo. Aceptarlo sería el
"éxito silencioso" que el proyecto prohíbe: el valor se guardaría y la siguiente
lectura lo sobrescribiría, dejando al llamante creyendo que persistió algo.

El rechazo ocurre antes de los hooks, tanto en insert como en update, así que
ningún controlador puede observar ni transformar el valor enviado.

## Errores tipados

| Error | Cuándo |
|---|---|
| `VirtualFieldProviderMissing { doctype, field }` | La metadata declara `virtual` pero nadie registró el proveedor (o la app WASM no sirve `virtual-field` para ese campo). |
| `VirtualFieldProviderFailed { doctype, field, message }` | El proveedor falló: rechazo, trap, deadline o respuesta que no es JSON válido. |
| `VirtualFieldReadOnly { doctype, field }` | Un body intenta escribir el campo. |

El primero es un error y no un `Null`: un campo declarado que no
se puede calcular es una configuración incompleta, y devolver vacío la escondería.

## Child tables virtuales

No hay un caso especial. Si el campo virtual declara `fieldtype = "Table"` y su
`options` apunta a un DocType hijo, el proveedor devuelve un **array de objetos** y
el motor lo inserta como cualquier otro valor calculado:

```rust
fn open_lines(doc: &Value) -> Result<Value> {
    let rows = doc.get("lines").and_then(Value::as_array).cloned().unwrap_or_default();
    Ok(Value::Array(rows))
}

register_virtual_field("Invoice", "pending_lines", open_lines);
```

El DocType hijo sigue declarándose con `is_child_table`; lo único distinto es que
nadie lo persiste en el padre.

## Coste: proyección, batch y memo

### Solo lo que pide la lista

`ListQuery::fields` decide qué virtuales se calculan. Una lista que no pide el
campo no paga nada por él; el detalle (`get`) sigue calculándolos todos. Si el
cliente omite `fields`, el motor mantiene el contrato histórico y los calcula
todos: para aprovechar el ahorro, pide una proyección.

### Una llamada por campo y página

El motor agrupa la página por campo y llama `compute_many` una vez por grupo. Un
runtime que posee todos los campos del DocType (el host WASM) registra un
`VirtualFieldBatchProvider` y resuelve la página con un solo RPC
`POST /virtual-fields`. El coste deja de ser `filas × campos`.

### Memo por petición

Un proveedor `cacheable()` se memoiza durante la petición; dos lecturas de la misma
fila (lista y detalle, por ejemplo) no repiten el cálculo. No es un caché
persistente ni cruza peticiones, y un proveedor impuro debe dejarlo en `false`.

### Derivados en SQL: `register_virtual_field_sql`

Si el valor se deriva **solo de columnas almacenadas**, no hace falta proveedor:
regístralo con una expresión SQL y el motor lo proyecta en el mismo `SELECT`.

```rust
use ferris_document::register_virtual_field_sql;

register_virtual_field_sql("Contact", "full_name", "first_name || ' ' || last_name");
```

- El campo debe estar declarado `virtual` en la metadata; el `fieldtype` declarado
  decodifica el resultado.
- La expresión es **código Rust de confianza**, nunca entrada de un guest o de un
  cliente: se inserta tal cual como `(expresión) AS campo`.
- Solo se proyecta si la lista lo pide o si un filtro/orden lo necesita. Un filtro
  sobre un virtual SQL queda en Rust (el planificador lo marca `NotAColumn`), así
  que la expresión viaja con la fila y el filtro se evalúa sobre el valor.
- Las rutas de escritura leen la forma almacenada, no la proyección: un virtual SQL
  nunca entra en `tab_version`, en `Deleted Document` ni en un restore.
- La expresión debe ser portable al dialecto configurado. SQLite/PostgreSQL usan
  `||` para concatenar; MySQL usa `CONCAT(...)`. Si el sitio puede usar más de un
  backend, registra también un proveedor Rust como respaldo.

:::caution[No sustituye a una columna indexada]
Un virtual SQL se calcula en la consulta, pero no tiene índice propio ni se puede
ordenar en SQL. Si la lista filtra u ordena por él con frecuencia, guárdalo en una
columna real. Un virtual de proveedor tampoco se puede filtrar en SQL: el filtro
queda en Rust y la consulta debe traer la página dentro del tope de escaneo.
:::

## Cuándo usarlo

- Un valor derivado de otros campos del mismo documento (`full_name`, `total`).
- Un derivado **solo de columnas** que quieres resolver en la misma consulta
  (`register_virtual_field_sql`).
- Un dato de otra tabla que se quiere mostrar sin duplicarlo (estado de una
  integración).
- Una child table de solo lectura calculada a partir de datos existentes.

## Cuándo no

- Si necesitas filtrar u ordenar por él **en la base de datos** (sin traer la
  página a Rust) o indexarlo.
- Si el cálculo es caro y la lista tiene muchas filas: usa
  `register_virtual_field_sql` si deriva de columnas, o guarda el valor.
- Si el valor debe quedar registrado en `tab_version`: un virtual no aparece
  como campo almacenado, porque nunca se almacenó.
