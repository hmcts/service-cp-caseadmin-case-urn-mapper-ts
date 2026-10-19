import { Writable } from 'node:stream';
import { buildApp } from '../../src/app.js';
import { loadConfig } from '../../src/config.js';
import type { components } from '../../src/generated/api.js';
import { createLogger } from '../../src/logger.js';

export type CaseMapperResponse = components['schemas']['CaseMapperResponse'];
// As sent: "error" is null, although the spec types it as a string.
export type ErrorBody = Omit<components['schemas']['ErrorResponse'], 'error'> & { error: null };

export const BACKEND_PATH = '/system-id-mapper-api/rest/systemid/mappings';
export const CJSCPPUID = 'MOCK-CJSCPPUID';

// Builds the app against a given backend URL and captures every JSON log line.
export function createTestApp(backendUrl = 'http://127.0.0.1:1', env: NodeJS.ProcessEnv = {}) {
  const logs: Record<string, unknown>[] = [];
  const sink = new Writable({
    write(chunk: Buffer, _encoding, callback) {
      for (const line of chunk.toString().split('\n')) {
        if (line.trim()) logs.push(JSON.parse(line) as Record<string, unknown>);
      }
      callback();
    },
  });
  const config = loadConfig({ CP_BACKEND_URL: backendUrl, CJSCPPUID, APPLICATION_NAME: 'test-app', ...env });
  const app = buildApp({ config, logger: createLogger('info', sink) });
  return { app, logs };
}
