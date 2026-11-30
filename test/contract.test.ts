// Test-time contract checks: responses from the app, for each status the route can return, are
// validated against the schemas in openapi/openapi-spec.yml. Nothing validates responses at
// runtime. The negative cases show the validator does reject bodies that break the contract.
import { readFileSync } from 'node:fs';
import { Ajv } from 'ajv';
import addFormatsModule from 'ajv-formats';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { parse } from 'yaml';
import { BACKEND_PATH, createTestApp } from './helpers/test-app.js';
import { StubBackend } from './helpers/stub-backend.js';

const addFormats = addFormatsModule as unknown as typeof addFormatsModule.default;
interface Operation {
  operationId: string;
  responses: Record<string, { content: Record<string, { schema: { $ref: string } }> }>;
}
interface OpenApiSpec {
  paths: Record<string, Record<string, Operation>>;
  components: Record<string, unknown>;
}

const spec = parse(readFileSync(new URL('../openapi/openapi-spec.yml', import.meta.url), 'utf8')) as OpenApiSpec;
const operation = spec.paths['/urnmapper/{case_urn}']!.get!;
const ajv = new Ajv({ strict: false });
addFormats(ajv);
ajv.addSchema({ components: spec.components }, 'spec');
const validate = (schema: string, body: unknown) => {
  const ok = ajv.validate({ $ref: `spec#/components/schemas/${schema}` }, body);
  return ok ? null : ajv.errors;
};

// The schema the spec documents for a status on GET /urnmapper/{case_urn}, falling back to default.
function documentedSchema(status: number): string {
  const response = operation.responses[String(status)] ?? operation.responses.default;
  const ref = response?.content['application/json']?.schema.$ref;
  if (!ref) throw new Error(`Status ${status} is not documented`);
  return ref.split('/').pop()!;
}

const CASE_ID = '6c198796-08bb-4803-b456-fa0c29ca6021';
const backend = new StubBackend();
let backendUrl: string;
const stub = (urn: string, response: Parameters<StubBackend['stub']>[1]) =>
  backend.stub(`${BACKEND_PATH}?sourceId=${urn}&targetType=CASE_FILE_ID`, response);

beforeAll(async () => {
  backendUrl = await backend.start();
  stub('CT98KRYCAP', { status: 200, body: { sourceId: 'CT98KRYCAP', targetId: CASE_ID } });
  stub('NOSOURCEID', { status: 200, body: { targetId: CASE_ID } });
  stub('NOTFOUND', { status: 404 });
  stub('BACKEND500', { status: 500, body: 'boom' });
  stub('BACKEND503', { status: 503 });
  stub('MALFORMED', { status: 200, body: '[]' });
});
afterAll(() => backend.stop());

describe('OpenAPI contract (test-time checks)', () => {
  it('serves the documented path and operation', () => {
    expect(operation.operationId).toBe('getCaseIdByCaseUrn');
  });

  it.each([
    ['a mapping', '/urnmapper/CT98KRYCAP', 200],
    ['a mapping without sourceId (caseUrn null)', '/urnmapper/NOSOURCEID', 200],
    ['an invalid URN', '/urnmapper/not-valid', 400],
    ['an invalid refresh value', '/urnmapper/CT98KRYCAP?refresh=maybe', 400],
    ['a backend 404', '/urnmapper/NOTFOUND', 404],
    ['a backend 500', '/urnmapper/BACKEND500', 500],
    ['a malformed backend reply', '/urnmapper/MALFORMED', 500],
    ['a backend 503, passed through', '/urnmapper/BACKEND503', 503],
  ])('%s: the response matches the schema documented for its status', async (_name, url, status) => {
    const { app } = createTestApp(backendUrl);
    const res = await app.inject(url);
    expect(res.statusCode).toBe(status);
    expect(res.headers['content-type']).toContain('application/json');
    expect(validate(documentedSchema(status), res.json())).toBeNull();
    await app.close();
  });

  it('documents the nullable fields the service sends', async () => {
    const { app } = createTestApp(backendUrl);
    expect((await app.inject('/urnmapper/NOSOURCEID')).json()).toEqual({ caseId: CASE_ID, caseUrn: null });
    expect((await app.inject('/urnmapper/not-valid')).json()).toMatchObject({ error: null });
    await app.close();
  });

  it('an unknown route returns an ErrorResponse body', async () => {
    const { app } = createTestApp(backendUrl);
    const res = await app.inject('/something-else');
    expect(res.statusCode).toBe(404);
    expect(validate('ErrorResponse', res.json())).toBeNull();
    await app.close();
  });

  describe('the validator rejects bodies that break the contract', () => {
    it.each<[string, unknown]>([
      ['caseUrn missing', { caseId: CASE_ID }],
      ['caseUrn a number', { caseId: CASE_ID, caseUrn: 42 }],
      ['caseId not a UUID', { caseId: 'not-a-uuid', caseUrn: 'X' }],
      ['caseId null', { caseId: null, caseUrn: 'X' }],
    ])('CaseMapperResponse with %s', (_name, body) => {
      expect(validate('CaseMapperResponse', body)).not.toBeNull();
    });

    it.each<[string, unknown]>([
      ['error a number', { error: 1, message: 'x' }],
      ['message null', { error: null, message: null }],
      ['details not an object', { details: 'x' }],
      ['timestamp not a date-time', { timestamp: '2025-02-30' }],
    ])('ErrorResponse with %s', (_name, body) => {
      expect(validate('ErrorResponse', body)).not.toBeNull();
    });
  });
});
