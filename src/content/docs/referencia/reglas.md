---
title: Reglas de metadata
description: El lenguaje de depends_on, mandatory_depends_on, read_only_depends_on y collapsible_depends_on, con la política fail-open del Desk y fail-closed del motor.
---

Una condición de metadata (`depends_on`, `mandatory_depends_on`,
`read_only_depends_on`, `collapsible_depends_on`, `next_condition` de un tour) es
un subconjunto pequeño de JavaScript, evaluado en Rust. No hay `eval`, ni
`new Function`, ni un intérprete de JavaScript: una persona que escribe metadata
no escribe código ejecutable.

La gramática vive en `ferris-schema::rules` y la comparten el Desk y el motor. Hay
**una gramática y dos políticas**: el Desk falla abierto, el servidor falla
cerrado.

## Qué acepta

- referencias a campos del documento: `estado`, o `doc.estado`;
- `parent.<campo>` en una fila de tabla hija cuyo contexto trae el documento
  padre;
- `__islocal` (el documento no tiene fila guardada) y `__unsaved` (es nuevo o
  tiene cambios sin guardar), sueltos o como `doc.__islocal`;
- literales de texto (`'abierta'`, `"abierta"`), número, `true`/`false`/`null`
  (y `True`/`False`/`None` de Python);
- listas (`('a', 'b')`, `['a', 'b']`) y pertenencia (`in`, `not in`);
- `==`/`===`, `!=`/`!==`, `>`, `<`, `>=`, `<=`, `&&`, `||`, `!` (y `and`, `or`,
  `not`), paréntesis y un menos unario;
- acceso a miembros sobre un valor resuelto: `.length` en listas y texto, y
  `.includes(x)` en listas y texto — `doc.items.length`,
  `doc.estado.includes("abierta")`;
- un prefijo `eval:` opcional.

Los puntos **son** acceso a miembro: un nombre de campo no puede contenerlos. Un
campo desconocido se resuelve como texto vacío (falsy), igual que un valor
`undefined` en JavaScript; una expresión vacía es `true`.

```text
estado == "abierta" && doc.prioridad === "Alta"
doc.items.length > 0
doc.etiquetas.includes("urgente")
__islocal || estado != "cerrada"
parent.pais == "ES"
```

## Qué rechaza

Cualquier otra construcción es un error tipado, **nunca un `false` silencioso**:

- un miembro que no sea `.length` o `.includes(...)`;
- `doc.campo.otro` o `parent` sin campo;
- aritmética (`a + b`), llamadas a funciones y métodos arbitrarios;
- `__islocal`, `__unsaved` o `parent.x` cuando el contexto no aporta ese dato.

El mensaje nombra la posición en la expresión original, para encontrar la errata.

## Las dos políticas

| Contexto | Si la expresión no se entiende |
|---|---|
| Desk (visibilidad, obligatoriedad aparente) | **fail-open**: el campo se muestra |
| Motor (validación al escribir) | **fail-closed**: `validation-failed` |

El Desk no puede ocultar un control que el usuario necesita para guardar el
formulario por una errata en la metadata. El servidor no puede desactivar una
regla `mandatory_depends_on` o `read_only_depends_on` porque la expresión esté
mal: eso convertiría un typo en una brecha de validación. Por eso el motor
rechaza la escritura con un mensaje que nombra el campo y la expresión.

`depends_on` es visibilidad y **no** se consulta al escribir por REST: una
escritura directa no se salta `reqd` ni `mandatory_depends_on`, pero no se le
exige que el campo estuviera visible.

### `parent.` en el servidor

El motor valida el documento padre completo, no cada fila hija por separado, así
que su contexto no tiene un documento padre al que ligar `parent.<campo>`. Una
condición de servidor que use `parent.` es `Unsupported` y falla la escritura. El
Desk, que sí edita la fila con su padre a la vista, la evalúa. Para una regla de
escritura, usa un campo del propio documento o un `Server Script`.

### `__islocal` y `__unsaved`

El Desk los aporta cuando conoce el estado del formulario. El motor **no** aporta
el flag de cambios sin guardar de un formulario, así que una condición de
servidor que dependa de `__unsaved` es un error tipado. `__islocal` se puede
expresar en el servidor con la presencia de la fila; si la condición es de
escritura, prefiere una comprobación de campos.

## Dónde se evalúa

| Lugar | Qué consume |
|---|---|
| Formulario del Desk | `depends_on`, `read_only_depends_on`, `collapsible_depends_on`, `mandatory_depends_on` (pintado), `next_condition` de un tour |
| Motor de documentos | `mandatory_depends_on`, `read_only_depends_on` al escribir |
| `Form Tour` | `next_condition` con `evaluate_strict`: un tour no avanza si la condición no se entiende |

La condición no cambia la forma del DocType ni sus permisos: el servidor sigue
reautorizando cada escritura y el Desk solo pinta `ViewState`.

Una acción (`requires`, `visible_if`, `enabled_if`) usa la misma gramática con
hechos propios —`roles`, `custom_permissions`, `can_write`, `selection_count`,
`page`, …— y la misma política: el Desk falla abierto al pintar y el servidor
falla cerrado (`403` para `requires`, `409` para las otras dos). La lista de
hechos está en
[Actions, Links y Customize](/conceptos/actions-links-customize/#reglas-y-autoridad).

## Probar una regla

```bash
# el servidor la valida al guardar; un error nombra campo y expresión
curl -s -b cookies.txt -X POST http://localhost:8000/api/resource/Tarea \
  -H 'Content-Type: application/json' \
  -d '{"estado":"abierta"}'
```

Si el Desk muestra un campo que debería estar oculto, revisa la expresión en el
formulario del DocType (o en la fila `Custom Field`/`Property Setter`). Si el
servidor rechaza una escritura que el Desk permitió, la regla usa `parent.` o
`__unsaved` en un contexto que no los tiene, o tiene una errata. El mensaje de
`validation-failed` incluye la expresión y la posición.
