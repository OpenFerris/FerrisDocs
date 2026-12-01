---
title: Controladores y hooks
description: Cómo enganchar lógica de negocio al ciclo de vida de un documento y dónde están los límites.
---

En Ferris no se escribe un "controlador" como clase aparte: se registra una
función en el registro de hooks indicando **DocType + punto + prioridad**. El
motor la ejecuta en el orden que describe
[ciclo de vida](/arquitectura/ciclo-de-vida/), tanto si la escritura vino de la
API como si vino del CRUD tipado.

## Las piezas

```rust
pub type HookFn = Box<
    dyn Fn(&mut HookContext, &mut dyn DocumentHook)
        -> Pin<Box<dyn Future<Output = Result<()>> + Send>>
        + Send + Sync,
>;

pub struct HookRegistry { /* ... */ }
```

- **`HookContext`** — quién y dónde: `doctype`, `docname`, `user`, `request_id`
  opcional y un `metadata` libre (`HashMap<String, Value>`).
- **`DocumentHook`** — el documento en sí: `get_field`, `set_field`, `docstatus`,
  `owner`, `is_new`, …
- **`HookPoint`** — cuándo.
- **`HookFn`** — la función.

`ferris_core::hooks::Hook` también existe como trait, pero el registro almacena
closures: un hook se registra con una función, no implementando un trait.

## Registrar

```rust
use ferris_core::hooks::{HookPoint, HookRegistry};
use ferris_core::Value;

HookRegistry::register_global(
    "ToDo".to_string(),
    HookPoint::BeforeInsert,
    Box::new(|_ctx, doc| {
        if doc.get_field("title") == Some(&Value::from("hook-me")) {
            doc.set_field("status".to_string(), Value::from("hooked"));
        }
        Box::pin(async { Ok::<(), ferris_core::Error>(()) })
    }),
    0,      // prioridad
    None,   // condición opcional
);
```

- `register_global` añade una entrada.
- `replace_global(tag, …)` sustituye la entrada del mismo
  `(tag, doctype, point)`. Es lo que usan los plugins y el dev-server: sin el tag,
  cada recarga apilaría una copia y el hook correría dos veces.
- La **condición** es un `Fn(&HookContext, &dyn DocumentHook) -> bool` que se
  evalúa antes de llamar. Si devuelve `false`, la entrada no se ejecuta.

El orden es **prioridad descendente**; a igual prioridad, orden de inserción.

:::tip[Idempotencia]
Si el registro puede ejecutarse más de una vez en el mismo proceso (tests,
recarga en caliente, arranque repetido), usa `replace_global` con un tag estable.
`register_global` es append-only: añade una entrada nueva sin tocar las demás.
:::

## Qué se puede escribir en un hook

El documento que recibe el hook es `&mut dyn DocumentHook`, y lo que escribas se
persiste: al terminar, el motor reconstruye el `Value` desde ese mapa. Por eso los
puntos `Before*` son los que sirven para calcular campos.

```rust
// Normaliza antes de que la validación de esquema mire el campo.
HookRegistry::replace_global(
    "normalize-email",
    "Contact".to_string(),
    HookPoint::BeforeValidate,
    Box::new(|_ctx, doc| {
        if let Some(email) = doc.get_field("email").and_then(Value::as_str) {
            doc.set_field("email".to_string(), Value::from(email.trim().to_lowercase()));
        }
        Box::pin(async { Ok::<(), ferris_core::Error>(()) })
    }),
    0,
    None,
);
```

### `Validate`

Aquí van los invariantes de negocio: "si `status == Paid`, `paid_at` no puede ser
nulo", "el total debe ser la suma de las líneas". Devuelve
`Error::Validation(ValidationError::…)` y la escritura se aborta con `400`.

`BeforeValidate` existe para **rellenar** lo que la validación exigirá;
`Validate` es para **comprobar**. Confundirlos produce un 400 que el autor no
entiende, porque el campo que falta lo iba a calcular el propio hook.

### `BeforeSave`, `OnSubmit` y el submit

