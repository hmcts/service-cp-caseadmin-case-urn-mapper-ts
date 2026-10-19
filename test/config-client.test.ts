import { describe, expect, it } from 'vitest';
import { CaseUrnMapperClient } from '../src/client/case-urn-mapper-client.js';
import { loadConfig } from '../src/config.js';
import { createLogger } from '../src/logger.js';

describe('loadConfig', () => {
  it('uses the same defaults as application.yaml', () => {
    const config = loadConfig({});
    expect(config.port).toBe(4550);
    expect(config.backend).toMatchObject({
      url: 'http://localhost:8081',
      path: '/system-id-mapper-api/rest/systemid/mappings',
      cjscppuid: '00000000-0000-0000-0000-000000000000',
    });
  });

  it('fails fast on blank or malformed settings', () => {
    expect(() => loadConfig({ CP_BACKEND_URL: ' ' })).toThrow('CP_BACKEND_URL must not be blank');
    expect(() => loadConfig({ CJSCPPUID: '' })).toThrow('CJSCPPUID must not be blank');
    expect(() => loadConfig({ CP_BACKEND_URL: 'not a url' })).toThrow();
    expect(() => loadConfig({ SERVER_PORT: 'abc' })).toThrow('Invalid port');
    expect(() => loadConfig({ SERVER_PORT: '' })).toThrow('Invalid port');
    expect(() => loadConfig({ SERVER_PORT: '70000' })).toThrow('Invalid port');
  });
});

describe('CaseUrnMapperClient.buildCaseUrnMapperUrl', () => {
  const build = (url: string, path = '/system-id-mapper-api/rest/systemid/mappings') =>
    new CaseUrnMapperClient(
      { url, path, cjscppuid: 'x', timeoutMs: 1000 },
      createLogger('silent'),
    ).buildCaseUrnMapperUrl('SOURCE1234');

  it('builds the backend URL', () => {
    expect(build('http://mock-server')).toBe(
      'http://mock-server/system-id-mapper-api/rest/systemid/mappings?sourceId=SOURCE1234&targetType=CASE_FILE_ID',
    );
  });

  it('handles trailing slashes and base paths', () => {
    expect(build('http://mock-server/', 'mappings')).toBe(
      'http://mock-server/mappings?sourceId=SOURCE1234&targetType=CASE_FILE_ID',
    );
    expect(build('http://mock-server/base/', '/mappings')).toBe(
      'http://mock-server/base/mappings?sourceId=SOURCE1234&targetType=CASE_FILE_ID',
    );
  });
});
