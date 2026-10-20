# Benchmark results

Raw output behind [BENCHMARKS.md](../BENCHMARKS.md). All runs were on Docker Desktop on an arm64
Mac, against the WireMock stub in `wiremock/`.

## Full runs (`scripts/benchmark.sh`)

Each folder is one run at the CPU limit in its name (`-cpu1`, `-cpu2`):

| File | Contents |
|---|---|
| `startup.csv` | `impl,run,startup_ms,idle_mib`: time from `docker run` to the first 200 on `/health`, and memory 5 s later |
| `load.csv` | `impl,scenario,req_per_sec,p50_ms,p90_ms,p99_ms,non2xx,socket_errors,peak_mib,after_mib` |
| `<impl>-<scenario>.json` | The wrk summary for that scenario (`scripts/wrk-json.lua`) |
| `<impl>-<scenario>-mem.txt` | Memory samples (MiB) taken with `docker stats` during the load |

The `*.log` files next to the folders are the console output of the `review` and `otel` runs.

| Run | Java | TypeScript |
|---|---|---|
| `20261013-102541-cpu1`, `20261013-103323-cpu2` | original (port exhaustion) | `fetch`, sync logging |
| `20261013-fixed-*` | connection pooling fix | `fetch`, sync logging |
| `20261013-tuned-*` | connection pooling fix | undici, async logging |
| `20261016-review-*` | + code-review fixes | + redirects |
| `20261016-otel-*` | + code-review fixes | + OpenTelemetry. **Current figures** |

## Alternating A/B runs (`scripts/ab-compare.sh`)

All on `/urnmapper/CT98KRYCAP?refresh=true`, at 2 CPUs unless the file name says `cpu1`. Columns: `round,label,req_per_sec,p99_ms,non2xx`
(the files predate the header row the script now prints).

| File | Variants | Note |
|---|---|---|
| `20261016-ab-refresh-cpu2.csv` | Java before/after the review fixes; TS before/after redirects | `new-noclienttrace` is invalid: tracing was not actually turned off (environment variable form), so ignore those rows |
| `20261016-ab2-refresh-cpu2.csv` | Java review fixes with client tracing off, read timeout off, and both | Tracing turned off with `JAVA_TOOL_OPTIONS=-Dmanagement.observations.enable.http.client.requests=false` |
| `20261016-ab3-refresh-cpu2.csv` | Java; TS with OpenTelemetry on, disabled, and before OpenTelemetry | `ts-otel-off` is the first disabled mode, which still cost about 16%; superseded by ab4 |
| `20261016-ab4-refresh-cpu2.csv` | Java; TS with OpenTelemetry on, sampler off, disabled, and before OpenTelemetry | Current OpenTelemetry figures |
| `20261019-ab5-refresh-cpu2.csv` | TS before and after the TypeScript code-review fixes; Java for reference | Has a header row |
| `20261020-ab6-refresh-cpu1.csv` | TS before and after the second-review fixes (cache write ordering, backend reply validation) | 1 CPU, 2 rounds; has a header row |

The variant images were built locally from the code at each step and are not published.
