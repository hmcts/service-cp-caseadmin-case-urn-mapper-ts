# Parity runs, 30 November 2026

Both TypeScript images ran against the same Java service and the same WireMock, on one Docker network
(Linux amd64, Docker 29.1, no CPU limits; telemetry off on both TS images).

| Service | Built from |
|---|---|
| Java | `hmcts/service-cp-caseadmin-case-urn-mapper` at `037419c` (the commit the port was made from) with [`java-fix/pooled-rest-template.patch`](../../java-fix/) applied; `./gradlew bootJar`, then its Dockerfile on `eclipse-temurin:25-jre` |
| TS `main` | `main` at `043cc5f` (`docker build -t urnmapper-ts:main .`) |
| TS `ms05-review` | `ms05-review` at `46841bd` (`docker build -t urnmapper-ts:ms05 .`); later commits change only scripts and docs |

WireMock (`wiremock/wiremock:3.6.0`, the repository's stub) answered as `urn-wiremock` and, for the
cross-origin redirect case, also as `urn-other`. Both services used `CP_BACKEND_URL=http://urn-wiremock:8080`.

```sh
JAVA_URL=http://localhost:14551 TS_URL=http://localhost:<ts port> npm run parity
WIREMOCK_ADMIN=http://localhost:18080 OTHER_ORIGIN=http://urn-other:8080 \
  JAVA_URL=http://localhost:14551 TS_URL=http://localhost:<ts port> npm run parity:backend
```

| File | Result |
|---|---|
| `main-paths.txt` | 18/18 match |
| `ms05-review-paths.txt` | 18/18 match |
| `main-backend.txt` | 77/116 match; 7 differ only in the error message; 32 differ otherwise (all `createdAt` cases the old reader got wrong); TS resends `CJSCPPUID` after a cross-origin redirect, as Java does |
| `ms05-review-backend.txt` | 50/116 match; 66 differ only in the error message (TS returns the status text); 0 differ otherwise; TS refuses the cross-origin redirect (500), Java follows it and resends `CJSCPPUID` |

See [MS05-REVIEW.md](../../MS05-REVIEW.md) for what each difference means.
