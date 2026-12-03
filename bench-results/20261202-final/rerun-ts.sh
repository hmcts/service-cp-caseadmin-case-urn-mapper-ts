#!/usr/bin/env bash
# Both TS builds together at 1 and 2 CPUs, same window, so parity vs main is like-for-like.
set -uo pipefail
cd .
R=bench-results/20261202-final
SP="WRK_CPUSET=2,3,8,9 LOAD_RUNS=3 RUNS=5 STUB_CPUSET=1,7 LOADCHECK=1"
IM="ts:urnmapper-ts:main ts-main:urnmapper-ts:review-dec02"
echo "== $(date -u +%FT%TZ) cpu1 ts pair"; env $SP CPUS=1 APP_CPUSET=4   IMPLS="$IM" OUT=$R/cpu1-ts-rerun scripts/benchmark.sh
echo "== $(date -u +%FT%TZ) cpu2 ts pair"; env $SP CPUS=2 APP_CPUSET=4,5 IMPLS="$IM" OUT=$R/cpu2-ts-rerun scripts/benchmark.sh
docker rm -f $(docker ps -aq --filter network=urnmapper-bench) >/dev/null 2>&1
echo "== $(date -u +%FT%TZ) ts rerun done"
