#!/usr/bin/env bash
# Compares the Java and TypeScript images on startup time, memory and throughput.
# Each service runs alone with the same CPU and memory limits, against the same WireMock stub.
#
#   scripts/benchmark.sh                      # defaults below (the Mac runs of October 2026)
#   CPUS=0.5 MEM=512m RUNS=3 scripts/benchmark.sh
#
#   # Linux, pinned and load-checked (the method of the medium and large services; see
#   # bench-results/20261130-linux-ms05/README.md):
#   CPUS=1 APP_CPUSET=4 WRK_CPUSET=2,3,8,9 STUB_CPUSET=1,7 LOAD_RUNS=3 LOADCHECK=1 \
#     IMPLS="java:urnmapper-java:latest ts:urnmapper-ts:main" scripts/benchmark.sh
#
# IMPLS is a space-separated list of name:image. APP_CPUSET, WRK_CPUSET and STUB_CPUSET pin the service,
# wrk and WireMock to cores (--cpuset-cpus) as well as the --cpus limit. LOAD_RUNS repeats each measured run
# after the one warm-up, on the same container. ONLY="scenario ..." runs just those scenarios and no startups,
# appending to an existing OUT. LOADCHECK=1 runs scripts/loadcheck.py before the startups and each scenario
# (waits up to 5 min for the CPU used outside the benchmark to fall to 2 cores or below, else skips it and
# lists it in skipped.txt) and alongside each measured run (logs ok/LOADED in precheck.log).
#
# Memory: on cgroup v2 (Linux) it is read from the container's cgroup: memory.current less inactive_file
# (what `docker stats` reports) sampled every 200 ms, and memory.peak. Elsewhere `docker stats` is sampled.
# On Linux the CPU used by WireMock during each measured run is recorded too (stub_cores), to show whether
# the stub was the limit.
#
# Needs bench-wrk (docker build -t bench-wrk scripts/wrk). wrk is used rather than autocannon because
# autocannon is single-threaded: it capped out at about 66k req/s and its latency figures were inconsistent
# with its own throughput.
set -euo pipefail

CPUS=${CPUS:-1}
MEM=${MEM:-512m}
RUNS=${RUNS:-5}
WARMUP=${WARMUP:-30}
DURATION=${DURATION:-30}
CONNECTIONS=${CONNECTIONS:-50}
LOAD_RUNS=${LOAD_RUNS:-1}
ONLY=${ONLY:-}
APP_CPUSET=${APP_CPUSET:-}
WRK_CPUSET=${WRK_CPUSET:-}
STUB_CPUSET=${STUB_CPUSET:-}
LOADCHECK=${LOADCHECK:-0}
IMPLS=(${IMPLS:-java:urnmapper-java ts:urnmapper-ts})
NET=urnmapper-bench
OUT=${OUT:-bench-results/$(date +%Y%m%d-%H%M%S)-cpu${CPUS}}
ROOT=$(cd "$(dirname "$0")/.." && pwd)
SCENARIOS=(health:/health cached:/urnmapper/CT98KRYCAP refresh:/urnmapper/CT98KRYCAP?refresh=true)

mkdir -p "$OUT"
now_ms() { perl -MTime::HiRes=time -e 'printf "%.0f\n", time*1000'; }
CGV2=false
[ -f /sys/fs/cgroup/cgroup.controllers ] && [ -d /sys/fs/cgroup/system.slice ] && CGV2=true
cgroup() { echo "/sys/fs/cgroup/system.slice/docker-$(docker inspect -f '{{.Id}}' "$1").scope"; }
cg_mem() { awk -v c="$(cat "$1/memory.current")" '$1=="inactive_file"{printf "%.1f\n", (c-$2)/1048576}' "$1/memory.stat"; }
cg_mib() { awk '{printf "%.1f\n", $1/1048576}' "$1/$2"; }
cg_cpu_usec() { awk '$1=="usage_usec"{print $2}' "$1/cpu.stat"; }
stats_mib() { docker stats --no-stream --format '{{.MemUsage}}' "$1" | awk '{v=$1; u=v; gsub(/[0-9.]/,"",u); gsub(/[^0-9.]/,"",v); if (u=="GiB") v*=1024; if (u=="KiB") v/=1024; printf "%.1f\n", v}'; }
mem_mib() { if $CGV2; then cg_mem "$(cgroup "$1")"; else stats_mib "$1"; fi; }
pin() { [ -n "$1" ] && echo "--cpuset-cpus $1" || true; }
gate() { # label -> 0 to go ahead; 1 to skip (still loaded after 5 min)
  [ "$LOADCHECK" = 1 ] || return 0
  "$ROOT/scripts/loadcheck.py" "$OUT/precheck.log" "$1" && return 0
  echo "$1" >>"$OUT/skipped.txt"
  return 1
}

cleanup_app() { # records how the container ended (an OOM kill shows here), then removes it
  docker inspect bench-app --format "{{.Name}} {{.Config.Image}} status={{.State.Status}} oom={{.State.OOMKilled}} exit={{.State.ExitCode}}" \
    >>"$OUT/containers.log" 2>/dev/null || true
  docker rm -f bench-app >/dev/null 2>&1 || true
}
cleanup() { cleanup_app; docker rm -f bench-wiremock >/dev/null 2>&1 || true; docker network rm "$NET" >/dev/null 2>&1 || true; }
trap cleanup EXIT
cleanup
docker network create "$NET" >/dev/null
stub_limit=(--cpus 3)
[ -n "$STUB_CPUSET" ] && stub_limit=(--cpuset-cpus "$STUB_CPUSET")
docker run -d --name bench-wiremock --network "$NET" "${stub_limit[@]}" -p 127.0.0.1:18089:8080 \
  -v "$ROOT/wiremock/mappings:/home/wiremock/mappings" -v "$ROOT/wiremock/__files:/home/wiremock/__files" \
  wiremock/wiremock:3.6.0 --global-response-templating --no-request-journal >/dev/null
