#!/usr/bin/env python3
"""Summarises benchmark.sh output directories: median and range of req/s, median p50/p99, memory, start-up.

  summarise.py DIR [DIR ...]      # rows from later DIRs replace earlier rows for the same impl and scenario
                                  # (re-runs; an ONLY= re-run replaces just its scenarios). Start-ups are
                                  # replaced per impl, only when the later DIR has start-ups for it.

Copied from ../20261130-linux-ms05/summarise.py; changed: replacement per (impl, scenario) rather than per impl,
and the p50 median, p99 range and mean memory under load added.

For this folder (see README.md): the TS re-runs replace every TS row and TS start-up of cpu1/cpu2, leaving Java's
30 s warm-up rows and start-ups; cpu1-rerun (ts-main cached, solo) is superseded and not passed.

  ./summarise.py cpu1 cpu1-ts-rerun
  ./summarise.py cpu2 cpu2-ts-rerun
  ./summarise.py cpu1-java-warmup180-rerun
  ./summarise.py cpu2-java-warmup180-rerun
"""
import csv, statistics, sys
from collections import OrderedDict


def med(xs):
    return statistics.median(xs) if xs else float('nan')


def mem_mean(d, impl, sc, n):  # mean docker-stats-equivalent MiB over the run's 200 ms samples
    xs = []
    for i in range(1, n + 1):
        try:
            xs += [float(l.split()[0]) for l in open(f'{d}/{impl}-{sc}-r{i}-mem.txt') if l.strip()]
        except FileNotFoundError:
            pass
    return round(statistics.mean(xs), 1) if xs else ''


load = OrderedDict()   # impl -> scenario -> (dir, rows)
start = OrderedDict()  # impl -> rows
for d in sys.argv[1:]:
    try:
        rows = list(csv.DictReader(open(f'{d}/load.csv')))
    except FileNotFoundError:
        rows = []
    fresh = OrderedDict()
    for r in rows:
        fresh.setdefault((r['impl'], r['scenario']), []).append(r)
    for (impl, sc), rs in fresh.items():
        load.setdefault(impl, OrderedDict())[sc] = (d, rs)
    try:
        srows = list(csv.DictReader(open(f'{d}/startup.csv')))
    except FileNotFoundError:
        srows = []
    for i in OrderedDict.fromkeys(r['impl'] for r in srows):
        start[i] = [r for r in srows if r['impl'] == i]

print('impl,scenario,from,n,rps_median,rps_min,rps_max,spread_pct,p50_median_ms,p99_median_ms,p99_min_ms,p99_max_ms,'
      'mean_mib,peak_mib_max,cgroup_peak_mib_max,non2xx,socket_errors,stub_cores')
for impl, scs in load.items():
    for sc, (d, rows) in scs.items():
        rps = [float(r['req_per_sec']) for r in rows]
        p99 = [float(r['p99_ms']) for r in rows]
        m = med(rps)
        print(','.join(str(x) for x in [
            impl, sc, d.rstrip('/').split('/')[-1], len(rps), round(m), round(min(rps)), round(max(rps)),
            round((max(rps) - min(rps)) / m * 100, 1),
            round(med([float(r['p50_ms']) for r in rows]), 2), round(med(p99), 1), min(p99), max(p99),
            mem_mean(d, impl, sc, len(rows)),
            max(float(r['peak_mib']) for r in rows),
            max(float(r['cgroup_peak_mib'] or 0) for r in rows),
            sum(int(r['non2xx']) for r in rows), sum(int(r['socket_errors']) for r in rows),
            round(med([float(r['stub_cores'] or 0) for r in rows]), 2)]))
print()
print('impl,starts,startup_ms_median,startup_ms_min,startup_ms_max,idle_mib_median,idle_mib_min,idle_mib_max')
for impl, rows in start.items():
    ms = [float(r['startup_ms']) for r in rows]
    idle = [float(r['idle_mib']) for r in rows]
    print(f"{impl},{len(ms)},{round(med(ms))},{round(min(ms))},{round(max(ms))},{round(med(idle), 1)},{min(idle)},{max(idle)}")
