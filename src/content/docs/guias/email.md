---
title: Email
description: API mínima de correo sobre los DocTypes, con cola SMTP, IMAP entrante, plantillas, grupos, permisos y límites; sin composer ni bandeja propios.
---

El correo de Ferris tiene dos direcciones y una **cola** en el medio: se encola
un envío, un worker lo entrega por SMTP y el resultado queda en `Email Queue`;
un poller por cuenta lee el buzón por IMAP y guarda cada mensaje como `Inbound
Email`.

La superficie nativa es deliberadamente mínima: **los DocTypes y cuatro rutas**.
No hay composer, bandeja ni diálogo de respuesta propios; se usan el listado y
el formulario genéricos de `Inbound Email`, `Email Template`, `Email Group` y
`Email Queue`. Una bandeja con carpetas, hilos o redacción es una **app WASM**
que lee esos DocTypes y llama a estas rutas.

:::caution[El transporte es SMTP saliente + IMAP entrante]
Ferris envía por SMTP y recibe por IMAP. No hay integración con APIs
propietarias de envío (SendGrid, Mailgun, SES-API…) en esta versión. Si tu
proveedor solo ofrece API HTTP, necesitas un relay SMTP delante.
:::

## Configuración

```toml
[features]
email = true

[email]
default_account = "notificaciones"
queue_concurrency = 4
# Se leen, pero el handler fija 3 intentos con su propio timeout.
retry_attempts = 3
retry_delay_secs = 60

[[email.accounts]]
name = "notificaciones"
email = "no-reply@example.com"
smtp_host = "smtp.example.com"
smtp_port = 587
smtp_username = "no-reply@example.com"
smtp_password = "…"
smtp_tls = false
smtp_starttls = true
# Entrante: con `imap_host` el poller de esta cuenta arranca; sin él, no.
imap_host = "imap.example.com"
imap_port = 993
imap_username = "no-reply@example.com"
imap_password = "…"
imap_tls = true
imap_starttls = false
```

| Clave | Efecto |
|---|---|
| `default_account` | cuenta usada cuando el envío no nombra una |
| `queue_concurrency` | envíos en paralelo del worker |
| `retry_attempts` / `retry_delay_secs` | la espera base del backoff; el handler fija 3 intentos y 60 s de timeout |
| `smtp_tls` | TLS implícito (normalmente puerto 465) |
| `smtp_starttls` | upgrade STARTTLS (normalmente 587) |
| `imap_host` | servidor entrante; su ausencia desactiva IMAP para la cuenta |
| `imap_port` | 993 con TLS implícito, 143 con STARTTLS |
| `imap_username` | usuario IMAP; si falta se usa `email` |
| `imap_password` | contraseña IMAP |
| `imap_tls` / `imap_starttls` | TLS implícito o upgrade STARTTLS; excluyentes |

`Password` es un `Secret`: `Debug` lo redacta y ningún informe de `ferris config
show` lo imprime. Las credenciales que usa el runtime viven en
`[email.accounts]`; el DocType `Email Account` replica el buzón en el Desk y
declara `smtp_password`/`imap_password` como `Secret`, pero el hub y el poller se
construyen desde el TOML.

:::note[El runtime lee `[email.accounts]`]
Crear o editar una fila de `Email Account` en el Desk **no** arranca un poller ni
cambia el transporte en caliente. Para recibir correo, configura la cuenta en
`[email.accounts]` y reinicia el proceso.
:::

Las credenciales usan `rustls` (backend `ring`), nunca `native-tls`. Una cuenta
con `imap_host` pero sin TLS ni STARTTLS se rechaza al arrancar: el cliente no
autentica en claro salvo que se pida explícitamente (`allow_plaintext`,
reservado a loopback y pruebas), y el servidor no expone esa opción en
`[email.accounts]`.

## Entrante: de IMAP a `Inbound Email`

