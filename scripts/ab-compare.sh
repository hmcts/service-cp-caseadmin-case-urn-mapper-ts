#!/usr/bin/env bash
# Runs several image variants alternately on one scenario, so that a single change can be measured
# without run-to-run drift dominating the result. Each variant is "label|image|extra docker args".
#
#   scripts/ab-compare.sh \
#     "java|urnmapper-java|" \
#     "ts|urnmapper-ts|" \
#     "ts-otel-off|urnmapper-ts|-e OTEL_SDK_DISABLED=true"
#
#   ROUNDS=3 CPUS=1 PATH_UNDER_TEST=/health scripts/ab-compare.sh ...
#
# Prints one CSV line per run: round,label,req_per_sec,p99_ms,non2xx. Needs the bench-wrk image
# (docker build -t bench-wrk scripts/wrk).
set -euo pipefail

ROUNDS=${ROUNDS:-2}
CPUS=${CPUS:-2}
MEM=${MEM:-512m}
WARMUP=${WARMUP:-30}
DURATION=${DURATION:-30}
CONNECTIONS=${CONNECTIONS:-50}
PATH_UNDER_TEST=${PATH_UNDER_TEST:-/urnmapper/CT98KRYCAP?refresh=true}
NET=urnmapper-ab
ROOT=$(cd "$(dirname "$0")/.." && pwd)

if [ $# -eq 0 ]; then
  echo "usage: $0 'label|image|extra docker args' ..." >&2
  exit 1
fi

cleanup() { docker rm -f ab-wiremock ab-app >/dev/null 2>&1 || true; docker network rm "$NET" >/dev/null 2>&1 || true; }
trap cleanup EXIT
cleanup
docker network create "$NET" >/dev/null
docker run -d --name ab-wiremock --network "$NET" --cpus 3 \
  -v "$ROOT/wiremock/mappings:/home/wiremock/mappings" -v "$ROOT/wiremock/__files:/home/wiremock/__files" \
  wiremock/wiremock:3.6.0 --global-response-templating --no-request-journal >/dev/null
until docker run --rm --network "$NET" --entrypoint curl bench-wrk -sf http://ab-wiremock:8080/__admin/health >/dev/null 2>&1; do sleep 1; done

wrk=(docker run --rm --network "$NET" --cpus 3 -v "$ROOT/scripts/wrk-json.lua:/wrk-json.lua:ro" bench-wrk -t3 -c "$CONNECTIONS")
url="http://ab-app:4550$PATH_UNDER_TEST"

echo "round,label,req_per_sec,p99_ms,non2xx"
for round in $(seq 1 "$ROUNDS"); do
  for variant in "$@"; do
    IFS='|' read -r label image extra <<<"$variant"
    # $extra is deliberately unquoted so it can hold several docker arguments.
    # shellcheck disable=SC2086
    docker run -d --name ab-app --network "$NET" -p 4560:4550 --cpus "$CPUS" --memory "$MEM" \
      -e CP_BACKEND_URL=http://ab-wiremock:8080 $extra "$image" >/dev/null
    until curl -sf -o /dev/null http://localhost:4560/health; do sleep 0.1; done
    "${wrk[@]}" -d "${WARMUP}s" "$url" >/dev/null
    result=$("${wrk[@]}" -d "${DURATION}s" -s /wrk-json.lua "$url" | tail -1)
    node -e '
      const r = JSON.parse(process.argv[1]);
      console.log([process.argv[2], process.argv[3], (r.requests / (r.duration_us / 1e6)).toFixed(0), r.p99_ms, r.non2xx].join(","));
    ' "$result" "$round" "$label"
    docker rm -f ab-app >/dev/null
  done
done
