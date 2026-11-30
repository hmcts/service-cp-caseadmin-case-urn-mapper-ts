import { pino } from 'pino';
import { loadConfig } from './config.js';
import { createLogger, namedLogger } from './logger.js';

// Asynchronous stdout writes, like logback's AsyncAppender in the Java service. Flushed on exit.
const destination = pino.destination({ sync: false });
// Logs at info until the config (and LOG_LEVEL) has loaded.
let log = namedLogger(createLogger('info', destination), 'Application');
let shutdownTelemetry = (): Promise<void> => Promise.resolve();

let exiting = false;
const exit = async (code: number) => {
  if (exiting) return;
  exiting = true;
  // Bounded, so an unreachable collector can't hold up shutdown.
  await Promise.race([shutdownTelemetry().catch(() => undefined), new Promise((resolve) => setTimeout(resolve, 2000))]);
  try {
    destination.flushSync();
  } catch {
    // Nothing buffered yet, or stdout already closed.
  }
  process.exit(code);
};

// Installed before anything else is loaded, so a failure at any point, startup included, is logged
// as FATAL and the buffered logs are flushed before the process dies.
for (const event of ['uncaughtException', 'unhandledRejection'] as const) {
  process.on(event, (err: unknown) => {
    log.fatal({ err }, event);
    void exit(1);
  });
}

try {
  // Telemetry must start before Fastify loads node:http, so both are imported here, in order.
  ({ shutdownTelemetry } = await import('./telemetry.js'));
  const config = loadConfig();
  const logger = createLogger(config.logLevel, destination);
  log = namedLogger(logger, 'Application');
  const { buildApp } = await import('./app.js');
  const app = buildApp({ config, logger });

  // Graceful shutdown (server.shutdown: graceful in the Java service): stop accepting new
  // connections and let in-flight requests finish.
  for (const signal of ['SIGTERM', 'SIGINT'] as const) {
    process.once(signal, () => {
      log.info(`Received ${signal}, shutting down`);
      app.close().then(
        () => void exit(0),
        (err: unknown) => {
          log.error({ err }, 'Error during shutdown');
          void exit(1);
        },
      );
    });
  }

  await app.listen({ port: config.port, host: config.host });
  log.info(`${config.applicationName} listening on ${config.host}:${config.port}`);
} catch (err) {
  log.fatal({ err }, 'Failed to start');
  await exit(1);
}
