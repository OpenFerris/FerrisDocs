---
title: Variables de entorno
description: Variables que lee Ferris de verdad, qué hacen, sus defaults y cómo se evita filtrar credenciales.
---

La configuración vive en `config/ferris.toml` (o `ferris.yaml`), pero el proceso
lee variables de entorno para dos cosas: **inyección de contenedor** (secretos,
rutas, puertos) y **overrides** de un despliegue.

Precedencia que implementa `ferris_core::Config::load*`:

```text
ferris.toml  →  ferris.yaml  →  entorno FERRIS_* (con __ como separador)
```

Un fichero ausente no es un error; un directorio de configuración ausente sí
(`ConfigError::NotFound`).

:::caution[Estado actual: API de librería, no del binario]
Ese loader existe en `ferris_core`, pero el binario `ferris` **todavía no lo
usa**. `ferris serve` construye la configuración desde `CliConfig` y lee una
lista cerrada de variables (las de las tablas de abajo). `ferris.yaml` y el
overlay genérico `FERRIS_*__*` solo funcionan si embebes
`ferris_core::Config::load_from` en tu propio programa. Cablearlo en el CLI
está planificado; hasta entonces, no cuentes con ellos desde `ferris serve`.
:::

## Selección de configuración

| Variable | Efecto | Default |
|---|---|---|
| `FERRIS_CONFIG_DIR` | Directorio de configuración a cargar | `dirs::config_dir()/ferris` |
| `FERRIS_LOG_RETENTION_DAYS` | Días que se conservan `Path Log` y `API Request Log`; `0` desactiva | `30` |
| `FERRIS_PROJECT_DIR` | Raíz del proyecto; de ella cuelgan `apps/`, `plugins/` y `sites/` | directorio actual |
| `FERRIS_PLUGINS_DIR` | Fuerza el directorio de plugins/worlds | `<project>/plugins` |
| `FERRIS_APPS_DIR` | Catálogo global de apps | `<project>/apps` |
| `FERRIS_SITES_DIR` | Raíz de los sitios | `<project>/sites` |
| `FERRIS_TENANTS_DIR` | Raíz de los ficheros de tenant | `<config>/ferris/tenants` |
| `FERRIS_HOME` | Layout del framework del que `ferris new` copia el WIT | autodetectado junto al binario |
| `FERRIS_DATA_DIR` | Directorio de datos con el WIT embebido | — |

`FERRIS_HOME` se valida: si apunta a algo que no es un directorio, el comando
falla en vez de buscar en otro sitio.

## Acceso genérico a la configuración

La API de librería (`ferris_core::Config::load_from`) permite sobrescribir
cualquier clave con `FERRIS_` y `__` como separador de nivel. Esto **no** lo
aplica hoy el binario `ferris`; es el contrato para un programa que embeba el
servidor y llame al loader:

```bash
export FERRIS_DATABASE__TYPE=postgres
export FERRIS_DATABASE__HOST=db.internal
export FERRIS_SERVER__PORT=9000
export FERRIS_AUTH__MAX_LOGIN_ATTEMPTS=10
```

Esto lo aplica figment sobre el árbol fusionado. No hay lista cerrada: la clave
existe si existe en el modelo de configuración.

## Base de datos y Redis

| Variable | Efecto | Default |
|---|---|---|
| `DATABASE_URL` | URL completa; se aplica a la config estructurada si el esquema es soportado | — |
| `REDIS_URL` | URL de Redis | `redis://localhost:6379` |

Si `DATABASE_URL` no se puede mapear (esquema desconocido o URL mal formada), se
registra un warning y el valor queda disponible en `custom.database_url`; **no**
se aplica a medias.

`DATABASE_URL` y `REDIS_URL` ganan sobre `sites/<site>/site_config.json` y sobre
`sites/common_site_config.json`: al servir con `--site`, el sitio no reescribe
un endpoint que el entorno haya inyectado. La precedencia completa es
entorno → `site_config.json` → `common_site_config.json` → defaults.

## Servidor

