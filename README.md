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
`api-cp-caseadmin-case-urn-mapper` at commit `a458a65`. After a spec change, copy it over and run
`npm run generate:api`. `test/contract.test.ts` validates real responses against the spec schemas.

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
including error message text.

Deliberate differences:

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

Error bodies keep Java's `"error": null`, although the spec types `error` as a string, so existing
clients see identical bodies.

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
  per pod.
