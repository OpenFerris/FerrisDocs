---
title: ferris dev
description: Servidor de desarrollo con API, Desk SPA y realtime en un solo puerto, con recarga de la app y del bundle SPA.
---

`ferris dev` arranca API, Desk SPA y realtime en un puerto y recarga la app
cuando cambian sus fuentes. Debe ejecutarse en un **bench** o dentro de una app
(con `Cargo.toml` y `wit/ferris.wit`); desde la raíz del bench hay que nombrar la
app con `--app`, salvo que `apps/` contenga exactamente una.

El contrato del scaffold es `ferris:framework@0.4.0`: los nueve exports y las 62
funciones importadas son `async fn`, los cuerpos de `request`/`response` son
`stream<u8>` y el target por defecto es `wasm32-wasip3`. Ver
[asincronía e hilos](/apps/async-y-hilos/).

```bash
ferris dev [--app NAME] [--site NAME] [--host HOST] [--port PORT] [--open]
```

| Flag | Por defecto | Efecto |
|---|---|---|
| `--app <NAME>` | la única app de `apps/`, o el directorio actual | App que se compila y se sirve. |
| `--host <HOST>` | `0.0.0.0` | Dirección de escucha. |
| `-p`, `--port <PORT>` | `8000` | Puerto único para API, Desk y realtime. |
| `--open` | desactivado | Abre `http://<host>:<port>` en el navegador tras ~1,2 s. |
| `--site <NAME>` | — | Sirve ese sitio: su base, ficheros, Redis y apps. |

## El ciclo de `ferris dev`

1. Resuelve la app antes de tocar el directorio de trabajo: `--app <name>` (o la
   única app de `apps/`) coloca el proceso en `apps/<app>/`, de modo que el
   build, el watcher y el bundle SPA ven la misma crate.
2. Compila el componente con `cargo build --target <target> --profile dev` y lo
   busca en `target/<target>/debug/<crate>.wasm` (el nombre del crate cambia `-`
   por `_`). `<target>` es `wasm32-wasip3` para una app nueva y
   `wasm32-wasip2` para una que lo declara en `.cargo/config.toml`; la
   resolución completa —declaración, pin del toolchain, artefacto existente y
   defecto— está en [`ferris build`](/cli/build-y-deploy/). El scaffold fija
   `[profile.dev] opt-level = 1`, así que el perfil de desarrollo compila con
   una optimización mínima. `ferris dev` añade `CARGO_PROFILE_DEV_DEBUG=0`:
   el componente dev no lleva DWARF salvo que `[wasm] backtraces = true`. Es la
   diferencia entre un wasm de ~42 MB y uno de ~9 MB en una app grande, y el
   host y el worker retienen menos memoria.
3. Asegura el bundle SPA (`ferris-desk-web/dist`). Si falta, intenta generar los
   artefactos wasm (`scripts/build-wasm.sh`) y lo construye con Bun
   (`bun install --frozen-lockfile` y `bun run build`); el servidor lo sirve en
   el mismo puerto, así que la URL que imprime el comando es el Desk. Un
   `wasm-bindgen` ausente es un aviso, no un fallo: la SPA arranca y explica que
   falta el motor. Un fallo de Bun sí detiene el arranque.
4. Fija los roles `api`, `web` y `realtime` — `server.roles` del fichero no se
   usa en desarrollo — y construye los settings con la base de datos y la sesión
   de `config/ferris.toml`.
5. Siembra un operador de desarrollo si la tabla de usuarios está vacía.
6. Prepara el mundo de la app en `<wasm_dir>/<app>/` y publica el componente por
   la misma ruta que `ferris serve`. En un bench el mundo es `apps/<app>/`; en un
   sitio, `sites/<site>/plugins/<app>/`.
7. Vigila `src/`, `wit/`, `Cargo.toml` y `Cargo.lock`; a cada cambio asienta
   250 ms de silencio y reconstruye una vez. Solo cuentan `.rs`, `.wit`, `.toml`
   y `.lock` que no sean ficheros temporales del editor.

El servidor marca `dev = true`: el `index.html` y los assets del Desk se sirven
sin caché mientras el bundle se reconstruye.

:::caution Operador sembrado
En desarrollo se crea `admin@local` con la contraseña `ferrisAdmin123` y el rol
`System Manager`. Es cómodo para el Desk local y **no** debe sobrevivir a
producción: cambia la contraseña o no reutilices esa base.
:::

## Frontend en caliente

`ferris dev` no ejecuta Vite: sirve el bundle construido. Para recargar el
frontend al editar componentes, arranca el servidor de Vite en paralelo, que
proxya `/api` al puerto de `ferris dev` (por defecto `8000`):

```bash
# terminal 1
ferris dev --app billing

# terminal 2
cd ferris-desk-web
FERRIS_API=http://127.0.0.1:8000 bun run dev   # http://127.0.0.1:5173
```

`FERRIS_API` es el destino del proxy de Vite; cámbialo si `ferris dev` usa otro
puerto. En esa terminal, Vite sirve `/pkg/` desde el `pkg/` del repositorio y
responde 404 si los artefactos wasm no están construidos. El build de producción
del bundle es `bun run build` (`typecheck` + `vite build`).

:::tip Memoria en apps grandes
El binario `ferris`/`ferris-appd` en **debug** ocupa bastante código; para un
servidor de desarrollo de bajo consumo usa un binario **release** (en el repo,
`make dev-release`). El host libera la instancia de las apps con handlers; el
worker sigue siendo el dueño de la memoria del guest.
:::

## Qué no recarga

- Cambios en `config/ferris.toml`: hay que reiniciar el proceso.
- Migraciones: `ferris migrate` es un comando aparte.
- Cambios en las fuentes del Desk (`ferris-desk-web/src`): usa `bun run dev`
  (Vite) para verlos en caliente, o `bun run build` para el bundle servido.
- Cambios en los crates `ferris-*`: exigen recompilar la CLI.

:::tip Proyecto en otro directorio
`ferris --dir /srv/bench/apps/billing dev` funciona igual: la CLI se coloca en el
proyecto antes de detectarlo, así que `Cargo.toml`, `wit/` y el mundo se resuelven
ahí. Desde la raíz de un bench con varias apps, usa `--app`.
:::
