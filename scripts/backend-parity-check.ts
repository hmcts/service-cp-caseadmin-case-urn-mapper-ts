// Stubs a range of backend replies in WireMock, sends the same lookup to the Java and TypeScript
// services, and compares status, content type and body (ignoring timestamp and traceId). A reply that
// matches except for the error message is counted separately (MESSAGE): the ms05-review branch
// returns a status text where Java returns the exception detail. It also
// reports, for a redirect to another host, whether each service resent the CJSCPPUID header there.
//
// Both services must use the same WireMock as their backend, under the same URL (error messages
// include it), and WireMock must also answer on a second host name for the cross-origin redirect:
//
//   WIREMOCK_ADMIN=http://localhost:18080 OTHER_ORIGIN=http://urn-other:8080 \
//   JAVA_URL=http://localhost:14551 TS_URL=http://localhost:14552 npm run parity:backend
//
// Each case uses its own URN and refresh=true, so nothing is served from either cache.
import { boundaryCreatedAtCases, recordedCreatedAtCases } from './created-at-cases.js';

const WIREMOCK_ADMIN = process.env.WIREMOCK_ADMIN ?? 'http://localhost:18080';
const OTHER_ORIGIN = process.env.OTHER_ORIGIN ?? 'http://urn-other:8080';
const JAVA_URL = process.env.JAVA_URL ?? 'http://localhost:4551';
const TS_URL = process.env.TS_URL ?? 'http://localhost:4552';
const BACKEND_PATH = '/system-id-mapper-api/rest/systemid/mappings';
const CASE_ID = '6c198796-08bb-4803-b456-fa0c29ca6021';

interface StubResponse {
  status?: number;
  body?: string;
  headers?: Record<string, string>;
  fault?: string;
}
interface Case {
  name: string;
  response: StubResponse;
}

const json = (body: unknown, status = 200): StubResponse => ({
  status,
  body: typeof body === 'string' ? body : JSON.stringify(body),
  headers: { 'Content-Type': 'application/json' },
});
const mapping = (fields: Record<string, unknown>) => json({ sourceId: 'X', targetId: CASE_ID, ...fields });

const cases: Case[] = [
  { name: 'valid mapping', response: mapping({}) },
  { name: 'sourceId missing (caseUrn null)', response: json({ targetId: CASE_ID }) },
  { name: 'sourceId null', response: json({ sourceId: null, targetId: CASE_ID }) },
  { name: 'sourceId number 1.50', response: json(`{"sourceId":1.50,"targetId":"${CASE_ID}"}`) },
  { name: 'sourceId boolean', response: mapping({ sourceId: true }) },
  { name: 'sourceId object', response: mapping({ sourceId: { a: 1 } }) },
  { name: 'sourceId array', response: mapping({ sourceId: ['a'] }) },
  { name: 'targetId missing', response: json({ sourceId: 'X' }) },
  { name: 'targetId null', response: json({ sourceId: 'X', targetId: null }) },
  { name: 'targetId number', response: mapping({ targetId: 42 }) },
  { name: 'targetId object', response: mapping({ targetId: {} }) },
  { name: 'targetId array', response: mapping({ targetId: [] }) },
  { name: 'targetId upper case', response: mapping({ targetId: CASE_ID.toUpperCase() }) },
  { name: 'targetId not a UUID', response: mapping({ targetId: 'not-a-uuid' }) },
  { name: 'mappingId object', response: mapping({ mappingId: { a: 1 } }) },
  { name: 'sourceType array', response: mapping({ sourceType: [1] }) },
  { name: 'unknown field object', response: mapping({ extra: { a: [1] } }) },
  ...[...recordedCreatedAtCases, ...boundaryCreatedAtCases].map(([name, value]) => ({
    name,
    response: json(`{"sourceId":"X","targetId":"${CASE_ID}","createdAt":${value}}`),
  })),
  { name: 'body array', response: json([]) },
  { name: 'body null', response: json('null') },
  { name: 'body number', response: json('42') },
  { name: 'body string', response: json('"x"') },
  { name: 'body not JSON', response: json('hello') },
  { name: 'body empty', response: json('') },
  { name: 'HTML page', response: { status: 200, body: '<html></html>', headers: { 'Content-Type': 'text/html' } } },
  { name: 'backend 404', response: json({ error: 'not found' }, 404) },
  { name: 'backend 500', response: json('boom', 500) },
  { name: 'backend 503 no body', response: { status: 503 } },
  { name: 'backend connection reset', response: { fault: 'CONNECTION_RESET_BY_PEER' } },
  { name: 'backend garbage', response: { fault: 'RANDOM_DATA_THEN_CLOSE' } },
];