`BeforeSave` corre antes de escribir una actualización (también en el amend a
draft). `OnSubmit` corre después de persistir el submit, así que el documento ya
es la verdad almacenada. Un **submit es un save**: antes de la transición corre
`BeforeValidate`/`Validate` (y después el `BeforeSubmit`), y tras persistir se
emiten `OnSubmit`, `OnUpdate` y `OnChange`. Un **cancel** emite `OnChange`
después de `OnCancel`, porque `docstatus` también cambia.

```rust
HookRegistry::replace_global(
    "invoice-stamp",
    "Invoice".to_string(),
    HookPoint::OnSubmit,
    Box::new(|ctx, doc| {
        // Un hook puede leer el contexto (usuario, docname) y escribir el documento.
        doc.set_field("submitted_by".to_string(), Value::from(ctx.user.clone()));
        Box::pin(async { Ok::<(), ferris_core::Error>(()) })
    }),
    0,
    None,
);
```

:::caution[Un post-hook no revierte]
Un error en un punto posterior a la escritura no deshace la fila: ya está
confirmada. Si necesitas que un fallo aborte, el hook tiene que ser `Before*`.
:::

## `BeforeNaming` y rename

`BeforeNaming` corre antes de que el motor acuñe el `name`. Si el hook escribe
`name`, el motor lo respeta y no acuña nada:

```rust
Box::new(|_ctx, doc| {
    let slug = doc.get_field("slug").and_then(Value::as_str).unwrap_or("doc");
    doc.set_field("name".to_string(), Value::from(slug.to_string()));
    Box::pin(async { Ok::<(), ferris_core::Error>(()) })
})
```

Para rename hay dos puntos, no uno:

| Punto | Contexto |
|---|---|
| `BeforeRename` | `docname` = nombre **viejo**; metadata `old_name` y `new_name`. |
| `AfterRename` | `docname` = nombre **nuevo**; la misma metadata. |

El documento solo puede llevar un nombre a la vez, por eso los dos viajan en
`HookContext.metadata` y no en los campos.

## Hooks globales y el usuario ambiente

`HookContext.user` es el `id` del usuario de la operación, o **vacío** si la
escritura fue anónima. Un contexto anónimo se declara como tal; no se rellena con
`"Administrator"`, porque eso daría a cualquier hook global un autor
privilegiado para una petición que nadie hizo.

Un hook que necesite el usuario completo (roles, email) puede usar
`ferris_document::current_user()`, que devuelve el `Option<User>` del ámbito
`with_user` en el que corre la petición.

## Límites

- **No hay estado por petición en el registro**: el registro es procesal. Si un
  hook necesita datos de la petición, van en `HookContext.metadata`.
- **El registro se bloquea para leer y se libera antes del `await`**, así que un
  hook lento no bloquea a los demás lectores, pero sí la operación en curso.
- **`OnChange` corre como mucho una vez por save**, a nivel de documento. No hay
  metadata de `on_change` por campo todavía. Un alta no lo emite (no hay estado
  anterior que comparar); un update, un submit y un cancel sí.
- **No hay hooks por campo** más allá de los puntos de documento.
- **Un hook que hace I/O bloquea la escritura**: el trait no es async por
  documento, aunque el future sí lo sea; usa el runtime con cuidado y no retengas
  locks `std::sync` a través de un `.await`.

## Server Script: los mismos hooks, declarados como dato

Un hook Rust se registra al arrancar y exige recompilar. Para el comportamiento
que un administrador necesita cambiar sin tocar el binario, el DocType
`Server Script` guarda un script **Rhai** y el host lo instala en los hooks del
motor. El script no es un plugin ni un hook de usuario: es una fila más del
catálogo, y sus eventos se despachan por el mismo registro y las mismas
prioridades que cualquier otro hook.

### Eventos y orden

