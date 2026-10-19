import { OTLPMetricExporter } from '@opentelemetry/exporter-metrics-otlp-proto';
import { OTLPTraceExporter } from '@opentelemetry/exporter-trace-otlp-proto';
import { HttpInstrumentation } from '@opentelemetry/instrumentation-http';
import { RuntimeNodeInstrumentation } from '@opentelemetry/instrumentation-runtime-node';
import { UndiciInstrumentation } from '@opentelemetry/instrumentation-undici';
import { resourceFromAttributes } from '@opentelemetry/resources';
import { PeriodicExportingMetricReader } from '@opentelemetry/sdk-metrics';
import { NodeSDK } from '@opentelemetry/sdk-node';
import { ATTR_SERVICE_NAME } from '@opentelemetry/semantic-conventions';

// Replaces spring-boot-starter-opentelemetry: a server span per request, a client span per backend
// call with a traceparent header, HTTP and runtime metrics, all exported over OTLP/HTTP (protobuf).
// Like the Java service, every request is sampled and the exporters default to localhost:4318; set
// OTEL_EXPORTER_OTLP_ENDPOINT to point at a collector, or OTEL_SDK_DISABLED=true to turn it off.
//
// server.ts imports this first, so the SDK patches node:http before Fastify loads it.
// Instrumentations hook into node:http and undici as soon as they're constructed, so build nothing
// at all when telemetry is off; otherwise they'd still wrap every request.
const sdk =
  process.env.OTEL_SDK_DISABLED?.toLowerCase() === 'true'
    ? undefined
    : new NodeSDK({
        resource: resourceFromAttributes({
          [ATTR_SERVICE_NAME]: process.env.APPLICATION_NAME ?? 'service-cp-caseadmin-case-urn-mapper',
        }),
        traceExporter: new OTLPTraceExporter(),
        metricReaders: [
          new PeriodicExportingMetricReader({
            exporter: new OTLPMetricExporter(),
            // 60 s by default, the same step as the Java OTLP meter registry.
            exportIntervalMillis: Number(process.env.OTEL_METRIC_EXPORT_INTERVAL) || 60_000,
          }),
        ],
        instrumentations: [new HttpInstrumentation(), new UndiciInstrumentation(), new RuntimeNodeInstrumentation()],
      });
sdk?.start();

// Flushes buffered spans and metrics.
export function shutdownTelemetry(): Promise<void> {
  return sdk?.shutdown() ?? Promise.resolve();
}
