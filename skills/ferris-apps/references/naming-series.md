# Naming series

Referencia de apoyo de la skill `ferris-apps`. Fuente de verdad:
`FerrisCore/ferris-schema/src/contract/meta/naming.rs`,
`FerrisCore/ferris-document/src/naming*` y la página
`/conceptos/naming/`.

## 1. Regla de oro

El `name` es la clave primaria, el identificador de la URL y el valor de
`data.name`. Lo acuña **el motor** según lo declarado en el DocType, no el
llamador. Escribir una serie a mano, o pasar un `name` “para arreglarlo”, produce
nombres duplicados bajo concurrencia o un rechazo de la estrategia.

## 2. Los diez métodos

`NamingType` se serializa en **snake_case** en el JSON del DocType.

| `naming_type` | Equivalente Frappe | Qué hace |
|---|---|---|
| `prompt` | Set by user | El llamador **debe** enviar `name`; si falta, `NameRequired`. |
| `auto_increment` | Autoincrement | Contador numérico puro (`1`, `2`, …), con su propia clave por DocType. |
| `field` | By fieldname | El nombre es el valor del campo declarado en `naming_field`. |
| `naming_series` | By Naming Series field | Formatea el patrón que trae **el documento** en su campo `naming_series`. |
| `expression` | Expression | Plantilla separada por puntos: `EXAMPLE-.MM.-test-.{campo}.-.#####`. |
| `expression_old_style` | Expression (old style) | Plantilla con llaves: `EXAMPLE-{MM}-{campo}-{#####}`. |
| `random` | Random | 10 caracteres base32hex, no secuenciales. |
| `uuid` | UUID | UUID v4 opaco. |
| `script` | Script | Provider Rust registrado; **no** hay intérprete embebido. |
| `series` | *(Ferris)* | Patrón estático del DocType, p. ej. `TASK-.#####`. |

`series` **no** es lo mismo que `naming_series`:

- `series`: el patrón vive en la metadata del DocType.
- `naming_series`: el patrón vive en un campo del documento, así que dos
  documentos del mismo DocType pueden seguir series distintas
  (`SINV-.#####` y `CINV-.#####`).

## 3. Resolución

```text
NamingType::resolve(explicit, &naming_series)
```

- Si el DocType declara `naming_type`, ese gana siempre.
- Si no declara nada y `naming_series` no está vacío → `series`.
- Si no declara nada y no hay serie → `uuid`.

La regla vive en un solo sitio para que el motor y el Desk no discrepen. El Desk
usa `is_engine_owned()` para decidir si el id es editable:

```rust
!matches!(self, Self::Prompt | Self::Field)
```

Es decir: solo `prompt` y `field` los influye un humano; el resto son del motor.

## 4. Prioridad real al insertar

```text
1. BeforeNaming (puede fijar `name` directamente)
2. Document Naming Rule que case (salvo en un Child DocType)
3. ctx.naming_type
```

Si tras `BeforeNaming` el `name` sigue vacío, se acuña. En un **Single** no se
acuña nada: el nombre es el del DocType (`DoctypeMeta::single_name`), porque una
serie crearía un segundo nombre y la lectura por nombre fijo no lo encontraría.

## 5. `field`: un identificador, no dos

`naming_type = "field"` copia el valor de `naming_field` al `name` **al
insertar**. El campo no es un segundo identificador: es la fuente.

Consecuencias:

- El Desk no pinta un `ID` sintético en un formulario nuevo: el campo fuente es
  el identificador que el usuario rellena.
- La lista oculta la columna implícita `name` cuando el campo de naming ya es
  una columna visible, para no pintar el mismo valor dos veces.
- Cuando `name == naming_field`, un update que cambie el campo se rechaza con
  error de validación: hay que **renombrar** el documento.
- `rename` mueve `name` y el campo en la misma transacción; una copia enmendada
  (`NAME-1`) mueve su campo con la nueva clave.
- Una fila antigua cuyo `name` no coincide con el campo (p. ej. un UUID acuñado
  antes de declarar `field`) mantiene el campo como dato normal y editable; solo
  el par coincidente queda bloqueado.
- Para congelar también el valor a nivel de esquema, marca el campo
  `set_only_once`.

### Bien / mal

```json
// GOOD: the natural key is the identifier; no duplicate field.
{
  "name": "Warehouse",
  "naming_type": "field",
  "naming_field": "warehouse_name",
  "title_field": "warehouse_name",
  "fields": [
    { "fieldname": "warehouse_name", "fieldtype": "Data", "reqd": true }
  ]
}
```

```json
// BAD: `code` duplicates the identifier and `name` is opaque.
{
  "name": "Warehouse",
  "naming_type": "uuid",
  "fields": [
    { "fieldname": "code", "fieldtype": "Data", "reqd": true },
    { "fieldname": "warehouse_name", "fieldtype": "Data" }
  ]
}
```

