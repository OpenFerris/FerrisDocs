---
title: Receta — formularios
description: Añadir un campo, un control propio, una validación, una acción de cabecera y un formulario completamente custom.
---

Esta receta asume un DocType existente. Si todavía no tienes uno, empieza por
[Tu primer DocType](/getting-started/primer-doctype/).

## 1. Añadir un campo

Un campo nuevo es **metadata**, no código. Si el DocType se declara en Rust:

```rust
use ferris_schema::{DoctypeMeta, FieldMeta};

pub fn task_meta() -> DoctypeMeta {
    DoctypeMeta::new("Task", "Projects")
        .field(FieldMeta::data("title").label("Título").required().in_list_view())
        .field(
            FieldMeta::select("prioridad", "Baja\nMedia\nAlta")
                .label("Prioridad")
                .default_value("Media")
                .in_list_view(),
        )
}
```

Reglas que el formulario respeta sin tocar la vista:

- `required` → `reqd`, y el asterisco lo pinta el renderer.
- `read_only` → el control se dibuja bloqueado.
- `default_value` → valor inicial, también en modo `new`.
- `depends_on` → visibilidad condicional.
- `in_list_view` → aparece en la lista.
- `description` → texto de ayuda bajo el control.

Las condiciones (`depends_on`, `mandatory_depends_on`, `read_only_depends_on`)
usan un lenguaje propio, no JavaScript: `===`, `.length`, `.includes(...)`,
`parent.<campo>` y `__islocal` están soportados, y lo que no lo está falla en vez
de desactivar la regla. Ver [reglas de metadata](/referencia/reglas/).

:::tip
`ferris migrate` aplica la metadata al esquema. No escribas SQL a mano para
añadir una columna.
:::

Para un cambio sin tocar código, el Desk tiene el editor de personalización
(`POST /api/customization/{doctype}/fields` y `/properties`). Esa personalización
se exporta a `<mundo>/customizations/` (en un bench,
`apps/<app>/customizations/`) y `ferris migrate` la reaplica en una base nueva.

## 2. Un control de campo propio

Cada `fieldtype` tiene su rama en `render_form_field`
(`components/views/form/field_renderer.rs`). El patrón es: rama explícita que
nombra un componente real de `field_types`, más el chrome compartido (label,
error, descripción).

```rust
// components/views/form/field_renderer.rs
"Rating" => view! {
    <RatingField id=id.clone() value=f.value read_only=read_only />
}.into_any(),
```

Añadir un tipo nuevo son tres pasos:

1. el componente en `components/views/form/field_types.rs`;
2. la rama en `render_form_field` (no un `_` genérico: cada tipo se nombra);
3. su caso en `validate_form` si necesita una regla propia.

El `_` final existe solo para un fieldtype que el Desk no conoce (uno más nuevo
declarado por un plugin): cae a un input de texto en lugar de romper. Nunca debe
alcanzarse en el caso normal.

## 3. Una validación

Dos niveles, y conviene saber cuál estás tocando.

**En la metadata** (sin código): `required`, `min_value`/`max_value`,
`max_length`, `precision` y `depends_on`. `validate_form` ya los aplica.

**En el cliente** (regla de forma, no de datos): añade el caso a `validate_form`.
Recibe `&[FormField]`, escribe en `f.error` y devuelve `bool`.

```rust
// views/services/form_service/layout.rs, dentro del bucle de validate_form
if f.fieldname == "fecha_fin" {
    let inicio = fields
        .iter()
        .find(|c| c.fieldname == "fecha_inicio")
        .map(|c| c.value.get_untracked())
        .unwrap_or_default();
    let fin = f.value.get_untracked();
    // Las fechas ISO ordenan igual que el tiempo, así que comparar como texto vale.
    if !fin.is_empty() && !inicio.is_empty() && fin < inicio {
        f.error.set(Some("La fecha de fin no puede ser anterior al inicio".into()));
        ok = false;
    }
}
```

Dos advertencias sobre esa regla: la validación de UI **no** es la de negocio (el
motor vuelve a validar en el servidor, así que una regla que solo vive aquí se
salta con un `POST` directo), y un campo invisible no puede bloquear el guardado
(`validate_form` salta los que `condition::is_visible` rechaza, y una expresión
malformada **muestra** el campo).

## 4. Un botón o una acción

Los botones de la cabecera del formulario no se ponen en la vista: se publican en
la top bar compartida.

```rust
use crate::components::desk::top_bar::{
    ButtonSpec, TopBarAction, use_top_bar_actions,
};
use crate::components::ui::button::ButtonVariant;

let actions = use_top_bar_actions();
actions.set(vec![TopBarAction::Button(ButtonSpec {
    label: "Cerrar tarea".into(),
    aria_label: None,
    icon: Some("Check"),
    variant: ButtonVariant::Outline,
    disabled: false,
    on_click: Callback::new(move |_| cerrar_tarea()),
})]);
```

El `Callback` se crea en el **cuerpo del componente**, no dentro del efecto que
publica la lista: los valores creados en un efecto pertenecen a su arena y se
disponen en la siguiente ejecución, dejando el botón apuntando a algo muerto.

