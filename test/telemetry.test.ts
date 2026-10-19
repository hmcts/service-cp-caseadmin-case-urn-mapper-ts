import { createRequire } from 'node:module';
import { context, SpanKind, trace } from '@opentelemetry/api';
import { registerInstrumentations } from '@opentelemetry/instrumentation';
import { HttpInstrumentation } from '@opentelemetry/instrumentation-http';
import { UndiciInstrumentation } from '@opentelemetry/instrumentation-undici';
import { InMemorySpanExporter, SimpleSpanProcessor } from '@opentelemetry/sdk-trace-base';
import { NodeTracerProvider } from '@opentelemetry/sdk-trace-node';
import type { FastifyInstance } from 'fastify';
import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import { StubBackend } from './helpers/stub-backend.js';
import type { ErrorBody } from './helpers/test-app.js';

// The same instrumentations as src/telemetry.ts, with an in-memory exporter, over a real socket
// (app.inject() bypasses node:http, so it would produce no server span).
const exporter = new InMemorySpanExporter();
const provider = new NodeTracerProvider({ spanProcessors: [new SimpleSpanProcessor(exporter)] });
let unregister: () => void;

const CASE_URN = 'CT98KRYCAP';
const CASE_ID = 'f552dee6-f092-415b-839c-5e5b5f46635e';
const INCOMING_TRACE_ID = '4bf92f3577b34da6a3ce929d0e0e4736';
const backend = new StubBackend();
let app: FastifyInstance;
let logs: Record<string, unknown>[];
let baseUrl: string;

beforeAll(async () => {
  provider.register();
  unregister = registerInstrumentations({
    tracerProvider: provider,
    instrumentations: [
      new HttpInstrumentation(),
      // Leave the test's own fetch() to the app alone, so it doesn't replace the traceparent we send.
      new UndiciInstrumentation({ ignoreRequestHook: (request) => request.origin === baseUrl }),
    ],
  });
  // Patch the node:http builtin before Fastify (loaded below) creates its server.
  createRequire(import.meta.url)('node:http');
  const { createTestApp, BACKEND_PATH } = await import('./helpers/test-app.js');
  const backendUrl = await backend.start();
  backend.stub(`${BACKEND_PATH}?sourceId=${CASE_URN}&targetType=CASE_FILE_ID`, {
    status: 200,
    body: { sourceId: CASE_URN, targetId: CASE_ID },
  });
  ({ app, logs } = createTestApp(backendUrl));
  baseUrl = await app.listen({ port: 0, host: '127.0.0.1' });
});

afterAll(async () => {
  await app.close();
  await backend.stop();
  unregister();
  await provider.shutdown();
  trace.disable();
  context.disable();
});

beforeEach(() => {
  exporter.reset();
  backend.requests.length = 0;
  logs.length = 0;
});

// The stub backend runs in this process too, so it records a server span of its own; the app's
// server span is the client span's parent.
function appSpans() {
  const spans = exporter.getFinishedSpans();
  const client = spans.find((s) => s.kind === SpanKind.CLIENT);
  const server = spans.find(
    (s) => s.kind === SpanKind.SERVER && s.spanContext().spanId === client?.parentSpanContext?.spanId,
  );
  return { server, client };
}

describe('OpenTelemetry', () => {
  it('continues the incoming trace into a server span, a client span and the backend traceparent', async () => {
    const res = await fetch(`${baseUrl}/urnmapper/${CASE_URN}?refresh=true`, {
      headers: { traceparent: `00-${INCOMING_TRACE_ID}-00f067aa0ba902b7-01` },
    });
    expect(res.status).toBe(200);
    await res.text();

    const { server, client } = appSpans();
    expect(server?.spanContext().traceId).toBe(INCOMING_TRACE_ID);
    expect(server?.parentSpanContext?.spanId).toBe('00f067aa0ba902b7');
    expect(client?.spanContext().traceId).toBe(INCOMING_TRACE_ID);
    expect(backend.requests[0]?.headers.traceparent).toBe(`00-${INCOMING_TRACE_ID}-${client?.spanContext().spanId}-01`);
  });

  it('puts the server span ids on log lines and in error responses', async () => {
    await (await fetch(`${baseUrl}/urnmapper/${CASE_URN}?refresh=true`)).text();
    const { server } = appSpans();
    const clientLog = logs.find((l) => l.logger_name === 'CaseUrnMapperClient');
    expect(clientLog?.traceId).toBe(server?.spanContext().traceId);
    expect(clientLog?.spanId).toBe(server?.spanContext().spanId);

    exporter.reset();
    const error = (await (await fetch(`${baseUrl}/urnmapper/bad-urn`)).json()) as ErrorBody;
    const errorServer = exporter.getFinishedSpans().find((s) => s.kind === SpanKind.SERVER);
    expect(error.traceId).toBe(errorServer?.spanContext().traceId);
  });
});
