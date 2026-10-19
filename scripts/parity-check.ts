// Sends the same requests to the Java and TypeScript services and compares status, content type
// and body (ignoring timestamp and traceId, which differ per request).
//
//   JAVA_URL=http://localhost:4551 TS_URL=http://localhost:4552 npm run parity
const JAVA_URL = process.env.JAVA_URL ?? 'http://localhost:4551';
const TS_URL = process.env.TS_URL ?? 'http://localhost:4552';

const paths = [
  '/',
  '/health',
  '/urnmapper/CT98KRYCAP',
  '/urnmapper/CT98KRYCAP?refresh=true',
  '/urnmapper/CT98KRYCAP?refresh=false',
  '/urnmapper/CT98KRYCAP?refresh=TRUE',
  '/urnmapper/CT98KRYCAP?refresh=yes',
  '/urnmapper/CT98KRYCAP?refresh=',
  '/urnmapper/32D90374026-1',
  '/urnmapper/short-urn',
  `/urnmapper/${'A'.repeat(31)}`,
  '/urnmapper/32D90374026-',
  '/urnmapper/NONE%20ALPHANUM',
  '/urnmapper/%3Cscript%3E',
  '/urnmapper/',
  '/urnmapper',
  '/something-else',
  '/something-else?x=1',
];

interface Result {
  status: number;
  type: string;
  body: unknown;
}

async function call(base: string, path: string): Promise<Result> {
  const res = await fetch(base + path);
  const type = (res.headers.get('content-type') ?? '').split(';')[0]!.trim();
  const text = await res.text();
  let body: unknown = text;
  if (type.includes('json')) {
    const json = JSON.parse(text) as unknown;
    if (json && typeof json === 'object') {
      // Java's health endpoint also lists component details; compare only the overall status.
      const { timestamp: _timestamp, traceId: _traceId, ...rest } = json as Record<string, unknown>;
      body = path === '/health' ? { status: rest.status } : rest;
    }
  }
  return { status: res.status, type, body };
}

let failures = 0;
for (const path of paths) {
  const [java, ts] = await Promise.all([call(JAVA_URL, path), call(TS_URL, path)]);
  const same = JSON.stringify(java) === JSON.stringify(ts);
  if (!same) failures++;
  console.log(`${same ? 'MATCH ' : 'DIFFER'}  ${path}`);
  if (!same) {
    console.log(`   java: ${JSON.stringify(java)}`);
    console.log(`   ts:   ${JSON.stringify(ts)}`);
  }
}
console.log(`\n${paths.length - failures}/${paths.length} responses match`);
process.exit(failures ? 1 : 0);
