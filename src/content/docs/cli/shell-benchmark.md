---
title: ferris shell and ferris benchmark
description: The REPL that re-runs the CLI, passthrough without -- and the five real benchmarks with their safety limits when writing to Redis.
---

Two commands for internal use: one to chain the CLI without leaving the terminal
and another to measure the paths the framework really uses.

## `ferris shell`

With no arguments it opens a REPL over the CLI itself:

```bash
ferris shell
```

```text
ferris> info
ferris> config show
ferris> !ls plugins
ferris> exit
```

What each line does:

| Line | Effect |
|---|---|
| Empty | Does nothing and prompts again. |
| `exit` or `quit` | Closes the REPL. `Ctrl-D` too. |
| `!<command>` | Runs it with `sh -c`; a failure neither closes the shell nor changes its state. |
| Anything else | It is split on spaces and run as a `ferris` subcommand. |

Each subcommand is launched as a **new process** with the same executable
(`current_exe`), not as an in-memory call. If it exits with a code other than 0,
the REPL prints it but stays alive.

With arguments, the command is a passthrough and exits:

```bash
ferris shell doctor
ferris shell config get server.port
```

No `--` is needed between `shell` and the command: `ferris shell info` is valid
because `shell` defines no other flags. If the subcommand fails, the CLI returns
its own error with code 1 and the message `` `ferris <cmd>` exited with N ``; it
does not propagate the child's code.

:::note It requires a project
Both the REPL and the passthrough check that there is a `Cargo.toml`.
`ferris shell info` outside a project fails before running anything.
:::

## `ferris benchmark`

```bash
ferris benchmark [-w WHAT] [-i N] [-n WORKERS] [--allow-remote-write]
```

| Flag | Default | Effect |
|---|---|---|
| `-w`, `--what` | `all` | `api`, `database`, `realtime`, `jobs` or `print`. |
| `-i`, `--iterations` | `1000` | Operations per benchmark (minimum 1). |
| `-n`, `--concurrency` | `8` | Workers and database connections. Ceiling 256; `0` is treated as 1. |
| `--allow-remote-write` | off | Lets `realtime` and `jobs` write to a Redis that is not this machine. |

`all` runs the five in order: API, database, realtime, jobs and print.

### What each one measures

- **`api`** — HTTP requests to `/api/health` of the configured server
  (`http://<server.host>:<server.port>/api/health`) or to `FERRIS_BENCH_URL`.
  Before measuring it requires a 2xx response: a 404 means the server is alive
  but does not serve that endpoint, and that is not a measurement.
- **`database`** — `SELECT 1` (`health_check`) through the pool, with
  `--concurrency` tasks. Set `max_connections` to at least the number of workers.
- **`realtime`** — `PUBLISH` to a channel of the run itself
  (`ferris:bench-<pid>-<nanos>`), so it does not reach the app's subscribers.
  There is no real traffic and nothing is stored on disk.
- **`jobs`** — enqueues durable jobs in a queue of its own
  (`bench-<pid>-<nanos>`) and deletes it on exit (`DEL queue:<name>`).
- **`print`** — renders a Typst PDF with the first bundled template (`Invoice`)
  and reports the average and maximum size.

### Report

Each benchmark prints `ops`, `throughput`, `min`, `mean`, `p50`, `p95`, `p99` and
`max`, plus the number of errors and the first one if there were any. Only
successful operations count as samples: a failure contributes no latency.

If there were **no** successful operations, the command fails; it does not
present a table of zeros as a result.

```text
== Database (SELECT 1) ==
  ops:           1000
  throughput:    8421.3 ops/s
  p50:           0.11ms
  p95:           0.28ms
```

### Remote write safety

`realtime` and `jobs` **write** to the configured Redis. The command only
considers it local if the host is `localhost`, `127.0.0.1`, `::1`, `0.0.0.0` or
this machine's hostname, and only if the URL is TCP (a Unix socket does not count
as local). In any other case it refuses:

```text
the jobs benchmark enqueues 1000 durable jobs at redis://cache.internal:6379,
which is not this machine. Point redis.url at a local instance, or pass
--allow-remote-write if that is really where you meant to measure.
```

Publishing to another machine's real Redis triggers its realtime handlers; that
is why the exception is an explicit flag and not a default.

## Examples

```bash
# all benchmarks, with the server already started
ferris serve --api &
ferris benchmark

# database only, 5000 operations and 16 workers
ferris benchmark --what database --iterations 5000 --concurrency 16

# measure another deployment
FERRIS_BENCH_URL=https://erp.example.com/api/health \
  ferris benchmark --what api

# write to a shared Redis, knowingly
ferris benchmark --what jobs --allow-remote-write
```

:::caution `api` does not start the server
The API benchmark only measures: it needs a `ferris serve --api` (or an equivalent
deployment) listening and an `/api/health` that returns 2xx. The database one does
open its own pool and fails if the configured database is unreachable.
:::
