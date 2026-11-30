# service-cp-caseadmin-case-urn-mapper (TypeScript)

TypeScript port of [`service-cp-caseadmin-case-urn-mapper`](https://github.com/hmcts/service-cp-caseadmin-case-urn-mapper).
It implements the [`api-cp-caseadmin-case-urn-mapper`](https://github.com/hmcts/api-cp-caseadmin-case-urn-mapper) contract:
it maps a case URN to a case ID by calling the CP system-id-mapper, and caches results in memory.

Stack: Node 22, TypeScript, Fastify 5, pino, OpenTelemetry. Tests use Vitest.

## Running

```sh
npm install
npm test                 # unit + integration + OpenAPI contract tests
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
| `CaseUrnMapperService`, `InMemoryCaseUrnMapperRepositoryImpl`, `CaseUrnCacheService`, `CachingConfig` | `src/services/case-urn-mapper-service.ts` (one class with a `Map` cache) |
| `CaseUrnMapperClient`, `UrnMapperResponse`, `AppConfig` (RestTemplate) | `src/client/case-urn-mapper-client.ts` (undici `request` with a keep-alive `Agent`; follows up to 5 redirects, like the Java client) |
| `GlobalExceptionHandler`, `TracingFilter` | `src/app.ts` |
| `spring-boot-starter-opentelemetry` (OTLP traces and metrics) | `src/telemetry.ts` (`@opentelemetry/sdk-node`, imported first by `server.ts`) |
| `RootController`, Actuator `/health`, `/info` | `src/routes/root.ts` |
| `application.yaml`, `AppPropertiesBackend` | `src/config.ts` |
| `logback.xml` (logstash JSON) | `src/logger.ts` (pino, same field names) |
| `EncodeDecodeUtils` | Dropped: never called from main code |

## Parity with the Java service

`npm run parity` sends the same requests to both services and compares status, content type and
body. It was run against the Java jar built from `main` with both services pointing at WireMock: all
18 requests matched, and backend 404/500, invalid UUID and upper-case UUID cases matched as well,
including error message text. Timestamps, trace ids and `/health` component details are excluded from
the comparison.

A further 21 malformed backend replies were compared by hand (a `sourceId`, `targetId` or other field
that is an object, array, number, boolean or null; a bad `createdAt`; a body that is an array or not
JSON). 20 matched; the missing-`targetId` case is listed below. The port reads the reply as Jackson
reads it into `UrnMapperResponse`: numbers and booleans become strings (`1.50` becomes `"1.50"`),
objects and arrays fail with Java's `Error while extracting response ...` 500, and `createdAt` must be
an ISO instant or epoch number.

This is a bounded check of the cases above. It does not prove full API equivalence, and concurrent
cache updates are covered by the test suite, not by the parity script.

Deliberate differences:

- **A slow lookup cannot overwrite a newer refresh.** Each backend call is numbered when it starts and
  only cached if no later call has been cached. In Java both `@Cacheable` and the refresh path write
  when the call finishes, so a delayed lookup can replace a newer mapping.
- A backend reply with no `targetId` returns 500 `Invalid UUID string: undefined`. Java returns 500
  with a `NullPointerException` message (`Cannot invoke "String.length()" ...`).

- An invalid `refresh` value (for example `?refresh=maybe`) returns **400**. Java returned 500
  because the type-conversion error fell through to the catch-all handler.
- Backend calls time out after `CP_BACKEND_TIMEOUT_MS`, counted over the whole call including redirects.
  Java on `main` could hang indefinitely; the [Java fix](java-fix/) adds a 10 s connect and 30 s read timeout, which
  applies to each read, so a slow backend can still hold a request for longer.
- Blank or malformed config fails at startup, including an empty or out-of-range port. Java started,
  then failed every request.
- An uncaught error is logged as FATAL, with the buffered logs flushed, before the process exits.
- `/health` reports `livenessState`, `readinessState` and `ping`, but not Spring's `diskSpace` or
  `ssl` components.
- Errors are logged with a structured `err` object (`err.stack`) instead of the stack trace being
  appended to `message`.
- Log lines have no `thread_name` field (Node is single-threaded).
- Logs are written to stdout asynchronously (like logback's `AsyncAppender`) and flushed on shutdown.

Error bodies keep Java's `"error": null`, and a mapping without `sourceId` returns `"caseUrn": null`,
as Java does; the spec now marks both fields nullable.

## Known issues in both services

The port keeps these so that responses stay identical to the Java service. Each should be fixed in both.

- **Error responses expose internal details.** The error handler returns the exception message to the
  caller. When the backend is unreachable that includes the full backend URL with the case URN and the
  underlying network error, for example `I/O error on GET request for "http://<backend>:8081/...?sourceId=..."`.
  Callers should get a generic message, with the detail logged against the `traceId`.
- **A 2xx reply that isn't a JSON mapping** (an empty body, or an HTML page from a proxy) is returned as
  a 500 with an internal error message, rather than a clear "invalid backend response" error.
- **Redirects to another host keep the `CJSCPPUID` header.** Both clients follow up to 5 redirects and
  resend the header wherever they lead. The backend is internal, so the risk is low; limiting redirects to
  the same host would remove it.

## Benchmarks

See [BENCHMARKS.md](BENCHMARKS.md) for startup, memory and throughput against the Java image, and
for a connection-reuse bug found in the Java service; the fix is in [`java-fix/`](java-fix/). [CODE-COMPARISON.md](CODE-COMPARISON.md)
compares lines of code, test coverage and the scenarios each test suite covers.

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
- **Cache:** like Spring's default `ConcurrentMapCache`, the cache has no TTL or size limit and is
  per pod. Every distinct URN looked up stays in memory, and `refresh=false` can return a stale
  mapping indefinitely. Agree expiry and eviction rules before production, and size memory from a
  workload with many distinct URNs: the benchmarks use a single URN.
