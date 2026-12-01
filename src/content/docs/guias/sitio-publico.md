---
title: Sitio público
description: Web Page y Web Form como HTML, JavaScript y CSS crudos, el nonce de la CSP, el POST de un formulario, robots.txt y sitemap.xml, y lo que el CMS no incluye.
---

El sitio público de Ferris no se construye con bloques: `Web Page` y `Web Form`
guardan **código**. `html`, `javascript` y `css` son la página, se sirven tal
como los escribió un `System Manager` y el editor es el formulario genérico del
DocType. No hay constructor visual, ni lista de campos, ni preview de borrador.
El detalle de paridad está en
[Paridad con Frappe](/referencia/paridad-frappe/).

| DocType | Qué añade al HTML |
|---|---|
| `Web Page` | una página en su `route` |
| `Web Form` | una página **y** un `POST` en esa misma ruta que crea un documento |

## Web Page

| Campo | Uso |
|---|---|
| `title` | título del documento; si falta, se usa la ruta |
| `route` | URL pública, obligatoria y única |
| `content_type` | `HTML` o `Markdown` |
| `html` | documento completo servido como página |
| `main_section` | cuerpo legacy, solo si `html` está vacío |
| `published` | sin marcar, la ruta es un `404` |
| `published_on` | fecha de publicación declarada; hoy no cambia el render |
| `template` | campo declarado; hoy ningún render lo lee |
| `meta_description` | meta `description` del camino legacy |
| `meta_image` | campo declarado; el chrome usa el `meta_image` de `Website Settings`, no este |
| `javascript`, `css` | código inyectado en el documento |

Si `html` no está vacío, la página es **cruda**: no pasa por una allowlist ni
por el chrome de `Website Settings`. El `css` se inyecta antes de `</head>` o de
`<body>` y el `javascript` se añade antes de `</body>` como
`<script nonce="…">`. Si `html` ya contiene `<html>`, se respeta su estructura;
si no, se envuelve en un documento mínimo con `<!doctype html>`.

```html
<!doctype html>
<html lang="es">
  <head>
    <meta charset="utf-8">
    <title>ACME — Soporte</title>
  </head>
  <body>
    <main>
      <h1>Soporte</h1>
      <p>Escríbenos y te respondemos en un día laborable.</p>
      <p><a href="/contacto">Abrir el formulario</a></p>
    </main>
  </body>
</html>
```

### El camino legacy de `main_section`

Un `Web Page` sin `html` conserva el comportamiento anterior: si
`content_type = "Markdown"`, el `main_section` se renderiza; si no, se pasa por
la allowlist compartida de HTML. En ambos casos se aplica el chrome de
`Website Settings` (`title_prefix`, `head_html`, `footer_html`, favicon,
`meta_image` y analítica como meta validada). El `head_html` de los ajustes sí
se sanea: es la diferencia entre una página nueva, que es código de
administrador, y un fragmento legacy.

### Rutas

La ruta se normaliza a minúsculas, con `/` inicial y sin `/` final (salvo la
raíz). Solo se sirve una fila `published`; un borrador y una ruta inexistente
responden el mismo `404`, así que no se puede sondear un borrador. Los prefijos
reservados del Desk y las rutas con extensión en el último segmento no llegan a
la base de datos.

## Web Form

| Campo | Uso |
|---|---|
| `title` | título del documento |
| `route` | URL pública y destino del `POST` |
| `doc_type` | DocType que crea el envío, obligatorio |
| `published` | sin marcar, la ruta es un `404` |
| `login_required` | exige sesión aunque `allow_guest` esté marcado |
| `allow_guest` | opt-in explícito para envíos anónimos |
| `html`, `javascript`, `css` | la página y su código |

El `GET` de la ruta devuelve el documento crudo, igual que un `Web Page`. El
`POST` de la misma ruta es un **único handler de alta**: no genera campos, no
valida el HTML y no devuelve HTML. La página decide qué mostrar. Un `Web Form`
sin `html` es una página vacía, no un formulario inventado desde metadata.

### El `POST`

```http
POST /contacto
Content-Type: application/json

{ "email": "ana@example.com", "first_name": "Ana" }
```

La respuesta es:

```json
{ "ok": true, "name": "CONTACTO-0001" }
```

Reglas del cuerpo:

- debe ser un **objeto** JSON o un `application/x-www-form-urlencoded`;
- el JSON está topado a **256 KiB**;
- las columnas del motor (`name`, `docstatus`, `owner`, `creation`, `modified`,
  `modified_by`, `amended_from`, `workflow_state`, `idx`, …) se **rechazan**, no
  se ignoran;
- los nombres de campo deben existir en el DocType destino; el motor vuelve a
  validar y escribir el documento.

Un `Content-Type` que no sea JSON ni form-urlencoded es un `400`. En un envío
form-urlencoded, el campo `_csrf` se consume como prueba anti-CSRF y no forma
parte del documento.

El orden de las puertas importa: resolver la ruta (`404`), limitar (`429`), leer
el cuerpo (`400`), comprobar CSRF (`403`), autorizar (`401`) y, por último,
validar y escribir con el motor.

### Invitados y CSRF

Un invitado solo puede escribir si se cumplen **las tres** condiciones:

1. la fila tiene `allow_guest`;
2. `login_required` está desmarcado;
3. el destino es `Lead` o `Contact`.

La lista de destinos públicos es una segunda puerta deliberada: `allow_guest`
no convierte cualquier tabla en un endpoint anónimo. `Lead` y `Contact` deben
existir en la instalación; la lista los permite, no los crea.

