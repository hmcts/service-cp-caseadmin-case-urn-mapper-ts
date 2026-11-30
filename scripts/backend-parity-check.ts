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
const createdAt = (value: unknown) => mapping({ createdAt: value });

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
  { name: 'createdAt Z', response: createdAt('2025-01-01T00:00:00Z') },
  { name: 'createdAt +01:00', response: createdAt('2025-01-01T00:00:00+01:00') },
  { name: 'createdAt +0100', response: createdAt('2025-01-01T00:00:00+0100') },
  { name: 'createdAt +01', response: createdAt('2025-01-01T00:00:00+01') },
  { name: 'createdAt no seconds', response: createdAt('2025-01-01T00:00Z') },
  { name: 'createdAt 9 fraction digits', response: createdAt('2025-01-01T00:00:00.123456789Z') },
  { name: 'createdAt 10 fraction digits', response: createdAt('2025-01-01T00:00:00.1234567891Z') },
  { name: 'createdAt lower-case t and z', response: createdAt('2025-01-01t00:00:00z') },
  { name: 'createdAt 2024-02-29 (leap year)', response: createdAt('2024-02-29T00:00:00Z') },
  { name: 'createdAt 2025-02-29', response: createdAt('2025-02-29T00:00:00Z') },
  { name: 'createdAt 2026-02-30', response: createdAt('2026-02-30T00:00:00Z') },
  { name: 'createdAt 2025-04-31', response: createdAt('2025-04-31T00:00:00Z') },
  { name: 'createdAt 1900-02-29', response: createdAt('1900-02-29T00:00:00Z') },
  { name: 'createdAt 2000-02-29', response: createdAt('2000-02-29T00:00:00Z') },
  { name: 'createdAt month 13', response: createdAt('2025-13-01T00:00:00Z') },
  { name: 'createdAt day 00', response: createdAt('2025-01-00T00:00:00Z') },
  { name: 'createdAt hour 24', response: createdAt('2025-01-01T24:00:00Z') },
  { name: 'createdAt minute 60', response: createdAt('2025-01-01T00:60:00Z') },
  { name: 'createdAt 23:59:60 (leap second)', response: createdAt('2025-06-30T23:59:60Z') },
  { name: 'createdAt 00:00:60', response: createdAt('2025-01-01T00:00:60Z') },
  { name: 'createdAt offset +18:00', response: createdAt('2025-01-01T00:00:00+18:00') },
  { name: 'createdAt offset +19:00', response: createdAt('2025-01-01T00:00:00+19:00') },
  { name: 'createdAt offset +01:60', response: createdAt('2025-01-01T00:00:00+01:60') },
  { name: 'createdAt 24:00:00', response: createdAt('2025-01-01T24:00:00Z') },
  { name: 'createdAt 24:00:01', response: createdAt('2025-01-01T24:00:01Z') },
  { name: 'createdAt 2025-01-01T23:59:60 (not a leap second day)', response: createdAt('2025-01-01T23:59:60Z') },
  { name: 'createdAt 23:58:60', response: createdAt('2025-01-01T23:58:60Z') },
  { name: 'createdAt offset +18:01', response: createdAt('2025-01-01T00:00:00+18:01') },
  { name: 'createdAt offset -18:00', response: createdAt('2025-01-01T00:00:00-18:00') },
  { name: 'createdAt offset +01:00:30', response: createdAt('2025-01-01T00:00:00+01:00:30') },
  { name: 'createdAt offset +010030', response: createdAt('2025-01-01T00:00:00+010030') },
  { name: 'createdAt offset -00:00', response: createdAt('2025-01-01T00:00:00-00:00') },
  { name: 'createdAt offset +1:00', response: createdAt('2025-01-01T00:00:00+1:00') },
  { name: 'createdAt lower-case offset z with +', response: createdAt('2025-01-01T00:00:00z') },
  { name: 'createdAt fraction dot only', response: createdAt('2025-01-01T00:00:00.Z') },
  { name: 'createdAt comma fraction', response: createdAt('2025-01-01T00:00:00,5Z') },
  { name: 'createdAt year 0000', response: createdAt('0000-01-01T00:00:00Z') },
  { name: 'createdAt year -0001', response: createdAt('-0001-01-01T00:00:00Z') },
  { name: 'createdAt year +10000', response: createdAt('+10000-01-01T00:00:00Z') },
  { name: 'createdAt year 10000 no sign', response: createdAt('10000-01-01T00:00:00Z') },
  { name: 'createdAt year +2025', response: createdAt('+2025-01-01T00:00:00Z') },
  { name: 'createdAt surrounding spaces', response: createdAt(' 2025-01-01T00:00:00Z ') },
  { name: 'createdAt whitespace only', response: createdAt('   ') },
  { name: 'createdAt negative numeric string', response: createdAt('-5') },
  { name: 'createdAt decimal numeric string', response: createdAt('1700000000.5') },
  { name: 'createdAt huge numeric string', response: createdAt('99999999999999999999999') },
  { name: 'createdAt 1-digit month', response: createdAt('2025-1-01T00:00:00Z') },
  { name: 'createdAt space separator', response: createdAt('2025-01-01 00:00:00Z') },
  { name: 'createdAt with zone id', response: createdAt('2025-01-01T00:00:00Z[UTC]') },
  { name: 'createdAt date only', response: createdAt('2025-01-01') },
  { name: 'createdAt no zone', response: createdAt('2025-01-01T00:00:00') },
  { name: 'createdAt empty string', response: createdAt('') },
  { name: 'createdAt numeric string', response: createdAt('1700000000') },
  { name: 'createdAt epoch number', response: createdAt(1700000000) },
  {
    name: 'createdAt epoch decimal',
    response: json(`{"sourceId":"X","targetId":"${CASE_ID}","createdAt":1700000000.5}`),
  },
  {
    name: 'createdAt max instant number',
    response: json(`{"sourceId":"X","targetId":"${CASE_ID}","createdAt":31556889864403199}`),
  },
  {
    name: 'createdAt past max instant number',
    response: json(`{"sourceId":"X","targetId":"${CASE_ID}","createdAt":31556889864403200}`),
  },
  {
    name: 'createdAt min instant number',
    response: json(`{"sourceId":"X","targetId":"${CASE_ID}","createdAt":-31557014167219200}`),
  },
  {
    name: 'createdAt past min instant number',
    response: json(`{"sourceId":"X","targetId":"${CASE_ID}","createdAt":-31557014167219201}`),
  },
  {
    name: 'createdAt number beyond long',
    response: json(`{"sourceId":"X","targetId":"${CASE_ID}","createdAt":99999999999999999999}`),
  },
  { name: 'createdAt exponent number', response: json(`{"sourceId":"X","targetId":"${CASE_ID}","createdAt":1.7e9}`) },
  {
    name: 'createdAt huge exponent number',
    response: json(`{"sourceId":"X","targetId":"${CASE_ID}","createdAt":1e30}`),
  },
  {
    name: 'createdAt negative decimal number',
    response: json(`{"sourceId":"X","targetId":"${CASE_ID}","createdAt":-1.5}`),
  },
  { name: 'createdAt max instant string', response: createdAt('31556889864403199') },
  { name: 'createdAt past max instant string', response: createdAt('31556889864403200') },
  { name: 'createdAt +1000000000 year', response: createdAt('+1000000000-12-31T23:59:59Z') },
  { name: 'createdAt +1000000001 year', response: createdAt('+1000000001-01-01T00:00:00Z') },
  { name: 'createdAt 24:00:00.000', response: createdAt('2025-01-01T24:00:00.000Z') },
  { name: 'createdAt 24:00:00 on 31 Dec', response: createdAt('2025-12-31T24:00:00Z') },
  { name: 'createdAt numeric string with plus', response: createdAt('+5') },
  { name: 'createdAt numeric string dot only', response: createdAt('5.') },
  { name: 'createdAt numeric string leading dot', response: createdAt('.5') },
  { name: 'createdAt exponent string', response: createdAt('1e5') },
  { name: 'createdAt sign only', response: createdAt('-') },
  { name: 'createdAt dot only string', response: createdAt('.') },
  { name: 'createdAt two dots', response: createdAt('5.5.5') },
  { name: 'createdAt two signs', response: createdAt('+-5') },
  { name: 'createdAt inner sign', response: createdAt('5-5') },
  { name: 'createdAt offset +0000', response: createdAt('2025-01-01T00:00:00+0000') },
  { name: 'createdAt offset -0000', response: createdAt('2025-01-01T00:00:00-0000') },
  { name: 'createdAt offset +00', response: createdAt('2025-01-01T00:00:00+00') },
  { name: 'createdAt offset +00:00', response: createdAt('2025-01-01T00:00:00+00:00') },
  { name: 'createdAt offset +00:00:00', response: createdAt('2025-01-01T00:00:00+00:00:00') },
  { name: 'createdAt fraction and +0000', response: createdAt('2025-01-01T00:00:00.5+0000') },
  { name: 'createdAt not a date', response: createdAt('not-a-date') },
  { name: 'createdAt boolean', response: createdAt(true) },
  { name: 'createdAt object', response: createdAt({}) },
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
