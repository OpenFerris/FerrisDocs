---
title: Formularios
description: Cómo el núcleo proyecta FormView, cómo la página la pinta, qué hace cada control y dónde viven la validación, el payload y las acciones.
---

El formulario de documento es genérico: se construye desde la metadata y el
documento, nunca desde una lista de campos escrita a mano. La forma la decide
`ferris-desk-core`; la página (`pages/FormPage.tsx`) solo conecta la carga, los
comandos y el render.

## El pipeline

```text
FormPage
 ├── use-form-loader      GET metadata + documento, y abre el handle del core
 ├── use-form-projection  FormView -> secciones visibles + etiquetas
 ├── use-form-actions     comandos (texto, check, guardar, enviar…) y escrituras
 ├── use-form-tours       Form Tour/Form Tour Step
 ├── use-form-shortcuts   atajos de teclado y guard de salida
 └── FormBody             pestañas, secciones, campos y columna lateral
```

El core recibe `form_open` con la metadata y el documento ya cargados: el
formulario **no** pide una segunda lectura para pintarse. Cada interacción emite
un `FormCommand` (`SetField`, `SetCheck`, `Save`, `Submit`, `Reload`, …) y el core
responde con la nueva `FormView` y, si toca, una lista de `Effect`.

## `FormView`: la vista proyectada

La UI pinta este contrato generado por `ts-rs` (`bindings/FormView.ts`):

| Campo | Contenido |
|---|---|
| `mode`, `doctype`, `name`, `title`, `docstatus` | identidad y posición en el ciclo de vida |
| `is_new`, `is_single` | modo de la ruta |
| `fields` | `FieldState[]`: etiqueta, tipo, flags, valor, error |
| `tabs`, `default_tab`, `sections` | layout ya derivado de `Tab`/`Section`/`Column Break` |
| `dirty`, `loading`, `saving` | estado de la edición |
| `error`, `error_detail`, `notice` | mensajes del motor, con clave de catálogo |
| `neighbors`, `liked`, `like_count` | navegación entre documentos y engagement |
| `child_metas` | metadata de cada DocType hijo por campo `Table` |
| `allow_print` | la metadata permite imprimir |
| `actions` | `can_save`, `can_submit`, `can_cancel`, `can_amend`, `can_delete`, `can_duplicate`, `can_rename` |

`FieldState` lleva los flags que el renderer necesita (`reqd`, `read_only`,
`hidden` derivado, `depends_on`, `mandatory_depends_on`,
`read_only_depends_on`, `fetch_from`, `precision`, `max_length`, …) y el valor.
La UI no evalúa ninguna de esas expresiones: llegan ya resueltas.

## Layout: pestañas → secciones → columnas

- La tira de pestañas es una línea alineada a la izquierda con una hairline
  completa y subrayado en la activa. Con una sola pestaña no se dibuja.
- Cada sección es una tarjeta con el número de columnas que declara; una sección
  de una columna y campos largos pasa a dos columnas desde `md`.
- `Check` ocupa una fila inline, no una celda de formulario.
- Un `Link` muestra la etiqueta humana del documento enlazado, nombra el destino
  en el placeholder y ofrece buscar y limpiar.
- `Table` se pinta como tabla hija con su propia metadata y sus columnas de
  servicio ocultas.
- Los tipos que necesitan un vendor (mapa de `Geolocation`, editor rico,
  Markdown, código de barras, firma) se cargan con `import()` dinámico cuando el
  campo aparece: su código y su CSS no entran en el bundle de un formulario que
  no los usa.

El editor de forma (`/desk/:module/:doctype/layout`) usa el mismo `FormView` en
modo layout: campos y property setters en lugar de un registro. En ese modo toda
escritura de documento se rechaza con un mensaje explícito.

## Reglas: `depends_on`, `fetch_from` y solo lectura

Las evalúa el core, no el navegador:

- **`depends_on`** decide visibilidad con un subconjunto puro (referencias a
  campos, literales, comparadores, `&&`, `||`, `!` y paréntesis). Una expresión
  malformada **muestra** el campo: una errata de metadata no debe esconder algo
  necesario para guardar.
- **`mandatory_depends_on`** y **`read_only_depends_on`** ajustan esos dos flags
  sin cambiar el resto.
