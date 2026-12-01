---
title: descriptor y describe()
description: La forma exacta del descriptor, sus `declarations`, la proyección JSON del host y las reglas que se validan al cargar la app.
---

`describe()` es el primer export que el host llama y el único obligatorio. Su
resultado es el contrato de la app: qué DocTypes publica, qué rutas monta, qué
métodos registra, qué widgets aporta y qué capacidades pide. Se devuelve como el
record tipado `descriptor`; el host no decodifica JSON del guest para esto.

## La forma

```wit
record descriptor {
    capabilities: list<capability>,
    declarations: list<declaration>,
    version: option<string>,
}
```

`capabilities` son las capacidades **específicas** que la app pide (las
primordiales ya están concedidas; ver [capacidades](/apps/capacidades/)).
`declarations` es una lista plana: cada entrada declara una cosa y el host la
proyecta por su tipo. `version` es la versión de la app, cuando la tiene.

Cada variante de `declaration` es opcional. Una app enumera solo lo que usa y la
ausencia de un tipo es una sección vacía, nunca un valor por defecto inventado.

```wit
variant declaration {
    route(route),                    // un endpoint HTTP o un listener
    doctype(doctype),                // un DocType
    theme(theme),                    // una paleta de variables CSS
    folder(folder),                  // un grupo de iconos de la rejilla
    workspace(workspace),            // una sección del sidebar
    method(method),                  // un método de /api/method
    form-view(form-view),            // el cuerpo del formulario de un DocType
    widget(widget-def),              // una definición del catálogo de widgets
    dashboard(dashboard),            // un tablero
    website(website-route),          // una ruta del sitio público
    config(config-item),             // una clave de configuración
    locale(string),                  // un idioma que la app traduce
    asset(string),                   // una ruta de asset same-origin
    subscription(string),            // un canal de pubsub
    auth-mode(route-auth),           // auth por defecto de las rutas
    http-policy(http-policy),        // política HTTP saliente de la app
    tls-client(tls-client),          // TLS saliente por defecto
    tls-server(tls-server),          // TLS entrante por defecto
    requires-app(string),            // una app que debe cargarse antes
}
```

## Cómo se ve desde fuera

`GET /plugins/<app>` devuelve una proyección estable: el host agrupa las
`declarations` por tipo y **redacta** el material TLS inline y los valores de
`config` (solo su esquema). Un `auth` que no declaraste aparece como `inherit` y
una sección sin entradas se omite.

```json
{
  "capabilities": ["tls-client", "overrides"],
  "routes": [
    { "id": "api", "method": "*", "path": "/notas", "kind": "http",
      "auth": "session", "body_limit": 262144, "tls_server": false, "listener": null }
  ],
  "auth_mode": "session",
  "doctypes": [
    { "name": "Nota", "is_submittable": false, "is_single": false,
      "allow_delete": true, "allow_copy": true, "allow_print": true,
      "fields": ["titulo", "cuerpo"], "indexes": [], "in_calendar": false }
  ],
  "themes": [],
  "folders": [],
  "workspaces": [],
  "methods": [
    { "name": "notas.resumen", "params": [], "returns": "object",
      "description": "Cuenta las notas", "overrides": false }
  ],
  "version": "0.1.0"
}
```

La proyección usa los nombres `routes`, `auth_mode`, `http_policy`, `tls_client`,
`tls_server`, `doctypes`, `themes`, `folders`, `workspaces`, `methods`,
`form_views`, `dashboards`, `widgets`, `website`, `assets`, `subscriptions`,
`config`, `locales`, `version` y `requires_apps`. No incluye ninguna sección que
la app no haya declarado.

## Sección por sección

### `route`

```wit
record route {
    id: string,
    method: string,          // GET, POST, … o "*"
    path: string,            // prefijo, p. ej. "/notas"
    kind: route-kind,        // http | %stream
    auth: option<route-auth>,
    body-limit: option<u32>,
    tls-server: option<tls-server>,
    listener: option<stream-listen>,
}
```

`path` es un prefijo que se compara segmento a segmento; gana la coincidencia
más larga. El host no interpreta placeholders: te entrega `route-id` y el `path`
restante. Una ruta sin `auth` hereda la `declaration` `auth-mode` (ausente =
`session`).

| `route-auth` | Comportamiento |
|---|---|
| `none` | se despacha como invitado anónimo; la app decide |
| `session` | exige sesión del Desk; el host responde `401` antes de despachar |
| `capability("<name>")` | exige `x-ferris-capability` contra la clave secreta `route.<name>.token` |

Una ruta `%stream` lleva `listener` y sus conexiones llegan por `handle-stream`
y `handle-stream-event`.

### `doctype`

```wit
record doctype {
    name: string,
    is-submittable: bool,
    is-single: bool,
    allow-submit: bool,
    allow-cancel: bool,
    allow-amend: bool,
    allow-delete: bool,
    allow-copy: bool,
    allow-print: bool,
    allow-rename: bool,
    in-calendar: bool,
    in-kanban: bool,
    in-gantt: bool,
    in-tree-view: bool,
    in-report-view: bool,
    view: doc-view,
    fields: list<field>,
    indexes: list<index>,
    list-default-order: option<string>,
}
```

