# Estándares de desarrollo de apps Ferris

Referencia normativa de la skill `ferris-apps`. Usa `MUST` (obligatorio),
`SHOULD` (esperado salvo justificación escrita) y `NEVER` (prohibido). Si una
regla choca con el código o con la documentación actual, gana el código y se
corrige esta página en el mismo cambio.

## 1. Idioma e i18n

**Idioma base: inglés.** El código, los identificadores, los comentarios, los
logs, los mensajes de error técnicos, los nombres de tests, los commits y los
comentarios de configuración se escriben en inglés. El texto visible al usuario
no se escribe en el código: se escribe en el catálogo y se referencia por clave.
La documentación pública (`FerrisDocs/src/content/docs/`) es la excepción: su
prosa es española por el contrato de ese repositorio.

| ID | Regla | Cómo se comprueba |
|---|---|---|
| I18N-01 `MUST` | Todo texto visible (label, placeholder, help, botón, título, `aria-label`, `alt`, toast, empty state, error de usuario) está cubierto por una clave i18n. El `label` inglés de la metadata es el fallback; la clave se deriva por convención. | `rg` de literales sin clave en la UI y en la metadata. |
| I18N-02 `MUST` | `en` es el locale base del proyecto y debe existir `locales/en.toml`; los demás idiomas se añaden encima. | `ls locales`, `describe().locale`. |
| I18N-03 `MUST` | Cada locale declarado en `describe()` tiene su `locales/<tag>.toml`, y ningún catálogo existe sin declaración. | `ferris app install` falla si no coinciden. |
| I18N-04 `MUST` | Todas las locales declaradas tienen el mismo conjunto de claves. El instalador valida formato y correspondencia, no paridad: la paridad es responsabilidad tuya. | diff de claves entre `en.toml` y el resto. |
| I18N-05 `MUST` | Las etiquetas de metadata usan la convención del host: `doctype.<Name>.label` / `.description`, `field.<DocType>.<field>.label` / `.placeholder` / `.description`, `workspace.<name>.label`, `workspace.folder.<name>.label`, `workspace.<workspace>.item.<text>.label`, `theme.<id>.label`, `dashboard.<id>.label`, `widget.<name>.label`. | `GET /api/doctype/meta/{doctype}` con `Accept-Language`. |
| I18N-06 `MUST` | Las claves propias de la app (textos libres: label de acción, descripción de método, label de extensión, parámetro de widget) llevan el prefijo `app.<app>.`; el host las traduce si existen y muestra el texto si no. | `GET /api/doctype/actions/{doctype}`, `/api/ui-extensions`. |
| I18N-07 `MUST` | Los identificadores **nunca** se traducen: `name`, `fieldname`, DocType, rutas, claves de config, roles y permisos son internos. Solo cambia la etiqueta. | Inspección de la metadata y de las rutas. |
| I18N-08 `MUST` | El `label` declarado en el JSON del DocType es el inglés base (fallback); el catálogo aporta la traducción. No dejes un label sin clave. | `locales/en.toml` cubre cada label/description. |
| I18N-09 `MUST` | No concatenes fragmentos traducidos ni construyas frases con `format!`/template strings para la UI; usa una clave con placeholders. | Revisión de la UI y de los catálogos. |
| I18N-10 `MUST` | No reutilices una clave para un texto distinto ni cambies el texto de una clave existente por otro significado; añade una clave nueva. | Revisión del diff del catálogo. |
| I18N-11 `SHOULD` | En assets propios, obtén el catálogo efectivo de `GET /api/i18n/{locale}` (ruta pública) o pide el texto ya resuelto; no incrustes literales ni detectes el idioma a mano. | Inspección del asset y de la petición. |
| I18N-12 `NEVER` | No traduzcas `fieldname`, nombres de DocType, rutas, claves de configuración ni valores de `Select` que sean datos. Un `Select` visible traduce sus **labels**, no sus valores almacenados. | Metadata + catálogo. |

