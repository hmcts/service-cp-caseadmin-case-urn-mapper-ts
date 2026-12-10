# Java vs TypeScript: code size, tests and coverage

Measured on 2026-10-16 against `service-cp-caseadmin-case-urn-mapper` (shallow clone of `main`, plus
the changes in [`java-fix/`](java-fix/): the connection-reuse fix, then the code-review fixes
for timeouts, redirects, tracing and a blank `CJSCPPUID`, with a new client integration test). The TS
figures include the undici client, async logging, redirect handling, OpenTelemetry and the timeout
test added after the first benchmarks, and the fixes from the second review (cache write ordering and
a reader for the backend reply that follows Jackson's rules). Performance figures are in [BENCHMARKS.md](BENCHMARKS.md).

These figures are for `main` (`8872a64`). The `ms05-review` branch, which applies the MS05 code review,
has 600 lines of production code and 184 tests; see [MS05-REVIEW.md](MS05-REVIEW.md#code-size-and-tests).

## Lines of code

"Code" excludes blank lines and comments. Generated OpenAPI code is excluded on both sides (Java
gets its interfaces from the `api-cp-caseadmin-case-urn-mapper` jar; TS has `src/generated/api.ts`,
99 lines).

| | Java files | Java code (physical) | TS files | TS code (physical) |
|---|---|---|---|---|
| Production code | 15 | 422 (526) | 11 | 482 (629) |
| Config | `application.yaml`, `logback.xml` | 73 | in `config.ts` / `logger.ts` | — |
| Unit + integration tests | 13 | 831 (1,031) | 5 | 496 (581) |
| Test helpers | (in test classes) | | 2 | 71 (84) |
| API tests (docker-compose) | 2 | 62 (74) | — | — |
| **Test : production ratio** | | **2.0 : 1** | | **1.2 : 1** |

Production code is 14% larger in TS. Most of the gap is two things Java gets without code: OpenTelemetry
setup (29 lines; configuration in Java) and reading the backend reply (about 40 lines in `readMapping`;
Jackson does it from the `UrnMapperResponse` field types). Without those two, TS is about 2% smaller. That is less of a difference than people often expect: the Java service is
already small, and the TS version adds things Java did not have (config validation, a W3C
`traceparent` parser, explicit health endpoints that Actuator provided for free). Java gets its
backend timeouts, redirects and trace propagation from Spring Boot configuration rather than code.
The TS version also has fewer files because the Java repository, cache service and cache config
became one class with a `Map`.

Test code is about a third smaller, while covering more scenarios (below). Most of the difference
is style: the Java tests are mostly Mockito unit tests per class, plus MockMvc integration tests
that repeat much of the same ground. The TS tests are almost all HTTP-level tests against
`app.inject()` with a stub backend.

## Coverage

| | Java (JaCoCo) | TypeScript (V8) |
|---|---|---|
| Tests | 39 (+3 API tests, not run here) | 62 |
| Line coverage | 92.6% (126/136) | 81.8% (166/203) |
| Line coverage, excluding entry points¹ | 94.0% (125/133) | 97.1% (166/171) |
| Branch coverage | 79.2% (19/24) | 79.2% (118/149) |
| Method / function coverage | 97.5% (39/40) | 79.6% (39/49) |

¹ `Application.java`, `server.ts` and `telemetry.ts` only start the server and the OpenTelemetry SDK. The Java `@SpringBootTest` tests
partly execute `Application`; the TS tests build the app with `buildApp()` and never run
`server.ts`. Without them, the figures compare the code the tests can actually reach.

Gaps that remain:

- Java: `EncodeDecodeUtils` 50% (dead code, dropped in TS), the non-2xx branch in
  `CaseUrnMapperClient` (RestTemplate throws before it is reached) and its blank URL/path checks, and half the branches in
  `CaseUrnCacheService` and `GlobalExceptionHandler`.
- TS: `server.ts` (startup/shutdown) and `telemetry.ts` (SDK setup, covered instead by `test/telemetry.test.ts` with the same instrumentations); the empty-URN guard in the service (lines 32–33), which
  HTTP requests can't reach because the route returns 404 first (Java unit-tests its equivalent);
  the invalid-timeout check in `config.ts`; and the branch in `app.ts` for errors Fastify raises
  itself.

The two tools count differently, so treat the percentages as indicative: JaCoCo counts bytecode
lines and branches, while V8 counts source statements and also counts `??`, `?.` and default
values as branches, which is why TS has four times as many branches.

## Scenarios

What each suite actually checks, by behaviour rather than by test count.

| Behaviour | Java | TS |
|---|---|---|
| Valid URN returns the mapping (`refresh` true and false) | ✅ | ✅ |
| `refresh=false` returns the cached value when the backend changes | ✅ | ✅ |
| `refresh=true` fetches again and updates the cache | ✅ | ✅ |
| `refresh` defaults to false | ✅ (mocked controller) | ✅ (HTTP) |
| Hyphenated numeric suffix accepted | ✅ | ✅ |
| Invalid URN → 400 | ✅ 2 cases | ✅ 9 cases |
| Empty URN → 404 | ✅ | ✅ |
| Backend 404 passed through | ✅ | ✅ |
| Backend 500 → 500 | ✅ | ✅ |
| Backend request: URL | ✅ | ✅ |
| Backend request: `Accept` and `CJSCPPUID` headers | ✅ | ✅ |
| Blank `CJSCPPUID` config | ✅ (sent empty) | ✅ (fails at startup) |
| Backend redirects followed | ✅ | ✅ |
| Trace context (`traceparent`) sent to the backend | ✅ | ✅⁵ |
| Response mapping (`sourceId` → `caseUrn`, lower-case `caseId`) | Partly | ✅ |
| Failed lookups are not cached | ❌ | ✅ |
| Backend returns an invalid UUID → 500 | ❌ | ✅ |
| Malformed backend reply (object/array fields, bad `createdAt`, not JSON) → 500; scalars coerced to strings | ❌ | ✅ |
| A slow lookup finishing after a newer refresh does not overwrite it | ❌ (Java has the race) | ✅ |
| Backend unreachable → 500 | ❌² | ✅ |
| Accepted `refresh` spellings (`TRUE`, `yes`, empty) | ❌ | ✅ |
| Unparseable `refresh` value | ❌ (returns 500) | ✅ (400) |
| Unknown route → Spring-style 404 | ✅ (handler unit test) | ✅ (HTTP) |
| Error body shape and key order | ✅ (handler unit test) | ✅ (HTTP) |
| Responses checked against the OpenAPI schemas in tests (every status, nullable fields, negative cases) | ❌³ | ✅ (test time only) |
| Root welcome message, `/health` UP | ✅ | ✅ |
| `/health/liveness`, `/health/readiness` | ❌ | ✅ |
| `/prometheus` metrics exposed | ❌⁴ | ❌ |
| Backend timeout | ✅ | ✅ |
| Incoming trace ID passed through; new one generated otherwise | ✅ | ✅ |
| W3C `traceparent` header | ❌ | ✅ |
| Trace context kept separate across concurrent requests | ❌ | ✅ |
| JSON log fields, including exception | ✅ | ✅ |
| Config defaults; bad config fails at startup | ❌ (no such behaviour) | ✅ |
| End-to-end test against the built image with docker-compose | ✅ (3 API tests) | ❌ (covered by `npm run parity`) |

² Java's `certificate_error_should_return_500` stubs a backend 500 with an "SSL certificate error"
body; it does not simulate an unreachable or TLS-failing backend.
³ Java implements the generated interface, so the paths and types are checked at compile time, but
no test checks the response bodies against the spec.

Neither suite load-tests the backend client, which is why the Java connection-reuse bug in
[BENCHMARKS.md](BENCHMARKS.md#connection-reuse-bug-found-and-fixed-in-the-java-service) was not caught.
The new Java `CaseUrnMapperClientIntegrationTest` now runs the real `RestTemplate` against WireMock
(headers, trace propagation, redirects, timeout, blank `CJSCPPUID`), which the Mockito unit tests
could not.

⁴ `ActuatorApiTest.prometheus_is_exposed` exists but is `@Disabled`, and the endpoint returns 404:
`application.yaml` lists `prometheus` in the exposed endpoints, but the Prometheus registry isn't a
dependency. An earlier version of this document wrongly listed it as tested and as a TS gap.

⁵ Building the Java `RestTemplate` from `RestTemplateBuilder` attached Spring's tracing customizer, so
backend calls get client spans and a `traceparent` header. The TS port does the same with
OpenTelemetry's undici instrumentation; `test/telemetry.test.ts` checks the server span, client span
and the header the backend receives over a real socket. Neither side has a test against a real
collector.

## OpenTelemetry

Both services export traces and metrics over OTLP to the default `localhost:4318` (no endpoint is
configured), with every request sampled. Java gets this from `spring-boot-starter-opentelemetry` and
Spring Boot configuration; TS needs `src/telemetry.ts` (29 code lines) and 75 extra npm packages.

## Re-running

```sh
# TypeScript
npm run coverage

# Java (JDK 25 in Docker)
cd ../service-cp-caseadmin-case-urn-mapper
docker run --rm -v "$PWD:/src" -w /src -v urnmapper-gradle-cache:/root/.gradle \
  eclipse-temurin:25-jdk ./gradlew test jacocoTestReport --no-daemon
# report: build/reports/jacoco/test/html/index.html
```
