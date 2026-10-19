// Checks real responses against the schemas in the api-cp-caseadmin-case-urn-mapper OpenAPI spec,
// standing in for the Java service's generated CaseIdByCaseUrnApi interface.
import { readFileSync } from 'node:fs';
import { Ajv } from 'ajv';
import addFormatsModule from 'ajv-formats';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { parse } from 'yaml';
import { BACKEND_PATH, createTestApp, type ErrorBody } from './helpers/test-app.js';
import { StubBackend } from './helpers/stub-backend.js';

const addFormats = addFormatsModule as unknown as typeof addFormatsModule.default;
interface OpenApiSpec {
  paths: Record<string, Record<string, { operationId: string }>>;
  components: Record<string, unknown>;
}

const spec = parse(readFileSync(new URL('../openapi/openapi-spec.yml', import.meta.url), 'utf8')) as OpenApiSpec;
const ajv = new Ajv({ strict: false });
addFormats(ajv);
ajv.addSchema({ components: spec.components }, 'spec');
const validate = (schema: string, body: unknown) => {
  const ok = ajv.validate({ $ref: `spec#/components/schemas/${schema}` }, body);
  return ok ? null : ajv.errors;
};

const backend = new StubBackend();
let backendUrl: string;
beforeAll(async () => {
  backendUrl = await backend.start();
  backend.stub(`${BACKEND_PATH}?sourceId=CT98KRYCAP&targetType=CASE_FILE_ID`, {
    status: 200,
    body: { sourceId: 'CT98KRYCAP', targetId: '6c198796-08bb-4803-b456-fa0c29ca6021' },
  });
});
afterAll(() => backend.stop());

describe('OpenAPI contract', () => {
  it('serves the documented path and operation', () => {
    expect(spec.paths['/urnmapper/{case_urn}']?.get?.operationId).toBe('getCaseIdByCaseUrn');
  });

  it('200 response matches CaseMapperResponse', async () => {
    const { app } = createTestApp(backendUrl);
    const res = await app.inject('/urnmapper/CT98KRYCAP');
    expect(res.statusCode).toBe(200);
    expect(validate('CaseMapperResponse', res.json())).toBeNull();
    await app.close();
  });

  it('400 response matches ErrorResponse', async () => {
    const { app } = createTestApp(backendUrl);
    const res = await app.inject('/urnmapper/not-valid');
    expect(res.statusCode).toBe(400);
    // The Java service sends "error": null although the spec types it as string. The body is kept
    // identical to Java's, so only that one known deviation is excluded here.
    const { error, ...rest } = res.json<ErrorBody>();
    expect(error).toBeNull();
    expect(validate('ErrorResponse', rest)).toBeNull();
    await app.close();
  });
});