Los mensajes de error técnicos del servidor no son texto de UI: viajan como
datos, se muestran sin reescribir y se escriben en inglés estable (SRV-04).

Verificación mínima:

```bash
# the catalogue the client sees for a locale
curl -s -H 'Accept-Language: es' localhost:8000/api/i18n/es | jq '."app.mi-app.title"'

# the translated metadata
curl -s -H 'Accept-Language: es' localhost:8000/api/doctype/meta/Task | jq '.label, .fields[0].label'

# package format and declaration/files correspondence
ferris app install apps/mi-app
```

## 2. Naming e identidad

| ID | Regla | Cómo se comprueba |
|---|---|---|
| NAME-01 `MUST` | Elige `naming_type` por semántica, no por costumbre: `series` para un patrón estático del DocType; `naming_series` cuando el patrón lo elige el documento; `field` cuando la clave natural la aporta un campo; `prompt` solo si el llamador debe teclear el id; `uuid`/`random` para identificadores opacos; `auto_increment` para un contador simple; `expression`/`expression_old_style` para compuestos; `script` solo con un provider Rust registrado. | Inspección del JSON del DocType y de `NamingType` en Core. |
| NAME-02 `MUST` | No dupliques el identificador: `name` es la clave primaria. No añadas un `id`, `code`, `uuid` o `key` que repita el mismo valor. Si necesitas una clave natural editable, usa `naming_type: "field"` + `naming_field`; si necesitas una etiqueta humana, usa `title_field`. | `rg` de campos `id`/`code` y revisión de `naming_field`. |
| NAME-03 `MUST` | `naming_field` no es un segundo identificador: el motor copia su valor a `name` al insertar y, cuando coinciden, un update que cambie el campo se rechaza; se renombra el documento. | Prueba de creación + update del campo. |
| NAME-04 `MUST` | No acuñes nombres a mano ni reserves una serie antes de tiempo. En un lote usa `ref`/`$ref`; el motor acuña el nombre dentro de la transacción. | Revisión de `data::write`/`data::apply`. |
| NAME-05 `MUST` | Los `fieldname` son `snake_case`, en inglés, estables y sin prefijos decorativos (`custom_`, `my_`, `tmp_`). | `rg` del JSON del DocType. |
| NAME-06 `MUST` | Los DocType son `PascalCase`, en singular y por concepto (`Task`, no `Tasks`; `Sales Invoice`, no `Invoices`). Las tablas hijas se nombran `<Padre> <Parte>` (`Sales Invoice Item`). | Revisión de `doctype.name`. |
| NAME-07 `MUST` | Los nombres de app, widgets y rutas propias son `kebab-case`; las rutas no pisan prefijos del framework. | `fixtures/*.json`, `plugin.toml`, router. |
| NAME-08 `MUST` | No renombres un `fieldname` con datos en producción sin migración explícita; en `0.x` se cambia la forma y se migran los datos, sin alias ni campos “viejos”. | Diff + migración. |
| NAME-09 `SHOULD` | Declara `title_field` (etiqueta humana en links), `search_fields` (búsqueda global) y `sort_field`/`sort_order` (orden por defecto) cuando aporten valor. | `GET /api/doctype/meta/{doctype}`. |
| NAME-10 `NEVER` | No uses el `name` como campo editable si la estrategia es del motor (`series`, `uuid`, `random`, `auto_increment`, `expression`, `script`). | Prueba de create con `name` explícito. |

## 3. Modelado de DocTypes