Para una acción que forma parte de la app en lugar del ciclo de vida del
documento, declárala como una fila `DocType Action`: aparece como acción de
documento, de colección o global según su `context`
([acciones](/conceptos/actions-links-customize/#doctype-action)).

## 5. Un formulario completo, custom

Si el formulario de metadata no llega, una app puede sustituirlo declarando
`form.view` para **ese** DocType. El elemento recibe el documento ya cargado:

```html
<app-task-editor
  data-owner="projects"
  data-component="task-editor"
  data-doctype="Task"
  data-name="TASK-0001"
  data-module="Projects"
  data-docstatus="0"
  data-doc='{"name":"TASK-0001","title":"Revisar","prioridad":"Alta"}'
  data-props='{"modo":"compacto"}'>
</app-task-editor>
```

Dentro, reutiliza los componentes del catálogo en lugar de inventar inputs:
`Button` con `variants!`, `Card`, `Field`, `Input`, `Select`, `Dialog`, `Badge`,
`Feedback` para los estados.

:::caution
`form.view` sin `doctype` nunca coincide: es la protección para que un plugin no
reemplace todos los formularios por accidente. Y si la app falla al montar, el
Desk no vuelve al formulario de metadata —por eso `form.view` es un reemplazo
explícito, no un parche.
:::

## 6. Client Script

Un `Client Script` es JavaScript que el Desk ejecuta **una vez por apertura**
del formulario, después de `form_open`, de los efectos y del prefill de
`?field=value`. Se declara como una fila con `dt` (el DocType), `enabled` y
`script`; solo `System Manager` la crea o edita.

El servidor no lo ejecuta: `GET /api/scripts/client/{doctype}` devuelve las
filas habilitadas como `{ "scripts": [{ "name", "script" }] }`. El Desk envuelve
cada fuente en `export default async function (ferris) { … }` y la importa como
módulo blob con `import()`; no usa `eval` ni `new Function`. Un script que falla
se registra con su nombre y se salta: el documento sigue siendo usable.

La API `ferris` es pequeña y estable:

| Miembro | Qué hace |
|---|---|
| `doc` | instantánea de solo lectura del documento |
| `get_value(field)` | texto del campo, o el flag de un `Check` |
| `set_value(field, value)` | escribe por los comandos del core |
| `refresh()` | relee el documento |
| `call(method, params)` | `POST /api/method/{method}`; `null` si falla |
| `on(event, handler)` | suscribe a `validate`, `before_save`, `after_save` o `refresh` |
| `off(event, handler)` | da de baja un manejador |
| `abort(message)` | detiene el guardado desde `validate`/`before_save` |
| `notify(level, message)` | toast: `info`, `success`, `warning` o `error` |
| `log(message)` | consola, etiquetada con el script |

```js
// Client Script sobre el DocType Task
const prioridad = ferris.get_value("prioridad");
if (prioridad === "Alta" && !ferris.get_value("responsable")) {
  ferris.notify("warning", "Una tarea alta necesita responsable.");
}
```

El cuerpo del script es su `onload`; para el ciclo de guardado registra
`validate`, `before_save`, `after_save` o `refresh` con `ferris.on`. Un `false`,
un `ferris.abort("…")` o un error en un guard detiene la petición; un fallo en
`after_save`/`refresh` se registra. No hay eventos por campo: para mutar el
documento en el servidor usa un `Server Script`. Sus llamadas a `/api` se
autorizan con la sesión del usuario, así que esconder un control no es una
medida de seguridad. La guía completa —eventos, métodos, Script Report, límites y
errores— está en [Scripts](/guias/scripts/).

## 7. Correo desde el documento

El menú del formulario abre un diálogo mínimo de correo. No es un buzón: recoge
destinatarios, asunto, cuerpo y los adjuntos que ya tiene el documento, y llama a
`POST /api/email/send` con `reference_doctype`/`reference_name`. El servidor
exige `Email` sobre el documento, encola el mensaje y archiva la `Communication`
bajo ese documento; el timeline del formulario la muestra junto a comentarios,
versiones y actividad. No hay inbox, carpetas, hilos ni composer de mensajes
sueltos; eso sería otra app sobre la misma API. Ver [email](/guias/email/).

## 8. Ejemplo completo

Un DocType `Task` con prioridad editable y una acción propia en la cabecera:

```rust
// 1. metadata: prioridad (ver arriba) — 2. lista: .in_list_view() en prioridad
// 3. cabecera del formulario
let actions = use_top_bar_actions();
let cerrado = Signal::derive(move || docstatus.get() == 2);
Effect::new(move |_| {
    actions.set(vec![
        TopBarAction::Button(ButtonSpec {
            label: "Reabrir".into(),
            aria_label: None,
            icon: Some("RotateCcw"),
            variant: ButtonVariant::Outline,
            disabled: !cerrado.get(),
            on_click: reabrir,
        }),
    ]);
});
```

Guarda el cambio con `Ctrl+S` o el botón del ciclo de vida: `save_action` valida,
construye el payload y deja el resultado en `last_write`, que la barra convierte
en un toast.

## Comprobación manual

1. `/desk/{module}/Task/new`: el campo aparece, con su valor por defecto.
2. Deja un obligatorio vacío y guarda: el error se marca junto al control y no
   sale ninguna petición.
3. Pon el campo en una condición falsa: desaparece y ya no bloquea el guardado.
4. Guarda, envía y cancela: cada transición deja su propio mensaje.

Ver [Formularios](/frontend/formularios/) para el modelo interno y
[Listas y vistas](/guias/listas-y-vistas/) para el índice del DocType.