Con `imap_host` configurado, el proceso que tiene el rol `worker` o `scheduler`
arranca **un poller por cuenta**. El poller vive con el hub y se apaga con el
`shutdown` del servidor.

```text
conectar (TLS 993 | STARTTLS 143) → LOGIN → SELECT INBOX
  → UID SEARCH UNSEEN
  → por cada UID: UID FETCH <uid> (UID RFC822)
       → MIME (from/to/subject/text/html/adjuntos)
       → escribir Inbound Email
       → notificación in-app
       → UID STORE +FLAGS (\Seen)
  → LOGOUT
```

| Aspecto | Comportamiento |
|---|---|
| Cadencia | polling cada 60 s; **no** hay IDLE |
| Límite por mensaje | 25 MiB; uno mayor se descarta del ciclo y queda sin leer |
| Fallo de guardado | no se marca leído; se reintenta con backoff (10 s → 15 min) |
| Mensaje malformado | se registra el UID y queda sin leer; el resto sigue |
| Idempotencia | clave `(account, mailbox, imap_uid)`; un re-fetch no duplica |
| Hilo | `In-Reply-To` enlaza con el `Inbound Email` cuyo `message_id` coincide |
| Adjuntos | el documento guarda nombre, tipo y tamaño; los bytes no se copian |

`Inbound Email` conserva `subject`, `from`, `to`, `cc`, `body`, `html`, `raw`
(el fuente RFC822), `status` (`New`, `Replied`, `Archived`, `Spam`),
`message_id`, `in_reply_to`, `references`, `thread`, `account`, `mailbox`,
`imap_uid`, `received_at`, `attachment_count` y `attachments`. El aviso in-app
se dirige a la dirección de la cuenta.

El mensaje se lee y se archiva en el **formulario genérico** de `Inbound Email`.
No hay una pantalla de inbox propia: una lista filtrada por `status`, una
columna de asunto y el formulario del documento son la superficie. El botón de
responder de una app llama a la ruta de abajo.

## Las cuatro rutas

Todas están dentro del router autenticado y del gate CSRF; el cuerpo va en JSON
y la respuesta también. Sin documento de referencia exigen `System Manager`; un
envío con `reference_doctype`/`reference_name` exige `Email` sobre ese documento
(y poder leerlo), que es lo que permite enviar desde el formulario. Las rutas de
envío usan siempre la cuenta configurada como remitente: la petición **no elige**
un `From`.

| Método | Ruta | Qué hace |
|---|---|---|
| `POST` | `/api/email/send` | encola un mensaje compuesto |
| `POST` | `/api/email/inbox/{name}/reply` | responde a un `Inbound Email` |
| `POST` | `/api/email/inbox/{name}/status` | archiva o cambia el estado |
| `POST` | `/api/email/groups/{name}/send` | escribe a los miembros de un grupo |

### Enviar

```http
POST /api/email/send
Content-Type: application/json
X-CSRF-Token: 9f2c…

{
  "to": ["ana@example.com"],
  "subject": "Tu informe",
  "body": "Listo. Te paso el resumen en este mensaje.",
  "reply_to": "soporte@example.com",
  "html": false
}
```

| Campo | Notas |
|---|---|
| `to` | 1–20 direcciones; se deduplican sin distinguir mayúsculas |
| `subject` | obligatorio salvo que lo ponga la plantilla; máx. 200 caracteres |
| `body` | obligatorio salvo que lo ponga la plantilla; máx. 100 000 bytes |
| `reply_to` | una dirección |
| `in_reply_to`, `references` | identificadores de mensaje; se normalizan entre `<>` |
| `template`, `template_context` | plantilla guardada y sus variables |
| `html` | `true` si `body` es HTML; por defecto es texto plano |
| `reference_doctype`, `reference_name` | documento del que trata el mensaje; deben ir juntos y el llamante necesita `Email` sobre él |
| `attachments` | ids de `File` o URLs `/api/files/<id>`; el llamante debe poder leer cada archivo (máx. 20) |