| Variable | Efecto | Default |
|---|---|---|
| `SERVER_HOST` | Host de escucha | `0.0.0.0` |
| `SERVER_PORT` | Puerto (u16; un valor inválido se ignora con warning) | `8000` |
| `FERRIS_BODY_LIMIT_MB` | Tamaño máximo de cuerpo en MB (`0` se rechaza) | `50` |
| `FERRIS_HTTP_LOG` | `0`/`false` apaga el log de peticiones | activado |
| `FERRIS_WORKER_STACK_MB` | Pila de cada hilo del runtime en MiB; sustituye `[runtime] worker_stack_mb` | `16` |

`FERRIS_WORKER_STACK_MB` por debajo de 2 se ignora con un aviso y el valor del
fichero (16 por defecto) se conserva; un valor entre 2 y 15 se aplica, pero
`ferris doctor`/`ferris info` lo señalan. `RUST_MIN_STACK` ya no es la vía: el
runtime fija `thread_stack_size` de forma explícita.

## Impresión

| Variable | Efecto | Default |
|---|---|---|
| `FERRIS_PRINT_TEMPLATE_DIR` | Raíz de la que cuelgan las carpetas `template_dir` de los `Print Format`; habilita `{% include %}`, `{% extends %}` y los `read()`/`image()` de Typst | `templates/print` si existe; si no, solo plantillas inline |
| `FERRIS_PRINT_FONT_DIR` | Directorio con fuentes extra para Typst | solo las incluidas |

`FERRIS_PRINT_TEMPLATE_DIR` **solo** resuelve el `template_dir` declarado en cada
`Print Format`. No hay rutas de logo ni de cabecera/pie: el motor únicamente
resuelve plantillas y no pinta watermark.

El servidor valida la raíz al arrancar (`ferris-print` falla en `boot` si no es
legible) y cada formato resuelve su subcarpeta relativa sin permitir `..`, rutas
absolutas ni symlinks fuera de la raíz.

## Desk (SPA)

El Desk de producto es un bundle estático de Solid: `index.html`, `assets/` con
hash y `pkg/*.wasm`. El rol `web` lo sirve y **nunca** renderiza una ruta de
documento en el servidor.

| Variable | Efecto | Default |
|---|---|---|
| `FERRIS_DESK_DIR` | Directorio del bundle que sirve el rol `web`; debe contener un `index.html` legible | se resuelve por orden: `FERRIS_DESK_DIR`, `./desk`, `ferris-desk-web/dist` (relativo y junto al binario compilado) y `FERRIS_HOME`/`FERRIS_DATA_DIR` + `ferris-desk-web/dist` |

Un bundle ausente es un aviso de arranque, no una caída: la API sigue
respondiendo y cada ruta del navegador explica qué falta. Una ruta con extensión
que no existe (un `.js`, un `.wasm`) es un `404`, nunca el `index.html`; el resto
de rutas del cliente reciben la entrada de la SPA.

## TLS, mTLS y PKI

| Variable | Efecto |
|---|---|
| `FERRIS_TLS_CERT` | Ruta del certificado del servidor |
| `FERRIS_TLS_KEY` | Ruta de la clave del servidor |
| `FERRIS_MTLS_CLIENT_CA` | CA para validar certificados de cliente |
| `FERRIS_MTLS_REQUIRE` | `true` exige certificado de cliente |
| `FERRIS_TLS_MIN_VERSION` | Versión mínima de TLS |
| `FERRIS_CA_CERT` / `FERRIS_CA_KEY` | CA interna (ambas necesarias) |
| `FERRIS_CA_TTL_SECONDS` | TTL por defecto de los certificados emitidos |

Si defines solo una de las dos rutas de un par, el arranque **falla** al no poder
leer el fichero; no se desactiva TLS en silencio.

## Secretos y autenticación

