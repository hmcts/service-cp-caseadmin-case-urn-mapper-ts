#!/usr/bin/env bash
# Compares the TypeScript createdAt reader with the Java service's own Jackson, directly (no HTTP):
# the service jar is taken from the Java image and InstantCompare.java runs on a JDK 25 container.
#   JAVA_IMAGE=urnmapper-java:latest scripts/instant-compare/run.sh > parity-results/<dir>/instant-compare.txt
set -euo pipefail
cd "$(dirname "$0")/../.."
JAVA_IMAGE=${JAVA_IMAGE:-urnmapper-java:latest}
JDK_IMAGE=${JDK_IMAGE:-eclipse-temurin:25-jdk}
work=$(mktemp -d)
trap 'rm -rf "$work"' EXIT

cid=$(docker create "$JAVA_IMAGE")
docker cp -q "$cid:/app/src-0.0.999.jar" "$work/service.jar"
docker rm "$cid" >/dev/null
mkdir "$work/jar" "$work/io"
(cd "$work/jar" && unzip -q ../service.jar)

npx tsx scripts/instant-compare/cases.ts "$work/io/cases.tsv"
docker run --rm --user "$(id -u):$(id -g)" \
  -v "$work/jar:/jar:ro" -v "$PWD/scripts/instant-compare:/src:ro" -v "$work/io:/io" \
  "$JDK_IMAGE" java -cp '/jar/BOOT-INF/classes:/jar/BOOT-INF/lib/*' /src/InstantCompare.java /io/cases.tsv /io/java.tsv \
  >"$work/io/java.log" 2>&1 || { cat "$work/io/java.log" >&2; exit 1; }
echo "# Java image $JAVA_IMAGE ($(docker image inspect -f '{{.Id}}' "$JAVA_IMAGE" | cut -c8-19)), JDK image $JDK_IMAGE"
npx tsx scripts/instant-compare/compare.ts "$work/io/java.tsv"