Un llamante con sesión pasa por `DocStore` como ese usuario, así que el motor
aplica los permisos del DocType destino. En ambos casos:

- **con cookie de sesión** hace falta el token CSRF de esa sesión, en la
  cabecera `X-CSRF-Token` o, en un envío form-urlencoded, en el campo `_csrf`;
- **sin cookie** no hay credencial ambiente que robar, pero si el navegador
  envía `Origin`, debe coincidir con `Host`.

El límite es de **10 envíos por 120 s**, con una cubeta por IP y otra por
sesión. La IP sale del peer TCP; las cabeceras de proxy no se usan para
inventarla, así que detrás de un proxy todos los clientes comparten la cubeta de
IP salvo que el proxy termine en una capa que dé `ConnectInfo` real.

### Un formulario con `fetch`

La página puede llevar el JavaScript en el campo `javascript` o en un
`<script>` dentro de `html`; en los dos casos el servidor le estampa el nonce.

```html
<form id="contacto">
  <label>Nombre <input name="first_name" required></label>
  <label>Email <input name="email" type="email" required></label>
  <button type="submit">Enviar</button>
  <p id="estado" role="status"></p>
</form>
```

```js
const form = document.getElementById("contacto");
const estado = document.getElementById("estado");

form.addEventListener("submit", async (event) => {
  event.preventDefault();

  // Un invitado no tiene token; una sesión abierta sí lo necesita.
  let csrf = null;
  const session = await fetch("/api/auth/session", {
    credentials: "same-origin",
  });
  if (session.ok) {
    csrf = session.headers.get("X-CSRF-Token");
  }

  const data = new FormData(form);
  const body = Object.fromEntries(data.entries());
  const response = await fetch("/contacto", {
    method: "POST",
    credentials: "same-origin",
    headers: {
      "Content-Type": "application/json",
      ...(csrf ? { "X-CSRF-Token": csrf } : {}),
    },
    body: JSON.stringify(body),
  });

  const result = await response.json();
  estado.textContent = response.ok
    ? `Gracias, hemos recibido ${result.name}.`
    : "No se pudo enviar; revisa los datos.";
  if (response.ok) {
    form.reset();
  }
});
```

No uses `eval` ni `new Function`: la CSP no lo permite. Tampoco escribas un
`onclick="…"`; los manejadores inline siguen bloqueados. El código va en
`<script>` o en el campo `javascript`.

## CSP, nonce y confianza

`html`, `javascript` y `css` son **código de administrador**, no dato de
llamante. Se sirven sin sanear a propósito y la CSP no se relaja:

- el nonce se acuña por respuesta y se estampa en **todos** los `<script>` que
  no traigan uno;
- `script-src` mantiene `'self'`, `'nonce-…'`, `'wasm-unsafe-eval'` y `blob:`;
- no hay `unsafe-eval` de JavaScript;
- un `<script>` sin nonce no se ejecuta y un `onclick="…"` sigue bloqueado;
- `connect-src` sigue en `'self'`.

La única barrera es esa política, y por eso la autoría es de `System Manager`.
Un `Web Page` crudo no pasa por la allowlist del camino legacy: la diferencia es
una decisión de confianza, no un olvido.

## `robots.txt` y `sitemap.xml`

```http
GET /robots.txt
GET /sitemap.xml
```

`robots.txt` sale de `Website Settings`:

| Situación | Respuesta |
|---|---|
| `enable_google_indexing` desmarcado | `User-agent: *` + `Disallow: /` |
| `robots_txt` con texto | ese texto, tal cual |
| sin texto | `Disallow: /api/`, `Disallow: /desk/` y la línea `Sitemap:` |

`sitemap.xml` lista las rutas **publicadas** de `Web Page` y `Web Form`, con una
`<loc>` absoluta. La base es `[server] external_url` si está configurada; si no,
el `Host` de la petición sobre `http`. Por eso un proxy que termina TLS y no fija
`external_url` anuncia URLs `http://`.

Ambas respuestas llevan `Cache-Control: public, max-age=300`; un borrador no
entra en el sitemap ni se sirve en su ruta.

## Lo que no hay

- Constructor visual de páginas o formularios, ni `Web Form Field`.
- Render de campos desde metadata; el HTML es la interfaz.
- Subida de adjuntos en el portal.
- Formularios multi-paso o portal autenticado.
- Preview de un borrador; publicar es el único camino.
- Editor visual de HTML, blog persistente ni `/api/website/*`.

Un formulario con adjuntos, varias fases o un área privada es una **app WASM** o
una página propia que llama a `/api`; no un constructor del core. Si el envío
necesita lógica de servidor, combínalo con un
[Server Script](/guias/scripts/) que valide o complete el documento creado.

## Checklist

- [ ] `published` está marcado y la ruta no choca con otra fila.
- [ ] `html`, `css` y `javascript` son código del sitio; no hay `onclick` ni
      `eval`.
- [ ] Los `<script>` funcionan con el nonce de la respuesta.
- [ ] En un `Web Form`, `doc_type` existe y sus campos son los del cuerpo.
- [ ] El envío anónimo cumple `allow_guest`, `login_required` y el destino
      `Lead`/`Contact`.
- [ ] Con sesión se envía `X-CSRF-Token` (o `_csrf`).
- [ ] El cuerpo no incluye columnas del motor.
- [ ] `robots.txt` y `sitemap.xml` reflejan lo que quieres indexar.
- [ ] El envío se probó como invitado y como usuario con sesión.
