---
title: Fieldtypes
description: Los 47 fieldtypes canónicos de Ferris, su valor de wire y los extras que no están en Frappe.
---

La lista canónica vive en `ferris_schema::fieldtype::FIELDTYPES`. El **nombre de wire** es el de Frappe, con espacios y mayúsculas exactas
(`Small Text`, no `SmallText`); no hay alias camelCase. `fieldtype::canonical(name)` resuelve el nombre y devuelve `None`
para cualquier otro; la ruta de escritura de personalización, el registro de
plugins y la carga de DocTypes almacenados **rechazan** un `None`.

El `fieldtype` **sí** decide la columna SQL: cada campo declarado tiene una
columna real salvo los que están en `NON_STORED_FIELDTYPES` (los tres breaks,
`Table` —que vive en su tabla hija—, `HTML`, `Button`, `Image`, `Fold` y
`Heading`). El documento se reconstruye desde esas columnas, no desde un JSON;
solo un campo declarado `JSON` guarda JSON como valor. Además del
almacenamiento, el tipo fija la validación y el control del Desk.

Una veintena de tipos lleva regla propia: `Link`, `Select`, `Email`, `Phone`,
`URL`, `Currency`/`Float`, `Int`, `Percent`, `Rating`, `Duration`,
`Geolocation`, `Signature`, `Attach`, `Date`/`Datetime`/`Time`, `Check` y `JSON`,
más `Password`/`Secret` en la escritura. Los demás solo aplican `reqd`,
`max_length` y los límites declarados.

## Catálogo

| Fieldtype | Grupo | Notas |
|---|---|---|
| `Data` | texto | Cadena corta; el tipo por defecto |
| `Text` | texto | Texto de varias líneas |
| `Small Text` | texto | Texto medio |
| `Long Text` | texto | Texto largo |
| `Text Editor` | texto | Editor enriquecido (HTML saneado) |
| `Markdown Editor` | texto | Markdown; el Desk lo previsualiza |
| `Code` | texto | `options` declara el lenguaje |
| `HTML` | texto | Bloque HTML de solo lectura |
| `HTML Editor` | texto | HTML editable — **extra de Ferris** |
| `JSON` | texto | Objeto o array serializado; se valida al escribir |
| `Password` | secreto | Se hashea; al leer llega una máscara, no el valor |
| `Secret` | secreto | Cifrado AES-256-GCM, recuperable por contexto confiable — **extra** |
| `Phone` | texto | Valida formato telefónico — **extra** |
| `Email` | texto | Valida dirección de correo — **extra** |
| `URL` | texto | Valida URL — **extra** |
| `Color` | texto | Color con selector; cadena de color — **extra tipado** |
| `Select` | elección | `options` separadas por `\n` |
| `Link` | relación | `options` es el DocType destino; el motor comprueba que la fila exista al escribir (una referencia rota es `422`, `LinkNotFound`; un destino virtual lo decide su proveedor). El picker busca con `link_filters` si el campo lo declara |
| `Dynamic Link` | relación | El destino lo nombra otro campo (`options`) |
| `Table` | tabla | Tabla hija real; `options` es el DocType hijo |
| `Table MultiSelect` | relación múltiple | Lista de nombres separada por comas en una columna `VARCHAR`; `options` es el DocType enlazado. No es una tabla hija |
| `Check` | booleano | `0`/`1` |
| `Int` | número | Entero |
| `Float` | número | Decimal; `precision` |
| `Currency` | número | Importe exacto (`NUMERIC(21,9)`/`DECIMAL(21,9)`; `TEXT` en SQLite). Viaja como string decimal canónico, nunca como `f64`; `precision` es la escala y se valida, no se redondea |
| `Percent` | número | Porcentaje exacto, misma ruta que `Currency`; `min_value`/`max_value` |
| `Rating` | número | Valoración |
| `Duration` | número | Duración editada como `HH:MM:SS`; se guarda en segundos |
| `Date` | fecha | Fecha ISO (`YYYY-MM-DD`) |
| `Datetime` | fecha | Fecha y hora |
| `Time` | fecha | Hora |
| `Week` | fecha | Semana ISO — **extra de Ferris** |
| `Image` | medio | Imagen del campo que indica `options` (solo lectura) |
| `File` | medio | Fichero — **extra** (Frappe usa `Attach`) |
| `Attach` | medio | Adjunto (`File`) |
| `Attach Image` | medio | Adjunto restringido a imagen |
| `Attachment Gallery` | medio | Galería de imágenes |
| `Signature` | medio | Firma dibujada |
| `Barcode` | medio | Código de barras |
| `Geolocation` | medio | Coordenadas |
| `Read Only` | presentación | Muestra un valor calculado |
| `Button` | presentación | Abre la `DocType Action` de su `options`; no guarda dato |
| `Heading` | presentación | Solo rótulo de sección — **extra** |
| `Tab Break` | layout | Abre una pestaña; no lleva valor |
| `Section Break` | layout | Abre una sección; no lleva valor |
| `Column Break` | layout | Abre una columna; no lleva valor |
| `Widget` | widget | Widget del Desk renderizado en el formulario; `options` es `<app>/<widget>` y no lleva valor — **extra** |

`is_layout(name)` reconoce los tres breaks en ambas grafías. Los breaks,
`Widget`, `HTML`, `Button`, `Image` y `Heading` no almacenan valor en el
documento; `Table` no tiene columna propia porque sus filas viven en la tabla
hija.

## Los extras de Ferris

Frappe documenta 38 fieldtypes (los cubre un test de cobertura). Ferris añade
nueve:

| Extra | Por qué existe |
|---|---|
| `Week` | Semana ISO como tipo propio |
| `File` | Un fichero del store, no solo un adjunto |
| `Heading` | Elemento de formulario solo con rótulo |
| `Secret` | Credencial **recuperable** (OAuth client secret, clave de webhook), cifrada, no un hash irreversible como `Password` |
| `HTML Editor` | HTML editable |
| `Phone` | Valida formato en vez de dejarlo a `Data` + `options` |
| `Email` | Ídem para correo |
| `URL` | Ídem para URL |
| `Widget` | Un widget del Desk renderizado en el formulario; `options` nombra `<app>/<widget>` y no viaja en el payload |

`Secret` es el caso que más importa: declarar una credencial recuperable como`Password` la guarda como hash y la devuelve enmascarada para siempre. `Secret`
la cifra y permite `read_secret` a un contexto de confianza.

## Decimales exactos

`Currency` y `Percent` no usan `f64`. El valor vive en `Value::Decimal` y se
serializa como string canónico (`"0.1"`, `"100"`), la columna es `NUMERIC(21,9)`
en PostgreSQL, `DECIMAL(21,9)` en MySQL y `TEXT` en SQLite, y los agregados se
calculan en decimal. Un valor con más decimales que `precision` se rechaza. El
detalle está en [documentos](/apps/data/#decimales-exactos).

## Dónde se usa el nombre

| Consumidor | Qué hace |
|---|---|
| Macro `#[field(type = "…")]` | Valida en compilación; emite el nombre canónico |
| Builders (`FieldMeta::data`, `::link`, …) | Emiten el canónico |
| `describe()` de un plugin | No declara campos: el host valida `doctypes/*.json` con `canonical` al cargar el bundle |
| Carga de `doctypes/*.json` | Rechaza un `fieldtype` desconocido antes de registrar el DocType |
| `POST /api/customization/{doctype}/fields` | Rechaza un tipo desconocido |
| Desk | Elige el widget de edición por `fieldtype` |
