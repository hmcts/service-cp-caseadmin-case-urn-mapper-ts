# Parity runs, 2 December 2026

Run for the review of 1 December 2026 ([REVIEW-DEC02.md](../../REVIEW-DEC02.md)), on `review-dec02`
after the cache, dependency and instant-parser fixes (Linux amd64, Docker 29.1, no CPU limits).

| Service | Image |
|---|---|
| Java | `urnmapper-java:latest` (`f0b5558ad873`, built 30 November 2026): the image used for [the 30 November runs](../20261130-ms05/), `hmcts/service-cp-caseadmin-case-urn-mapper` at `037419c` with [`java-fix/`](../../java-fix/) applied; JDK 25.0.5, Spring Boot 4.1.0, jackson-databind 3.1.4 |
| TS | `review-dec02` with the parser fix (`b0d8fa7`): `docker build -t urnmapper-ts:review-dec02 .`, telemetry off |

## Live services: `review-dec02-paths.txt`, `review-dec02-backend.txt`

Java, TS and WireMock (`wiremock/wiremock:3.6.0` with the repository's `wiremock/` stubs, answering as
`urn-wiremock` and `urn-other`) on one Docker network, both services with
`CP_BACKEND_URL=http://urn-wiremock:8080`:

```sh
JAVA_URL=http://127.0.0.1:24551 TS_URL=http://127.0.0.1:24552 npm run parity
WIREMOCK_ADMIN=http://127.0.0.1:28080 OTHER_ORIGIN=http://urn-other:8080 \
  JAVA_URL=http://127.0.0.1:24551 TS_URL=http://127.0.0.1:24552 npm run parity:backend
```

| File | Result |
|---|---|
| `review-dec02-paths.txt` | 18/18 match |
| `review-dec02-backend.txt` | 157 backend replies (the 116 of 30 November plus 41 new `createdAt` boundary values): 74 match; 83 differ only in the error message (TS returns the status text, by design); **0 differ otherwise**. TS refuses the cross-origin redirect (500); Java follows it and resends `CJSCPPUID` |

Of the 41 new values, 24 are accepted by both services (200, same body) and 17 rejected by both (500,
message only). They include the review's four inputs, all rejected by Java and TS.

A first attempt at the route script ran WireMock without the repository's stubs, so the seven lookups
returned 404 from WireMock; it was rerun with the stubs mounted, as on 30 November. Only the rerun is
kept.

## Java's own Jackson, directly: `instant-compare.txt`

```sh
scripts/instant-compare/run.sh > parity-results/20261202-review-dec02/instant-compare.txt
```

[`scripts/instant-compare/`](../../scripts/instant-compare/) copies the service jar out of the Java
image and, in an `eclipse-temurin:25-jdk` container with the jar's classes and libraries on the class
path, reads each body `{"sourceId":"X","targetId":"…","createdAt":<value>}` into the service's own
`uk.gov.hmcts.cp.client.UrnMapperResponse` with:

- **boot**: the `JsonMapper` built by Spring Boot's `JacksonAutoConfiguration` (the service sets no
  `spring.jackson` properties). This is the verdict compared with TS.
- **plain**: `JsonMapper.builder().build()`, Jackson 3's defaults. It agreed with **boot** on every value.
- **Instant.parse** of the decoded string, for reference only.

It then reads the same body with the TS client's `readMapping` and compares accept or reject.

| Values | Match |
|---|---|
| The 87 recorded on 30 November | 87/87 |
| 41 boundary values (in `scripts/created-at-cases.ts`, also sent to the live services above) | 41/41 |
| 600 generated values: 500 ISO-8601 strings mixing valid and invalid fields around calendar, offset, 24:00, leap-second, sign and Instant-range edges, and 100 numbers and numeric strings near the epoch-second limits (fixed seed; 111 accepted by Java, 489 rejected) | 600/600 |

Jackson is more lenient than `Instant.parse`: on 29 of the 634 string values they disagree (Jackson
trims, reads `""` as null, reads numeric strings as epoch seconds and rewrites a `+00`, `+0000` or
`+00:00` offset as `Z`). TS follows Jackson, which is what the service uses.

The parser before `b0d8fa7` disagreed with this Java verdict on 18 of these values: the review's
four, the other negative-zero years, values just past `Instant.MIN` or `Instant.MAX` once the offset
is applied, and four values with a year beyond ±1,000,000,000 that the offset brings back into range
(Java accepts those; the old check on the year alone rejected them).

This is agreement on the values compared, not a proof that the reader matches Jackson for every
possible input.
