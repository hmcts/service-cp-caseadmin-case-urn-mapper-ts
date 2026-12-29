# 30 November 2026, Linux: Java, TS without the MS05 review, TS with it

The first Linux run of this service, and one same-session comparison of three images. The earlier figures in
[BENCHMARKS.md](../../BENCHMARKS.md) are from Docker Desktop on a Mac (arm64) and are **not comparable** with
these (different CPU, OS and virtualisation); compare only within this folder.

| Label | Image | Code |
|---|---|---|
| `java` | `urnmapper-java:latest` (`sha256:f0b5558ad873…`), Temurin 25.0.5 | `hmcts/service-cp-caseadmin-case-urn-mapper` `037419c` + [`java-fix/pooled-rest-template.patch`](../../java-fix/) |
| `ts` (without the review) | `urnmapper-ts:main` (`sha256:4cb2d5fa931a…`), Node 22.23.5 | `main` `043cc5f` |
| `ts-ms05` (with the review) | `urnmapper-ts:ms05` (`sha256:f9bf7f078e42…`), Node 22.23.5 | `ms05-review` `46841bd` (later commits are scripts and docs) |

All three with their defaults: OpenTelemetry on (no collector, exports fail and are dropped), as in the Mac runs.

## Method

The medium and large services' Linux method, added to `scripts/benchmark.sh` as opt-in flags (`4fc8a85`):

