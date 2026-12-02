# service-cp-caseadmin-case-urn-mapper (TypeScript)

TypeScript port of [`service-cp-caseadmin-case-urn-mapper`](https://github.com/hmcts/service-cp-caseadmin-case-urn-mapper).
It implements the [`api-cp-caseadmin-case-urn-mapper`](https://github.com/hmcts/api-cp-caseadmin-case-urn-mapper) contract:
it maps a case URN to a case ID by calling the CP system-id-mapper, and caches results in memory.

Stack: Node 22, TypeScript, Fastify 5, pino, OpenTelemetry. Tests use Vitest.

> **Branches.** `main` is the port with the MS05 code review applied: patched dependencies with a CI
> audit, a nullable-aware OpenAPI spec with test-time contract checks, `createdAt` parsing that
> matches Jackson on every value compared, FATAL logging for startup failures, and fixes for the three production issues below, which
> deliberately break parity with Java on error messages, cross-origin redirects and cache lifetime.
> See [MS05-REVIEW.md](MS05-REVIEW.md) and, for the revalidation of 1 December, [REVIEW-DEC02.md](REVIEW-DEC02.md). `parity` is the like-for-like port as it was reviewed
> (`a5b0a62`, also tagged `pre-review-main`). This README describes `main`.

## Running

```sh
npm install
npm test                 # unit, integration, process and OpenAPI contract tests
npm run dev              # watch mode on :4550 (expects a backend on CP_BACKEND_URL)
docker compose up        # app + WireMock with the same stub as the Java repo
curl localhost:4550/urnmapper/CT98KRYCAP
```

| Env var | Default | Notes |
|---|---|---|
| `CP_BACKEND_URL` | `http://localhost:8081` | Same as Java |
| `CJSCPPUID` | `00000000-0000-0000-0000-000000000000` | Same as Java |
| `CASE_URN_MAPPER_PATH` | `/system-id-mapper-api/rest/systemid/mappings` | Was hard-coded in `application.yaml` |
| `CP_BACKEND_TIMEOUT_MS` | `30000` | New; RestTemplate on `main` had no timeout (the [Java fix](java-fix/) uses `CP_BACKEND_READ_TIMEOUT`, default 30 s). Limits the whole backend call, redirects included |
| `SERVER_PORT` / `PORT` | `4550` | |
| `APPLICATION_NAME` | `service-cp-caseadmin-case-urn-mapper` | `applicationName` on log lines; Java logged the template leftover `Spring Boot Template` |
| `LOG_LEVEL` | `info` | |
| `CACHE_TTL_SECONDS` | `3600` | New; Java's cache never expires |
| `CACHE_MAX_ENTRIES` | `10000` | New; Java's cache is unbounded. Least recently used entries are evicted; 10,000 entries use about 2.4 MiB |

## API types

`src/generated/api.ts` is generated from `openapi/openapi-spec.yml`, a copy of the spec in
`api-cp-caseadmin-case-urn-mapper` at commit `a458a65`, changed to describe what the Java service
actually returns: `caseUrn` and `error` are nullable, and the 404, 500 and passed-through backend
errors are documented as `ErrorResponse`. Those changes should be raised upstream. After a spec change,
run `npm run generate:api`.

`test/contract.test.ts` holds test-time contract checks: for each status the route returns (200,
including `caseUrn: null`; 400; 404; 500; a passed-through 503) it validates the app's response against
the schema the spec documents for that status, and it checks that the validator rejects bodies that
break the schema. Nothing validates responses at runtime.

## Java to TypeScript mapping

| Java | TypeScript |
|---|---|
| `CaseUrnMapperController`, generated `CaseIdByCaseUrnApi` | `src/routes/case-urn-mapper.ts` |
| `CaseUrnMapperService`, `InMemoryCaseUrnMapperRepositoryImpl`, `CaseUrnCacheService`, `CachingConfig` | `src/services/case-urn-mapper-service.ts` (one class with a `Map` cache, with expiry and LRU eviction) |
| `CaseUrnMapperClient`, `UrnMapperResponse`, `AppConfig` (RestTemplate) | `src/client/case-urn-mapper-client.ts` (undici `request` with a keep-alive `Agent`; follows up to 5 redirects within the backend's origin; Java follows them to any host) |
| Jackson's `InstantDeserializer` for `UrnMapperResponse.createdAt` | `src/client/jackson-instant.ts` |
| `GlobalExceptionHandler`, `TracingFilter` | `src/app.ts` |
| `spring-boot-starter-opentelemetry` (OTLP traces and metrics) | `src/telemetry.ts` (`@opentelemetry/sdk-node`, imported first by `server.ts`) |
| `RootController`, Actuator `/health`, `/info` | `src/routes/root.ts` |
| `application.yaml`, `AppPropertiesBackend` | `src/config.ts` |
| `logback.xml` (logstash JSON) | `src/logger.ts` (pino, same field names) |
| `EncodeDecodeUtils` | Dropped: never called from main code |

## Parity with the Java service

Two scripts send the same requests to both services and compare status, content type and body
(timestamps, trace ids and `/health` component details excluded). Both services use the same WireMock.

- `npm run parity`: 18 requests to the service's own routes (valid and invalid URNs, `refresh`
  spellings, unknown routes, `/`, `/health`).
- `npm run parity:backend`: 116 backend replies stubbed in WireMock, one URN each: fields that are
  objects, arrays, numbers, booleans or null; 87 `createdAt` values (impossible dates, leap seconds,
  offsets, extended years, epoch numbers and strings, range limits); bodies that are arrays, null,
  empty, HTML or not JSON; backend 404/500/503 and connection faults. It also checks whether each
  service resends `CJSCPPUID` after a redirect to another host.

Results against the Java service (`037419c` with [`java-fix/`](java-fix/)) on 30 November 2026, in
[`parity-results/20261130-ms05/`](parity-results/20261130-ms05/):

| | Routes | Backend replies |
|---|---|---|
| `main` | 18/18 match | 77/116 match; 32 `createdAt` values read differently from Jackson; 7 differ only in the error message |
| `ms05-review` | 18/18 match | 50/116 match; the other 66 have the same status, content type and body shape and differ only in the error message (a status text instead of Java's exception detail); the cross-origin redirect is refused |
| `review-dec02` (2 December, [`20261202-review-dec02/`](parity-results/20261202-review-dec02/)) | 18/18 match | 157 replies (41 new `createdAt` boundary values): 74 match, 83 differ only in the error message, 0 differ otherwise |

This is a bounded check of the cases above. It does not prove full API equivalence, and concurrent
cache updates and cache expiry are covered by the test suite, not by the parity scripts.

Deliberate differences on `ms05-review` (the first three are the MS05 production fixes):

- **Server errors don't expose internal details.** A 5xx, or an error status passed through from the
  backend, returns the status text (`Internal Server Error`, `Not Found`, `Service Unavailable`) as
  `message`; the detail (backend URL with the case URN, network error, reply body, Java-style
  extraction message) is logged by `GlobalExceptionHandler` under the `traceId` in the response.
  Status codes are unchanged, and 4xx messages about the request (invalid URN or `refresh`, unknown
  route) are still returned. Java returns every exception message.
- **Redirects are followed only within the backend's origin.** A redirect to another scheme, host or
  port, or a sixth redirect, fails the lookup with a 500 without contacting the other host, so
  `CJSCPPUID` never leaves the backend. Java follows up to 5 redirects anywhere and resends it.
- **The cache expires and is bounded.** Entries expire after `CACHE_TTL_SECONDS` (1 hour) and the
  least recently used are evicted beyond `CACHE_MAX_ENTRIES` (10,000). Java's `ConcurrentMapCache` keeps
  every URN forever, so `refresh=false` could return a stale mapping indefinitely.
- **A slow lookup cannot overwrite a newer refresh.** Each backend call is numbered when it starts and
  only cached if no later call has been cached, even if that newer entry has since been evicted (the
  ordering is kept per URN while any call for it is running). In Java both `@Cacheable` and the refresh path write
  when the call finishes, so a delayed lookup can replace a newer mapping.
- An invalid `refresh` value (for example `?refresh=maybe`) returns **400**. Java returned 500
  because the type-conversion error fell through to the catch-all handler.
- Backend calls time out after `CP_BACKEND_TIMEOUT_MS`, counted over the whole call including redirects.
  Java on `main` could hang indefinitely; the [Java fix](java-fix/) adds a 10 s connect and 30 s read timeout, which
  applies to each read, so a slow backend can still hold a request for longer.
- Blank or malformed config fails at startup, including an empty or out-of-range port. Java started,
  then failed every request.
- Any uncaught error, including one during startup (bad config, telemetry, failing to listen), is
  logged as FATAL, with the buffered logs flushed, before the process exits.
- `/health` reports `livenessState`, `readinessState` and `ping`, but not Spring's `diskSpace` or
  `ssl` components.
- Errors are logged with a structured `err` object (`err.stack`) instead of the stack trace being
  appended to `message`.
- Log lines have no `thread_name` field (Node is single-threaded).
- Logs are written to stdout asynchronously (like logback's `AsyncAppender`) and flushed on shutdown.

The backend reply is read as Jackson reads it into `UrnMapperResponse`: numbers and booleans become
strings (`1.50` becomes `"1.50"`), objects and arrays fail with a 500, and `createdAt` must be
something Jackson's `InstantDeserializer` accepts. This was checked against the Java service, over HTTP
and directly with the service's own Jackson (728 values, all agreeing; see
[`parity-results/20261202-review-dec02/`](parity-results/20261202-review-dec02/)), which is evidence
for the values compared rather than a proof for every input (for example `2025-02-29T00:00:00Z` and `+0100` offsets fail, `23:59:60`, `""` and `"1700000000"` are
accepted). On `main` the reader used `Date.parse`, which disagreed with Java on 32 of those cases.

Error bodies keep Java's `"error": null`, and a mapping without `sourceId` returns `"caseUrn": null`,
as Java does; the spec now marks both fields nullable.

## Known issues

Fixed on `main` (since the MS05 review) but still present in the Java service: error responses
exposing internal details, redirects to another host keeping the `CJSCPPUID` header, and the
unbounded cache (above). The revalidation of 1 December found three more, now fixed: an older
in-flight lookup could re-cache a stale mapping after LRU eviction, a critical advisory in a
development dependency (`cross-spawn`, via ESLint), and four extreme `createdAt` values read
differently from Java ([REVIEW-DEC02.md](REVIEW-DEC02.md)).

Still open in both:

- **A 2xx reply that isn't a JSON mapping** (an empty body, or an HTML page from a proxy) is a 500
  rather than a clear "invalid backend response" error. On `ms05-review` the caller sees only
  `Internal Server Error`; the log has the detail.
- A backend reply without `targetId` is a 500 in both, with different logged messages (Java's is a
  `NullPointerException`).

## Benchmarks

See [BENCHMARKS.md](BENCHMARKS.md) for startup, memory and throughput against the Java image, and
for a connection-reuse bug found in the Java service; the fix is in [`java-fix/`](java-fix/). [CODE-COMPARISON.md](CODE-COMPARISON.md)
compares lines of code, test coverage and the scenarios each test suite covers. Both were measured on
`main`; [MS05-REVIEW.md](MS05-REVIEW.md) gives the code size and tests for `ms05-review`, whose
benchmarks have not been run yet.

## Before deploying

- **OpenTelemetry export:** both services export traces and metrics over OTLP/HTTP to the default
  `localhost:4318`, since nothing configures an endpoint. Java logs failed publishes as WARN; the TS
  SDK drops them silently. Set `OTEL_EXPORTER_OTLP_ENDPOINT` to a real collector, or
  `OTEL_SDK_DISABLED=true` to turn telemetry off. Every request is sampled on both sides
  (`management.tracing.sampling.probability: 1.0` in Java). The TS port creates a server span per
  request (`instrumentation-http`), a client span per backend call with a `traceparent` header
  (`instrumentation-undici`), and runtime metrics; logs and error bodies use the server span's ids.
  Neither service serves `/prometheus` (Java's returns 404: the Prometheus registry isn't a
  dependency, and the API test for it is `@Disabled`).

- **HMCTS CA:** the Java base image had the HMCTS internal CA in its truststore. Set
  `NODE_EXTRA_CA_CERTS` to the CA bundle if `CP_BACKEND_URL` uses TLS with an internal certificate.
- **Application Insights:** the Java image ran the App Insights Java agent
  (`lib/applicationinsights.json`). Request telemetry needs `@azure/monitor-opentelemetry` added
  before this can replace it in an environment that relies on App Insights.
- **Cache:** per pod, with a 1-hour TTL and at most 10,000 entries (about 2.4 MiB) by default. Agree
  the expiry with the service owners (Java's cache never expires, and `refresh=true` is the only way
  to see a changed mapping sooner), and benchmark a workload with many distinct URNs: the
  benchmarks use a single URN.
