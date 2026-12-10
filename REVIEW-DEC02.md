# Review of 1 December 2026 (revalidation): what was done

The MS05 / COE02 revalidation of this port (reviewed `main` at `b5bb015`, 1 December 2026) raised two
medium findings and one low finding. All three are fixed on the `review-dec02` branch, which is then
fast-forwarded into `main`. `parity` (the like-for-like port) is unchanged.

Work done 2 December 2026. The benchmark results in `bench-results/` were not rerun and are unchanged;
the cache change below adds a per-URN record only while a backend call is running, but its effect on
throughput has not been measured.

## Summary

| Finding | Severity | Commits | Result |
|---|---|---|---|
| Eviction loses the cache's protection against older in-flight requests | Medium | `8f76606` | Ordering kept independently of the evictable entry until the URN's last call settles; the review's five-step sequence is a regression test |
| Critical advisory in development tooling (`cross-spawn` 7.0.6) | Medium | `b1b6022` | `cross-spawn` 7.1.2; `npm audit` and `npm audit --omit=dev` both 0 vulnerabilities; CI runs both |
| Instant validation not identical to the JDK parser | Low | `b0d8fa7`, `2c64ea6` | Negative year zero rejected; the resolved instant is range-checked; 728 values compared with the Java service's own Jackson, all agree |

## Medium: eviction loses the cache's protection against older in-flight requests

**Confirmed.** The new regression test, run against the previous service code, fails exactly as the
review describes: step 5 is served from the cache (three backend calls, not four) with the old ID.

**Done (`8f76606`).** `CaseUrnMapperService` keeps a second map, `inFlight`, with one record per URN
that has a backend call running: the number of running calls and the newest sequence number cached
for that URN while they run. A result is cached only if its sequence is newer than both the cache
entry's (if still present) and the record's. The record is removed in a `finally` when the URN's last
call settles, whether it succeeded or failed.

- Bounded: `inFlight` never holds more records than there are backend calls in progress, and is empty
  when the service is idle. There is no per-URN history.
- Dropping the record is safe: once no call for a URN is running, every later call takes a higher
  sequence number than anything cached before.
- Unchanged: a slow lookup's own caller still receives the reply its backend call returned; only the
  cache write is skipped. If the newer call fails, the older result is still cached (as before).

Tests (`test/cache.test.ts`, +4; backend replies are held promises released by the test, no timers):

- the review's sequence with `CACHE_MAX_ENTRIES=1` and a one-hour TTL: hold a lookup for A; complete
  a refresh of A (`…0002`); complete B, evicting A; release the old A (`…0001`); read A without
  refresh. The read now calls the backend (4 calls) and the old ID is not served;
- a newer call finishing after an older one is still cached;
- an older result is cached when the newer call fails;
- 50 concurrent lookups leave 50 records while held and none once they settle (25 succeed, 25 fail);
  the cache stays at its bound.

## Medium: a new advisory affects development tooling, not the runtime image

**Confirmed.** `npm audit` reported `cross-spawn` 7.0.6 (critical, GHSA-ghv9-86vm-4v8m, command
injection on Windows when spawning batch files), from `eslint` 10.16.0; `npm audit --omit=dev` was
clean.

**Done (`b1b6022`).** ESLint depends on `cross-spawn@^7.0.6`, which allows the patched 7.1.x, so
`npm audit fix` updated the lockfile to `cross-spawn` 7.1.2; no other package changed and no
`overrides` entry was needed.

- `npm audit`: 0 vulnerabilities. `npm audit --omit=dev`: 0 vulnerabilities.
- CI keeps the production gate unchanged (`npm audit --omit=dev --audit-level=low`, before anything
  else) and adds a **Full dependency audit (including dev)** step, `npm audit --audit-level=high`. It
  prints the full report in every run and fails the build on a high or critical advisory in any
  dependency, development tooling included.

## Low: instant validation is improved but not identical to the JDK parser

