# Java service fix: pooled, time-limited, traced backend client

`pooled-rest-template.patch` applies to
[`hmcts/service-cp-caseadmin-case-urn-mapper`](https://github.com/hmcts/service-cp-caseadmin-case-urn-mapper)
at commit `037419c` (merge of PR #198). It has not been raised with the service team yet.

```sh
git clone https://github.com/hmcts/service-cp-caseadmin-case-urn-mapper.git
cd service-cp-caseadmin-case-urn-mapper
git checkout 037419c
git apply /path/to/java-fix/pooled-rest-template.patch
./gradlew check
```

## The bug

`AppConfig` creates the backend client with `new RestTemplate()`, which uses `HttpURLConnection`. That
keeps at most 5 idle connections per host, so under concurrent load every other connection is closed
after one call. The closed sockets sit in `TIME_WAIT` until the ephemeral port range runs out, and
then every backend call fails with `Cannot assign requested address`. In the load test this started at
about 470 backend calls a second ([BENCHMARKS.md](../BENCHMARKS.md#connection-reuse-bug-found-and-fixed-in-the-java-service)).
The same `new RestTemplate()` pattern is in other `service-cp-*` repos.

## The change

| File | Change |
|---|---|
| `build.gradle` | Adds `spring-boot-starter-restclient`, which provides `RestTemplateBuilder` in Spring Boot 4 |
| `AppConfig.java` | Builds the `RestTemplate` from Spring Boot's `RestTemplateBuilder` with the JDK `HttpClient` (pooled connections, HTTP/1.1). The builder also applies the timeout and redirect settings below and the tracing customizer, so backend calls get client spans and a `traceparent` header |
| `application.yaml` | 10 s connect and 30 s read timeout (`CP_BACKEND_CONNECT_TIMEOUT`, `CP_BACKEND_READ_TIMEOUT`); redirects followed, as `HttpURLConnection` did |
| `CaseUrnMapperClient.java` | Sends a blank `CJSCPPUID` as an empty header; the JDK client rejects null header values, which `HttpURLConnection` allowed |
| `CaseUrnMapperClientIntegrationTest.java` | New. Tests the real client against WireMock: headers, `traceparent`, redirects, read timeout and blank `CJSCPPUID` |

All 39 tests and PMD pass.

## Cost

Backend-path throughput at 2 CPUs, alternating runs: the pooled client alone ran at about 10,800 req/s.
The read timeout costs about 10% and client tracing about 7%, which leaves about 9,100 req/s. Both
belong in production; the original code had neither, and it fails outright above about 470 req/s.