async function admin(path: string, init?: RequestInit): Promise<Response> {
  const res = await fetch(WIREMOCK_ADMIN + path, init);
  if (!res.ok) throw new Error(`WireMock ${path}: ${res.status} ${await res.text()}`);
  return res;
}

async function stub(sourceId: string, response: StubResponse, urlPath = BACKEND_PATH) {
  await admin('/__admin/mappings', {
    method: 'POST',
    body: JSON.stringify({
      priority: 1,
      request: { method: 'GET', urlPath, queryParameters: { sourceId: { equalTo: sourceId } } },
      response,
      metadata: { parity: true },
    }),
  });
}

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
    const parsed = JSON.parse(text) as unknown;
    if (parsed && typeof parsed === 'object') {
      const { timestamp: _timestamp, traceId: _traceId, ...rest } = parsed as Record<string, unknown>;
      body = rest;
    }
  }
  return { status: res.status, type, body };
}

await admin('/__admin/mappings/remove-by-metadata', {
  method: 'POST',
  body: JSON.stringify({ matchesJsonPath: '$.parity' }),
});

const withoutMessage = (result: Result): Result =>
  result.body && typeof result.body === 'object' ? { ...result, body: { ...result.body, message: undefined } } : result;

let failures = 0;
const differing: string[] = [];
const messageOnly: string[] = [];
for (const [index, { name, response }] of cases.entries()) {
  const urn = `PARITY${String(index).padStart(3, '0')}`;
  await stub(urn, response);
  const path = `/urnmapper/${urn}?refresh=true`;
  const [java, ts] = await Promise.all([call(JAVA_URL, path), call(TS_URL, path)]);
  const same = JSON.stringify(java) === JSON.stringify(ts);
  const sameButMessage = !same && JSON.stringify(withoutMessage(java)) === JSON.stringify(withoutMessage(ts));
  if (!same) failures++;
  if (sameButMessage) messageOnly.push(name);
  else if (!same) differing.push(name);
  console.log(`${same ? 'MATCH  ' : sameButMessage ? 'MESSAGE' : 'DIFFER '}  ${name}`);
  if (!same || process.env.VERBOSE) {
    console.log(`   java: ${JSON.stringify(java)}`);
    console.log(`   ts:   ${JSON.stringify(ts)}`);
  }
}

// Cross-origin redirect: the backend redirects to another host. Which services resend CJSCPPUID?
const redirectPath = '/elsewhere/mappings';
for (const [label, base] of [
  ['java', JAVA_URL],
  ['ts', TS_URL],
] as const) {
  const urn = `REDIRECT${label.toUpperCase()}`;
  await stub(urn, {
    status: 302,
    headers: { Location: `${OTHER_ORIGIN}${redirectPath}?sourceId=${urn}&targetType=CASE_FILE_ID` },
  });
  await stub(urn, mapping({ sourceId: urn }), redirectPath);
  await admin('/__admin/requests', { method: 'DELETE' });
  const result = await call(base, `/urnmapper/${urn}?refresh=true`);
  const journal = (await (await admin('/__admin/requests')).json()) as {
    requests: { request: { url: string; headers: Record<string, string> } }[];
  };
  const hit = journal.requests.find((r) => r.request.url.startsWith(redirectPath));
  const forwarded = hit ? Object.keys(hit.request.headers).some((h) => h.toLowerCase() === 'cjscppuid') : undefined;
  console.log(
    `REDIRECT ${label}: status ${result.status}, other host ${hit ? 'called' : 'not called'}` +
      (hit ? `, CJSCPPUID ${forwarded ? 'resent' : 'not sent'}` : ''),
  );
}

console.log(
  `\n${cases.length - failures}/${cases.length} backend replies match; ` +
    `${messageOnly.length} differ only in the error message; ${differing.length} differ otherwise`,
);
if (messageOnly.length) console.log(`Message only: ${messageOnly.join('; ')}`);
if (differing.length) console.log(`Differ: ${differing.join('; ')}`);
process.exit(failures ? 1 : 0);