| ID | Regla | Cómo se comprueba |
|---|---|---|
| DOC-01 `MUST` | Un DocType = un concepto y un ciclo de vida. Si hay dos ciclos, son dos DocTypes. | Revisión del modelo. |
| DOC-02 `MUST` | `is_submittable` solo si hay ciclo draft → submitted → cancelled; `is_single` solo para un singleton de configuración; `is_child_table` solo para filas dependientes; `is_virtual` solo si un provider sirve las filas; `is_tree` solo si hay jerarquía real. | Flags del DocType + prueba funcional. |
| DOC-03 `MUST` | Declara permisos explícitos y de mínimo privilegio. Sin regla, solo `System Manager` entra. `if_owner` para datos personales; `permlevel` para campos sensibles. | Prueba con un usuario del rol. |
| DOC-04 `MUST` | Elige el fieldtype por semántica: `Currency` para dinero, nunca `Float`; `Secret` para credencial recuperable; `Password` para hash irreversible; `Table` para filas hijas; `Link` para referencias. | Revisión de campos + validación. |
| DOC-05 `MUST` | `JSON` solo cuando el valor **es** JSON. No lo uses como cajón para evitar modelar columnas o tablas hijas. | Revisión del DocType. |
| DOC-06 `MUST` | Declara índices (`indexes`) solo para consultas reales; `search_fields`/`sort_field` si hay búsqueda u orden. No indexes “por si acaso”. | Plan de consultas + `meta.indexes`. |
| DOC-07 `MUST` | Un DocType auditable lleva `track_changes` (ausente = `true`); no lo desactives sin motivo. | Flags + `tab_version`. |
| DOC-08 `MUST` | No guardes secretos en campos `Data`/`Text`; usa `Password`/`Secret` o `/world/secrets/`. Nunca en claro. | `rg` de claves y revisión de campos. |
| DOC-09 `SHOULD` | Mantén `in_list_view` mínimo (3–5 columnas útiles) y usa `in_standard_filter` solo para filtros de uso diario. | UI de la lista. |

## 4. Servidor, reglas y errores

| ID | Regla | Cómo se comprueba |
|---|---|---|
| SRV-01 `MUST` | Todo invariante de negocio vive en el servidor: `validate`, `patch`, `Server Script` o método. `depends_on` y `Client Script` son presentación. | Prueba de escritura directa por API. |
| SRV-02 `MUST` | No confíes en el cliente para autorizar, validar ni ocultar. El servidor reautoriza cada escritura y cada consulta. | `403`/`422` con un usuario real. |
| SRV-03 `MUST` | Devuelve errores tipados por variante (`validation-failed`, `conflict`, `permission-denied`, …); no construyas lógica sobre el texto del mensaje. | Revisión del código y de la respuesta. |
| SRV-04 `MUST` | Los mensajes de error técnicos son estables y en inglés; el texto de usuario va por i18n. Un `error` en un `before-*` aborta la escritura. | Respuesta de la API + catálogo. |
| SRV-05 `MUST` | No reescribas el mismo DocType desde su propio `after-*` con `emit-events`: usa `write-disposition: silent` o encola un job. | Revisión de hooks y prueba de no recursión. |
| SRV-06 `MUST` | Un `before-*` no puede reentrar en la propia app; si la escritura empieza dentro de la app, `silent` o job. | Prueba de escritura anidada (422 esperado sin `silent`). |
| SRV-07 `MUST` | No hagas trabajo largo en `handle-request` ni en un evento: `jobs::enqueue`/`jobs::schedule`. | Revisión del handler + tiempo de respuesta. |
| SRV-08 `MUST` | `patch` devuelve solo campos declarados y nunca campos de sistema; el motor valida el objeto entero antes de tocar la fila. | Prueba de patch inválido (error tipado). |
| SRV-09 `SHOULD` | Prefiere `patch` para campos derivados y `Server Script` solo para reglas pequeñas; la lógica con estado/red va a un método o app. | Revisión del diseño. |

## 5. Datos

