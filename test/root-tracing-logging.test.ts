// Ports RootControllerIntegrationIntegrationTest, TracingIntegrationTest, TracingFilterTest
// and SpringLoggingIntegrationTest from the Java service.
import { afterEach, describe, expect, it } from 'vitest';
import { createTestApp } from './helpers/test-app.js';

let current: ReturnType<typeof createTestApp>;
const setup = () => (current = createTestApp());
afterEach(() => current.app.close());

describe('root and health', () => {
  it('GET / returns the welcome message', async () => {
    const { app } = setup();
    const res = await app.inject('/');
    expect(res.statusCode).toBe(200);
    expect(res.body).toBe('Welcome to service-cp-caseadmin-case-urn-mapper');
  });

  it.each(['/health', '/health/liveness', '/health/readiness'])('%s is UP', async (path) => {
    const { app } = setup();
    const res = await app.inject(path);
    expect(res.statusCode).toBe(200);
    expect(res.headers['content-type']).toContain('application/vnd.spring-boot.actuator.v3+json');
    expect(res.json<{ status: string }>().status).toBe('UP');
  });
});

describe('tracing', () => {
  it('echoes incoming traceId and spanId headers and puts them on log lines', async () => {
    const { app, logs } = setup();
    const res = await app.inject({ url: '/', headers: { traceId: '1234-1234', spanId: '567-567' } });

    expect(res.headers.traceid).toBe('1234-1234');
    expect(res.headers.spanid).toBe('567-567');

    const rootLog = logs.find((l) => l.logger_name === 'RootController');
    expect(rootLog).toMatchObject({
      message: 'START',
      traceId: '1234-1234',
      spanId: '567-567',
      applicationName: 'test-app',
    });
  });

  it('generates a traceId and spanId when none are sent', async () => {
    const { app, logs } = setup();
    const res = await app.inject('/');
    expect(res.headers.traceid).toBeUndefined();

    const rootLog = logs.find((l) => l.logger_name === 'RootController');
    expect(rootLog?.traceId).toMatch(/^[0-9a-f]{32}$/);
    expect(rootLog?.spanId).toMatch(/^[0-9a-f]{16}$/);
  });

  it('keeps request context separate across concurrent requests', async () => {
    const { app, logs } = setup();
    await Promise.all(['a', 'b', 'c'].map((id) => app.inject({ url: '/urnmapper/bad-urn', headers: { traceId: id } })));
    const traceIds = logs.filter((l) => l.logger_name === 'CaseUrnMapperController').map((l) => l.traceId);
    expect(traceIds.sort()).toEqual(['a', 'b', 'c']);
  });
});

describe('log format', () => {
  it('writes JSON lines with the logback field names', async () => {
    const { app, logs } = setup();
    await app.inject('/');
    const line = logs.find((l) => l.logger_name === 'RootController')!;
    expect(line.level).toBe('INFO');
    expect(line.timestamp).toMatch(/^\d{4}-\d{2}-\d{2} \d{2}:\d{2}:\d{2}\.\d{3}$/);
    expect(line.message).toBe('START');
  });

  it('logs errors with the stack trace', async () => {
    const { app, logs } = setup();
    await app.inject('/urnmapper/bad-urn');
    const line = logs.find((l) => l.logger_name === 'GlobalExceptionHandler')!;
    expect(line.level).toBe('ERROR');
    expect((line.err as { stack: string }).stack).toContain(
      'HttpError: Case urn must be between 1 and 30 alphanumerics',
    );
  });
});
