---
title: Public site
description: Web Page and Web Form as raw HTML, JavaScript and CSS, the CSP nonce, a form POST, robots.txt and sitemap.xml, and what the CMS does not include.
---

Ferris's public site is not built from blocks: `Web Page` and `Web Form` store
**code**. `html`, `javascript` and `css` are the page, they are served exactly as a
`System Manager` wrote them and the editor is the DocType's generic form. There is
no visual builder, no field list and no draft preview. The parity detail is in
[Parity with Frappe](/referencia/paridad-frappe/).

| DocType | What it adds to the HTML |
|---|---|
| `Web Page` | a page at its `route` |
| `Web Form` | a page **and** a `POST` at that same route that creates a document |

## Web Page

| Field | Use |
|---|---|
| `title` | document title; if missing, the route is used |
| `route` | public URL, mandatory and unique |
| `content_type` | `HTML` or `Markdown` |
| `html` | complete document served as the page |
| `main_section` | legacy body, only if `html` is empty |
| `published` | if unchecked, the route is a `404` |
| `published_on` | declared publication date; today it does not change the render |
| `template` | declared field; today no render reads it |
| `meta_description` | `description` meta of the legacy path |
| `meta_image` | declared field; the chrome uses `Website Settings`' `meta_image`, not this one |
| `javascript`, `css` | code injected into the document |

If `html` is not empty, the page is **raw**: it does not go through an allowlist
or through the `Website Settings` chrome. The `css` is injected before `</head>`
or `<body>` and the `javascript` is added before `</body>` as
`<script nonce="…">`. If `html` already contains `<html>`, its structure is
respected; if not, it is wrapped in a minimal document with `<!doctype html>`.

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

### The legacy `main_section` path

A `Web Page` without `html` keeps the previous behaviour: if
`content_type = "Markdown"`, `main_section` is rendered; if not, it goes through
the shared HTML allowlist. In both cases the `Website Settings` chrome is applied
(`title_prefix`, `head_html`, `footer_html`, favicon, `meta_image` and analytics as
a validated meta). The settings' `head_html` is sanitized: that is the difference
between a new page, which is administrator code, and a legacy fragment.

### Routes

The route is normalized to lowercase, with a leading `/` and no trailing `/`
(except the root). Only a `published` row is served; a draft and a nonexistent
route return the same `404`, so a draft cannot be probed. The Desk's reserved
prefixes and routes with an extension in the last segment do not reach the
database.

## Web Form

| Field | Use |
|---|---|
| `title` | document title |
| `route` | public URL and target of the `POST` |
| `doc_type` | DocType the submission creates, mandatory |
| `published` | if unchecked, the route is a `404` |
| `login_required` | requires a session even if `allow_guest` is checked |
| `allow_guest` | explicit opt-in for anonymous submissions |
| `html`, `javascript`, `css` | the page and its code |

The route's `GET` returns the raw document, just like a `Web Page`. The `POST` at
the same route is a **single creation handler**: it does not generate fields, it
does not validate the HTML and it does not return HTML. The page decides what to
show. A `Web Form` without `html` is an empty page, not a form invented from
metadata.

### The `POST`

```http
POST /contacto
Content-Type: application/json

{ "email": "ana@example.com", "first_name": "Ana" }
```

The response is:

```json
{ "ok": true, "name": "CONTACTO-0001" }
```

Body rules:

- it must be a JSON **object** or an `application/x-www-form-urlencoded`;
- the JSON is capped at **256 KiB**;
- the engine's columns (`name`, `docstatus`, `owner`, `creation`, `modified`,
  `modified_by`, `amended_from`, `workflow_state`, `idx`, …) are **rejected**, not
  ignored;
- the field names must exist in the destination DocType; the engine validates
  again and writes the document.

A `Content-Type` that is neither JSON nor form-urlencoded is a `400`. In a
form-urlencoded submission, the `_csrf` field is consumed as an anti-CSRF proof and
is not part of the document.

The order of the gates matters: resolve the route (`404`), rate-limit (`429`), read
the body (`400`), check CSRF (`403`), authorize (`401`) and, finally, validate and
write with the engine.

### Guests and CSRF

