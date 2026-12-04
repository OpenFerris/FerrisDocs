---
title: Mundo, rutas y métodos
description: El mundo de la app en <wasm_dir>/<app> montado en /world, los espacios de URL, la autorización por ruta y la cadena de métodos heredables.
---

Una app no es solo un `.wasm`. Tiene un **mundo** en disco, dos espacios de URL
propios, las rutas que declare y los métodos que publique.

## El mundo en disco

El mundo es `<wasm_dir>/<app>`. Según el layout:

```text
apps/mi-app/                 # bench (wasm_dir = "apps")
sites/acme/plugins/mi-app/   # app instalada en un sitio
plugins/mi-app/              # app --standalone (wasm_dir = "plugins")
```

Dentro del mundo, siempre las mismas carpetas base, más el bundle de metadata
que la app declare:

```text
<wasm_dir>/<app>/
  customizations/   Custom Field y Property Setter exportados
  data/             datos propios de la app
  files/            blobs que adjunta
  secrets/          material secreto (nunca se sirve)
  doctypes/         un JSON de DoctypeMeta por archivo
  fixtures/         filas de referencia (create por defecto; upsert opt-in)
  hooks.json        doc_events, scheduler y patch
  reports/          filas de Report
  print_formats/    filas de Print Format
  actions/          filas de DocType Action (documento, colección y globales)
  server_scripts/   filas de Server Script
  client_scripts/   filas de Client Script
  mi-app.wasm       en el layout plano: el componente dentro de su mundo
```

En un bench, `apps/mi-app/` es a la vez el código fuente y el mundo de
desarrollo: por eso el `.gitignore` del bench ignora `apps/*/data/`,
`apps/*/files/` y `apps/*/secrets/`, pero conserva
`apps/*/world/customizations/` y el resto del bundle (la plantilla que viaja en
el paquete).

El host crea las cuatro carpetas base al publicar la app. Las carpetas de
metadata las genera `ferris new`, las copia `ferris app install`/`site
install-app` y las lee el host; un mundo sin ellas simplemente no declara esa
metadata. El nombre se valida antes de convertirse en un componente de ruta:
letras ASCII, dígitos, `-` y `_`, hasta 64 caracteres. Un punto, una barra o un
espacio se **rechazan**, no se sanean: sanear haría colisionar dos apps.

## `/world` es todo el sistema de ficheros del guest

```text
write("/world/data/estado.json", bytes)
leer("/world/secrets/.env")
```

Son rutas **absolutas**: WASI preview 2 no tiene un directorio de trabajo de
proceso. El montaje es un preopen del runtime, no una comprobación que se pueda
saltar:

- `..` y cualquier ruta que salga de la raíz se rechazan;
- un root del mundo que sea un enlace simbólico se rechaza;
- el montaje es por instancia: una app nunca ve el mundo de otra;
- el mundo es de lectura y escritura, y es tuyo: no hay API de blobs, ficheros o
  secretos en el guest, escribes tu propio directorio.

:::danger[No guardes aquí lo que no es tuyo]
El mundo no es el servicio de ficheros del host. Los adjuntos y descargas del
Desk (`/api/files`, backends S3/Azure/GCS) son otra cosa. En `/world` van los
datos, ficheros y secretos **de la app**.
:::

## Customizations: exportar e importar

El editor de campos del Desk guarda los cambios de personalización en la base de
datos. Para que viajen con la app, se exportan a su mundo:

```http
POST /api/customization/Nota/export
Content-Type: application/json

{ "app": "mi-app" }
```

Escribe `<mundo>/customizations/Nota.json` (en un bench,
`apps/mi-app/customizations/Nota.json`) con esta forma:

```json
{
  "doctype": "Nota",
  "fields": [
    { "fieldname": "prioridad", "fieldtype": "Int", "insert_after": "titulo" }
  ],
  "properties": [
    { "fieldname": "titulo", "property": "label", "value": "Asunto" }
  ]
}
```

