# 2–3 December 2026, Linux, final session: Java | TS parity | TS main

The final COE02 session for this service (the small one): one comparison of three images, by the method of
[`20261130-linux-ms05`](../20261130-linux-ms05/README.md), started on 2 December and completed by clean re-runs on
3 December (below). Compare only within this folder; the Mac figures
in [BENCHMARKS.md](../../BENCHMARKS.md) are not comparable (different CPU, OS and virtualisation), and the 30 November
figures were taken under different outside load.

| Label | Image | Code |
|---|---|---|
| `java` | `urnmapper-java:latest` (`sha256:f0b5558ad873…`), Temurin 25.0.5 | `hmcts/service-cp-caseadmin-case-urn-mapper` `037419c` + [`java-fix/pooled-rest-template.patch`](../../java-fix/) (the 30 November image) |
| `ts` (**TS parity**, like-for-like) | `urnmapper-ts:main` (`sha256:4cb2d5fa931a…`), Node 22.23.5 | branch `parity` `8872a64` (the 30 November "without the review" image) |
| `ts-main` (**TS main**, all code reviews applied) | `urnmapper-ts:review-dec02` (`sha256:224f97a79281…`, built 2 Dec 12:29 UTC), Node 22.23.5 | `main` `625b54e` |

All three with their defaults: OpenTelemetry on (no collector, exports fail and are dropped). Parity and main are
reported separately throughout; they are different builds and are not merged.

## Method

