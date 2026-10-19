import { trace } from '@opentelemetry/api';
import Fastify, { LogController, type FastifyBaseLogger, type FastifyError, type FastifyInstance } from 'fastify';
import { CaseUrnMapperClient } from './client/case-urn-mapper-client.js';
import type { Config } from './config.js';
import {
  newSpanId,
  newTraceId,
  requestContext,
  SPAN_ID_HEADER,
  TRACE_ID_HEADER,
  traceIdFromTraceparent,
} from './context.js';
import { HttpError } from './errors.js';
import type { components } from './generated/api.js';
import { namedLogger, type Logger } from './logger.js';
import { caseUrnMapperRoutes } from './routes/case-urn-mapper.js';
import { rootRoutes } from './routes/root.js';
import { CaseUrnMapperService } from './services/case-urn-mapper-service.js';

type ErrorResponse = components['schemas']['ErrorResponse'];

declare module 'fastify' {
  interface FastifyRequest {
    // Trace id of this request's span; returned in error responses.
    spanTraceId: string;
  }
}

export interface AppDependencies {
  config: Config;
  logger: Logger;
}

export function buildApp({ config, logger }: AppDependencies): FastifyInstance {
  const app = Fastify({
    // Typed as Fastify's logger so the instance matches the plain FastifyInstance type used by routes.
    // eslint-disable-next-line @typescript-eslint/no-unnecessary-type-assertion
    loggerInstance: logger as FastifyBaseLogger,
    // The Java service had no access logs; keep log volume the same.
    logController: new LogController({ disableRequestLogging: true }),
    return503OnClosing: true,
  });

  const client = new CaseUrnMapperClient(config.backend, namedLogger(logger, 'CaseUrnMapperClient'));
  const service = new CaseUrnMapperService(client, namedLogger(logger, 'CaseUrnMapperService'));
  const errorLog = namedLogger(logger, 'GlobalExceptionHandler');

  app.addHook('onClose', () => client.close());
  app.decorateRequest('spanTraceId', '');

  // Replaces TracingFilter and Micrometer tracing: puts applicationName/traceId/spanId on every
  // log line for the request, and echoes incoming traceId/spanId headers back on the response.
  // With OpenTelemetry running (telemetry.ts), the ids are the server span's, so logs, error bodies
  // and the traceparent sent to the backend share one trace; without it, they're derived here.
  app.addHook('onRequest', (request, reply, done) => {
    const headerTraceId = header(request.headers[TRACE_ID_HEADER]);
    const headerSpanId = header(request.headers[SPAN_ID_HEADER]);
    const span = trace.getActiveSpan()?.spanContext();
    request.spanTraceId = span?.traceId ?? traceIdFromTraceparent(header(request.headers.traceparent)) ?? newTraceId();

    if (headerTraceId !== undefined) reply.header('traceId', headerTraceId);
    if (headerSpanId !== undefined) reply.header('spanId', headerSpanId);

    requestContext.run(
      {
        applicationName: config.applicationName,
        traceId: headerTraceId ?? request.spanTraceId,
        spanId: headerSpanId ?? span?.spanId ?? newSpanId(),
      },
      done,
    );
  });

  // Same keys and order as the Java service's serialised ErrorResponse. Note it sends "error": null,
  // which the spec types as string; kept so existing clients see identical bodies.
  const errorBody = (traceId: string, message: string): Omit<ErrorResponse, 'error'> & { error: null } => ({
    details: {},
    error: null,
    message,
    timestamp: new Date().toISOString(),
    traceId,
  });

  // Replaces GlobalExceptionHandler.
  app.setErrorHandler<FastifyError | HttpError | Error>((error, request, reply) => {
    let status = 500;
    if (error instanceof HttpError) {
      status = error.statusCode;
    } else if ('statusCode' in error && typeof error.statusCode === 'number' && error.statusCode >= 400) {
      // Errors raised by Fastify itself, e.g. a malformed URL.
      status = error.statusCode;
    }
    errorLog.error({ err: error }, 'GlobalExceptionHandler handleException');
    return reply.status(status).send(errorBody(request.spanTraceId, error.message));
  });

  app.setNotFoundHandler((request, reply) => {
    const path = request.url.split('?')[0];
    errorLog.error('GlobalExceptionHandler handleNoHandlerFoundException');
    return reply.status(404).send(errorBody(request.spanTraceId, `No endpoint ${request.method} ${path}.`));
  });

  rootRoutes(app, logger);
  caseUrnMapperRoutes(app, service, logger);

  return app;
}

function header(value: string | string[] | undefined): string | undefined {
  return Array.isArray(value) ? value[0] : value;
}
