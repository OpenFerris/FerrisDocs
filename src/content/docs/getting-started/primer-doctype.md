---
title: Tu primer DocType
description: Declara un DocType, regístralo, migra, haz CRUD por la API y ábrelo en el Desk con permisos mínimos.
---

Un **DocType** es la unidad de modelado de Ferris: un nombre, un módulo, una
lista de campos, permisos y un puñado de flags (`is_submittable`, `is_single`,
`is_child_table`, …). El motor de documentos y el Desk trabajan sobre esa
declaración; no hay formularios ni SQL escritos a mano.

Hay dos caminos para declararlo:

1. **Metadatos en Rust** con `DoctypeMeta`/`FieldMeta` (o el macro
   `#[doctype]`), para código de una crate nativa.
2. **Archivos de una app WASM**, `plugins/<app>/doctypes/*.json`, para el
   proyecto que crea `ferris new`.

## Camino 1: metadatos en Rust

```rust
use ferris_schema::builders::RolePermission;
use ferris_schema::{DoctypeMeta, FieldMeta};

pub fn task_meta() -> DoctypeMeta {
    DoctypeMeta::new("Task", "Projects")
        .description("Una tarea asignable a una persona.")
        .title_field("subject")
        .naming_series("TASK-.#####")
        .allow_delete()
        .field(
            FieldMeta::data("subject")
                .label("Asunto")
                .required()
                .in_list_view(),
        )
        .field(FieldMeta::select("status", "Open\nWorking\nDone"))
        .field(FieldMeta::date("due_date").label("Vence"))
        .field(FieldMeta::link("project", "Project").label("Proyecto"))
        .permission(
            RolePermission::new("Projects User")
                .read()
                .write()
                .create(),
        )
        .permission(
            RolePermission::new("System Manager")
                .read()
                .write()
                .create()
                .delete(),
        )
}
```

Registrarlo es idempotente y seguro en cada arranque o recarga:

```rust
pub fn register() {
    ferris_schema::registry::register_doctype(task_meta());
}
```

Sobrescribe la misma clave si ya existe. La tabla física no se crea aquí: el
motor la materializa la primera vez que se toca el DocType.

:::note[Macro `#[doctype]`]
Puedes anotar un struct con `#[doctype(name = "Task", module = "Projects", …)]`
y `#[field(...)]` por campo. El macro emite la misma `DoctypeMeta` y valida el
fieldtype al compilar: `type = "Dat"` no compila.
:::

## Camino 2: metadata de una app

`ferris new` no declara DocTypes en `describe()`: escribe
`plugins/<app>/doctypes/Task.json` y deja que el host lo lea y lo aplique. El
archivo es el JSON completo de `DoctypeMeta`:

```json
{
  "name": "Task",
  "description": "Una tarea asignable a una persona.",
  "title_field": "subject",
  "allow_rename": true,
  "allow_import": true,
  "allow_export": true,
  "fields": [
    { "fieldname": "subject", "fieldtype": "Data", "reqd": true, "in_list_view": true },
    { "fieldname": "status", "fieldtype": "Select",
      "options": "Open\nWorking\nDone", "default": "Open", "in_list_view": true },
    { "fieldname": "due_date", "fieldtype": "Date", "in_list_view": true }
  ]
}
```

La carpeta se aplica con `ferris migrate`, `ferris app install` o `ferris site
install-app`; `serve` la valida al arrancar y `ferris dev` la reaplica en cada
recarga. El nombre del archivo es informativo: manda el `name`. Un `fieldtype`
desconocido, un DocType duplicado o reservado, o un JSON inválido aborta el
bundle completo antes de registrar nada.

`impl Default` de `DoctypeMeta` deja los `allow_*` cerrados y el naming en
`TASK.#####` salvo `is_single`. Para controlar permisos, naming o flags añade los
campos correspondientes al JSON; el formato completo está en
[apps en disco](/configuracion/apps/#metadata-en-archivos).

## Migrar

```bash
ferris migrate
```

Aplica migraciones de esquema y personalizaciones exportadas de cada app. Un
DocType nuevo no necesita una migración escrita a mano —su tabla se crea de forma
perezosa en el primer acceso— pero migrar deja listo el resto del esquema.

## CRUD por la API

Abre sesión y guarda cookie y token CSRF:

```bash
curl -s -c cookies.txt -D headers.txt -X POST \
  http://localhost:8000/api/auth/login \
  -H 'Content-Type: application/json' \
  -d '{"username":"admin@local","password":"ferrisAdmin123"}'

CSRF=$(awk 'tolower($1)=="x-csrf-token:"{print $2}' headers.txt | tr -d '\r')
```

Crear:

```bash
curl -s -b cookies.txt -X POST http://localhost:8000/api/resource/Task \
  -H 'Content-Type: application/json' -H "X-CSRF-Token: $CSRF" \
  -d '{"subject":"Revisar el README","status":"Open","due_date":"2026-12-01"}'
```

Leer y listar:

```bash
curl -s -b cookies.txt http://localhost:8000/api/resource/Task/TASK.00001

curl -s -b cookies.txt -X POST \
  http://localhost:8000/api/resource/Task/list \
  -H "Content-Type: application/json" \
  -H "X-CSRF-Token: $CSRF" \
  -d '{"limit_page_length":20,"order_by":"modified desc"}'
```

Actualizar y borrar:

```bash
curl -s -b cookies.txt -X PUT \
  http://localhost:8000/api/resource/Task/TASK.00001 \
  -H "Content-Type: application/json" \
  -H "X-CSRF-Token: $CSRF" \
  -d '{"status":"Done"}'

curl -s -o /dev/null -w '%{http_code}\n' -b cookies.txt -X DELETE \
  http://localhost:8000/api/resource/Task/TASK.00001 \
  -H "X-CSRF-Token: $CSRF"
```

Un `POST` responde `201` con el documento creado; el `DELETE` responde `204`.
Los detalles de filtros y paginación están en [recursos](/api/recursos/).

## Verlo en el Desk

La lista vive en `/desk/{module}/{doctype}` y el documento un segmento más
abajo:

- `http://localhost:8000/desk/Projects/Task`
- `http://localhost:8000/desk/Projects/Task/TASK.00001`

Si el módulo no aparece en el grid, revisa que el DocType esté registrado y que
tengas `Read`; el Desk solo ofrece lo que el metadato y los permisos permiten.

## Permisos mínimos

Sin ninguna regla declarada, la política base solo concede a `System Manager`
(`Policy::default_document_permissions`): **un DocType sin permisos no es
público**, es invisible para el resto de roles.

- En metadatos Rust, añade `.permission(RolePermission::new(...))` por rol.
- En una app WASM, el JSON de `doctypes/*.json` acepta la lista `permissions`; el
  constructor del Desk (`PUT /api/doctype/permissions/{doctype}/manage` o
  `/api/authz/role-permissions`) escribe filas `DocPerm` y reinstala la política
  sin reiniciar.
- `if_owner()` restringe a los documentos cuyo `owner` es el llamador.
- `permlevel(n)` protege campos concretos; nivel 0 es el documento.

:::caution[Comprueba con un usuario real]
Un `admin@local` con `System Manager` puede hacer todo y no demuestra nada. Prueba
con una cuenta del rol que declaraste; un `403` significa que falta la regla.
:::

Siguiente: [permisos](/conceptos/permisos/) y
[errores y permisos de la API](/api/errores-y-permisos/).