**Confirmed against Java.** The four inputs (`-0000-01-01T00:00:00Z`, `+1000000000-12-31T24:00:00Z`,
`+1000000000-12-31T23:59:59-01:00`, `-1000000000-01-01T00:00:00+01:00`) were accepted by the TS reader
and rejected by the Java service, through its own Jackson and over HTTP.

**Done (`b0d8fa7`).** In `src/client/jackson-instant.ts`:

- a year with a `-` sign and no non-zero digit (`-0000`, `-00000`) is rejected, as strict parsing does;
- instead of checking the year alone, the resolved instant (date and time, the 24:00 roll-over to the
  next day, a leap second read as `:59`, minus the offset) is computed in epoch seconds and checked
  against `Instant.MIN` (-1000000000-01-01T00:00:00Z) and `Instant.MAX`
  (+1000000000-12-31T23:59:59.999999999Z), the same bounds as the numeric path.

The comparison also showed that Java **accepts** a year just past the limit when the offset brings the
instant back into range (`+1000000001-01-01T00:00:00+01:00` is +1000000000-12-31T23:00:00Z); the old
year check rejected those, the new range check accepts them. `test/jackson-instant.test.ts` gained 35
cases (19 accepted, 16 rejected), including the review's four.

**Compared against Java (`2c64ea6`).** The Java service reads `createdAt` with Jackson 3, which is more
lenient than `Instant.parse` (it trims, reads `""` as null, reads numeric strings as epoch seconds and
rewrites a zero offset as `Z`), so the comparison is with what the service does, two ways. Details and
output: [`parity-results/20261202-review-dec02/`](parity-results/20261202-review-dec02/).

- **Directly, with the service's own Jackson.** `scripts/instant-compare/run.sh` copies the service jar
  out of the Java image (`urnmapper-java:latest`, the image of the 30 November parity run: JDK 25.0.5,
  Spring Boot 4.1.0, jackson-databind 3.1.4) and, in an `eclipse-temurin:25-jdk` container, reads each
  value into the service's `UrnMapperResponse` with the `JsonMapper` from Spring Boot's
  `JacksonAutoConfiguration`, then compares with the TS client's `readMapping`. Result: the 87 recorded
  cases 87/87, 41 boundary cases 41/41, 600 generated cases 600/600. A default Jackson 3 `JsonMapper`
  gave the same verdict as Boot's on every value. The parser before this change disagreed on 18 of the
  728.
- **Live, over HTTP.** The 41 boundary values were added to `scripts/backend-parity-check.ts` (the
  recorded values moved to `scripts/created-at-cases.ts`, shared by both scripts) and both parity
  scripts were rerun against the running Java service: routes 18/18 match; backend replies 74 match,
  83 differ only in the error message (by design since the MS05 review), **0 differ otherwise**, out of
  157.

**Wording narrowed.** The README, CODE-COMPARISON.md, MS05-REVIEW.md's summary and the parser's header
no longer say "Jackson-exact" or "exactly as Jackson": the reader matches Jackson on every value
compared (above), which is evidence, not a proof for every possible input.

## Verification

Run locally on Linux amd64 (Node 22, Docker 29.1) on `review-dec02`, 2 December 2026:

- `npm ci`; generated API drift check: clean.
- `npm run typecheck`, `npm run lint`, `npm run format:check`: pass.
- `npm run coverage`: 8 files, **223 tests** passed (184 before: +4 cache, +35 instant). Coverage:
  86.37% lines (260/301), 89.19% branches (256/287), 81.66% functions (49/60). `server.ts` and
  `telemetry.ts` still show 0% because their tests run them in a child process.
- `npm audit --omit=dev --audit-level=low`: 0 vulnerabilities. `npm audit`: 0 vulnerabilities.
- `npm run build`: pass.
- `docker build -t urnmapper-ts:review-dec02 .`: pass; 69,446,985 bytes, user `node`. The same image
  served the live parity run above.
- GitHub Actions: the workflow now also runs on pushes to `review-dec02`; see the Actions tab for the
  branch and `main` runs.

Not done here: benchmarks (to be rerun separately), and the items the review lists as open before
deployment (cache defaults, the upstream spec change, required checks on the original repository,
monitoring and workload configuration).
