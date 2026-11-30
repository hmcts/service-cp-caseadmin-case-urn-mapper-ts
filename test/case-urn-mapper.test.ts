// Ports CaseUrnMapperControllerIntegrationTest, ValidationIntegrationTest, CaseUrnMapperControllerTest
// and CaseUrnMapperClientTest from the Java service.
import type { FastifyInstance } from 'fastify';
import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';
import { BACKEND_PATH, CJSCPPUID, createTestApp, type CaseMapperResponse, type ErrorBody } from './helpers/test-app.js';
import { StubBackend } from './helpers/stub-backend.js';

const CASE_URN = 'CIK2JQKECS';
const CASE_ID = 'f552dee6-f092-415b-839c-5e5b5f46635e';
const INVALID_URN_MESSAGE = 'Case urn must be between 1 and 30 alphanumerics';

const backend = new StubBackend();
let backendUrl: string;
let app: FastifyInstance;
let logs: Record<string, unknown>[];

const backendQuery = (urn: string) => `${BACKEND_PATH}?sourceId=${urn}&targetType=CASE_FILE_ID`;
const stubMapping = (sourceId: string, targetId: string) =>
  backend.stub(backendQuery(sourceId), { status: 200, body: { sourceId, targetId } });
const get = (url: string, headers: Record<string, string> = {}) => app.inject({ method: 'GET', url, headers });
// The detail of an error the caller only sees as a status text, as logged by the error handler.
const loggedError = (from = logs) =>
  (from.find((l) => l.logger_name === 'GlobalExceptionHandler')?.err as { message: string } | undefined)?.message;

beforeAll(async () => {
  backendUrl = await backend.start();
});
afterAll(() => backend.stop());
beforeEach(() => {
  // Fresh app per test so the in-memory cache starts empty.
  ({ app, logs } = createTestApp(backendUrl));
});
afterEach(async () => {
  backend.reset();
  await app.close();
});

