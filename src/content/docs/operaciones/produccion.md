---
title: Producción
description: Build, base de datos, Redis, sesiones, TLS, CORS, workers, migraciones y actualización de una instalación Ferris.
---

Esta página es la lista de decisiones que separan una instalación de desarrollo
de una que atiende tráfico real. No hay un modo "producción" mágico: Ferris
aplica lo que diga `ferris.toml` y falla cuando la configuración no se puede
cumplir.

## Build

```bash
# Todo
cargo build -p ferris-cli --release --features full

# Mínimo coherente: API + Desk
cargo build -p ferris-cli --release --no-default-features --features api,web
```

Una build mínima obliga a apagar en `[features]` todo lo que no se compiló:
`realtime`, `jobs`, `scheduler`, `email`, `files`, `print`, `report`, `search` y
`webhooks` a `false`. El binario no adivina: si pides `print = true` sin
la feature, `serve` no arranca.

No compiles `full` "por si acaso": cada vertical añade dependencias, tiempo de
build y superficie de ataque. Elige las que uses y apaga el resto en las dos
capas.

## Base de datos

- **PostgreSQL o MySQL** para varias réplicas, backups en caliente y
  concurrencia real; **SQLite** para una instancia única, en un volumen
  persistente.
- SQLite es un motor de **un solo escritor**: el pool se capa a una conexión y
  la API, el worker y el scheduler del proceso comparten esa sesión. Mantenlos en
  el mismo `ferris serve` y no apuntes un segundo proceso al mismo fichero; para
  separar roles usa PostgreSQL o MySQL.
- `ssl_mode = "verify-full"` si la base cruza una red, y `max_connections` por
  debajo del límite del motor sumando réplicas y workers.

```toml
[database]
type = "postgres"
host = "db.internal"
port = 5432
name = "erp"
user = "ferris"
password = "..."
max_connections = 30
ssl_mode = "verify-full"
```

El pool se crea una vez por proceso. Un `worker` y un `api` separados abren cada
uno el suyo: cuenta ambos.

## Redis

Redis es opcional. Si está, la cola lo usa; si no, cae a la base de datos con un
aviso en el log. Para producción con varios workers, Redis evita que todos
compitan por las mismas filas.

```toml
[redis]
url = "redis://:clave@redis.internal:6379"
max_connections = 20
```

La contraseña embebida se redacta en los informes, pero sigue estando en el
fichero: inyéctala por `REDIS_URL` si el fichero se versiona.

## Sesiones y secretos

```bash
export FERRIS_SECRET_KEY="$(openssl rand -hex 32)"
```

- No hay secreto de firma JWT. La sesión es una cookie `ferris_session`
  (o `__Host-ferris_session` con TLS o `external_url` HTTPS) respaldada por
  `tab_session_store`; `serve`, `run` y `dev` arrancan sin ninguna variable de
  autenticación.
- Sin `[secrets] key`, el proceso arranca pero escribir o revelar un campo
  `Secret` falla; si el catálogo declara alguno, el arranque lo avisa.

La clave de `[secrets]` es independiente de cualquier credencial de sesión:
rotarla no cierra sesiones, y cerrar sesiones no deja ilegibles los secretos
guardados.

## TLS

Dos opciones válidas, nunca las dos a medias:

### TLS en el proceso

```toml
[server]
external_url = "https://erp.example.com"

[server.tls]
cert_path = "/etc/ferris/tls/fullchain.pem"
key_path = "/etc/ferris/tls/privkey.pem"
min_version = "1.3"
```

Ventaja: las cookies de sesión se marcan `Secure` y el proceso conoce el
esquema. Coste: el certificado y su rotación son responsabilidad del proceso.

### TLS en el proxy

El proceso habla HTTP plano en la red interna; `external_url` sigue siendo
obligatorio para OAuth y para cualquier URL absoluta.

:::danger
Con TLS terminado en el proxy, `[server.tls]` no existe y las cookies **no** se
marcan `Secure`. Si eso no es aceptable, termina TLS en Ferris o añade la marca
en el proxy con una regla explícita.
:::

## CORS

Déjalo apagado si el Desk y la API se sirven desde el mismo origen, que es el
caso normal.

```toml
[server]
enable_cors = true
cors_origins = ["https://app.example.com"]
```

No hay comodín. Un `"*"` se rechaza con un aviso y la lista queda inerte. La capa
permite credenciales, así que un origen comodín sería un agujero, no una
comodidad.

## Límites

```toml
[server]
request_timeout_secs = 30
body_limit_mb = 25
```

