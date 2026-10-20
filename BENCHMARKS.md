# Java vs TypeScript benchmarks

Run on 2026-10-16 with `scripts/benchmark.sh`. The current figures are in
`bench-results/20261016-otel-cpu{1,2}`. They compare:

- **Java** with the connection-reuse fix
  ([below](#connection-reuse-bug-found-and-fixed-in-the-java-service)) and the code-review fixes
  ([below](#code-review-fixes-and-what-they-cost)): `RestTemplate` built from Spring Boot's
  `RestTemplateBuilder`, with a 10 s connect and 30 s read timeout, redirects followed and tracing on
  backend calls. All in [`java-fix/`](java-fix/).
- **TypeScript** with undici `request()` instead of `fetch()`, asynchronous logging
  ([below](#typescript-client-and-logging-changes)), redirects followed and OpenTelemetry
  ([below](#opentelemetry-in-the-typescript-version)).

Both sides now do the same work per request, including tracing: a server span, a client span, a
`traceparent` header to the backend, HTTP metrics, and OTLP export to the default `localhost:4318`
(no collector runs, so both exporters fail and drop the data). Earlier runs are kept for the record:

| Run | Java | TS |
|---|---|---|
| `20261013-1025*`, `-1033*` | original (port exhaustion) | `fetch`, sync logging |
| `20261013-fixed-*` | pooled | `fetch`, sync logging |
| `20261013-tuned-*` | pooled | undici, async logging |
| `20261016-review-*` | pooled + review fixes | undici, async logging, redirects |
| `20261016-otel-*` | pooled + review fixes | undici, async logging, redirects, OpenTelemetry |

| | Java | TypeScript |
|---|---|---|
| Runtime | OpenJDK 25.0.4, Spring Boot 4.1.0 | Node 22.23.3, Fastify 5 |
| Image | `eclipse-temurin:25-jre` + fat jar | `node:22-alpine` |
| Backend client | `RestTemplateBuilder` + JDK `HttpClient` (pooled) | undici `request()` + `Agent` (pooled) |
| Backend timeouts | 10 s connect, 30 s read | 30 s headers, 30 s body (undici default 10 s connect) |
| Tracing and metrics | `spring-boot-starter-opentelemetry`, 100% sampled | `@opentelemetry/sdk-node` (http, undici, runtime), 100% sampled |
| Logging | logback `AsyncAppender` | pino, async `SonicBoom` |

## Results

Each service ran on its own with `--memory 512m`, against the same WireMock stub.
Startup and idle memory are medians of 5 runs.

### Footprint

| | Java 1 CPU | Java 2 CPU | TS 1 CPU | TS 2 CPU |
|---|---|---|---|---|
| Startup to healthy `/health` | 3.68 s | 1.85 s | 0.34 s | 0.30 s |
| Memory at rest | 234 MiB | 228 MiB | 34 MiB | 35 MiB |
| Peak memory under load | 450 MiB | 465 MiB | 90 MiB | 92 MiB |
| Image size | 167 MB | | 69 MB | |
| Runtime dependencies | 132 jars | | 125 npm packages | |

OpenTelemetry added about 0.08 s to TS startup, 10 MiB at rest, 50 MiB at peak, 6 MB of image and
75 npm packages (TS before it: 0.22 s, 25 MiB, 40 MiB, 63 MB, 50 packages).

### Throughput and latency (50 connections, 30 s after a 30 s warmup)

| Scenario | Impl | CPU | req/s | p50 | p90 | p99 | Errors |
|---|---|---|---|---|---|---|---|
| `/health` | Java | 1 | 4,452 | 4.2 ms | 74.1 ms | 93.0 ms | 0 |
| | TS | 1 | 28,652 | 1.4 ms | 4.9 ms | 33.2 ms | 0 |
| | Java | 2 | 39,539 | 0.6 ms | 44.0 ms | 61.6 ms | 0 |
| | TS | 2 | 33,422 | 1.4 ms | 1.6 ms | 2.5 ms | 0 |
| URN lookup, cached | Java | 1 | 10,786 | 1.6 ms | 63.6 ms | 82.0 ms | 0 |
| | TS | 1 | 22,120 | 1.8 ms | 11.1 ms | 39.0 ms | 0 |
| | Java | 2 | 37,928 | 0.6 ms | 39.9 ms | 56.6 ms | 0 |
| | TS | 2 | 26,879 | 1.7 ms | 1.9 ms | 3.2 ms | 0 |
| URN lookup, `refresh=true` (calls backend) | Java | 1 | 3,205 | 6.6 ms | 68.8 ms | 85.0 ms | 0 |
| | TS | 1 | 4,221 | 7.6 ms | 37.2 ms | 53.3 ms | 0 |
| | Java | 2 | 9,008 | 3.5 ms | 33.6 ms | 48.4 ms | 0 |
| | TS | 2 | 6,642 | 6.8 ms | 9.2 ms | 12.0 ms | 0 |

How each change moved the backend path (`refresh=true`, req/s):

| | 1 CPU | 2 CPU |
|---|---|---|
| Java original | 1,311 | 1,192 (17,305 × 500) |
| Java pooled | 2,881 | 10,614–10,769 |
| Java pooled + review fixes | 3,205–3,408 | 8,981–9,008 |
| TS with `fetch`, sync logging | 2,957 | 4,631 |
| TS with undici, async logging | 8,763 | 10,631 |
| TS with undici, async logging, redirects | 8,404 | 9,904 |
| TS with all of that + OpenTelemetry | 4,221 | 6,642 |

**Run-to-run noise.** On this laptop, repeated TS runs varied by about ±10%: `/health` at 2 CPU
ranged 46.7k–62.2k req/s across 9 alternating runs of two images. Java at 1 CPU varied far more. Its
`/health` result was 1,991, 2,726, 5,947, 10,387 and 4,452 req/s in five full runs. Treat differences
under about 15% as a tie, and the Java 1-CPU figures as unstable. Where a change needed a finer
answer, alternating A/B runs were used (below).

## What this shows

- **Footprint is the clear, consistent difference.** With tracing on both sides, TypeScript starts
  about 6–11× faster and uses about 7× less memory at rest and 5× less at peak. This affects pod
  density, cost and how fast the service can scale out.
- **With the same tracing, Java has more throughput at 2 CPUs.** Java is about 35% ahead on the
  backend path, 41% on cached lookups and 18% on `/health`. Before OpenTelemetry was added to TS, it
  was ahead; OpenTelemetry costs Node far more than Java ([below](#opentelemetry-in-the-typescript-version)).
- **At 1 CPU, TypeScript is still ahead and Java is erratic.** TS is 1.3× faster on the backend path,
  2× on cached lookups and 6× on `/health`, and Java's results swing by up to 5× between runs.
- **TypeScript has much tighter tail latency.** At 2 CPUs, Java's p99 is 48–62 ms on every scenario
  and TS's is 2.5–12 ms. Java's p90 is 10–80× its p50, which is consistent with GC pauses and CPU
  throttling across Tomcat's thread pool.
- **Both sides' first-attempt HTTP clients were the bottleneck.** Java's template `new RestTemplate()`
  and Node's built-in `fetch()` both look idiomatic and both cost 2–9× on the backend path.
  Load-testing each new service would catch this.
- **Production features have a measurable cost, and it isn't the same on both sides.** A read timeout
  and client tracing cost Java about 16% on the backend path; full OpenTelemetry costs TS about 37%.
  Comparing a traced service with an untraced one gives the wrong answer.
- All these rates are far above the traffic a URN lookup service is likely to see. For this
  service the throughput figures matter less than footprint and tail latency.

## Connection-reuse bug found and fixed in the Java service

Under sustained load on `refresh=true`, the original Java service returned 500s with
`ResourceAccessException: ... Cannot assign requested address`. During the run, 27,621 sockets were in
`TIME_WAIT`, which is almost the whole ephemeral port range (32768–60999).

The cause was `AppConfig` returning `new RestTemplate()`. This uses `HttpURLConnection`, which keeps at
most 5 idle connections per host (`http.maxConnections`). With more concurrent requests than that,
each extra connection is closed after use and its port stays in `TIME_WAIT` for about 60 s. Above
roughly 470 backend calls a second the container runs out of ports.

**Fix**, first version (a 10-line change to `AppConfig`; the final version is in [`java-fix/`](java-fix/)):

```java
final HttpClient httpClient = HttpClient.newBuilder()
        .version(HttpClient.Version.HTTP_1_1)
        .build();
return new RestTemplate(new JdkClientHttpRequestFactory(httpClient));
```

The [code-review fixes](#code-review-fixes-and-what-they-cost) later replaced this with the same JDK
client built through `RestTemplateBuilder`:

```java
return builder
        .requestFactoryBuilder(ClientHttpRequestFactoryBuilder.jdk()
                .withHttpClientCustomizer(httpClient -> httpClient.version(HttpClient.Version.HTTP_1_1)))
        .build();
```

With this first fix, all 35 tests pass, PMD passes, `npm run parity` still matches 18/18, and a 60 s
unthrottled `refresh=true` run gave 16,035 req/s with no errors and about 4,000 sockets in
`TIME_WAIT`. HTTP/1.1 is pinned because the JDK client otherwise tries an h2c upgrade on plain-http
backends.

The same `new RestTemplate()` is in seven `service-cp-*` repos (case-urn-mapper, crime-prosecution-case,
crime-prosecution-case-details, crime-hearing, crime-hearing-results-document-subscription,
crime-scheduleandlist-courtschedule, refdata-courthearing-courthouses), so it probably comes from the
service template. It is worth raising with those teams whatever happens with the migration.

## Code-review fixes and what they cost

A code review of the connection-reuse fix found that swapping `HttpURLConnection` for the JDK
`HttpClient` changed some behaviour, and that some gaps from the original were still there:

| Finding | Fix |
|---|---|
| No connect or read timeout (also true on `main`) | `spring.http.clients.connect-timeout` 10 s and `read-timeout` 30 s, overridable with `CP_BACKEND_CONNECT_TIMEOUT` / `CP_BACKEND_READ_TIMEOUT` |
| Redirects no longer followed (the JDK client defaults to never) | `spring.http.clients.redirects: follow-when-possible` |
| A blank `CJSCPPUID` now throws `NullPointerException` on every call | Header sent as empty, as `HttpURLConnection` did |
| `RestTemplate` built by hand, so no client spans or `traceparent` (also true on `main`) | Built from `RestTemplateBuilder` (needs `spring-boot-starter-restclient` in Boot 4) |
| No test of the real client wiring | `CaseUrnMapperClientIntegrationTest`: headers, trace propagation, redirect, timeout, blank `CJSCPPUID` |

One finding was wrong: the JDK client does use the JVM proxy settings by default. Two were left: the
`HttpClient` isn't closed on context shutdown (Boot's builder doesn't expose it, and in a pod it only
matters at exit), and keep-alive tuning (it needs the real backend's idle timeout, and the JDK client
already retries a GET once on a stale connection). The TS client was also changed to follow redirects
(undici's `request()` doesn't by default), with a test.

All 39 Java tests and PMD pass; all 46 TS tests pass; `npm run parity` matches 18/18.

**Cost.** The full run showed Java's backend path down from about 10.7k to 9.0k req/s at 2 CPU. To
find out why, each image ran alternately on `refresh=true` at 2 CPU (`bench-results/20261016-ab*.csv`):

| Java image | Mean req/s | vs pooled |
|---|---|---|
| Pooled (before review fixes) | 10,819 | |
| Review fixes | 9,066 | −16% |
| Review fixes, client tracing off¹ | 9,707 | −10% |
| Review fixes, no read timeout² | 9,999 | −8% |
| Review fixes, neither | 10,502 | −3% (noise) |

| TS image | Mean req/s | |
|---|---|---|
| undici, async logging | 11,011 | |
| + redirect interceptor | 10,273 | −7% |

¹ `-Dmanagement.observations.enable.http.client.requests=false`, checked by confirming WireMock no longer
receives `traceparent`. The environment-variable form doesn't work for this dotted map key.
² `CP_BACKEND_READ_TIMEOUT=` (empty).

So the read timeout costs about 10% and client tracing about 7%. Both are worth having in
production. If the timeout cost mattered, the Apache HttpClient 5 factory is the usual alternative,
but it was not tested here.

## OpenTelemetry in the TypeScript version

The Java service has had `spring-boot-starter-opentelemetry` all along, and after the review fixes it
also traces backend calls. To compare like with like, the TS port got `src/telemetry.ts`: the
OpenTelemetry Node SDK with HTTP (server spans), undici (client spans and `traceparent`) and runtime
instrumentations, OTLP/protobuf exporters for traces and metrics, and every request sampled. Logs
and error bodies now use the server span's trace and span ids, as Java's do.
`test/telemetry.test.ts` checks the spans and the header the backend receives over a real socket;
all 48 TS tests pass and `npm run parity` still matches 18/18.

**Cost.** Alternating runs of each image on `refresh=true` at 2 CPU
(`bench-results/20261016-ab4-refresh-cpu2.csv`, 2 rounds):

| Image | Mean req/s | vs TS without telemetry |
|---|---|---|
| Java (full tracing, for reference) | 8,853 | |
| TS, OpenTelemetry on | 6,702 | −37% |
| TS, OpenTelemetry on, nothing sampled (`OTEL_TRACES_SAMPLER=always_off`) | 7,727 | −27% |
| TS, `OTEL_SDK_DISABLED=true` | 10,640 | |
| TS before OpenTelemetry was added | 10,460 | |

Most of the cost (about 27 of the 37 points) is the instrumentation itself: wrapping every request,
carrying context through async code and recording HTTP metrics. Recording and exporting spans adds
the rest. Node does all of this on the same thread that serves requests, while the JVM can spread it
across cores, which is why Java loses much less at 2 CPUs but TS still leads at 1 CPU.

An earlier version of `telemetry.ts` still cost about 16% with `OTEL_SDK_DISABLED=true`, because
OpenTelemetry instrumentations hook into `node:http` and undici as soon as they're constructed. It
now constructs nothing when disabled (the last two rows match).

Not tried: lower sampling (production services often sample a fraction of requests), dropping the
runtime or HTTP metrics, or exporting to a real collector. Each would change the cost on both sides.

## TypeScript code-review fixes

A review of the TypeScript code led to four changes: port validation, flushing logs on a crash, one time limit
on the whole backend call (`AbortSignal.timeout`), and building the backend URL once. Alternating runs on
`refresh=true` at 2 CPU, 3 rounds (`bench-results/20261019-ab5-refresh-cpu2.csv`):

| Image | Mean req/s | p99 |
|---|---|---|
| TS before the fixes | 6,532 | 12.7 ms |
| TS after the fixes | 6,368 (−2.5%) | 12.9 ms |
| Java (reference) | 8,276 | 53.2 ms |

The difference is within run-to-run noise but was lower in every round; the per-call timer is the likely
cause. The full runs above predate these fixes, so their TypeScript backend-path figures may be about 2% high.

A second review led to two more changes: cache writes are ordered so a slow lookup cannot overwrite a newer
refresh, and the backend reply is validated as Jackson reads it. Alternating runs on `refresh=true` at
1 CPU, 2 rounds (`bench-results/20261020-ab6-refresh-cpu1.csv`):

| Image | Mean req/s | p99 |
|---|---|---|
| TS before the fixes | 4,113 | 54.9 ms |
| TS after the fixes | 4,145 (+0.8%, noise) | 54.4 ms |

No measurable cost, so the figures above stand. The cached path does not run either change.

## TypeScript client and logging changes

With the Java fix in place, TS was CPU-bound on the backend path: it used 158% of 2 CPUs while
WireMock used 76%. Two causes were found and fixed:

- **`fetch()` overhead.** In a standalone test on 1 CPU against the same WireMock, Node's built-in
  `fetch` did 7,653 req/s and `node:http` with a keep-alive agent did 28,800 req/s (3.8×). A
  per-request `AbortSignal.timeout` cost a further 5%. The client now uses undici's `request()`
  (the library behind `fetch`, without the WHATWG layer) with an `Agent`. The timeout is set as
  `headersTimeout`/`bodyTimeout` on the agent. undici checks these with about 1 s resolution, which
  is fine for the 30 s default, and a new test covers a backend that doesn't answer.
- **Synchronous logging.** pino wrote to stdout synchronously, while Java uses an `AsyncAppender`.
  With `LOG_LEVEL=warn`, throughput rose from 4,644 to 5,390 req/s (14%). `server.ts` now uses
  `pino.destination({ sync: false })` and flushes on shutdown.

All 45 tests pass, and `npm run parity` still matches 18/18. The previous image is tagged
`urnmapper-ts:fetch`.

## Method

- Docker Desktop on a Mac (arm64) (arm64, 8 CPUs for Docker), not AKS. Absolute numbers will
  differ in an HMCTS cluster; the ratios are the useful part.
- Apart from the fixes above, each image ran as shipped. Java used the default JVM settings, with
  Actuator and OpenTelemetry tracing at 100% sampling from `application.yaml`. No JVM tuning was
  applied (heap sizing, CDS/AOT cache, CRaC), and tuning would narrow the startup and memory gap.
  Both services write the same INFO log lines per request.
- The load generator was `wrk` (3 threads, 3 CPUs) and WireMock had 3 CPUs, so neither was the limit.
  The first attempt used autocannon, which is single-threaded: it capped out at about 66k req/s and
  its latency figures did not agree with its own throughput, so those runs were discarded.
- Startup time is measured from `docker run` to the first 200 on `/health`, polled every 20 ms, so it
  includes container creation for both.
- Memory comes from `docker stats`, sampled about once a second.
- One service instance, one stubbed backend endpoint. There was no real network latency to the
  backend.

Re-run with `scripts/benchmark.sh` (settings via `CPUS`, `MEM`, `RUNS`, `WARMUP`, `DURATION`,
`CONNECTIONS`, `OUT`), after building the load generator (`docker build -t bench-wrk scripts/wrk`) and
the Java image with [`java-fix/`](java-fix/) applied (`gradlew bootJar`, then `docker build -t urnmapper-java .`). The
alternating A/B comparisons use `scripts/ab-compare.sh`. [bench-results/README.md](bench-results/README.md)
explains each results file. Earlier images were tagged locally as `urnmapper-java:original`,
`urnmapper-java:pooled-v1`, `urnmapper-ts:fetch`, `urnmapper-ts:undici-v1`,
`urnmapper-ts:redirects-v2` (before OpenTelemetry) and `urnmapper-ts:otel-v1` (before the disabled-mode
fix; identical when telemetry is on).