describe('GET /urnmapper/:case_urn', () => {
  it('refresh=false returns the mapping', async () => {
    stubMapping(CASE_URN, CASE_ID);
    const res = await get(`/urnmapper/${CASE_URN}?refresh=false`);
    expect(res.statusCode).toBe(200);
    expect(res.headers['content-type']).toContain('application/json');
    expect(res.json()).toEqual({ caseId: CASE_ID, caseUrn: CASE_URN });
  });

  it('refresh=true returns the mapping', async () => {
    stubMapping(CASE_URN, CASE_ID);
    const res = await get(`/urnmapper/${CASE_URN}?refresh=true`);
    expect(res.statusCode).toBe(200);
    expect(res.json()).toEqual({ caseId: CASE_ID, caseUrn: CASE_URN });
  });

  it('refresh=false returns the cached value even when the backend changes', async () => {
    stubMapping(CASE_URN, CASE_ID);
    expect((await get(`/urnmapper/${CASE_URN}?refresh=false`)).json<CaseMapperResponse>().caseId).toBe(CASE_ID);

    stubMapping(CASE_URN, 'cccccccc-0000-0000-0000-000000000003');
    expect((await get(`/urnmapper/${CASE_URN}?refresh=false`)).json<CaseMapperResponse>().caseId).toBe(CASE_ID);
    expect(backend.requests).toHaveLength(1);
  });

  it('refresh defaults to false (cached)', async () => {
    stubMapping(CASE_URN, CASE_ID);
    await get(`/urnmapper/${CASE_URN}`);
    await get(`/urnmapper/${CASE_URN}`);
    expect(backend.requests).toHaveLength(1);
  });

  it('refresh=true fetches the new value and updates the cache', async () => {
    const origId = 'aaaaaaaa-0000-0000-0000-000000000001';
    const changedId = 'bbbbbbbb-0000-0000-0000-000000000002';
    stubMapping('DAAA123123', origId);
    expect((await get('/urnmapper/DAAA123123?refresh=false')).json<CaseMapperResponse>().caseId).toBe(origId);

    stubMapping('DAAA123123', changedId);
    expect((await get('/urnmapper/DAAA123123?refresh=true')).json<CaseMapperResponse>().caseId).toBe(changedId);
    // ...and the refreshed value is what later cached reads return
    expect((await get('/urnmapper/DAAA123123')).json<CaseMapperResponse>().caseId).toBe(changedId);
  });

  it('sends the expected request to the backend', async () => {
    stubMapping('SOURCE1234', CASE_ID);
    await get('/urnmapper/SOURCE1234');
    expect(backend.requests).toHaveLength(1);
    const [request] = backend.requests;
    expect(request!.url).toBe(`${BACKEND_PATH}?sourceId=SOURCE1234&targetType=CASE_FILE_ID`);
    expect(request!.headers.accept).toBe('application/vnd.systemid.mapping+json');
    expect(request!.headers.cjscppuid).toBe(CJSCPPUID);
  });

  it('returns caseUrn from the backend sourceId and lower-cases caseId', async () => {
    backend.stub(backendQuery(CASE_URN), {
      status: 200,
      body: { sourceId: 'FROM-BACKEND', targetId: 'F552DEE6-F092-415B-839C-5E5B5F46635E', mappingId: 'x' },
    });
    expect((await get(`/urnmapper/${CASE_URN}`)).json()).toEqual({ caseId: CASE_ID, caseUrn: 'FROM-BACKEND' });
  });

  it('returns caseUrn null when the backend omits sourceId, as the Java service does', async () => {
    backend.stub(backendQuery(CASE_URN), { status: 200, body: { targetId: CASE_ID } });
    expect((await get(`/urnmapper/${CASE_URN}`)).body).toBe(`{"caseId":"${CASE_ID}","caseUrn":null}`);
  });

  it('passes a backend 404 through as 404', async () => {
    backend.stub(backendQuery(CASE_URN), { status: 404 });
    const res = await get(`/urnmapper/${CASE_URN}?refresh=true`);
    expect(res.statusCode).toBe(404);
    expect(res.json<ErrorBody>().message).toBe('Not Found');
    expect(loggedError()).toBe(`404 Not Found on GET request for "${backendUrl}${BACKEND_PATH}": [no body]`);
  });

  it('passes a backend 500 through as 500', async () => {
    backend.stub(backendQuery(CASE_URN), { status: 500, body: { error: 'SSL certificate error' } });
    const res = await get(`/urnmapper/${CASE_URN}?refresh=true`);
    expect(res.statusCode).toBe(500);
    expect(res.json<ErrorBody>().message).toBe('Internal Server Error');
    expect(loggedError()).toBe(
      `500 Internal Server Error on GET request for "${backendUrl}${BACKEND_PATH}": "{"error":"SSL certificate error"}"`,
    );
  });

  it('does not cache failures', async () => {
    backend.stub(backendQuery(CASE_URN), { status: 500 });
    expect((await get(`/urnmapper/${CASE_URN}`)).statusCode).toBe(500);
    stubMapping(CASE_URN, CASE_ID);
    expect((await get(`/urnmapper/${CASE_URN}`)).statusCode).toBe(200);
  });

  it('a slow lookup does not overwrite a newer refresh in the cache', async () => {
    const OLD_ID = 'aaaaaaaa-0000-0000-0000-000000000001';
    const NEW_ID = 'bbbbbbbb-0000-0000-0000-000000000002';
    backend.stub(backendQuery(CASE_URN), { status: 200, body: { sourceId: CASE_URN, targetId: OLD_ID }, delayMs: 300 });
    const slow = get(`/urnmapper/${CASE_URN}?refresh=false`);
    await vi.waitFor(() => expect(backend.requests).toHaveLength(1));

    stubMapping(CASE_URN, NEW_ID);
    expect((await get(`/urnmapper/${CASE_URN}?refresh=true`)).json<CaseMapperResponse>().caseId).toBe(NEW_ID);
    // The slow lookup completes last; its caller still gets the value it fetched.
    expect((await slow).json<CaseMapperResponse>().caseId).toBe(OLD_ID);

    expect((await get(`/urnmapper/${CASE_URN}?refresh=false`)).json<CaseMapperResponse>().caseId).toBe(NEW_ID);
    expect(backend.requests).toHaveLength(2);
  });

  it.each<[string, string, string | null]>([
    ['a number', '123', '123'],
    ['a decimal, keeping its source text', '1.50', '1.50'],
    ['a boolean', 'true', 'true'],
    ['null', 'null', null],
  ])('reads a sourceId that is %s as Jackson does', async (_name, sourceId, caseUrn) => {
    backend.stub(backendQuery(CASE_URN), { status: 200, body: `{"sourceId":${sourceId},"targetId":"${CASE_ID}"}` });
    const res = await get(`/urnmapper/${CASE_URN}`);
    expect(res.statusCode).toBe(200);
    expect(res.json()).toEqual({ caseId: CASE_ID, caseUrn });
  });

  it.each<[string, unknown]>([
    ['sourceId is an object', { sourceId: { a: 1 }, targetId: CASE_ID }],
    ['sourceId is an array', { sourceId: ['x'], targetId: CASE_ID }],
    ['targetId is an object', { sourceId: CASE_URN, targetId: { a: 1 } }],
    ['another mapped field is an object', { sourceId: CASE_URN, targetId: CASE_ID, mappingId: {} }],
    ['createdAt is not an instant', { sourceId: CASE_URN, targetId: CASE_ID, createdAt: '2024-01-01' }],
    [
      'createdAt is 29 February in a common year',
      { sourceId: CASE_URN, targetId: CASE_ID, createdAt: '2025-02-29T00:00:00Z' },
    ],
    ['createdAt is 30 February', { sourceId: CASE_URN, targetId: CASE_ID, createdAt: '2026-02-30T00:00:00Z' }],
    [
      'createdAt has an offset beyond 18 hours',
      { sourceId: CASE_URN, targetId: CASE_ID, createdAt: '2025-01-01T00:00:00+19:00' },
    ],
    [
      'createdAt is an epoch number beyond Instant.MAX',
      `{"sourceId":"${CASE_URN}","targetId":"${CASE_ID}","createdAt":1e30}`,
    ],
    ['the body is an array', [1]],
    ['the body is not JSON', '{"sourceId":'],
  ])('returns 500 when %s, as the Java client does', async (_name, body) => {
    backend.stub(backendQuery(CASE_URN), { status: 200, body });
    const res = await get(`/urnmapper/${CASE_URN}`);
    expect(res.statusCode).toBe(500);
    expect(res.json<ErrorBody>().message).toBe('Internal Server Error');
    expect(loggedError()).toBe(
      'Error while extracting response for type [class uk.gov.hmcts.cp.client.UrnMapperResponse] and content type [application/json]',
    );
  });

  it.each([
    ['a leap day', '"2024-02-29T00:00:00Z"'],
    ['a leap second', '"2025-06-30T23:59:60Z"'],
    ['an empty string, read as null', '""'],
    ['epoch seconds in a string', '"1700000000"'],
    ['epoch seconds', '1700000000.5'],
  ])('accepts a createdAt that is %s, as Jackson does', async (_name, createdAt) => {
    backend.stub(backendQuery(CASE_URN), {
      status: 200,
      body: `{"sourceId":"${CASE_URN}","targetId":"${CASE_ID}","createdAt":${createdAt}}`,
    });
    expect((await get(`/urnmapper/${CASE_URN}`)).statusCode).toBe(200);
  });

  it('returns 500 when the backend returns an invalid UUID', async () => {
    stubMapping(CASE_URN, 'not-a-uuid');
    const res = await get(`/urnmapper/${CASE_URN}`);
    expect(res.statusCode).toBe(500);
    expect(res.json<ErrorBody>().message).toBe('Internal Server Error');
    expect(loggedError()).toBe('Invalid UUID string: not-a-uuid');
  });

  it('returns 500 when the backend is unreachable', async () => {
    const unreachable = createTestApp('http://127.0.0.1:1');
    const res = await unreachable.app.inject({ method: 'GET', url: `/urnmapper/${CASE_URN}` });
    expect(res.statusCode).toBe(500);
    // The caller no longer sees the backend URL, the case URN in its query or the network error.
    expect(res.json<ErrorBody>().message).toBe('Internal Server Error');
    expect(res.body).not.toContain('127.0.0.1');
    expect(loggedError(unreachable.logs)).toContain('I/O error on GET request for "http://127.0.0.1:1');
    await unreachable.app.close();
  });

  it('bounds the whole backend call, including redirects, by CP_BACKEND_TIMEOUT_MS', async () => {
    // Each hop answers well within the timeout, but together they exceed it.
    backend.stub(backendQuery(CASE_URN), { status: 302, headers: { Location: '/hop2' }, delayMs: 150 });
    backend.stub('/hop2', { status: 302, headers: { Location: '/hop3' }, delayMs: 150 });
    backend.stub('/hop3', { status: 200, body: { sourceId: CASE_URN, targetId: CASE_ID }, delayMs: 150 });
    const slow = createTestApp(backendUrl, { CP_BACKEND_TIMEOUT_MS: '300' });
    const res = await slow.app.inject({ method: 'GET', url: `/urnmapper/${CASE_URN}` });
    expect(res.statusCode).toBe(500);
    expect(loggedError(slow.logs)).toMatch(/timeout/i);
    await slow.app.close();
  });

  it('returns 500 when the backend does not answer within CP_BACKEND_TIMEOUT_MS', async () => {
    backend.stub(backendQuery(CASE_URN), {
      status: 200,
      body: { sourceId: CASE_URN, targetId: CASE_ID },
      delayMs: 5000,
    });
    const slow = createTestApp(backendUrl, { CP_BACKEND_TIMEOUT_MS: '100' });
    const res = await slow.app.inject({ method: 'GET', url: `/urnmapper/${CASE_URN}` });
    expect(res.statusCode).toBe(500);
    expect(res.json<ErrorBody>().message).toBe('Internal Server Error');
    expect(loggedError(slow.logs)).toContain('I/O error on GET request for');
    expect(loggedError(slow.logs)).toMatch(/timeout/i);
    await slow.app.close();
  });

  it('follows backend redirects, as the Java client does', async () => {
    backend.stub(backendQuery(CASE_URN), { status: 302, headers: { location: '/moved' } });
    backend.stub('/moved', { status: 200, body: { sourceId: CASE_URN, targetId: CASE_ID } });
    const res = await get(`/urnmapper/${CASE_URN}?refresh=true`);
    expect(res.statusCode).toBe(200);
    expect(res.json()).toEqual({ caseUrn: CASE_URN, caseId: CASE_ID });
  });

  it('does not follow a redirect to another origin, so CJSCPPUID stays with the backend', async () => {
    const other = new StubBackend();
    const otherUrl = await other.start();
    other.stub('/elsewhere', { status: 200, body: { sourceId: CASE_URN, targetId: CASE_ID } });
    backend.stub(backendQuery(CASE_URN), { status: 302, headers: { location: `${otherUrl}/elsewhere` } });
    const res = await get(`/urnmapper/${CASE_URN}?refresh=true`);
    await other.stop();
    expect(res.statusCode).toBe(500);
    expect(backend.requests).toHaveLength(1);
    expect(other.requests).toHaveLength(0);
    expect(loggedError()).toContain(`Redirect to another origin not followed: ${otherUrl}`);
  });

  it('gives up after 5 redirects', async () => {
    backend.stub(backendQuery(CASE_URN), { status: 307, headers: { location: '/r1' } });
    for (let hop = 1; hop <= 5; hop++) {
      backend.stub(`/r${hop}`, { status: 301, headers: { location: `/r${hop + 1}` } });
    }
    const res = await get(`/urnmapper/${CASE_URN}?refresh=true`);
    expect(res.statusCode).toBe(500);
    expect(backend.requests).toHaveLength(6);
    expect(loggedError()).toContain('More than 5 redirects');
  });

  it('accepts a hyphenated numeric suffix', async () => {
    stubMapping('32D90374026-1', CASE_ID);
    expect((await get('/urnmapper/32D90374026-1')).statusCode).toBe(200);
  });

  it.each([
    'short-urn',
    'A'.repeat(31),
    'NONEALPHANUM-',
    'NONEALPHANUM%20',
    'NONE%20ALPHANUM',
    '-1',
    '32D90374026-',
    '32D90374026-A',
    '%3Cscript%3E',
  ])('rejects invalid case urn %s with 400', async (urn) => {
    const res = await get(`/urnmapper/${urn}?refresh=true`);
    expect(res.statusCode).toBe(400);
    expect(res.json()).toMatchObject({ message: INVALID_URN_MESSAGE });
    expect(backend.requests).toHaveLength(0);
  });

  it('returns 404 for an empty case urn', async () => {
    const res = await get('/urnmapper/?refresh=true');
    expect(res.statusCode).toBe(404);
    expect(res.json<ErrorBody>().message).toBe('No endpoint GET /urnmapper/.');
  });

  it('accepts the same refresh values as Spring', async () => {
    stubMapping(CASE_URN, CASE_ID);
    for (const value of ['TRUE', 'yes', 'on', '1']) {
      await get(`/urnmapper/${CASE_URN}?refresh=${value}`);
    }
    expect(backend.requests).toHaveLength(4);
    for (const value of ['FALSE', 'no', 'off', '0', '']) {
      await get(`/urnmapper/${CASE_URN}?refresh=${value}`);
    }
    expect(backend.requests).toHaveLength(4);
  });

  it('returns 400 for an unparseable refresh value', async () => {
    const res = await get(`/urnmapper/${CASE_URN}?refresh=maybe`);
    expect(res.statusCode).toBe(400);
    expect(res.json<ErrorBody>().message).toBe('Invalid boolean value for refresh: maybe');
  });
});