- **Machine:** Linux amd64 workstation (6 cores / 12 threads, core N's sibling is N+6), Linux 7.0.0-43, Docker 29.1.3,
  cgroup v2, governor `powersave`. Desktop in use.
- **Pinning:** service on core 4 (`--cpus 1`) or 4,5 (`--cpus 2`), `--memory 512m`; wrk (3 threads, 50 connections,
  `--cpus 3`) on 2,3,8,9; WireMock 3.6.0 on 1,7.
- **Per image:** 5 timed starts (`RUNS=5`: `docker run` to the first 200 on `/health`; memory 5 s later), then one
  container: per scenario (`health`, `cached`, `refresh`, in that order) one 30 s warm-up and 3 measured 30 s runs
  (`LOAD_RUNS=3`). Java also with a 180 s warm-up (`WARMUP=180`).
- **Memory:** the container's cgroup: `memory.current` less `inactive_file` (what `docker stats` shows) sampled
  every 200 ms, and `memory.peak` (cumulative over the container's life).
- **Load gate:** `scripts/loadcheck.py` before the start-ups and every scenario (waits up to 5 min for outside CPU
  use to fall to 2 cores or below, else skips the scenario and lists it in `skipped.txt`), and alongside every
  measured run (`ok` or `LOADED` in `precheck.log`).
- Run by [`run.sh`](run.sh) (the session's `run-all.sh`, small phase), [`rerun.sh`](rerun.sh) and
  [`rerun-ts.sh`](rerun-ts.sh):

```sh
R=bench-results/20261202-final; IM="java:urnmapper-java:latest ts:urnmapper-ts:main ts-main:urnmapper-ts:review-dec02"
P="WRK_CPUSET=2,3,8,9 STUB_CPUSET=1,7 LOAD_RUNS=3 RUNS=5 LOADCHECK=1"; J=java:urnmapper-java:latest
env $P CPUS=1 APP_CPUSET=4   IMPLS="$IM" OUT=$R/cpu1 scripts/benchmark.sh
env $P CPUS=2 APP_CPUSET=4,5 IMPLS="$IM" OUT=$R/cpu2 scripts/benchmark.sh
env $P CPUS=1 APP_CPUSET=4   WARMUP=180 IMPLS=$J OUT=$R/cpu1-java-warmup180 scripts/benchmark.sh        # replaced
env $P CPUS=2 APP_CPUSET=4,5 WARMUP=180 IMPLS=$J OUT=$R/cpu2-java-warmup180 scripts/benchmark.sh        # replaced
# re-runs
env $P CPUS=1 APP_CPUSET=4   WARMUP=180 IMPLS=$J OUT=$R/cpu1-java-warmup180-rerun scripts/benchmark.sh
env $P CPUS=2 APP_CPUSET=4,5 WARMUP=180 IMPLS=$J OUT=$R/cpu2-java-warmup180-rerun scripts/benchmark.sh
env $P CPUS=1 APP_CPUSET=4 ONLY=cached IMPLS=ts-main:urnmapper-ts:review-dec02 OUT=$R/cpu1-rerun scripts/benchmark.sh  # replaced
# both TS builds again, together, on a quiet host (rerun-ts.sh)
T="ts:urnmapper-ts:main ts-main:urnmapper-ts:review-dec02"
env $P CPUS=1 APP_CPUSET=4   IMPLS="$T" OUT=$R/cpu1-ts-rerun scripts/benchmark.sh
env $P CPUS=2 APP_CPUSET=4,5 IMPLS="$T" OUT=$R/cpu2-ts-rerun scripts/benchmark.sh
./summarise.py cpu1 cpu1-ts-rerun; ./summarise.py cpu2 cpu2-ts-rerun     # Java 30 s + start-up; all TS
./summarise.py cpu1-java-warmup180-rerun; ./summarise.py cpu2-java-warmup180-rerun
```

## Invalidated and re-run

Outside CPU load on the host in the first attempts (2 Dec, about 16:10–17:40 UTC) made the load gate flag some sets
and left the TS sets measured under uneven load. The rule: any set with a `LOADED` run or a skipped scenario is
replaced by a re-run; and because parity and main are compared with each other, both TS builds were then re-run
together, in one window, at both CPU counts. The first attempts are kept on disk but are not used in the tables.

| First attempt | Gate result | Replaced by |
|---|---|---|
| `cpu1`, `ts` and `ts-main` (16:12–16:35; start-ups and all scenarios) | `ts-main` `cached` r3 `LOADED` (outside load 2.03); the rest ok, but at 0.45–2.0 | `cpu1-ts-rerun` (both TS builds) |
| `cpu2`, `ts` and `ts-main` (16:37–16:59) | all ok, but uneven: `ts` `health` and `cached` at 0.89–1.66, `ts-main` at 0.24–0.60 | `cpu2-ts-rerun` (both TS builds) |
| `cpu1-rerun` (3 Dec 04:08; `ONLY=cached`, `ts-main` only) | clean, but a solo set: a fresh container running `cached` alone, not after `health` as in every other set | `cpu1-ts-rerun` |
| `cpu1-java-warmup180` (17:00–17:21) | `health` r1, r2 `LOADED` (2.08, 2.19); `cached` **skipped** (still busy after 5 min, 2.27–2.96); `refresh` r1, r2 `LOADED` (2.05, 2.09) | `cpu1-java-warmup180-rerun` (whole set) |
| `cpu2-java-warmup180` (17:21–17:38) | `cached` r1–r3 `LOADED` (2.07–2.10); `refresh` r1, r2 `LOADED` (2.04, 2.05) | `cpu2-java-warmup180-rerun` (whole set) |

- Java's 30 s warm-up sets and Java's start-ups are still from `cpu1` and `cpu2` (all passed the gate; outside load
  during measured runs 0.24–1.93). They are context only: the headline Java figures are the 180 s re-runs.
- **The re-runs are all clean.** Java (3 Dec, 03:37–04:04 UTC): gate 0.02–0.04 before each scenario and 0.11–0.14
  during every measured run. TS (3 Dec, 04:54–05:24 UTC): 0.02–0.18 before and 0.12–0.19 during. Nothing `LOADED`,
  nothing skipped.
- What outside load does here: the excluded `cpu2-java-warmup180` set (outside load about 2) is 17–20% below its
  clean re-run (health 16,255 against 20,304; cached 13,453 against 16,247; refresh 3,163 against 3,872). The first TS
  attempts were up to 13.5% below their re-runs, unevenly: parity 6–7% below in every scenario at 1 CPU (health 6,953,
  cached 5,842, refresh 1,288) and 13.5% below on `/health` at 2 CPUs (6,840); main between 10.5% below (`/health`,
  1 CPU, 7,090) and 1.6% above (`cached`, 2 CPUs). That is why both builds were re-run together.
- The solo `cpu1-rerun` `cached` figure for TS main (4,194 req/s, p99 54.5 ms) is not reproduced: in the full
  sequence TS main gives 6,190 (6,128–6,219), level with parity's 6,230. Its cause was not investigated further.
- No non-2xx responses and no socket errors in any run (all sets, used or not); no container was killed or exited
  (`containers.log`).

## Summary

req/s is the median of 3 runs (min–max, spread = (max − min) / median); p50 and p99 are the medians of the 3 runs'
values; memory under load is the mean of the 200 ms samples over the 3 runs (docker-stats equivalent), with the
scenario's `memory.peak` after it.

### Java

Headline Java figures are the 180 s warm-up re-runs: with a 30 s warm-up Java is still warming during the measured
runs (each repetition faster than the last), as on 30 November.

| Scenario | CPU | req/s (180 s warm-up) | spread | p50 | p99 | Memory under load / `memory.peak` |
|---|---|---|---|---|---|---|
| `/health` | 1 | 11,044 (10,884–11,098) | 1.9% | 3.40 ms | 95.5 ms | 296.8 / 302.9 MiB |
| | 2 | 20,304 (20,304–20,371) | 0.3% | 2.21 ms | 14.1 ms | 301.5 / 302.2 MiB |
| URN lookup, cached | 1 | 10,089 (10,039–10,235) | 1.9% | 4.16 ms | 38.4 ms | 324.9 / 333.0 MiB |
| | 2 | 16,247 (16,165–16,406) | 1.5% | 2.77 ms | 16.4 ms | 329.4 / 331.8 MiB |
| URN lookup, `refresh=true` (backend call) | 1 | 2,177 (2,138–2,201) | 2.9% | 20.81 ms | 46.0 ms | 350.0 / 351.8 MiB |
| | 2 | 3,872 (3,838–3,919) | 2.1% | 11.59 ms | 27.7 ms | 350.9 / 352.1 MiB |

With a 30 s warm-up (`cpu1`, `cpu2`, same session conditions as the TS rows):

| Scenario | CPU | req/s (30 s warm-up) | spread | p50 | p99 | Memory under load / `memory.peak` |
|---|---|---|---|---|---|---|
| `/health` | 1 | 4,725 (2,804–9,169) | 134.7% | 6.33 ms | 187.0 ms | 262.5 / 301.0 MiB |
| | 2 | 16,744 (11,735–17,283) | 33.1% | 2.62 ms | 21.3 ms | 286.2 / 298.3 MiB |
| URN lookup, cached | 1 | 5,314 (3,875–8,968) | 95.8% | 6.84 ms | 148.6 ms | 319.6 / 329.8 MiB |
| | 2 | 14,618 (11,669–14,779) | 21.3% | 3.06 ms | 18.2 ms | 321.0 / 328.3 MiB |
| URN lookup, `refresh=true` | 1 | 1,393 (1,181–1,622) | 31.7% | 32.10 ms | 75.8 ms | 334.2 / 339.1 MiB |
| | 2 | 3,558 (3,091–3,635) | 15.3% | 12.65 ms | 29.6 ms | 344.9 / 347.5 MiB |

### TS parity (`ts`, `parity` `8872a64`)

From `cpu1-ts-rerun` and `cpu2-ts-rerun` (3 Dec, quiet host, same window as TS main).

| Scenario | CPU | req/s | spread | p50 | p99 | Memory under load / `memory.peak` |
|---|---|---|---|---|---|---|
| `/health` | 1 | 7,476 (7,421–7,489) | 0.9% | 5.86 ms | 32.7 ms | 73.5 / 77.8 MiB |
| | 2 | 7,904 (7,805–8,004) | 2.5% | 5.75 ms | 14.2 ms | 73.3 / 77.1 MiB |
| URN lookup, cached | 1 | 6,230 (6,147–6,314) | 2.7% | 6.87 ms | 39.6 ms | 78.2 / 86.3 MiB |
| | 2 | 6,428 (6,218–6,444) | 3.5% | 6.97 ms | 16.8 ms | 81.8 / 89.5 MiB |
| URN lookup, `refresh=true` | 1 | 1,389 (1,383–1,438) | 4.0% | 27.42 ms | 109.2 ms | 85.5 / 94.5 MiB |
| | 2 | 1,607 (1,604–1,643) | 2.4% | 27.40 ms | 54.1 ms | 93.9 / 101.2 MiB |

### TS main (`ts-main`, `main` `625b54e`, all code reviews applied)

From `cpu1-ts-rerun` and `cpu2-ts-rerun`.

| Scenario | CPU | req/s | spread | p50 | p99 | Memory under load / `memory.peak` |
|---|---|---|---|---|---|---|
| `/health` | 1 | 7,919 (7,888–8,102) | 2.7% | 5.51 ms | 31.3 ms | 71.9 / 75.8 MiB |
| | 2 | 8,157 (8,116–8,194) | 1.0% | 5.59 ms | 13.6 ms | 73.5 / 77.3 MiB |
| URN lookup, cached | 1 | 6,190 (6,128–6,219) | 1.5% | 6.87 ms | 40.2 ms | 78.0 / 85.0 MiB |
| | 2 | 6,396 (6,330–6,450) | 1.9% | 7.00 ms | 17.1 ms | 80.8 / 90.0 MiB |
| URN lookup, `refresh=true` | 1 | 1,420 (1,415–1,497) | 5.8% | 27.21 ms | 107.2 ms | 81.0 / 93.0 MiB |
| | 2 | 1,633 (1,609–1,649) | 2.4% | 26.95 ms | 55.3 ms | 97.3 / 104.9 MiB |

### Start-up and memory at rest

Median of 5 (min–max). Java from `cpu1` and `cpu2` (2 Dec); both TS builds from `cpu1-ts-rerun` and `cpu2-ts-rerun`
(3 Dec, together).

| | CPU | Java | TS parity | TS main |
|---|---|---|---|---|
| Start-up to healthy `/health` | 1 | 10,768 ms (10,386–11,910) | 1,079 ms (1,061–1,314) | 1,101 ms (1,094–1,121) |
| | 2 | 5,780 ms (5,478–6,320) | 1,015 ms (967–1,063) | 1,018 ms (998–1,052) |
| Memory at rest, 5 s after healthy | 1 | 181.4 MiB (175.9–238.1) | 34.7 MiB (34.3–35.3) | 35.0 MiB (34.8–35.3) |
| | 2 | 175.7 MiB (169.1–179.1) | 34.8 MiB (34.7–35.7) | 35.4 MiB (35.0–35.6) |
| Peak under load, `memory.peak` (all scenarios) | 1 | 339.1 MiB (30 s) / 351.8 MiB (180 s) | 94.5 MiB | 93.0 MiB |
| | 2 | 347.5 MiB (30 s) / 352.1 MiB (180 s) | 101.2 MiB | 104.9 MiB |

Java's 180 s re-runs (quiet host, like the TS re-runs) give 10,208 ms (9,991–10,705) / 5,383 ms (5,233–5,506) and
180.1 / 175.1 MiB at rest, so the ratios below hardly change whichever Java start-up set is used.

### Comparisons

| Scenario | CPU | TS main vs TS parity | Java (180 s) vs TS parity | Java (180 s) vs TS main |
|---|---|---|---|---|
| `/health` | 1 | +5.9% | 1.48× | 1.39× |
| | 2 | +3.2% | 2.57× | 2.49× |
| cached | 1 | −0.6% | 1.62× | 1.63× |
| | 2 | −0.5% | 2.53× | 2.54× |
| `refresh=true` | 1 | +2.2% | 1.57× | 1.53× |
| | 2 | +1.6% | 2.41× | 2.37× |
| Start-up | 1 / 2 | +2.0% / +0.3% | Java 10.0× / 5.7× slower | Java 9.8× / 5.7× slower |
| Memory at rest | 1 / 2 | +0.3 / +0.6 MiB | Java 5.2× / 5.0× | Java 5.2× / 5.0× |
| `refresh` p99 | 1 / 2 | 107.2 / 55.3 against 109.2 / 54.1 ms | Java's 2.4× / 2.0× lower | Java's 2.3× / 2.0× lower |

- `/health`: main's lead over parity is outside both builds' ranges at both CPU counts. `cached` and `refresh`: the
  ranges overlap, so no difference is shown.
- p99 depends on the scenario: on `refresh` (the backend call) Java's is about half TS's at both CPU counts; on
  `/health` at 1 CPU Java's is about 3× TS's (95.5 against 31–33 ms); elsewhere they are within 1 ms. Java's p50 is
  lower in every scenario.

## Sizing

The rule: **request = steady + 25%, limit = peak + 25%**. "Steady" is the highest mean memory under load at 2 CPUs
(the docker-stats-equivalent working set, any scenario, used sets only); "peak" is the highest `memory.peak` of any
used set at 1 or 2 CPUs (start-up and every scenario included). MiB; Mi rounded up.

| | Idle (median, 1–2 CPUs) | Steady | Peak | **Request** | **Limit** |
|---|---|---|---|---|---|
| Java | 175.7–181.4 | 350.9 (2 CPUs, `refresh`, 180 s) | 352.1 (2 CPUs, 180 s) | **439 Mi** (438.6) | **441 Mi** (440.1) |
| TS parity | 34.7–34.8 | 93.9 (2 CPUs, `refresh`) | 101.2 (2 CPUs) | **118 Mi** (117.4) | **127 Mi** (126.5) |
| TS main | 35.0–35.4 | 97.3 (2 CPUs, `refresh`) | 104.9 (2 CPUs) | **122 Mi** (121.6) | **132 Mi** (131.1) |

- Under the 512 MiB test limit; the JVM sizes its heap from the container limit, so Java's figure would move with a
  different limit. Java's working set rises to just below its peak and stays there.
- Excluding nothing would raise Java's peak to 361.6 MiB (the excluded `cpu2-java-warmup180`), a limit of 452 Mi.

## Notes and anomalies

- **Java at 30 s warm-up is unstable**, as on 30 November: 1 CPU health 2,804 → 4,725 → 9,169 (134.7% spread),
  cached 95.8%, refresh 31.7%; 2 CPUs 15.3–33.1%. The 180 s re-runs are within 0.3–2.9%; TS within 0.9–5.8% with 30 s.
- **Java's p99 on `/health` at 1 CPU is high** even when warm (95.5 ms against TS's 31.3–32.7 ms), as on 30 November
  (100.5 ms); at 2 CPUs it is 14.1 ms.
- **Both headline sets ran on a quiet host**: the Java 180 s re-runs at 0.11–0.14 outside load, the TS re-runs at
  0.12–0.19. The Java vs TS ratios therefore compare like conditions.
- **TS main's `refresh` at 1 CPU** has the widest TS spread (5.8%: the first repetition fastest, 1,497, then 1,420 and
  1,415); parity's is 4.0%. At 2 CPUs both are 2.4%.
- A second CPU gives TS little (Node serves on one thread): parity +5.7% on `/health`, +3.2% on `cached`, +15.7% on
  `refresh`; main +3.0%, +3.3% and +15.0%. Java gains 1.6–1.8× (180 s).
- The stub was not the limit: WireMock used at most 1.39 cores of its 2 (Java `refresh`, 2 CPUs).

## Files

- `cpu1/`, `cpu2/`: all three images; only Java's rows (30 s warm-up, start-up) are used.
  `cpu{1,2}-ts-rerun/`: `ts` and `ts-main` together (used for every TS figure).
  `cpu{1,2}-java-warmup180-rerun/`: Java with a 180 s warm-up (used). `cpu1-rerun/`: `ts-main` `cached` only
  (superseded by `cpu1-ts-rerun`). `cpu{1,2}-java-warmup180/`: first attempts, excluded (kept for the record;
  `cpu1-java-warmup180/skipped.txt` lists the skipped `cached` scenario).
- In each: `startup.csv`, `load.csv` (one row per repetition; `stub_cores` = WireMock CPU during the run), wrk JSON,
  memory samples (`<impl>-<scenario>-r<n>-mem.txt`: docker-stats-equivalent MiB, `memory.current` MiB),
  `precheck.log` (load gate), `containers.log` (exit record; none killed).
- `run.sh`, `rerun.sh`: the session scripts (all three services; the small phase is this folder).
  `rerun-ts.sh`: the TS re-run (both builds, 1 and 2 CPUs).
  `console.log`, `rerun-console.log`, `rerun-ts-console.log`: their console output, small phase only. `session-start.txt`: start time (UTC).
  `summarise.py`: the summary script (from `20261130-linux-ms05`, re-runs replace per scenario; p50, p99 range and
  mean memory added).
