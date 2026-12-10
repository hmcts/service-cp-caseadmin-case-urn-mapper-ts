# MS05 code review: what was done

> **2 Dec 2026:** the revalidation of 1 December is answered in [REVIEW-DEC02.md](REVIEW-DEC02.md).
>
> **1 Dec 2026:** `ms05-review` was merged into `main`, so `main` is now the port with the review applied. The port as reviewed (`8872a64`) is on the `parity` branch and tagged `pre-review-main`; below, "`main`" means that reviewed version.

The MS05 / COE02 code review of this TypeScript port (reviewed 23 November 2026, at `main` =
`8872a64`) is applied on the `ms05-review` branch. `main` is unchanged, so the two can be compared:
`main` is the port without the review, `ms05-review` with it.

Work done 30 November 2026. Every finding and recommendation in the review is covered below, with the
commit, the evidence, and any change to parity with the Java service.

## Summary

| Review item | Severity | Commit | Result | Parity with Java |
|---|---|---|---|---|
| Production dependency advisories | High | `c8c8144` | `npm audit --omit=dev`: 0 vulnerabilities; CI fails on any | Unchanged |
| Contract assurance overstated | Medium | `1ddfdb3` | Spec marks `caseUrn` and `error` nullable, documents 404/500/default; contract tests cover every status, the null paths and negative cases | Unchanged (spec follows Java) |
| CI never ran | Medium | n/a (the finding was wrong) | Green runs existed on `main` at the reviewed SHA; branch runs green | n/a |
| Instant validation gap | Low | `bd321a0` | `createdAt` read as Jackson reads it on the 87 values checked against Java (see [REVIEW-DEC02.md](REVIEW-DEC02.md) for four extreme values fixed later) | **Improved**: 32 differences on `main`, 0 now |
| Early startup failures not FATAL-logged | Low | `ad0d5ce` | Handlers installed before config; startup failure logs FATAL, flushes, exits 1 | Unchanged |
| Recommendation: cross-origin redirects keep `CJSCPPUID` | Known issue | `95a6051` | Redirects followed only within the backend's origin | **Deliberately differs** |
| Recommendation: backend error details returned to callers | Known issue | `c8365b2` | 5xx and passed-through errors return the status text; detail logged under the `traceId` | **Deliberately differs** (message only) |
| Recommendation: unbounded cache | Known issue | `b021a23` | 1-hour TTL, 10,000-entry LRU bound, both configurable | **Deliberately differs** (cache lifetime) |
| Parity script not rerun | Verification gap | `9b7dabf`, `64b3f29` | Both scripts rerun against a live Java service for both branches | See [Parity](#parity-main-and-ms05-review) |

## Findings

### High: locked production dependencies contain known vulnerabilities

**Done (`c8c8144`).** On 30 November `npm audit --omit=dev` on `main` reported undici 7.30.0 (high,
eight advisories including the four the review cites), fastify 5.12.5 (moderate,
GHSA-389g-gv7q-r4x8) and fast-uri (low, four advisories). The lockfile now has undici 7.30.2,
fastify 5.12.8 and fast-uri 3.1.9 / 4.2.4, and the `package.json` floors are raised to the patched
undici and fastify releases.

- `npm audit --omit=dev` and the full `npm audit`: 0 vulnerabilities.
- CI has a new step, before anything else, `npm audit --omit=dev --audit-level=low`, so any advisory
  in a shipped dependency fails the build.
- The full suite, build and image build pass on the new versions (below).

### Medium: contract assurance is overstated

**Confirmed first against Java.** With the Java service running against WireMock, a mapping without
`sourceId` returns `{"caseId":"6c198796-…","caseUrn":null}`, and every error body has `"error":null`
(for example `{"details":{},"error":null,"message":"Case urn must be between 1 and 30 alphanumerics",…}`).
The port matches both, so the spec was wrong, not the port.

**Done (`1ddfdb3`).** The local copy of the spec (`openapi/openapi-spec.yml`) now describes what the
service returns, rather than the responses being changed for existing clients:

- `CaseMapperResponse.caseUrn` is `nullable: true` (still required);
- `ErrorResponse.error` is `nullable: true`;
- 404, 500 and `default` (passed-through backend statuses) responses are documented with `ErrorResponse`;
- a header comment records the change from upstream `a458a65`; it should be raised in
  `api-cp-caseadmin-case-urn-mapper`.

The regenerated types removed two `Omit<…>` workarounds (`CaseMapperResponse` in the service, the
error body in `app.ts`).

`test/contract.test.ts` went from 3 to 19 tests: the response for every status the route returns (200,
200 with `caseUrn: null`, two 400s, 404, two 500s and a passed-through 503) is validated against the
schema the spec documents for that status, without removing `error`; an unknown route's 404 body is
validated; and eight negative cases show the validator rejects bodies that break the schema (missing
or numeric `caseUrn`, a non-UUID or null `caseId`, numeric `error`, null `message`, string `details`,
an impossible `timestamp`).

The README and CODE-COMPARISON.md now call these **test-time contract checks**. CODE-COMPARISON's row
"Responses validated against the OpenAPI schema at runtime" now reads "checked against the OpenAPI
schemas in tests … (test time only)".

### Medium: CI exists on paper but has never run in this repository

**The finding was wrong.** GitHub Actions had run the workflow on both pushes to `main`, including the
reviewed SHA:

| Commit | Run | Conclusion | Date |
|---|---|---|---|
| `8872a64` (reviewed) | 39572556096 | success | 21 October 2026 |
| `9fa5d33` | 39281925059 | success | 19 October 2026 |

`gh api repos/OWNER/REPO/commits/a5b0a62…/check-runs` returns one check run
(`build`, success). The review says the API reported zero runs, so it was evidently looking at a
different copy of the repository (a mirror or fork without Actions history).

On `ms05-review` the workflow also runs on pushes to the branch (it ran only on pull requests and
pushes to `main`). The branch's runs, all with the new audit step:

| Commit | Run | Conclusion |
|---|---|---|
| `1ddfdb3` | 46474841058 | success |
| `b021a23` (last code commit) | 46475858414 | success, all 11 steps including the Docker build |
| `818d45a` | 46477010440 | failure: `format:check` caught a Vitest report committed by mistake |
| `c4722d0` (removes it) | 46477044574 | success |

The last push (this document) runs the same workflow; see the Actions tab for its result.

**Not done:** making the check required before merge. That is a setting on `main`'s branch protection,
which this work was not to change; the repository owner should enable it.

### Low: "Jackson-equivalent" instant validation has an edge-case gap

**Verified against Java, then done (`bd321a0`).** The review's two probes were right: Java rejects
`2025-02-29T00:00:00Z` and `2026-02-30T00:00:00Z`, the port accepted them. Probing more values found
the old reader (a shape regex plus `Date.parse`) disagreed with Java on 32 of 87 `createdAt` values,
in both directions:

- accepted by TS, rejected by Java: impossible dates (29 Feb in a common year including 1900,
  30 Feb, 31 Apr), `+0100`, a missing seconds field, offsets beyond ±18:00, `-0000`, Instant-range
  overflow for epoch numbers;
- rejected by TS, accepted by Java: `23:59:60` (on any date), `.` with no fraction digits, `+01:00:30`,
  `+00` and `+00:00:00`, extended years (`-0001`, `+10000`, `+1000000000`), surrounding whitespace,
  an empty or blank string (read as null), and numeric strings (`"1700000000"`, `"-5"`, `"+5"`,
  `"5."`, `".5"`, `"1700000000.5"`), which Jackson reads as epoch seconds.

`src/client/jackson-instant.ts` applies the rules the Java service follows (Jackson 3 on JDK 25):
trim; empty is null; a plain signed number is epoch seconds; a trailing `+00`, `+0000` or `+00:00` is
rewritten as `Z`; otherwise `DateTimeFormatter.ISO_INSTANT`, strictly (calendar-valid dates, 24:00:00
and 23:59:60 as Java allows, 0 to 9 fraction digits, offsets up to ±18:00, sign rules for years over
four digits); and the result must fit in `Instant`. JSON numbers are range-checked the same way.

Evidence: all 87 `createdAt` cases in `scripts/backend-parity-check.ts` now give the same status as
Java (on `ms05-review` the error messages differ, by design, below). `test/jackson-instant.test.ts`
has 79 cases taken from those probes, and the HTTP malformed-reply matrix gained four rejecting
cases (2025-02-29, 2026-02-30, `+19:00`, `1e30`) and five accepting ones (leap day, leap second,
empty string, numeric string, epoch decimal).

### Low: fatal startup handling does not cover early startup failures

**Confirmed and done (`ad0d5ce`).** On `main`, `SERVER_PORT=abc` prints an unstructured Node stack
trace to stderr (`Error: Invalid port: abc` at `loadConfig`) and no log line.

`server.ts` now creates the async log destination and a bootstrap logger, installs the
`uncaughtException` and `unhandledRejection` handlers, and only then imports telemetry, loads config,
creates the configured logger, imports and builds the app and listens, all in one `try`. Any failure
logs `Failed to start` as FATAL (logger `Application`, structured `err`), flushes, and exits 1.
Telemetry and Fastify are imported dynamically in that order, so the SDK still patches `node:http`
first: in the container smoke test a lookup sent with a `traceparent` reached WireMock with the same
trace id and a new client span id.

`test/server.test.ts` runs `server.ts` as a process (5 tests): invalid port, blank `CJSCPPUID` and an
invalid `LOG_LEVEL` each log FATAL and exit 1; a port already in use logs FATAL and exits 1; and a
normal start shuts down on SIGTERM with exit code 0 and no error lines. The container gives the same
FATAL line for `SERVER_PORT=abc` (exit 1).

### Recommendation: the three production issues the README disclosed

The review's recommendation is to fix these before using the port as a reference. They were kept on
`main` so that responses stayed identical to Java; on `ms05-review` they are fixed, and parity with
Java is deliberately broken where needed.

**Cross-origin redirects forwarded `CJSCPPUID` (`95a6051`).** The client now follows redirects
itself (301, 302, 303, 307, 308, up to 5, as before) but only when the new URL has the backend's
scheme, host and port. A redirect elsewhere, or a sixth redirect, fails the lookup with a 500 and the
other host is never contacted; the reason is logged. The undici redirect interceptor is no longer
used. Evidence: the parity script's redirect probe (`REDIRECT java: status 200, other host called,
CJSCPPUID resent` / `REDIRECT ts: status 500, other host not called`) and two new tests.

**Backend error details returned to callers (`c8365b2`).** `HttpError` gained an `expose` flag
(default: 4xx only). The error handler returns the exception message only for exposed errors (an
invalid URN, an invalid `refresh`, Fastify's own 4xx) and the unknown-route 404; for everything else
the message is the HTTP status text (`Internal Server Error`, `Not Found`, `Service Unavailable`).
The detail (backend URL with the case URN, network error, backend body, Java-style extraction
messages) is still logged by `GlobalExceptionHandler` with the same `traceId` as the response, so
support can find it. Status codes and the body shape (`details`, `error`, `message`, `timestamp`,
`traceId`) are unchanged.

**Unbounded per-process cache (`b021a23`).** Entries expire after `CACHE_TTL_SECONDS` (default 3600)
and the cache holds at most `CACHE_MAX_ENTRIES` (default 10,000), evicting the least recently used
(a `Map` re-inserted on each hit). 10,000 entries measured at about 2.4 MiB of heap (250 bytes each).
The sequence guard against a slow lookup overwriting a newer refresh is unchanged; a `refresh=true`
lookup restarts the entry's expiry. Invalid values fail at startup. `test/cache.test.ts` (10 tests)
covers expiry, refresh, LRU order, the bound under 1,000 distinct URNs and the config checks. The
defaults are a judgement, not an agreed requirement: the service owners should confirm them.

## Parity: main and ms05-review

Both parity scripts were run on 30 November 2026 against a live Java service built from
`hmcts/service-cp-caseadmin-case-urn-mapper` at `037419c` (the commit the port was made from) with
[`java-fix/`](java-fix/) applied, with both TS images and Java on one Docker network and one WireMock.
Raw output and set-up: [`parity-results/20261130-ms05/`](parity-results/20261130-ms05/).

| | `npm run parity` (routes) | `npm run parity:backend` (116 backend replies) | Cross-origin redirect |
|---|---|---|---|
| `main` (`8872a64`) | 18/18 match | 77 match; 7 message only; **32 differ** | Followed, `CJSCPPUID` resent (as Java) |
| `ms05-review` (`b021a23`) | 18/18 match | 50 match; 66 message only; **0 differ** | **Refused** (500); Java follows and resends |

"Message only" means the status, content type and every body field except `message` match.

On `main`, the 32 differences are all `createdAt` values the old reader got wrong (listed above,
fixed by item 4). The 7 message-only cases are the ones the README already listed (missing or null
`targetId`; a null, empty or HTML body; a connection reset; a garbage reply), where TS's message text
differs from Java's.

On `ms05-review`, the cases that differ from Java, and why:

- **Message only, 66 cases (item 6, error details).** Every backend reply that makes either service
  fail: objects or arrays in other mapped fields (4), missing, null, numeric, object, array or non-UUID
  `targetId` (6), the 44 `createdAt` values both services reject, bodies that are arrays, null,
  numbers, strings, not JSON, empty or HTML (7), backend 404, 500 and 503 (3), and the connection
  reset and garbage-reply faults (2). Java returns the exception message (for example
  `404 Not Found on GET request for "http://urn-wiremock:8080/…": "{\"error\":\"not found\"}"` or
  `Error while extracting response for type [class uk.gov.hmcts.cp.client.UrnMapperResponse] …`); TS
  returns `Not Found`, `Internal Server Error` or `Service Unavailable`.
- **Cross-origin redirect (item 6, redirects).** Java returns 200 having resent `CJSCPPUID` to the
  other host; TS returns 500 without contacting it.
- **Cache lifetime (item 6, cache).** Not visible in either script (every probe uses `refresh=true`
  or a fresh URN): after an hour, or once 10,000 other URNs have been looked up, a `refresh=false`
  lookup calls the backend again where Java would serve its cached value.
- **`createdAt` (item 4).** No differences remain in status; the item removed 32 differences.

The 18 route requests (valid and invalid URNs, `refresh` spellings, unknown routes, `/`, `/health`)
match on both branches: none of them produces a server error.

## Code size and tests

Measured with cloc 2 (code lines, excluding blanks and comments; `src/generated` excluded), the same
method as CODE-COMPARISON.md, whose `main` figures this reproduces.

| | `main` | `ms05-review` | Change |
|---|---|---|---|
| Production code: files | 11 | 12 | +1 (`jackson-instant.ts`) |
| Production code: lines (physical) | 482 (629) | 600 (790) | +118 |
| Test files | 5 | 8 | +3 |
| Test code (physical) | 496 (581) | 852 (972) | +356 |
| Test helpers (physical) | 71 (84) | 71 (83) | 0 |
| Scripts (`scripts/*.ts`) | 54 | 309 | +255 (backend-reply parity) |
| Tests | 62 | 184 | +122 |
| Line coverage | 81.8% (166/203) | 85.5% (241/282) | |
| Line coverage, excluding `server.ts` and `telemetry.ts` | 97.1% (166/171) | 98.0% (241/246) | |
| Branch coverage | 79.2% (118/149) | 88.6% (242/273) | |
| Function coverage | 79.6% (39/49) | 81.0% (47/58) | |

Where the 118 production lines went: `jackson-instant.ts` +59 (`createdAt` parsing); the client +20
(mostly the same-origin redirect loop, plus the `expose` flags and the new `createdAt` calls);
`errors.ts` and `app.ts` +7 (error exposure); `config.ts` and the service +30 (cache bound);
`server.ts` +2 (bootstrap). Production code is now 42%
larger than Java's 422 lines (14% on `main`).

New tests: `jackson-instant.test.ts` 79, contract +16 (3 to 19), `cache.test.ts` 10, `server.test.ts` 5,
and 12 more in `case-urn-mapper.test.ts` (nine `createdAt` cases, two redirect cases, one error-detail
case). `server.ts` still
shows 0% coverage because `server.test.ts` runs it in a child process, which V8 coverage does not
follow.

## Verification on ms05-review

Run locally on Linux amd64 (Node 22.22.1, Docker 29.1), 30 November 2026:

- `npm ci`; generated API drift check: clean.
- `npm run typecheck`, `npm run lint`, `npm run format:check`: pass.
- `npm run coverage`: 8 files, 184 tests passed.
- `npm audit --omit=dev --audit-level=low` and `npm audit`: 0 vulnerabilities.
- `npm run build`: pass.
- `docker build -t urnmapper-ts:ms05 .`: pass; 69,445,760 bytes (main: 69,367,363), linux/amd64, user `node`.
- Container smoke test, telemetry on: `/` and `/health` as expected; a WireMock-backed lookup returned
  the mapping and the backend received `CJSCPPUID` and a `traceparent` carrying the caller's trace id;
  an invalid URN returned the 400 body; it ran as UID/GID 1000; `docker stop` (SIGTERM) logged the
  shutdown and exited 0, not OOM-killed; `SERVER_PORT=abc` logged FATAL `Failed to start` and exited 1.
- GitHub Actions on the branch: green at `b021a23` and `c4722d0`; one docs commit failed the format gate (above).
- Parity: above.

Benchmarks have not been rerun for this branch. The changes that could affect them are the cache
(a `Date.now()` and a delete/insert per cached hit), the client's own redirect loop replacing undici's
interceptor, and the dependency updates. Build the image with `docker build -t urnmapper-ts:ms05 .`
(`scripts/benchmark.sh` runs the image named `urnmapper-ts`; tag or pass it accordingly).

## Response to the review

The review is accurate on the dependency advisories, the overstated contract wording, the
`createdAt` gap and the early-startup logging gap, and its recommendation was followed in full. Where
its facts were wrong, stale or incomplete:

- **CI had run.** "The GitHub API reports zero workflow runs and zero check runs on `main`" is not true
  of the development repository: run
  39572556096
  passed at the reviewed SHA on 21 October, and its check run is on the commit. The review must have
  queried another copy of the repository.
- **The `createdAt` gap was wider than reported, and in both directions.** The review found two
  impossible dates accepted. Against the running Java service, the old reader disagreed on 32 of 87
  values, including 19 where it rejected values Java accepts (leap seconds, empty and numeric strings,
  extended years). "Jackson-equivalent" is now true for every value tested.
- **The advisory list had grown.** By 30 November `npm audit` also flagged fastify 5.12.5 (moderate)
  and fast-uri (low) and four more undici advisories; all are cleared.
- **Contract: the spec was the thing to fix.** The review offered either option; Java was checked
  first and does return both nulls, so the spec now documents them, and the contract tests no longer
  strip any field.
- **Parity was rerun.** The review could not rerun the parity script; it was rerun for both
  branches, and extended from 18 scripted plus 21 hand-checked cases to 18 + 116 scripted cases.
- **Not done:** making the CI check mandatory (a branch-protection setting on `main`, for the owner),
  raising the spec change upstream, and agreeing the cache defaults with the service owners.