- **`fetch_from`** (`"origen.destino"`) copia el destino del documento enlazado
  cuando cambia el `Link`; con `fetch_if_empty`, solo si el destino está vacío.
- Un documento cancelado queda bloqueado; uno enviado conserva editable solo lo
  declarado `allow_on_submit`; un campo virtual nunca se edita y se quita del
  payload antes de escribir.

## Validación y payload

`validate` y la construcción del payload viven en el core: tipos numéricos,
`min_value`/`max_value`, `Int` sin parte fraccionaria, `Email`, `Phone`, `JSON`,
`Table` con al menos una fila, `Table MultiSelect` como lista de nombres y un
`Check` booleano. El error vuelve como `FieldError` con una `MessageKey`, que el
renderer traduce con el catálogo (`/api/i18n`) y pinta junto al campo.

Un campo oculto no bloquea el guardado aunque sea obligatorio: se valida lo
visible. El campo sintético de identidad se omite del payload mientras siga
siendo la plantilla de serie, para que el motor acuñe el nombre real.

## Acciones

La barra superior pública `can_save`, `can_submit`, `can_cancel`, `can_amend`,
`can_delete`, `can_duplicate` y `can_rename`; los botones que no aplican no se
dibujan. Duplicar abre una copia del documento —sin `name` ni `docstatus`—, no un
formulario vacío.

Las escrituras pasan por el pipeline de efectos: el comando fija la intención, el
efecto hace la petición y el resultado vuelve como `WriteOutcome`; la barra lo
convierte en toast y limpia el estado pendiente. Un fallo del servidor no deja el
formulario "guardando" para siempre.

## Client Script en el formulario

Si el DocType tiene filas `Client Script` habilitadas, `FormPage` las carga una
vez por apertura (`useClientScripts.ts`) y las ejecuta contra un objeto `ferris`
estable: `doc`, `get_value`, `set_value`, `refresh`, `call`, `on`, `off`,
`abort`, `notify` y `log`. Cada `set_value` entra por el mismo reducer que un
clic del usuario; `on` suscribe a `validate`, `before_save`, `after_save` y
`refresh`, y `abort` detiene un guard. Un script que falla se registra y se
salta. Ver [Scripts](/guias/scripts/).

## Extras del documento

- **Tour**: los `Form Tour`/`Form Tour Step` del DocType llegan por
  `/api/doctype/form-tours/{doctype}`. Nunca hay un tour escrito en el código.
  Solo se ofrecen los `enabled`; `route` (con `*` final para prefijos) y
  `reference_name` acotan el tour a una ruta o a un documento. Un tour único
  aparece como fila directa; varios se agrupan en el submenú **Guided tours**, y
  los `is_standard` se ordenan primero y se marcan. `show_first_document_tour`
  inicia el tour una vez por usuario al abrir un documento existente; el estado
  visto se guarda por usuario en `view_preferences.form_tours`. El paso usa su
  `position` (arriba/abajo/izquierda/derecha), resuelve `is_table_field` dentro
  del campo padre, cambia a la pestaña del campo antes de medir y respeta
  `hide_buttons`. El `next_condition` se evalúa con el motor puro de reglas
  sobre el documento actual; una condición inválida no avanza y muestra un
  aviso. El servidor valida al guardar que el `fieldname` (y el hijo de una
  tabla) exista en el DocType destino y que la condición sea sintácticamente
  válida; un tour inválido no se sirve.
- **Impresión**: el diálogo pide formatos a `/api/print/formats/{doctype}`,
  previsualiza y lanza el render; solo aparece con `allow_print`.
- **Email**: el menú abre un diálogo mínimo (destinatarios, asunto, cuerpo y
  los adjuntos ya cargados del documento) que llama a `POST /api/email/send`
  con `reference_doctype`/`reference_name`. No es un cliente de correo: el
  servidor exige `Email` sobre el documento y el ACL de cada adjunto, y el
  `Communication` resultante aparece en la actividad del documento.
- **Versiones**: el historial lee las versiones que guarda el servidor y muestra
  el diff; restaurar es una escritura normal, con su autorización.
- **`form.view`**: una app puede reemplazar el cuerpo entero del formulario para
  **su** DocType. La carcasa (sesión, barra, carga) sigue siendo la del Desk.

Siguiente: [Listas y tablas](/frontend/listas/) y la
[receta de formularios](/guias/formularios/).