| Variable | Efecto | Notas |
|---|---|---|
| `FERRIS_SECRET_KEY` (o `FERRIS_SECRETS__KEY`) | Clave de cifrado de campos `Secret` (AES-256-GCM) | Ambas grafías funcionan |
| `FERRIS_SECRET_PREVIOUS_KEYS` | Claves anteriores, separadas por comas | Permiten descifrar valores cifrados con ellas |
| `FERRIS_ADMIN_PASSWORD` | Contraseña del admin para `ferris tenant create` | Evita pasarla por argv |
| `FERRIS_UNLOCK_SOURCE` | `true` desbloquea el modo fuente del CLI | Booleano; un valor inválido se ignora |
| `FERRIS_SMS_WEBHOOK_URL` | URL del proveedor del canal `sms` de `events.notify` | Sin ella, el canal falla cerrado |
| `FERRIS_SMS_WEBHOOK_TOKEN` | Token opcional del webhook SMS | Se envía como `Authorization: Bearer …` |
| `FERRIS_SMS_FROM` | Remitente opcional que se reenvía al proveedor | Cadena libre |
| `FERRIS_SMS_TIMEOUT_SECS` | Timeout de la petición SMS | 10 s por defecto |

:::note[Sin secreto de sesión]
No hay `FERRIS_JWT_SECRET`: la sesión es una cookie respaldada por
`tab_session_store`. `serve`, `run` y `dev` arrancan sin ninguna variable de
autenticación. Lo único que hay que proteger es `FERRIS_SECRET_KEY`, que cifra
los campos `Secret`.
:::

## Interruptores de features

Se aplican como booleanos sobre `[features]`. Solo **apagan o permiten** lo que
el binario compiló:

| Variable | Feature |
|---|---|
| `FERRIS_REALTIME` | `realtime` |
| `FERRIS_JOBS` | `jobs` |
| `FERRIS_SCHEDULER` | `scheduler` |
| `FERRIS_EMAIL` | `email` |
| `FERRIS_FILES` | `files` |
| `FERRIS_PRINT` | `print` |
| `FERRIS_REPORT` | `report` |
| `FERRIS_SEARCH` | `search` |
| `FERRIS_WEBHOOKS` | `webhooks` |

Activar por entorno un gate cuyo subsistema no se compiló es un error de
arranque, igual que en el fichero. Credenciales de servicios externos no se
configuran por entorno: pertenecen al fichero.

## Host de plugins y HTTP saliente

| Variable | Efecto | Default |
|---|---|---|
| `FERRIS_HTTP_ALLOWED_HOSTS` | Lista de hosts permitidos para HTTP de un guest | `localhost,127.0.0.1` |
| `FERRIS_HTTP_MAX_BODY` | Tamaño máximo de cuerpo de salida | límite del host |
| `FERRIS_HTTP_TIMEOUT_MS` | Timeout de la petición saliente | límite del host |
| `FERRIS_PLUGIN_STREAM_AUTH` | `required` exige sesión o certificado en streams de plugin | `optional` |
| `FERRIS_APP_ALLOWED_PROGRAMS` | Lista separada por `:` de binarios del host que una app puede ejecutar con `process::run`; sin ella, solo se ejecutan programas dentro de su `world` | vacío (solo `world`) |
| `FERRIS_APP_COMMAND_TTL_SECS` | TTL en segundos de los registros de idempotencia de `data::apply` (`app_command`) | `604800` (7 días) |

## Otros

| Variable | Efecto |
|---|---|
| `FERRIS_BENCH_URL` | Base URL que usa `ferris benchmark` |
| `EDITOR` | Editor de `ferris config edit` (`vim` por defecto) |

## Redacción

Los comandos que imprimen configuración (`ferris config show`, `ferris doctor`,
`ferris info`) muestran **interruptores**, no valores sensibles: ni
contraseñas, ni credenciales embebidas en una URL, ni rutas de certificados. Una
URL con `user:password@` se reporta con el userinfo enmascarado.

:::caution[No pongas secretos en argv]
`ferris tenant create --admin-password …` funciona, pero avisa: el valor queda
visible en `ps` para cualquier usuario de la máquina. Usa
`FERRIS_ADMIN_PASSWORD` o el prompt interactivo.
:::

## Comprobar qué se cargó

```bash
# Config efectiva (secretos redactados)
ferris config show

# Una clave concreta
ferris config get database.type
```

El conjunto de features compiladas se imprime en **stderr** en `config show`,
para que `stdout` siga siendo JSON parseable.
