---
title: Historial, retención y anclaje de versiones
description: Cómo se registra el historial de documentos, cómo desactivarlo en DocTypes de alta frecuencia, cómo se purga con ancla de cadena y cómo se ancla fuera de la base de datos.
---

Cada escritura de un documento puede dejar una fila en `tab_version`: el
documento completo serializado, quién lo cambió, cuándo, el tipo de cambio y un
hash encadenado con la versión anterior. Es la base del historial del Desk
(`/api/resource/{doctype}/{name}/versions`), del feed de actividad
(`/api/activity/{doctype}/{name}`) y del *restore* a una versión.

Ese historial es barato a ritmos humanos y caro a ritmos de máquina. Un DocType
que se actualiza a 1 Hz por cada equipo genera millones de filas al día. Por eso
la política es **por DocType**, no global.

## `track_changes`: quién guarda historial

`track_changes` es un flag del DocType. Su valor **ausente significa `true`**:
un DocType que no dice nada conserva el historial, como hasta ahora. Solo un
`false` explícito lo desactiva:

```json
{
  "name": "Lectura",
  "track_changes": false,
  "fields": [ ... ]
}
```

Reglas:

- **Ausente o `true`**: cada create/update/submit/cancel/delete/restore deja
  una fila en `tab_version`.
- **`false`**: no se escribe ninguna fila. El documento vivo sigue teniendo
  `modified`/`modified_by`, así que el bloqueo optimista y el Desk funcionan
  igual; lo que desaparece es el historial.
- **`is_submittable` siempre audita**: un DocType con ciclo
  `draft → submitted → cancelled` conserva el historial aunque declare
  `track_changes: false`. El ciclo de vida es auditoría legal, no telemetría.
- **Campos y DocTypes virtuales nunca se versionan**: un DocType virtual no
  tiene tabla y su escritura la sirve un provider; un campo virtual se rechaza
  al escribir y se calcula al leer, así que no forma parte del snapshot.

### Cuándo desactivarlo

Desactívalo en DocTypes escritos por máquina a alta frecuencia:

- telemetría y último estado (`Equipo`, `Sensor`),
- bitácoras y eventos que ya son su propio registro (`EventoEquipo`,
  `Audit Event`, `View Log`),
- tablas de deduplicación o *heartbeat*.

No lo desactives en documentos de negocio, configuración, permisos, metadatos
ni en nada submittable: ahí el historial es la auditoría.

```json
// Un DocType de telemetría: el estado vive en la fila y la serie temporal en
// la TSDB; una copia completa por muestra no aporta nada.
{ "name": "Lectura", "track_changes": false, "fields": [ ... ] }
```

:::tip
Si necesitas auditar solo las transiciones de estado de un DocType de alta
frecuencia, no guardes el historial completo: escribe un evento de dominio en
un DocType de bitácora (por ejemplo `EventoEquipo`) y deja `track_changes:
false` en el documento.
:::

## Updates no-op

Un `update` que solo mueve `modified`/`modified_by` no añade una versión. El
motor compara el snapshot anterior con el nuevo ignorando esas dos marcas
volátiles; si el resto es idéntico, no hay fila. Un cambio real de cualquier
campo de negocio sí la añade. Los `create`, `submit`, `cancel`, `delete` y
`restore` siempre registran su fila (el evento es el cambio).

## Retención

La retención se configura en `[retention]`:

```toml
[retention]
# Días de historial de documentos. 0 = conservar siempre (por defecto).
version_days = 90
# Un legal hold bloquea toda purga automática.
legal_hold = false
# Anclaje externo opcional (ver más abajo).
version_anchor_path = "private/version-anchor.ndjson"
version_anchor_key = "private/version-anchor.key"
```

El scheduler líder ejecuta la purga una vez al día (y al tomar el liderazgo).
La purga **nunca borra la última versión de un documento**: conserva al menos
una fila para que el snapshot actual siga existiendo.

Al borrar un prefijo, la cadena de hashes se re-ancla. Para cada documento se
escribe una fila en `tab_version_anchor` con la última versión eliminada y su
hash; `verify_chain` empieza a verificar desde la primera versión retenida y
comprueba que su `prev_hash` coincide con el ancla. Un borrado del prefijo deja
de ser verificable, pero el resto de la cadena sigue siendo contiguo y
consistente.

`legal_hold = true` desactiva la purga (y también la de documentos borrados).
La retención actualiza el ancla de cada documento purgado y no toca el historial
de documentos borrados (`tab_deleted_document`).

:::caution
La cadena es **tamper-evidente**, no WORM: quien pueda escribir en la base
puede reescribir la última fila o toda la cadena, y borrar las filas más nuevas
no se detecta desde la tabla. Para no repudio hace falta el anclaje externo.
:::

## Anclaje externo firmado

`ferris version anchor` calcula el *tip* (última versión y hash) de cada
documento, construye un digest SHA-256 del conjunto y lo firma con una clave
Ed25519. El resultado se añade como una línea JSON a un archivo NDJSON fuera de
la base de datos. `ferris version verify` recalcula el digest desde la base y
verifica la firma.

Ejecuta el comando dentro del sitio (o con `--site <nombre>`) para que use su
base de datos, no la del bench.

```bash
# Genera una clave Ed25519 en PKCS#8 (una vez, fuera de la base)
openssl genpkey -algorithm ED25519 -out private/version-anchor.key

# Ancla el estado actual. Imprime también `public_key`.
ferris version anchor --key private/version-anchor.key \
  --out private/version-anchor.ndjson

# Verifica el último ancla contra la base con la clave pública que imprimió
# el paso anterior (guárdala fuera del servidor).
ferris version verify --anchor private/version-anchor.ndjson \
  --pubkey '<public_key en base64>'
```

El comando `anchor` imprime `public_key`; guárdala fuera del servidor (o en el
almacén de confianza del verificador). La clave privada nunca debe estar en la
base de datos ni en el repositorio.

Con `version_anchor_path` y `version_anchor_key` configurados, el scheduler
escribe un ancla al día. El archivo es append-only local; el operador debe
copiarlo a un almacén WORM (S3 Object Lock, un volumen inmutable, etc.) para que
el ancla sea realmente externa. Sin esa copia, un atacante con acceso al
servidor puede borrar el archivo.

## Diagnóstico

- `ferris doctor` incluye el check **Version log**: cuenta las filas de
  `tab_version` y avisa (sin fallar) si hay más de un millón y no hay retención
  configurada.
- `GET /api/resource/{doctype}/{name}/versions?limit=&offset=` pagina el
  historial de un documento.
- `GET /api/activity/{doctype}/{name}?limit=&offset=` pagina el feed de
  actividad (máximo 500 entradas por página).
- `VersionManager::verify_chain` verifica la cadena de un documento, incluida
  el ancla de retención si existe.

## Qué no hace

- No guarda diferencias: cada fila es un snapshot completo. Es simple y permite
  restaurar sin reconstruir; el coste se controla desactivando el historial en
  DocTypes de alta frecuencia.
- No sustituye a la copia de seguridad de la base.
- No firma cada escritura: el anclaje firma el conjunto de tips en el momento
  de ejecutarlo. Dos anclas consecutivas permiten demostrar que el historial no
  cambió entre ambas.
- El ancla externa cubre los **tips**. El ancla de retención
  (`tab_version_anchor`) es local: demuestra que la cadena retenida enlaza con
  el prefijo purgado, pero una purga no autorizada del prefijo no se detecta
  desde el ancla externa. El control de quién puede purgar es el scheduler y el
  `legal_hold`.