Si el documento necesita una etiqueta humana además de la clave, usa
`title_field`; no añadas un segundo campo de identificación.
- Si el campo es **derivado** (no lo teclea el usuario), rellénalo antes del
  alta: un Client Script en el Desk o el propio import. El motor no lo inventa;
  un `field` vacío es `NamingFieldEmpty`.

## 6. Document Naming Rule

Metadata opcional (tabla `tabDocumentNamingRule`). Si la tabla no existe, hay
cero reglas: no es un error.

Selección:

1. Se descartan las reglas con `disabled` verdadero y las de otro
   `document_type`.
2. Se ordenan por `priority` **descendente**, con el nombre de la fila como
   desempate (dos reglas con la misma prioridad no pueden aplicarse en orden
   distinto entre procesos).
3. Gana la primera que **coincide**.

Condiciones, dos formas:

```json
// condition list, all AND
{ "conditions": [ { "field": "company", "condition": "=", "value": "ACME" } ] }
```

```json
// apply_if
{ "apply_if": "Fieldname", "fieldname": "company" }
{ "apply_if": "Condition", "condition": "qty > 10" }
```

Operadores aceptados: `=`, `==`, `!=`, `<>`, `>`, `<`, `>=`, `<=`. Compara
número con número cuando ambos son números; si no, texto. Un operador
desconocido es `400`, no un “no match”.

Formato del nombre:

```text
{prefix}{counter:0{prefix_digits}$}
```

- `prefix` es literal.
- `prefix_digits` (o `digits`) es el ancho; por defecto `5`.
- `counter` se incrementa y persiste en el **mismo `WriteSink`** que la
  escritura: dentro de un `apply` o `create_bulk` participa de su transacción, así
  que un rollback del lote no quema un número.

## 7. El contador: `tab_series`

`NamingSeriesStore` usa una tabla de dos columnas:

```rust
Column::new("name", "VARCHAR(255)").not_null().primary_key(),
Column::new("current", "BIGINT").not_null().default("0"),
```

Cada acuñación hace, dentro de una transacción:

```sql
INSERT ... ON CONFLICT DO NOTHING
UPDATE tab_series SET current = current + 1 WHERE name = ?
SELECT current FROM tab_series WHERE name = ?
```

Un contador negativo se rechaza con `NamingSeriesExhausted`.

Claves por estrategia (no colisionan):

| Estrategia | Clave |
|---|---|
| `series` | el patrón (`TASK-.#####`) |
| `auto_increment` | `autoincrement:<DocType>` |
| `expression` | `expression:<DocType>:<pattern>` |
| `expression_old_style` | `expression_old_style:<DocType>:<pattern>` |

La tabla se asegura **antes** de abrir la transacción: no se hace DDL dentro de
una transacción.

## 8. Plantillas

### `series`

Tras un punto, entiende:

- una tirada de `#` → contador;
- `YY`, `YYYY`, `MM`, `DD` → fecha;
- todo lo demás es literal.

```text
TASK-.#####        → TASK-00001, TASK-00002
INV-.YYYY-.####    → INV-2026-0001
```

El punto que introduce un token **no** se emite: el prefijo literal conserva sus
propios guiones. `TASK.#####` (sin guion) produciría `TASK00001`; para
`PT-2026-0001` usa `PT-.YYYY-.####`, no `PT-.YYYY.-.####` (ese pinta un punto
tras el año).

### `expression`

Separa por `.` y concatena **sin separador**, así que el patrón trae sus propios
guiones. Cada parte puede ser:

- una tirada de `#` → contador (una vez por patrón);
- un token de fecha: `YYYY`, `YY`, `MM`, `DD`, `WW`, `HH`, `mm`, `ss`,
  `timestamp` (con guiones alrededor permitidos);
- un nombre de campo sin llaves (`{campo}` también funciona);
- texto literal.

```text
EXAMPLE-.MM.-test-.{field}.-.#####   → EXAMPLE-12-test-ACME-00001
```

### `expression_old_style`

Una sola cadena con llaves:

- `{#####}` → contador;
- `{YYYY}`, `{YY}`, `{MM}`, `{DD}`, `{WW}`, `{HH}`, `{mm}`, `{ss}` → fecha;
- `{campo}` → valor del documento.

Un token desconocido se deja literal para que el error se vea en el nombre
generado.

### `random`

10 caracteres del alfabeto `0-9a-v` (base32hex, sin padding), generados a partir
de los bytes de un UUID v4. No es secuencial.

## 9. `script`: provider Rust

No hay intérprete embebido. Un DocType `script` necesita un provider registrado:

```rust
use ferris_document::{register_naming_provider, EngineContext};
use ferris_core::{Result, Value};

fn next_ticket(doc: &Value, _ctx: &EngineContext<'_>) -> Result<String> {
    let area = doc.get("area").and_then(Value::as_str).unwrap_or("GEN");
    let seq = doc.get("seq").and_then(Value::as_i64).unwrap_or(0);
    Ok(format!("{area}-{seq}"))
}

register_naming_provider("Ticket", next_ticket);
```

`NamingProvider` es `fn(&Value, &EngineContext<'_>) -> Result<String>`. Recibe el
documento tal como quedó tras `BeforeNaming` y el contexto (DocType, usuario).
Registrar dos veces el mismo DocType **reemplaza** el provider. Si no hay
provider: `NamingScriptUndeclared`; si devuelve cadena vacía:
`ValidationError::Invalid`.

## 10. Enmienda

Una copia enmendada se nombra `NAME-1`, `NAME-2`, … (`naming::next_amend_name`).
La búsqueda es un `LIKE 'NAME-%'` limitado a las enmiendas de ese documento, con
`ESCAPE '!'` para ser portable, y comprueba explícitamente que el candidato no
existe. Un número liberado no se reutiliza.

## 11. Errores

| Error | Cuándo |
|---|---|
| `NameRequired` | `prompt` sin `name`. |
| `NamingFieldUndeclared` | `field` sin `naming_field`. |
| `NamingFieldEmpty` | `field` con el campo vacío. |
| `NamingSeriesMissing` | `naming_series` sin valor ni patrón por defecto. |
| `NamingScriptUndeclared` | `script` sin provider registrado. |
| `NamingSeriesExhausted` | contador negativo. |

## 12. Recetas

### Serie estática simple

```json
{
  "name": "Task",
  "naming_type": "series",
  "naming_series": "TASK-.#####"
}
```

Si omites `naming_type` y `naming_series` no está vacío, se resuelve igual a
`series`.

### Serie por documento

```json
{
  "name": "Sales Invoice",
  "naming_type": "naming_series",
  "fields": [
    {
      "fieldname": "naming_series",
      "fieldtype": "Select",
      "label": "Series",
      "options": "SINV-.#####\nCINV-.#####",
      "reqd": true,
      "default": "SINV-.#####"
    }
  ]
}
```

### Nombre = campo

```json
{
  "name": "Warehouse",
  "naming_type": "field",
  "naming_field": "warehouse_name",
  "fields": [
    { "fieldname": "warehouse_name", "fieldtype": "Data", "reqd": true }
  ]
}
```

### Fecha + contador

```json
{ "name": "Voucher", "naming_type": "series", "naming_series": "VCH-.YYYY-.MM-.####" }
```

### Expression

```json
{ "name": "Ticket", "naming_type": "expression",
  "naming_series": "TKT-.YYYY.-.{area}.-.#####" }
```

### Prompt (el usuario decide)

```json
{ "name": "Setting Key", "naming_type": "prompt" }
```

Enviar `name` en el body del create. El Desk lo pinta editable.

### UUID / random

```json
{ "name": "Event Log", "naming_type": "uuid" }
```

```json
{ "name": "Upload Batch", "naming_type": "random" }
```

### Regla por condición

```json
{
  "doctype": "Document Naming Rule",
  "name": "SINV-ACME",
  "document_type": "Sales Invoice",
  "priority": 10,
  "prefix": "ACME-",
  "prefix_digits": 5,
  "apply_if": "Condition",
  "condition": "company == \"ACME\""
}
```

Las reglas de mayor `priority` se evalúan primero.

### Dentro de un lote

No reserves el nombre por tu cuenta:

```text
data::apply([
  { kind: create, doctype: "Invoice", ref: "invoice", data: "{\"customer\":\"ACME\"}", … },
  { kind: create, doctype: "Invoice Item", data: "{\"invoice\":{\"$ref\":\"invoice\"}}", … },
], clave_idempotencia)
```

El handle `ref` resuelve el nombre que el motor acuñó dentro de la transacción.

## 13. Trampas

- **No escribas `TASK-0001` a mano**: dos peticiones concurrentes producen el
  mismo nombre.
- **No pases `name`** si la estrategia no lo permite (`series`, `uuid`, etc.):
  se rechaza o se ignora según el camino.
- **No uses `naming_series` y `series` como sinónimos**: uno vive en el
  documento, el otro en la metadata.
- **No cambies `naming_field`** después de que `name == campo`: el update se
  rechaza; renombra.
- **No cuentes con que `name` esté disponible en `before-naming`**: puede llegar
  vacío; usa `before-naming` para fijarlo o deja que el motor lo acuñe.
- **No uses `script` esperando Python/JS**: es un provider Rust registrado en el
  host.
- **No agregues una serie por documento sin un campo `Select`/`Data` que la
  lleve**: `naming_series` lee el valor del documento.