El `doctype` va dentro del fichero porque el nombre del fichero está saneado y no
se puede revertir. Un `scope` opcional restringe la exportación a los cambios que
acabas de hacer: un export con scope es un diff revisable.

La importación ocurre en **`ferris migrate`**, no al arrancar:

```bash
ferris migrate
```

Aplica cada `customizations/*.json` de cada mundo habilitado, con upsert: correrlo
dos veces no cambia nada. Es deliberado: una edición hecha en el Desk y no
exportada no debe revertirse porque el proceso se reinició.

## Metadata de app

El resto de la metadata durable vive en el mismo mundo y se aplica en
`ferris migrate` y al arrancar `serve`, en orden fijo: `doctypes/`, `customizations/`, `fixtures/`,
`reports/`, `print_formats/`, `actions/`, `server_scripts/`, `client_scripts/` y
`hooks.json`. El bundle se parsea y valida **completo** antes de tocar la base: un
JSON inválido, un DocType duplicado o reservado, o un handler que no existe
aborta sin dejar metadata a medias.

```text
plugins/mi-app/
  doctypes/Factura.json       { "name": "Factura", "fields": [ … ] }
  fixtures/paises.json        [{ "doctype": "Country", "name": "ES" }]
  fixtures/divisas.json       { "doctype": "Currency", "mode": "upsert", "records": […] }
  hooks.json                  { "doc_events": { … }, "scheduler": { … }, "patch": { … } }
  reports/ventas.json         una fila de Report
  print_formats/carta.json    una fila de Print Format
  actions/acciones.json       una fila (o un array) de DocType Action
  server_scripts/valida.json  una fila de Server Script
  client_scripts/aviso.json   una fila de Client Script
```

Los fixtures identifican la fila por `name`. La forma agrupada admite
`"mode": "create" | "upsert"`; **`create` es el default** y deja intacta una fila
existente, mientras que `upsert` es el opt-in para datos de referencia que deben
seguir al fichero. La forma plana (un array) no tiene cabecera de modo y siempre
crea. Un `mode` desconocido es un error de carga, no un fallback.