until curl -sf -o /dev/null http://127.0.0.1:18089/__admin/health; do sleep 1; done

start_app() { # name image -> prints ms from `docker run` to first healthy /health
  local t0; t0=$(now_ms)
  # shellcheck disable=SC2046
  docker run -d --name bench-app --network "$NET" -p 4560:4550 --cpus "$CPUS" $(pin "$APP_CPUSET") --memory "$MEM" \
    -e CP_BACKEND_URL=http://bench-wiremock:8080 "$2" >/dev/null
  until curl -sf -o /dev/null http://localhost:4560/health; do perl -e 'select(undef,undef,undef,0.02)'; done
  echo $(( $(now_ms) - t0 ))
}

[ -f "$OUT/startup.csv" ] || echo "impl,run,startup_ms,idle_mib,idle_current_mib,peak_mib" > "$OUT/startup.csv"
# peak_mib: highest sample (as docker stats); cgroup_peak_mib: the container's memory.peak so far (start-up
# and every earlier scenario and repetition included); stub_cores/wrk_cores: CPU cores used during the run.
[ -f "$OUT/load.csv" ] || echo "impl,scenario,req_per_sec,p50_ms,p90_ms,p99_ms,non2xx,socket_errors,peak_mib,cgroup_peak_mib,after_mib,stub_cores" > "$OUT/load.csv"

# shellcheck disable=SC2046
wrk=(docker run --rm --name bench-wrk-run --network "$NET" --cpus 3 $(pin "$WRK_CPUSET") -v "$ROOT/scripts/wrk-json.lua:/wrk-json.lua:ro" bench-wrk -t3 -c "$CONNECTIONS")

for entry in "${IMPLS[@]}"; do
  name=${entry%%:*}; image=${entry#*:}
  if [ -z "$ONLY" ] && gate "$name startup"; then
    for run in $(seq 1 "$RUNS"); do
      ms=$(start_app "$name" "$image")
      sleep 5
      if $CGV2; then
        cg=$(cgroup bench-app)
        echo "$name,$run,$ms,$(cg_mem "$cg"),$(cg_mib "$cg" memory.current),$(cg_mib "$cg" memory.peak)" | tee -a "$OUT/startup.csv"
      else
        echo "$name,$run,$ms,$(stats_mib bench-app),," | tee -a "$OUT/startup.csv"
      fi
      cleanup_app
    done
  fi

  start_app "$name" "$image" >/dev/null
  for sc in "${SCENARIOS[@]}"; do
    label=${sc%%:*}; path=${sc#*:}
    if [ -n "$ONLY" ] && [[ " $ONLY " != *" $label "* ]]; then continue; fi
    gate "$name $label" || continue
    url="http://bench-app:4550$path"
    [ "$LOADCHECK" = 1 ] && { echo "== $(date -u +%FT%TZ) $name $label: $(uptime)"; docker ps --format '{{.Names}}' | tr '\n' ' '; echo; } >>"$OUT/precheck.log"
    "${wrk[@]}" -d "${WARMUP}s" "$url" >/dev/null
    for rep in $(seq 1 "$LOAD_RUNS"); do
      tag=$label
      [ "$LOAD_RUNS" -gt 1 ] && tag=$label-r$rep
      if $CGV2; then
        cg=$(cgroup bench-app); scg=$(cgroup bench-wiremock)
        ( while true; do echo "$(cg_mem "$cg") $(cg_mib "$cg" memory.current)"; sleep 0.2; done ) > "$OUT/$name-$tag-mem.txt" &
        s0=$(cg_cpu_usec "$scg"); t0=$(now_ms)
      else
        ( while true; do stats_mib bench-app; done ) > "$OUT/$name-$tag-mem.txt" &
      fi
      sampler=$!
      during=
      if [ "$LOADCHECK" = 1 ]; then
        "$ROOT/scripts/loadcheck.py" "$OUT/precheck.log" "$name $tag" --during --window "$((DURATION - 2))" &
        during=$!
      fi
      "${wrk[@]}" -d "${DURATION}s" -s /wrk-json.lua "$url" | tail -1 > "$OUT/$name-$tag.json"
      kill "$sampler"; wait "$sampler" 2>/dev/null || true
      [ -n "$during" ] && { wait "$during" || true; }
      peak=$(sort -n "$OUT/$name-$tag-mem.txt" | tail -1 | cut -d' ' -f1)
      if $CGV2; then
        cgpeak=$(cg_mib "$cg" memory.peak)
        stub=$(awk -v a="$s0" -v b="$(cg_cpu_usec "$scg")" -v t="$(( $(now_ms) - t0 ))" 'BEGIN{printf "%.2f", (b-a)/1000/t}')
      else
        cgpeak=; stub=
      fi
      node -e '
        const r = JSON.parse(require("fs").readFileSync(process.argv[1], "utf8"));
        const rps = (r.requests / (r.duration_us / 1e6)).toFixed(0);
        console.log([process.argv[2], process.argv[3], rps, r.p50_ms, r.p90_ms, r.p99_ms,
          r.non2xx, r.socket_errors, process.argv[4], process.argv[5], process.argv[6], process.argv[7]].join(","));
      ' "$OUT/$name-$tag.json" "$name" "$label" "$peak" "$cgpeak" "$(mem_mib bench-app)" "$stub" | tee -a "$OUT/load.csv"
    done
  done
  cleanup_app
done

echo "Results in $OUT"