- `request_timeout_secs` cubre la petición completa; al vencer responde `504`.
- `body_limit_mb` se aplica en el router. Alinéalo con el proxy.

Un timeout bajo corta informes legítimos; uno alto mantiene ocupados los workers
con clientes lentos.

## Stack de los workers

Cada hilo del runtime del proceso recibe una pila dimensionable. El default es
**16 MiB**, el tamaño con el que una escritura `data.apply` y sus hooks
post-commit no desbordan la pila de 2 MiB de tokio:

```toml
[runtime]
worker_stack_mb = 16
```

`FERRIS_WORKER_STACK_MB` sustituye el valor del fichero. Por debajo de 2 MiB el
valor se rechaza y el runtime no se construye; por debajo de 16 MiB se acepta
pero `ferris doctor`/`ferris info` lo señalan. `RUST_MIN_STACK` ya no es la vía:
el `thread_stack_size` explícito lo sustituye. Subirlo es seguro; bajarlo no
arregla un desbordamiento.

## Memoria del proceso

El CLI limita las **arenas de glibc** a dos (`mallopt(M_ARENA_MAX, 2)`) en la
primera línea de `main`, antes de crear el runtime. Sin ese límite, un servidor
con 12+ hilos de tokio y buffers JSON/`Value` transitorios deja que glibc cree
hasta `8 × núcleos` arenas de 64 MiB; la memoria liberada se queda en ellas y un
`ferris dev` en debug con una app llegó a ~1 GiB mientras el guest usaba 3,3 MiB.
Con el límite, el mismo proceso se queda en ~50 MiB. Un `MALLOC_ARENA_MAX`
explícito sigue ganando si el operador quiere más paralelismo de asignación.

La memoria del guest es independiente y **no tiene techo del framework**: el
runtime no instala `StoreLimits`, así que una app puede crecer hasta donde
llegue la máquina. El proceso es la unidad de fallo: si el guest agota la RAM,
el cgroup/systemd mata y reinicia el servidor entero. En debug, compilar o
recargar un componente wasm grande puede disparar el pico de Cranelift; el cache
de compilación de wasmtime evita repetirlo en el siguiente arranque.

## Workers y scheduler

Un proceso `--all` sirve todo, incluido el cron. Con varias réplicas eso ejecuta
el scheduler varias veces. Separa roles:

```bash
# Réplicas de borde
ferris serve --api --web --realtime

# Una sola réplica de fondo
ferris serve --worker --scheduler
```

El scheduler, además, respeta `System Settings.enable_scheduler`: si está a `0`,
el rol arranca pero no ejecuta cron y lo dice en el log.

## Migraciones

```bash
ferris migrate --dry-run
ferris migrate
```

En un pipeline, el Job de migración corre contra producción y solo si termina
bien se arrancan o actualizan las réplicas; si falla, no sirvas la versión nueva.
No hay rollback automático: una migración aplicada se revierte restaurando una
copia o escribiendo otra migración; el `down_sql` generado no se ejecuta desde
el CLI. Antes de migrar, haz y prueba un backup
(ver [Backup y migraciones](/operaciones/backup-y-migraciones/)).

## Actualización sin downtime

Ferris no coordina versiones entre réplicas. Lo que sí puedes hacer: migraciones
compatibles hacia atrás (añadir antes, retirar después), migrar antes de cambiar
el tráfico, desplegar por oleadas comprobando `/health` y los logs, y mantener
un solo scheduler durante la transición. Lo que no puedes hacer es arrancar dos
versiones con esquemas incompatibles y esperar que la migración las reconcilie.

## Errores de arranque esperables

| Mensaje | Causa | Solución |
|---|---|---|
| `the configuration asks for subsystems this binary was not compiled with` | Matriz de features | Recompilar o apagar el flag. |
| `every requested role was disabled...` | `[features]` vació los roles | Habilitar un rol o recompilar. |
| `tls.require_client_cert is set but tls.client_ca_path is missing` | mTLS incompleto | Añadir la CA o quitar la exigencia. |
| `invalid secret-field key material` | Clave AEAD malformada | 32 bytes en hex o base64. |
| `failed to bind host:port` | Puerto ocupado o host inválido | Cambiar `port`/`host`. |

## Después de arrancar

Ejecuta `ferris doctor` y `curl -s https://erp.example.com/health`, y revisa los
logs del primer minuto: roles activos, features apagadas, avisos de CORS, clave
de secretos y store de ficheros. Casi todos los problemas de una instalación
nueva se ven ahí antes que en una petición.