Los `allow-*` están **cerrados por defecto**: el host abre solo lo que declares,
y la autorización por rol sigue aplicándose por encima. `is-single` declara un
único documento con el nombre del DocType. `list-default-order` es
`"<campo> <asc|desc>"`; un campo o una dirección desconocidos caen a un valor
seguro, no fallan.

`field` es una variante: `name(string)` deja que el host infiera el fieldtype, y
`config(field-config)` declara `fieldtype`, `label`, `options`, `reqd`,
`read-only`, `hidden`, `columns`, `permlevel`, `precision`, `depends-on`,
`default` y el resto. `in-list-view` es opt-in: el silencio significa que el
campo no es columna.

`indexes` crea índices sobre los campos y decide qué columnas ofrece el Desk.
Los `in-*` deciden qué vistas de colección ofrece la barra superior; la
configuración concreta de cada una (campo de agrupación del Kanban, fechas del
Gantt, campo padre del árbol, etc.) **no** viaja en el descriptor: se declara en
la metadata del DocType y se edita desde **Ajustes del DocType** en el Desk, que
la guarda como `Property Setter`.

`view` escoge qué se abre en `/desk/:module/:doctype/:name`:

| `doc-view` | Qué renderiza |
|---|---|
| `form` | el formulario de metadatos |
| `dashboard-native` | el dashboard cuyo id es el nombre del documento |
| `dashboard-fixed(id)` | un dashboard fijo del feed de UI |
| `dashboard-link(field)` | el dashboard que nombra ese campo del documento |
| `dashboard-document(format)` | un dashboard sobre los campos del documento |
| `custom` | el elemento `form-view` que declares |

### `method`

```wit
record method {
    name: string,
    params: list<tuple<string, string>>,
    returns: string,
    description: string,
    overrides: bool,
}
```

Se publican en `POST /api/method/<name>` y se despachan a `handle-request` con el
route id reservado `method:<name>`, autorizados como el llamante. El cuerpo de la
petición es el JSON de parámetros.

`overrides = true` no crea un método: sustituye el handler del mismo nombre.
Exige la capacidad `overrides` y un método existente debajo. Si no lo hay, el
host registra el error y **no** publica el handler.

### `form-view`, `widget`, `dashboard` y `website`

Alimentan el feed `/api/ui-extensions`. `form-view` es el único slot de UI que el
Desk monta; el `name` de un `widget-def` es kebab-case y `component` se convierte
en el custom element `<ferris-…>`. Detalle y ejemplos en
[UI extensions](/apps/ui-extensions/).

### `config`

Esquema, nunca valores. `value-type` es `string`, `number`, `bool` o `secret`.
Una clave `secret` es **del operador**: el guest no puede leerla ni escribirla, y
sus propios secretos van en `/world/secrets/`.

### `locale`, `asset` y `subscription`

`locale(string)` declara un idioma que la app traduce y debe tener su
`locales/<tag>.toml` en el paquete. `asset(string)` es una ruta de asset
same-origin que el Desk puede cargar. `subscription(string)` es un canal de
pubsub: `events::publish` rechaza uno que no hayas declarado, así que la
`declaration` es la autorización.

### `version` y `requires-app`

`version` es la versión de la app, la que ves en la proyección y la que sirve
para diagnosticar una instalación.

`requires-app("<app>")` son **dependencias entre apps**, por nombre. El loader
las resuelve antes de publicar: valida que cada app requerida esté instalada y
habilitada, carga las dependencias antes que la app que las pide y falla el
arranque si falta una o si el grafo tiene un ciclo. `ferris site install-app`
hace la misma comprobación al instalar. Las apps sin dependencias conservan su
orden; los duplicados se ignoran.

## Qué valida el host

| Situación | Resultado |
|---|---|
| `overrides` sin la capacidad `overrides` | la app **no carga** |
| `overrides` sin método debajo | se registra el error y no se publica |
| ruta con prefijo del framework (`api`, `desk`, `plugins`, …) | ruta rechazada, con log |
| ruta `path = "/"` | rechazada: reclamaría todo el namespace |
| dos rutas con el mismo método y patrón | la segunda rechazada |
| ruta `%stream` sin `listener` | se reporta al arrancar, no se monta |
| widget o `form-view` con nombre mal formado | se descarta con aviso |
| `requires-app` a una app ausente o deshabilitada | el arranque o la instalación **falla** |
| ciclo en `requires-app` | el arranque o la instalación **falla**, con el camino del ciclo |

Ningún rechazo es silencioso: siempre hay una línea de log con la app y el
motivo. La app sigue cargando salvo en el caso de `overrides`, que es un error de
instanciación.

:::caution[Una ruta nueva necesita reinicio]
La tabla de rutas se construye al arrancar. Una recarga en caliente reemplaza
descriptor, capacidades y handlers, pero una ruta **nueva** no se monta hasta
reiniciar: responde el 404 de siempre en lugar de arriesgar un router
inconsistente.
:::

## Buenas prácticas

- Declara solo lo que sirves. Una ruta declarada sin handler es una promesa que
  la app no cumple.
- Mantén `describe()` determinista: mismas `declarations` y mismos nombres en cada
  llamada.
- No pidas capacidades específicas «por si acaso»; cada una amplía un límite del
  host y queda visible en `/plugins/<app>`.
