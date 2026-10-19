# Load generator used by benchmark.sh and ab-compare.sh:
#   docker build -t bench-wrk scripts/wrk
FROM alpine:3.22
RUN apk add --no-cache wrk curl
ENTRYPOINT ["wrk"]