| `event_type` | Punto del motor | Nota |
|---|---|---|
| `Before Insert` | `BeforeInsert` | Alta, después de `BeforeValidate` y antes de la validación de esquema. |
| `After Insert` | `AfterInsert` | El alta ya está escrita. |
| `Before Save` | `BeforeSave` | Edición; también se instala en `BeforeInsert`. |
| `After Save` | `AfterSave` | Edición; también se instala en `AfterInsert`. |
| `Before Submit` | `BeforeSubmit` | Antes del submit. |
| `After Submit` | `OnSubmit` | El motor no tiene un `AfterSubmit` separado. |
| `Before Cancel` | `BeforeCancel` | Antes de cancelar. |
| `After Cancel` | `OnCancel` | Cancelación aplicada. |
| `Before Delete` | `BeforeDelete` | Antes del borrado. |
| `After Delete` | `OnTrash` | Primer punto post-borrado. El motor emite además `AfterDelete`, disponible para hooks Rust/WASM. |

Frappe trata `Before Save`/`After Save` como el envoltorio de **toda** escritura,
incluida la creación; este motor emite puntos de inserción distintos y no emite
`BeforeSave`/`AfterSave` en un alta, así que el mismo script se instala además en
`BeforeInsert`/`AfterInsert`. No corre dos veces en la misma escritura: son
puntos distintos del mismo alta.

Varias filas del mismo `reference_doctype` y `event_type` corren en orden de
`name`, y la siguiente ve los campos que cambió la anterior. El catálogo solo
carga filas `enabled` con `script` no vacío, tiene un tope de 1 000 filas y se
recarga al guardar o borrar una fila; una fila inválida heredada se omite con un
aviso en el log, no tumba al resto.

### Qué puede hacer el script

El script recibe `doc` (el documento como mapa) y dispone de `get_value(field)`,
`set_value(field, value)`, `log(value)` y `abort(message)`. La asignación directa
(`doc.status = "closed"`) también se honra: al terminar, el motor compara el mapa
final con el de entrada y persiste los campos que cambiaron. Los `Before*` son
los que sirven para calcular o validar; los `After*` solo observan lo ya
guardado.

No hay base de datos, red, ficheros, imports ni runtime para el script. Los
límites son los del sandbox: 256 KiB de fuente, 1 000 000 de operaciones,
profundidad de llamada 32, 1 MiB de cadena, 2 s de reloj de pared y 1 000 líneas
de log por ejecución.

### Abortar, fallar y validar al guardar

- `abort("motivo")` detiene la escritura y devuelve `400`, igual que un resultado
  inválido o un límite agotado.
- Un error en un punto `Before*` aborta la operación; un fallo posterior a la
  escritura no revierte la fila (ya está confirmada).
- La sintaxis se valida **al guardar** la fila, con el mismo parser y la misma
  lista de símbolos prohibidos que la ejecución: un error es un `400` en el
  guardado, no en la siguiente escritura del documento. Una fila deshabilitada
  no se valida y un script vacío es un campo requerido.
- Una función no resuelta sigue siendo un error de ejecución: el parser no puede
  demostrar que existe.

### Permisos

Crear o editar un `Server Script` exige `System Manager`. Un script de evento
muta el documento que el motor le entrega con la autoridad del hook: **no**
recibe un usuario, no comprueba permisos de campo y no puede leer nada que no
esté en ese documento. Por eso la autoría es de administrador.

El otro `script_type`, `API`, no es un hook: se publica como
`/api/method/script.<script_name>` y pasa por el pipeline normal de
`/api/method`, con su autorización, su CSRF y sus límites; el script recibe
`params` y devuelve un valor JSON.

El detalle de eventos, límites, ejemplos y el `Client Script` del navegador está
en [scripts](/guias/scripts/).

## Reenvío a WASM

Los plugins no registran `HookFn` en Rust: el host registra **un hook global por
`(doctype, punto)`** con el tag `ferris-plugin`, que traduce el punto a un evento
kebab-case y llama a `doctype-event` del guest. Los `Before*` son síncronos: si el
guest devuelve error, la escritura se aborta. Los post-hooks solo observan.

Un plugin que escribe en su propio DocType puede pedir que no se le reenvíe el
evento (`docstore::write-no-events`), lo que activa
`HookContext::suppress_events` y evita el bucle de reentrada sin silenciar al
resto de hooks globales.

La tabla completa punto → evento está en
[ciclo de vida](/arquitectura/ciclo-de-vida/#cómo-se-reenvía-a-wasm).