Reaplicar es idempotente y quitar un archivo deja de gestionar la fila, pero no
la borra. La excepción es `actions/`: el host reconcilia sus filas `managed` y
borra las que la app ya no declara, con sus `params`. `serve` lo aplica al
arrancar y falla si el bundle no es válido; una recarga de `ferris dev` vuelve a
aplicarlo. El contrato completo —formatos, duplicados, DocTypes reservados y
orden— está en [apps en disco](/configuracion/apps/#metadata-en-archivos) y en
[ciclo de vida](/apps/ciclo-de-vida/#hooks-de-documento).

## Los espacios de URL de la app

La app posee estos prefijos. El host resuelve la app, aplica la política y te
pasa el resto de la ruta con un identificador estable:

| Prefijo | `route-id` | Auth del host | Disponible |
|---|---|---|---|
| rutas declaradas (`path`) | el `id` de la ruta | la de esa ruta | siempre |
| `/api/plugins/<app>/*` | el `id` de la ruta declarada que case, o `api` | la de esa ruta; sin coincidencia, sesión (y CSRF en mutaciones) | siempre |
| `/plugins/<app>/*` | `plugins` | ninguna impuesta; la app decide | **solo `ferris dev`** |
| `/desk/<app>/*` | — (ruta de cliente) | sesión del Desk | siempre |
| `/api/method/<name>` | `method:<name>` | sesión del llamante | siempre |

`/plugins/<app>/asset/*`, `/plugins/<app>/widget/*` y el descriptor
`/plugins/<app>` sí se sirven en producción: son el canal de UI, de confianza y
same-origin. Lo que **no** se monta fuera de desarrollo es el reenvío genérico
`/plugins/<app>/<rest>`: expondría el guest sin la política por ruta que sí
aplican las rutas declaradas y `/api/plugins`, y por eso `serve` responde `404`
ahí. Úsalo para probar con `curl` mientras desarrollas, no como entrada de
producción.

`/api/plugins/<app>/*` es tu API JSON: no hereda los permisos de
`/api/resource`, pero sí la sesión por defecto. La política sale de tus rutas
declaradas: una ruta con `auth: none` cuyo `path` case hace público ese endpoint;
sin coincidencia, el host exige sesión. `/desk/<app>/*` es para páginas y pasa
por la sesión del Desk.

### Rutas declaradas

Además de esos espacios, la `declaration` `route` declara endpoints con `path`,
`method`, `kind`, `auth` y `body-limit`. El host los monta en la **raíz** del
router, en el `path` declarado, y compara segmento a segmento: gana la
coincidencia más larga. No interpreta placeholders; tú analizas el `path`
restante. El scaffold declara `/apps/<app>` para HTTP y `/ws` para un stream, de
modo que la entrada de producción de una app nueva es
`http://host:8000/apps/<app>`.

Se rechazan, con log y sin montar:

- un primer segmento del framework: `api`, `desk`, `plugins`, `static`, `files`,
  `events`, `socket.io`, `pkg`, `health`, `login`, `logout`, `assets`,
  `favicon.ico`;
- `path = "/"`, que reclamaría todo el namespace;
- una ruta duplicada (mismo método y patrón) de la misma app u otra;
- un `path` que no es un prefijo de URL montable;
- una ruta `%stream` sin `listener`.

:::caution[Una ruta nueva exige reinicio]
La tabla se construye al arrancar. Una recarga en caliente reemplaza handlers,
capacidades y auth, pero **no** monta una ruta nueva. Hasta reiniciar, esa ruta
responde el 404 de siempre.
:::

### Auth por ruta

```wit
variant route-auth {
    none,
    session,
    capability(string),
}
```

La variante `capability` es para máquinas: el llamante envía
`x-ferris-capability: <token>` y el host lo compara en tiempo constante contra la
clave secreta `route.<name>.token` de la app. `401` si falta o no coincide, `403`
si la app nunca provisionó la clave. La cabecera **no** se reenvía al guest.
`none` despacha como invitado anónimo, aunque el llamante traiga sesión.

## Métodos heredables

Un método con `overrides = true` no crea nada: sustituye el handler del mismo
nombre. El host mantiene una cadena ordenada: la base del host, luego las apps.
La llamada normal alcanza la última entrada.

```wit
declarations: [
    method({
        name: "files.list",
        params: [("path", "string")],
        returns: "array",
        description: "Selector propio",
        overrides: true,
    }),
],
```

Hay **una entrada por app**: una recarga reemplaza la suya, no apila otra. Un
`overrides` sin base debajo no se registra, y el error queda en el log.

### `data::call` es el `super`

```text
resultado = data::call("files.list", params_json)
```

`data::call` es un import asíncrono como los demás: en Rust se escribe
`data::call("files.list", params_json).await`. Ejecuta el handler inmediatamente
por debajo del tuyo. Reglas:

- el ámbito es el **llamante**: un método que la app no sobrescribe responde
  `permission-denied`;
- es imposible reentrar en la propia entrada (no hay recursión accidental);
- **no hay fallback automático**: si el handler de arriba falla, la llamada
  falla. Caer al de abajo convertiría una app rota en una API distinta sin avisar.

## Comprobarlo en caliente

```bash
# descriptor proyectado: capacidades, rutas y métodos
curl -s localhost:8000/plugins/mi-app | jq '.routes, .methods'

# los DocTypes salen del bundle y del registro
curl -s localhost:8000/api/doctype | jq '.data[].name'

# la ruta declarada por el scaffold (producción)
curl -s localhost:8000/apps/mi-app

# el mundo, desde fuera (bench)
ls -la apps/mi-app/{customizations,data,files,secrets,doctypes}
```

`/plugins/<app>` **proyecta** el descriptor; no reenvía lo que dijo el guest. Si
algo no aparece ahí, no está declarado. Redacta el material TLS inline y no
incluye valores de configuración.