describe('unknown routes', () => {
  it('returns 404 with the Spring-style message', async () => {
    const res = await get('/something-else');
    expect(res.statusCode).toBe(404);
    expect(res.json<ErrorBody>().message).toBe('No endpoint GET /something-else.');
  });
});

describe('error response body', () => {
  it('keeps the detail of a server error in the log, under the traceId the caller gets', async () => {
    backend.stub(backendQuery(CASE_URN), { status: 503, body: 'internal detail' });
    const res = await get(`/urnmapper/${CASE_URN}`);
    expect(res.statusCode).toBe(503);
    const body = res.json<ErrorBody>();
    expect(body.message).toBe('Service Unavailable');
    expect(res.body).not.toContain('internal detail');
    const line = logs.find((l) => l.logger_name === 'GlobalExceptionHandler')!;
    expect(line.traceId).toBe(body.traceId);
    expect((line.err as { message: string }).message).toContain('internal detail');
  });

  it('has the same keys, in the same order, as the Java service', async () => {
    const body = (await get('/urnmapper/bad-urn')).json<ErrorBody>();
    expect(Object.keys(body)).toEqual(['details', 'error', 'message', 'timestamp', 'traceId']);
    expect(body).toMatchObject({ details: {}, error: null });
    expect(new Date(String(body.timestamp)).toISOString()).toBe(body.timestamp);
    expect(body.traceId).toMatch(/^[0-9a-f]{32}$/);
  });

  it('uses the trace id from a W3C traceparent header', async () => {
    const traceparent = '00-4bf92f3577b34da6a3ce929d0e0e4736-00f067aa0ba902b7-01';
    const body = (await get('/urnmapper/bad-urn', { traceparent })).json<ErrorBody>();
    expect(body.traceId).toBe('4bf92f3577b34da6a3ce929d0e0e4736');
  });
});