| ID | Regla | Cómo se comprueba |
|---|---|---|
| DATA-01 `MUST` | Filtra en la consulta; usa `count`/`aggregate` si no necesitas las filas. No traigas N filas para filtrar en memoria. | Revisión de `data::list`/`list-json`. |
| DATA-02 `MUST` | Para recorridos grandes usa cursor (`next_cursor`) o un job; `offset` es para el pager del Desk, no para migraciones. | Revisión de la paginación. |
| DATA-03 `MUST` | Varias escrituras que deben existir o fallar juntas van en `data::apply`; no en un bucle de `data::write`. | Revisión del código + prueba de rollback. |
| DATA-04 `MUST` | Una escritura interactiva envía `expected-version` con el `modified` leído; un lote reintentable lleva clave de idempotencia. | Prueba de `409` y de reintento. |
| DATA-05 `MUST` | Usa `ref`/`$ref` para referenciar un nombre que el motor acuñará en el mismo lote. | Prueba de lote con naming series. |
| DATA-06 `MUST` | `Currency`/`Percent` viajan como string decimal canónico; nunca `f64` ni aritmética flotante. | Revisión del payload + prueba de escala. |
| DATA-07 `MUST` | Valida que los `Link` existan; el motor lo hace al escribir, pero no inventes referencias ni las dejes huérfanas. | `422 LinkNotFound`. |
| DATA-08 `MUST` | `/world` es para lo que la app posee (ficheros, secretos, estado propio), no una base de datos compartida. Los datos con permisos, listas y búsqueda van a DocTypes; los adjuntos, al servicio de ficheros. | Revisión de rutas y del modelo. |
| DATA-09 `SHOULD` | Proyecta solo los campos necesarios (`fields`) y evita N+1; agrupa o resume en el servidor. | Revisión de consultas + perfil. |
| DATA-10 `NEVER` | No escribas SQL a mano para crear columnas ni para saltarte el motor; usa `ferris migrate` y la metadata. | `rg` de SQL y migraciones. |
| DATA-11 `MUST` | La app lee la metadata efectiva (`data::meta`, `GET /api/doctype/meta/{doctype}`) en vez de duplicar campos, opciones o permisos en código. | Comparación con la metadata servida. |

## 6. API, rutas y métodos

| ID | Regla | Cómo se comprueba |
|---|---|---|
| API-01 `MUST` | Declara solo lo que sirves. Una ruta/método declarado sin handler es una promesa incumplida. | `/plugins/<app>` vs handlers. |
| API-02 `MUST` | `auth` explícito: `session` por defecto; `none` solo para endpoints realmente públicos; `capability` para máquinas. | `describe()` + prueba 401/403. |
| API-03 `MUST` | La ruta usa un prefijo propio, no `/` ni un prefijo reservado; una ruta nueva exige reiniciar. | Log `declared route not mounted`. |
| API-04 `MUST` | El handler consume el body de entrada y cierra el de salida (`stream<u8>`); devuelve `404` para lo que no reconoce y status correctos. | Prueba con `curl` + `wasm-tools`. |
| API-05 `MUST` | Un método tiene nombre estable y namespaced (`app.modulo.accion`), params JSON y una descripción; `overrides` solo con la capability y `data::call`. | `/api/method` + descriptor. |
| API-06 `MUST` | No montes auth/CSRF propios; las capas del host los aplican. No expongas ids internos, secretos ni trazas en la respuesta. | Revisión del router + respuesta. |
| API-07 `SHOULD` | Las mutaciones son idempotentes cuando el cliente puede reintentar; documenta el contrato y los errores. | Prueba de reintento. |
| API-08 `NEVER` | No uses `/plugins/<app>/*` como entry point de producción: solo existe en `ferris dev`. | Prueba en `serve` (404 esperado). |

## 7. UI

