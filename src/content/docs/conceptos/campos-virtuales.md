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
`virtual_read`:

```text
1. redact_read(documento)          // quita Password/Secret y campos de permlevel alto
2. para cada campo con virtual:
     - si el llamante no puede leer ese permlevel → se elimina
     - si falta el proveedor → VirtualFieldProviderMissing
     - computed = provider(&documento_redactado)
     - documento[campo] = computed
3. redact_read(documento) otra vez // un virtual Password o restringido no filtra
```

El proveedor recibe el documento **ya redactado**: nunca ve un hash de contraseña
ni un campo que el llamante no pueda leer. Y la segunda redacción existe porque un
proveedor podría devolver un valor sensible bajo un nombre que sí se lee.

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

## Desde una app WASM

Una app declara el campo con `"virtual": true` en su DocType mediante
`schema::declare-doctype` (el subconjunto del descriptor no lleva ese flag) y
responde en `handle-request` con el `route-id` reservado `virtual-field`. El host
registra el proveedor por `(doctype, field)` al cablear la app; no hay registro en
Rust ni un export WIT nuevo, igual que `virtual-call` para los DocTypes virtuales.

La petición sintética es `POST /virtual-field`:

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

Un `route-id` declarado igual a `virtual-field` (o `virtual-call`) se rechaza al
cargar la app: el host es dueño de esos identificadores. La llamada es síncrona y
toma el lock de la instancia; reentrar en la misma app desde `handle-request`
devuelve un error tipado en vez de bloquearse. En recarga en caliente el host
vuelve a registrar el proveedor con una referencia débil a la instancia nueva, así
que una instancia reemplazada no queda retenida ni sigue calculando campos.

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

## Coste: se ejecuta por fila

`virtual_read` corre **una vez por fila** en `list`. Un proveedor que hace una
llamada remota por documento convierte una página en un N+1. El motor no lo oculta:
un campo virtual se espera barato y puro. Si necesitas agregación, calcula por lote
en tu lado y cachea; no pidas al motor que lo haga por ti.

:::caution[No sustituye a un campo persistido]
Un virtual no se puede filtrar en SQL, no se puede indexar y no se puede ordenar en
la base de datos. Si la lista tiene que ordenar o filtrar por ese valor, guárdalo
en un campo real (y mantenlo con un hook `Validate` o `BeforeSave`).
:::

## Cuándo usarlo

- Un valor derivado de otros campos del mismo documento (`full_name`, `total`).
- Un dato de otra tabla que se quiere mostrar sin duplicarlo (estado de una
  integración).
- Una child table de solo lectura calculada a partir de datos existentes.

## Cuándo no

- Si necesitas filtrar u ordenar por él en la lista.
- Si el cálculo es caro y la lista tiene muchas filas.
- Si el valor debe quedar registrado en `tab_version`: un virtual no aparece
  como campo almacenado, porque nunca se almacenó.