La respuesta es `202 Accepted`:

```json
{ "queued": true, "job": "email:…" }
```

Encolar no es entregar. El worker entrega después; el resultado final está en
`Email Queue` (`status`, `attempts`, `error`, `sent_at`, `message_id`). Con una
referencia, la entrega crea además la `Communication` con ese
`reference_doctype`/`reference_name`, que es la fila que aparece en la actividad
del documento; sin referencia, la `Communication` queda ligada a su
`Email Queue`.

### Responder

```http
POST /api/email/inbox/IMAP-0001/reply
Content-Type: application/json

{ "body": "Gracias, lo revisamos.", "html": false }
```

- `to` es opcional; por defecto responde al `from` guardado.
- El asunto sale del original: `Re: …` (no duplica el prefijo si ya lo tiene).
- Usa la cuenta que recibió el mensaje si sigue configurada; si no, la cuenta
  por defecto.
- Enlaza `in_reply_to` y `references` con el mensaje original.
- Al encolar, marca el `Inbound Email` como `Replied`. Si ese guardado falla, la
  respuesta sigue siendo `202` con un `warning`: el correo ya está en cola.

```json
{ "queued": true, "job": "email:…", "status": "Replied" }
```

### Archivar o cambiar el estado

```http
POST /api/email/inbox/IMAP-0001/status
Content-Type: application/json

{ "status": "Archived" }
```

`status` debe ser `New`, `Replied`, `Archived` o `Spam`; cualquier otro valor es
un `400`. La respuesta es `{ "name": "IMAP-0001", "status": "Archived" }`. Es la
misma escritura que harías en el formulario genérico del DocType.

### Escribir a un grupo

```http
POST /api/email/groups/boletin/send
Content-Type: application/json

{
  "subject": "Novedades de noviembre",
  "body": "…",
  "template": "boletin-mensual",
  "template_context": { "mes": "noviembre" }
}
```

`Email Group` guarda `group_name`, `description`, `members` y `unsubscribed`,
con una dirección por línea. El envío:

- resuelve `members` menos `unsubscribed`, sin duplicados;
- encola **un mensaje por miembro** (un `Bcc` compartido mostraría la lista y
  haría imposible respetar una baja);
- añade al texto las instrucciones de baja del grupo;
- usa la cuenta por defecto;
- falla si el grupo no existe o supera los 500 destinatarios.

```json
{ "queued": 42, "group": "boletin" }
```

## Plantillas

`Email Template` es un documento con `template_name`, `subject`,
`html_template`, `text_template` y `variables` (una por línea). El motor
sustituye `{{ nombre }}` con el `template_context`; una variable que falta deja
el hueco visible, no rompe el envío.

```json
{
  "template_name": "bienvenida",
  "subject": "Hola {{ nombre }}",
  "html_template": "<h1>Bienvenido, {{ nombre }}</h1>",
  "text_template": "Bienvenido, {{ nombre }}",
  "variables": "nombre"
}
```

El registro de plantillas se carga **una vez al arrancar** el hub: crear o
editar una fila de `Email Template` no cambia el proceso en caliente. Una
plantilla inexistente en `/api/email/send` es un `400`; en el worker, el job
falla y queda en `Email Queue` como fallo.

## Flujo completo

```text
Inbound Email ──(reply)──→ cola ──→ worker ──→ SMTP
      ▲                         │
      │                         └──→ Email Queue (estado, intentos, error)
      │
IMAP poller ──→ Inbound Email

Email Template ──(send/grupo)──→ cola
Email Group ──(members − unsubscribed)──→ una cola por miembro
```

| DocType | Papel |
|---|---|
| `Inbound Email` | mensaje recibido, su hilo y su estado |
| `Email Template` | asunto y cuerpos con `{{ variables }}` |
| `Email Group` | lista de miembros y bajas |
| `Email Queue` | registro durable de cada entrega |
| `Email Account` | réplica del buzón en el Desk; el runtime usa el TOML |
| `Email Settings` | Single con la cuenta saliente por defecto y el flag de envío |