| ID | Regla | Cómo se comprueba |
|---|---|---|
| UI-01 `MUST` | La UI es metadata-driven: no hardcodees DocTypes, rutas ni columnas en componentes genéricos. | `rg` de nombres de DocType en la UI. |
| UI-02 `MUST` | Usa la barra superior y las acciones del host (`DocType Action`); no añadas una segunda fila de acciones en el cuerpo. | Revisión visual + `actions/*.json`. |
| UI-03 `MUST` | `form-view` solo cuando la metadata no basta; conserva la barra, el guardado y los permisos del host. | Revisión del `form-view`. |
| UI-04 `MUST` | Accesibilidad: labels, roles, `aria-*`, teclado, foco atrapado y nada de información solo por color. | Prueba con teclado + auditoría. |
| UI-05 `MUST` | Toda vista tiene estados de carga, vacío y error; no inventes datos ni dejes un 404 silencioso. | Prueba manual de los tres estados. |
| UI-06 `MUST` | Los assets se sirven same-origin y son código de confianza: no uses `eval`/`new Function`, no inyectes HTML sin sanear y usa nombres con hash para cache. | Revisión del asset + CSP. |
| UI-07 `SHOULD` | Reutiliza los componentes del Desk y los tokens semánticos; no introduzcas colores literales ni un segundo sistema visual. | Revisión de estilos. |
| UI-08 `SHOULD` | Comprueba móvil/táctil y no dependas de `hover` para funciones esenciales. | Prueba responsive. |
| UI-09 `MUST` | La UI no duplica el esquema: lee la metadata efectiva (`GET /api/doctype/meta/{doctype}`, `data::meta`) para labels, campos y opciones. | Comparación con la metadata. |

## 8. Seguridad

| ID | Regla | Cómo se comprueba |
|---|---|---|
| SEC-01 `MUST` | Mínimo privilegio: declara solo las capabilities que usas; una capability no sustituye un permiso de usuario. | `/plugins/<app>` + `grants.toml`. |
| SEC-02 `MUST` | Ningún secreto en el repo, en logs, en el descriptor, en `config` (salvo `value-type = "secret"` del operador) ni en un DocType en claro. | `rg` de secretos + revisión de logs. |
| SEC-03 `MUST` | No desactives la verificación TLS (`verify: false`) sin `http-unrestricted` y una justificación; el host lo rechaza. | Prueba de llamada. |
| SEC-04 `MUST` | Valida tipo, tamaño y nombre de los ficheros; no confíes en el nombre ni en el MIME del cliente. | Prueba de subida. |
| SEC-05 `MUST` | `ignore_xss_filter` y `ignore_user_permissions` solo con justificación escrita y revisión; no son atajos. | Diff + revisión. |
| SEC-06 `MUST` | No implementes criptografía propia ni gestión de sesiones; usa `Secret`, `Password`, `pki` y las capas del host. | Revisión de dependencias y código. |
| SEC-07 `SHOULD` | Limita la salida HTTP (`http-policy`: hosts, tamaño, timeout, redirects) y no permitas SSRF. | `describe().http-policy`. |
| SEC-08 `MUST` | No implementes tu propio motor de permisos ni roles paralelos; usa `DocPerm`, `if_owner`, `permlevel`, `Permission Type` y las capas del host. | Revisión de authz + prueba 403. |

## 9. Calidad y pruebas

| ID | Regla | Cómo se comprueba |
|---|---|---|
| QUAL-01 `MUST` | Toda regla de negocio, permiso, naming e idempotencia tiene una prueba que falla sin el cambio. | Suite + revisión del test. |
| QUAL-02 `MUST` | Prueba con un usuario real del rol declarado, no con `admin@local`; incluye el caso `403`. | Prueba manual/API. |
| QUAL-03 `MUST` | No dejes `unwrap`/`expect`/`panic!` en rutas de request; devuelve un error tipado. | `rg` + clippy. |
| QUAL-04 `MUST` | `cargo fmt --check`, `clippy` y `check` limpios si la app es Rust; el frontend, `typecheck`/`test`/`build`. | Gates del repo. |
| QUAL-05 `MUST` | No hay `unsafe` sin bloque `// SAFETY:`, test y justificación; no hay dependencia nueva sin justificar. | Diff + revisión. |
| QUAL-06 `SHOULD` | Un fichero de código no supera ~600 líneas; separa en módulos antes de que sea inmanejable. | `wc -l`. |
| QUAL-07 `MUST` | No dejes código legacy, alias, campos “viejos” ni shims de compatibilidad: `0.x` es greenfield. | Diff. |
| QUAL-08 `SHOULD` | Nombra los tests por comportamiento (`rejects_link_to_missing_row`), no por implementación. | Revisión de la suite. |

