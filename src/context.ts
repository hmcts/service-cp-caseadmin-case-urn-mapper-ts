import { AsyncLocalStorage } from 'node:async_hooks';
import { randomBytes } from 'node:crypto';

// Per-request logging context: the Node equivalent of SLF4J's MDC.
export interface RequestContext {
  applicationName: string;
  traceId: string;
  spanId: string;
}

export const requestContext = new AsyncLocalStorage<RequestContext>();

export const TRACE_ID_HEADER = 'traceid';
export const SPAN_ID_HEADER = 'spanid';

const TRACEPARENT = /^[0-9a-f]{2}-([0-9a-f]{32})-([0-9a-f]{16})-[0-9a-f]{2}$/;

export function newTraceId(): string {
  return randomBytes(16).toString('hex');
}

export function newSpanId(): string {
  return randomBytes(8).toString('hex');
}

// Trace id from a W3C traceparent header if the caller sent one, else a new one.
// Spring's OpenTelemetry starter behaves the same way.
export function traceIdFromTraceparent(traceparent: string | undefined): string | undefined {
  return traceparent ? TRACEPARENT.exec(traceparent.trim())?.[1] : undefined;
}