A guest can only write if **all three** conditions are met:

1. the row has `allow_guest`;
2. `login_required` is unchecked;
3. the destination is `Lead` or `Contact`.

The public destination list is a deliberate second gate: `allow_guest` does not
turn any table into an anonymous endpoint. `Lead` and `Contact` must exist in the
installation; the list allows them, it does not create them.

A caller with a session goes through `DocStore` as that user, so the engine applies
the destination DocType's permissions. In both cases:

- **with a session cookie** the CSRF token of that session is required, in the
  `X-CSRF-Token` header or, in a form-urlencoded submission, in the `_csrf` field;
- **without a cookie** there is no ambient credential to steal, but if the browser
  sends `Origin`, it must match `Host`.

The limit is **10 submissions per 120 s**, with one bucket per IP and another per
session. The IP comes from the TCP peer; proxy headers are not used to invent it,
so behind a proxy all clients share the IP bucket unless the proxy ends in a layer
that provides a real `ConnectInfo`.

### A form with `fetch`

The page can carry the JavaScript in the `javascript` field or in a `<script>`
inside `html`; in both cases the server stamps the nonce on it.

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

  // A guest has no token; an open session does need one.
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

Do not use `eval` or `new Function`: the CSP does not allow it. Do not write an
`onclick="…"` either; inline handlers remain blocked. The code goes in `<script>`
or in the `javascript` field.

## CSP, nonce and trust

`html`, `javascript` and `css` are **administrator code**, not caller data. They
are served unsanitized on purpose and the CSP is not relaxed:

- the nonce is minted per response and stamped on **all** `<script>` tags that do
  not already bring one;
- `script-src` keeps `'self'`, `'nonce-…'`, `'wasm-unsafe-eval'` and `blob:`;
- there is no JavaScript `unsafe-eval`;
- a `<script>` without a nonce does not run and an `onclick="…"` remains blocked;
- `connect-src` stays at `'self'`.

The only barrier is that policy, and that is why authoring belongs to
`System Manager`. A raw `Web Page` does not go through the legacy path's allowlist:
the difference is a trust decision, not an oversight.

## `robots.txt` and `sitemap.xml`

```http
GET /robots.txt
GET /sitemap.xml
```

`robots.txt` comes from `Website Settings`:

| Situation | Response |
|---|---|
| `enable_google_indexing` unchecked | `User-agent: *` + `Disallow: /` |
| `robots_txt` with text | that text, as is |
| no text | `Disallow: /api/`, `Disallow: /desk/` and the `Sitemap:` line |

`sitemap.xml` lists the **published** routes of `Web Page` and `Web Form`, with an
absolute `<loc>`. The base is `[server] external_url` if configured; if not, the
request's `Host` over `http`. That is why a proxy that terminates TLS and does not
set `external_url` advertises `http://` URLs.

Both responses carry `Cache-Control: public, max-age=300`; a draft does not enter
the sitemap and is not served at its route.

## What is not there

- A visual page or form builder, or `Web Form Field`.
- Rendering fields from metadata; the HTML is the interface.
- Attachment upload in the portal.
- Multi-step forms or an authenticated portal.
- A draft preview; publishing is the only path.
- A visual HTML editor, a persistent blog or `/api/website/*`.

A form with attachments, several stages or a private area is a **WASM app** or a
page of its own that calls `/api`; not a core builder. If the submission needs
server logic, combine it with a [Server Script](/guias/scripts/) that validates or
completes the created document.

## Checklist

- [ ] `published` is checked and the route does not clash with another row.
- [ ] `html`, `css` and `javascript` are the site's code; there is no `onclick` or
      `eval`.
- [ ] The `<script>` tags work with the response nonce.
- [ ] In a `Web Form`, `doc_type` exists and its fields are the body's.
- [ ] The anonymous submission satisfies `allow_guest`, `login_required` and the
      `Lead`/`Contact` destination.
- [ ] With a session, `X-CSRF-Token` (or `_csrf`) is sent.
- [ ] The body does not include engine columns.
- [ ] `robots.txt` and `sitemap.xml` reflect what you want indexed.
- [ ] The submission was tested as a guest and as a user with a session.