La UI es el **listado y el formulario genéricos** de esos DocTypes. No hay
`ReplyDialog`, ni alias `/desk/email/inbox`, ni composer propio.

## Permisos

- Las cuatro rutas exigen `System Manager`, el mismo rol que declaran los
  DocTypes de correo.
- El remitente es siempre la cuenta configurada; no se acepta un `From` del
  cuerpo.
- Las cabeceras rechazan CR/LF y los destinatarios se validan uno a uno.
- Con `[features] email = true` en un binario sin `email`, el arranque falla
  diciendo qué recompilar.

## Límites

| Límite | Valor |
|---|---|
| destinatarios por `/send` | 20 |
| asunto | 200 caracteres |
| valor de cabecera | 900 bytes |
| cuerpo | 100 000 bytes |
| envíos por usuario | 20 por minuto |
| envíos a grupos por usuario | 5 por minuto |
| destinatarios de un grupo | 500 |
| ventana del rate limit | 60 s |

Un envío por encima del presupuesto responde `429`. Si el proceso no tiene el
hub de email (no corre el rol `worker`), las rutas de envío responden `503`: no
fingen haber encolado.

## Fallos y reintentos

```text
encolar → worker → SMTP acepta        → enviado
                 → SMTP 5xx           → fallo permanente
                 → SMTP 4xx           → temporal: reintento con backoff
                 → timeout / conexión → temporal: reintento con backoff
                 → 3 intentos         → fallo final, visible en Email Queue
```

El estado final vive en `Email Queue`, no en un log. Un fallo permanente no se
reintenta: es la diferencia entre «el buzón no existe» y «el servidor no
responde». SMTP solo confirma la aceptación; una rebaja o un rebote llegan
después, por IMAP o fuera del sistema. No prometas entrega en tu UI.

## Seguridad

- **Nunca** pongas credenciales SMTP en un DocType que el guest pueda leer: usa
  el campo `Secret` o el TOML con `SecretValue`.
- El host no registra el cuerpo del mensaje en los logs de fallo, solo la cuenta
  y el destinatario.
- Una app puede pedir `events::notify(..., "email", ...)` sin gestionar SMTP: el
  transporte es del host.
- No hay unsubscribe público con token firmado; la baja se guarda en
  `Email Group.unsubscribed` y la aplicación que la ofrece debe autenticar quién
  la pide.

## Una bandeja propia es una app WASM

El core conserva el motor y las rutas; la composición visual es de la app. Una
bandeja con carpetas, hilos, redacción o adjuntos se publica como página de app
y usa estas rutas más `/api/resource` sobre los DocTypes. No se añade un segundo
motor de correo ni se reabre un `ReplyDialog` nativo.

Siguen fuera, también para una app que quiera implementarlos por su cuenta:
adjuntos salientes y entrantes, unsubscribe público con token firmado,
navegación de carpetas IMAP y un composer dedicado en el host.

## Checklist

- [ ] `email` compilado y `[features] email = true`.
- [ ] `default_account` existe en `[[email.accounts]]`.
- [ ] Puerto y modo TLS coinciden (`465` + `smtp_tls`, o `587` + `smtp_starttls`).
- [ ] Un proceso con el rol `worker` consume la cola.
- [ ] La plantilla existe y se cargó al arrancar antes de usarla.
- [ ] El llamante tiene `System Manager` y envía `X-CSRF-Token`.
- [ ] El grupo tiene `members` y sus `unsubscribed` están al día.
- [ ] Para entrante: `imap_host` + credenciales y `imap_tls`/`imap_starttls`
      coherentes con el puerto.
- [ ] El proceso que recibe tiene rol `worker` o `scheduler`.
- [ ] El buzón remoto conserva los mensajes no leídos que Ferris no pudo
      guardar; no los borres a mano antes del siguiente ciclo.