- **Machine:** Linux amd64 workstation (6 cores / 12 threads, core N's sibling is N+6), Linux 7.0.0-43, Docker 29.1.3,
  cgroup v2, governor `powersave`. Desktop in use; `caseman-oracle` and
  `unrelated-db` idle.
- **Pinning:** service on core 4 (`--cpus 1`) or 4,5 (`--cpus 2`), `--memory 512m`; wrk (3 threads, 50 connections,
  `--cpus 3`) on 2,3,8,9; WireMock 3.6.0 on 1,7.
- **Per image:** 5 timed starts (`docker run` to the first 200 on `/health`; memory 5 s later), then one container:
  per scenario one 30 s warm-up and 3 measured 30 s runs (`LOAD_RUNS=3`). Java also with a 180 s warm-up
  (`WARMUP=180`), as for the medium service.
- **Memory:** the container's cgroup: `memory.current` less `inactive_file` (what `docker stats` shows) sampled
  every 200 ms, and `memory.peak` (`cgroup_peak_mib`, cumulative over the container's life).
- **Load gate:** `scripts/loadcheck.py` (the medium service's `169d340` version, which also counts user.slice CPU)
  before the start-ups and every scenario, and alongside every measured run.

```sh
R=bench-results/20261130-linux-ms05; IM="java:urnmapper-java:latest ts:urnmapper-ts:main ts-ms05:urnmapper-ts:ms05"
P="WRK_CPUSET=2,3,8,9 STUB_CPUSET=1,7 LOAD_RUNS=3 RUNS=5 LOADCHECK=1"
env $P CPUS=1 APP_CPUSET=4   IMPLS="$IM" OUT=$R/cpu1 scripts/benchmark.sh
env $P CPUS=2 APP_CPUSET=4,5 IMPLS="$IM" OUT=$R/cpu2 scripts/benchmark.sh
env $P CPUS=2 APP_CPUSET=4,5 IMPLS=java:urnmapper-java:latest OUT=$R/cpu2-java-rerun scripts/benchmark.sh
env $P CPUS=1 APP_CPUSET=4   WARMUP=180 IMPLS=java:urnmapper-java:latest OUT=$R/cpu1-java-warmup180 scripts/benchmark.sh
env $P CPUS=2 APP_CPUSET=4,5 WARMUP=180 IMPLS=java:urnmapper-java:latest OUT=$R/cpu2-java-warmup180 scripts/benchmark.sh
./summarise.py cpu1; ./summarise.py cpu2 cpu2-java-rerun     # medians, ranges, spreads
```

## Invalidated and re-run

- **`cpu2`, Java: invalid (interrupted).** The session was interrupted from 21:33:47 to 23:29:39 UTC, between
  Java's `cached` and `refresh` scenarios, during the `refresh` gate and warm-up. The whole Java set at 2 CPUs
  was re-run as `cpu2-java-rerun` (start-ups and all scenarios, fresh container); the `cpu2` Java rows are kept in the
  raw data but not used. The TS images in `cpu2` ran after the interruption and are valid.
- **Load gate:** nothing skipped; no measured run LOADED. Outside load before scenarios 0.17–0.6 (one 2.39 sample, cleared on the next check); during runs 0.25–0.67. Top outside processes: desktop applications.
- **Java with a 30 s warm-up is not stable** (each repetition faster than the last at 1 CPU: health 3,000 → 5,118 →
  8,772; 105–113% spread). The headline Java figures are therefore the 180 s warm-up runs (spread ≤ 5.8%); the 30 s
  figures are given too. TS spreads are ≤ 3.5% everywhere.
- **The stub was not the limit:** WireMock used at most 1.4 of its 2 threads during `refresh`, and measured directly
  from the same wrk set-up it serves 4,700–5,000 req/s, against at most 3,830 here. The services were CPU-bound
  (Java at 200% on 2 CPUs in a probe).

## Summary

req/s is the median of 3 runs (min–max); p99 is the median of the 3 runs' p99.

### Throughput and latency

| Scenario | CPU | Java (180 s warm-up) | Java (30 s warm-up) | TS without review | TS with review | With vs without |
|---|---|---|---|---|---|---|
| `/health` | 1 | 10,882 (10,771–10,916), p99 100.5 ms | 5,118 (3,000–8,772), p99 184 ms | 7,575 (7,506–7,591), p99 32.1 ms | 7,734 (7,731–7,866), p99 32.4 ms | **+2.1%** |
| | 2 | 18,757 (18,546–18,871), p99 16.2 ms | 19,191 (15,395–19,382), p99 16.4 ms | 7,914 (7,863–8,006), p99 14.0 ms | 8,036 (8,024–8,164), p99 13.9 ms | **+1.5%** |
| URN lookup, cached | 1 | 10,136 (9,936–10,231), p99 36.6 ms | 5,453 (3,912–9,642), p99 174 ms | 6,132 (6,112–6,251), p99 39.0 ms | 6,119 (6,060–6,163), p99 39.4 ms | **−0.2%** |
| | 2 | 15,642 (15,585–15,657), p99 17.3 ms | 15,848 (13,849–16,112), p99 18.9 ms | 6,428 (6,399–6,472), p99 16.6 ms | 6,275 (6,221–6,320), p99 17.4 ms | **−2.4%** |
| URN lookup, `refresh=true` (backend call) | 1 | 2,123 (2,035–2,159), p99 46.3 ms | 1,505 (1,270–1,670), p99 64.9 ms | 1,374 (1,360–1,376), p99 113.0 ms | 1,438 (1,419–1,469), p99 109.1 ms | **+4.7%** |
| | 2 | 3,759 (3,757–3,760), p99 28.3 ms | 3,791 (3,638–3,830), p99 31.3 ms | 1,464 (1,453–1,465), p99 59.2 ms | 1,607 (1,583–1,622), p99 56.2 ms | **+9.8%** |

No non-2xx responses and no socket errors in any run.

### Start-up and memory

| | CPU | Java | TS without review | TS with review | With vs without |
|---|---|---|---|---|---|
| Start-up to healthy `/health`, median of 5 | 1 | 10,541 ms (10,173–10,670) | 1,082 ms (1,070–1,119) | 1,106 ms (1,085–1,135) | +2.2% |
| | 2 | 5,498 ms (5,214–5,595) | 1,003 ms (941–1,035) | 993 ms (966–1,012) | −1.0% |
| Memory at rest, 5 s after healthy, median of 5 | 1 | 178.5 MiB | 34.5 MiB | 35.1 MiB | +1.7% |
| | 2 | 174.9 MiB | 34.7 MiB | 35.3 MiB | +1.7% |
| Peak under load, `memory.peak` (all scenarios) | 1 | 345 MiB | 93.9 MiB | 93.7 MiB | −0.2% |
| | 2 | 356 MiB | 99.3 MiB | 98.7 MiB | −0.6% |

Java's start-up and memory figures are from `cpu1` and `cpu2-java-rerun` (30 s warm-up runs); the 180 s runs give
10,458 / 5,419 ms, 174.6 / 175.8 MiB at rest and the same peaks (345 / 356 MiB).

### What the review changed

- **Backend path (`refresh=true`) is faster with the review: +4.7% at 1 CPU, +9.8% at 2 CPUs**, beyond both runs'
  spreads (≤ 3.5%), with p99 3–5% lower. The review replaced undici's redirect interceptor with the client's own
  same-origin redirect loop and updated undici (7.30.0 → 7.30.2) and fastify (5.12.5 → 5.12.8); this run does not
  separate those.
- **Cached lookups: −0.2% at 1 CPU (noise), −2.4% at 2 CPUs** (spreads 1.1% and 1.6%): consistent with the bounded
  cache's extra work per hit (a `Date.now()` and a delete/insert for LRU order), and small.
- `/health`: +1.5–2.1%; start-up within ±2.2%; memory at rest +0.6 MiB; peak memory unchanged.
- **Java vs TS is unchanged by the review.** With a warmed JIT Java leads at both CPU counts (1 CPU: health 1.4×,
  cached 1.7×, refresh 1.5× the TS-with-review figure; 2 CPUs: 2.3×, 2.5×, 2.3×), because Node serves on one thread
  and gains only 3–12% from a second CPU. TS starts 9.5× (1 CPU) / 5.5× (2 CPUs) faster, uses 5× less memory at rest
  and 3.6–3.7× less at peak, and has lower p99 at 1 CPU on health. With only a 30 s warm-up, Java at 1 CPU is below TS
  on health and cached and erratic.

## Files

- `cpu1/`, `cpu2/`: all three images; `cpu2-java-rerun/`: Java at 2 CPUs after the interruption (replaces `cpu2`'s Java
  rows); `cpu{1,2}-java-warmup180/`: Java with a 180 s warm-up.
- In each: `startup.csv`, `load.csv` (one row per repetition; `stub_cores` = WireMock CPU during the run), wrk JSON,
  memory samples (`<impl>-<scenario>-r<n>-mem.txt`: docker-stats-equivalent MiB, `memory.current` MiB),
  `precheck.log` (load gate), `containers.log` (OOM/exit record; none killed).
- `console*.log`: console output. `session-start.txt`: start time (UTC). `summarise.py`: the summary script.
