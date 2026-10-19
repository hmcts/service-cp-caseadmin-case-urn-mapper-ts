#!/usr/bin/env bash
# Compares the Java and TypeScript images on startup time, memory and throughput.
# Each service runs alone with the same CPU and memory limits, against the same WireMock stub.
#
#   scripts/benchmark.sh                      # defaults below
#   CPUS=0.5 MEM=512m RUNS=3 scripts/benchmark.sh
#
# Needs the urnmapper-java and urnmapper-ts images, plus bench-wrk (docker build -t bench-wrk scripts/wrk).
# wrk is used rather than autocannon because autocannon is single-threaded: it capped out at about
# 66k req/s and its latency figures were inconsistent with its own throughput.
set -euo pipefail

CPUS=${CPUS:-1}
MEM=${MEM:-512m}
RUNS=${RUNS:-5}
WARMUP=${WARMUP:-30}
DURATION=${DURATION:-30}
CONNECTIONS=${CONNECTIONS:-50}
NET=urnmapper-bench
OUT=${OUT:-bench-results/$(date +%Y%m%d-%H%M%S)-cpu${CPUS}}
ROOT=$(cd "$(dirname "$0")/.." && pwd)
IMPLS=(java:urnmapper-java ts:urnmapper-ts)
SCENARIOS=(health:/health cached:/urnmapper/CT98KRYCAP refresh:/urnmapper/CT98KRYCAP?refresh=true)

mkdir -p "$OUT"
now_ms() { perl -MTime::HiRes=time -e 'printf "%.0f\n", time*1000'; }
mem_mib() { docker stats --no-stream --format '{{.MemUsage}}' "$1" | awk '{v=$1; u=v; gsub(/[0-9.]/,"",u); gsub(/[^0-9.]/,"",v); if (u=="GiB") v*=1024; if (u=="KiB") v/=1024; printf "%.1f\n", v}'; }

cleanup() { docker rm -f bench-wiremock bench-app >/dev/null 2>&1 || true; docker network rm "$NET" >/dev/null 2>&1 || true; }
trap cleanup EXIT
cleanup
docker network create "$NET" >/dev/null
docker run -d --name bench-wiremock --network "$NET" --cpus 3 \
  -v "$ROOT/wiremock/mappings:/home/wiremock/mappings" -v "$ROOT/wiremock/__files:/home/wiremock/__files" \
  wiremock/wiremock:3.6.0 --global-response-templating --no-request-journal >/dev/null
until docker run --rm --network "$NET" --entrypoint curl bench-wrk -sf http://bench-wiremock:8080/__admin/health >/dev/null 2>&1; do sleep 1; done

start_app() { # name image -> prints ms from `docker run` to first healthy /health
  local t0; t0=$(now_ms)
  docker run -d --name bench-app --network "$NET" -p 4560:4550 --cpus "$CPUS" --memory "$MEM" \
    -e CP_BACKEND_URL=http://bench-wiremock:8080 "$2" >/dev/null
  until curl -sf -o /dev/null http://localhost:4560/health; do perl -e 'select(undef,undef,undef,0.02)'; done
  echo $(( $(now_ms) - t0 ))
}

echo "impl,run,startup_ms,idle_mib" > "$OUT/startup.csv"
echo "impl,scenario,req_per_sec,p50_ms,p90_ms,p99_ms,non2xx,socket_errors,peak_mib,after_mib" > "$OUT/load.csv"

for entry in "${IMPLS[@]}"; do
  name=${entry%%:*}; image=${entry#*:}
  for run in $(seq 1 "$RUNS"); do
    ms=$(start_app "$name" "$image")
    sleep 5
    echo "$name,$run,$ms,$(mem_mib bench-app)" | tee -a "$OUT/startup.csv"
    docker rm -f bench-app >/dev/null
  done

  start_app "$name" "$image" >/dev/null
  for sc in "${SCENARIOS[@]}"; do
    label=${sc%%:*}; path=${sc#*:}
    url="http://bench-app:4550$path"
    wrk=(docker run --rm --network "$NET" --cpus 3 -v "$ROOT/scripts/wrk-json.lua:/wrk-json.lua:ro" bench-wrk -t3 -c "$CONNECTIONS")
    "${wrk[@]}" -d "${WARMUP}s" "$url" >/dev/null
    ( while true; do mem_mib bench-app; done ) > "$OUT/$name-$label-mem.txt" &
    sampler=$!
    "${wrk[@]}" -d "${DURATION}s" -s /wrk-json.lua "$url" | tail -1 > "$OUT/$name-$label.json"
    kill "$sampler"; wait "$sampler" 2>/dev/null || true
    peak=$(sort -n "$OUT/$name-$label-mem.txt" | tail -1)
    node -e '
      const r = require(require("path").resolve(process.argv[1]));
      const rps = (r.requests / (r.duration_us / 1e6)).toFixed(0);
      console.log([process.argv[2], process.argv[3], rps, r.p50_ms, r.p90_ms, r.p99_ms,
        r.non2xx, r.socket_errors, process.argv[4], process.argv[5]].join(","));
    ' "$OUT/$name-$label.json" "$name" "$label" "$peak" "$(mem_mib bench-app)" | tee -a "$OUT/load.csv"
  done
  docker rm -f bench-app >/dev/null
done

echo "Results in $OUT"