## 10. Operación y distribución

| ID | Regla | Cómo se comprueba |
|---|---|---|
| OPS-01 `MUST` | Tras cambiar metadata, `ferris migrate`; antes de diagnosticar, `ferris doctor`. | Comandos. |
| OPS-02 `MUST` | La app se versiona en `plugin.toml`; una instalación en site queda fijada hasta reinstalar con `--force`. | `plugin.toml` + `ferris app list`. |
| OPS-03 `MUST` | Los hooks de instalación/migración (`app-install`, `app-migrate`) son idempotentes y no destructivos; `app-uninstall` solo borra lo que la app posee. | Prueba de doble instalación. |
| OPS-04 `MUST` | No commitees `target/`, `node_modules/`, `plugins/`, `sites/`, bases de datos, ficheros subidos ni secretos. | `.gitignore` + `git status`. |
| OPS-05 `SHOULD` | Logs estructurados, sin PII ni secretos; incluye `request_id`/`job_id` cuando existan. | Revisión de logs. |
| OPS-06 `SHOULD` | La caché efímera (`cache::*`) no es fuente de verdad: no guardes ahí lo que deba sobrevivir a un reinicio. | Revisión del uso. |
| OPS-07 `MUST` | No hardcodees site, host, puerto, credenciales ni rutas absolutas; usa `config`/site config y rutas de `/world`. | `rg` de literales de entorno. |
| OPS-08 `MUST` | Los jobs son idempotentes, acotados y reintentables: clave de deduplicación/`job_id`, payload pequeño y sin efectos duplicados. | Prueba de reintento + revisión del payload. |

## 11. Documentación y mantenimiento

| ID | Regla | Cómo se comprueba |
|---|---|---|
| DOCS-01 `MUST` | Un cambio de contrato público actualiza la página de `FerrisDocs/src/content/docs/` y `FerrisDocs/skills/ferris-apps/` en el mismo cambio. | Diff + matriz de mantenimiento de `SKILL.md`. |
| DOCS-02 `MUST` | Los ejemplos de la skill y de las plantillas se ejecutan contra la versión actual; no dejes claves, flags ni rutas obsoletas. | Revisión + `ferris doctor`. |
| DOCS-03 `MUST` | Si la skill y el código discrepan, gana el código; corrige la skill con la evidencia (`archivo:línea`, comando). | Diff + referencia. |

## 12. Lista corta para revisar un PR de app

- [ ] ¿Todo texto visible tiene clave i18n y `en.toml` cubre los labels?
- [ ] ¿Cada locale declarado tiene catálogo y las claves están en paridad?
- [ ] ¿El `naming_type` es el correcto y no hay un identificador duplicado?
- [ ] ¿El código, comentarios, logs y tests están en inglés?
- [ ] ¿Los permisos son explícitos y se probaron con un rol real?
- [ ] ¿Las reglas de negocio están en servidor?
- [ ] ¿Las escrituras por lote son atómicas e idempotentes?
- [ ] ¿Se usa `Currency` para dinero y strings decimales?
- [ ] ¿Los `Link` existen y no hay referencias huérfanas?
- [ ] ¿Las rutas/métodos declaran solo lo que sirven y respetan auth/prefijos?
- [ ] ¿La UI tiene estados de carga/vacío/error y es accesible?
- [ ] ¿No hay secretos, SQL a mano, `eval` ni shims?
- [ ] ¿La documentación y la skill están actualizadas?
