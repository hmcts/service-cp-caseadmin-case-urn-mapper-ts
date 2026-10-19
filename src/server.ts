// Must be first: starts OpenTelemetry before Fastify loads node:http.
import { shutdownTelemetry } from './telemetry.js';
import { pino } from 'pino';
import { buildApp } from './app.js';
import { loadConfig } from './config.js';
import { createLogger, namedLogger } from './logger.js';

const config = loadConfig();
// Asynchronous stdout writes, like logback's AsyncAppender in the Java service. Flushed on exit.
const destination = pino.destination({ sync: false });
const logger = createLogger(config.logLevel, destination);
const log = namedLogger(logger, 'Application');
const app = buildApp({ config, logger });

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

// Logs are buffered, so record the error and flush before the process dies.
for (const event of ['uncaughtException', 'unhandledRejection'] as const) {
  process.on(event, (err: unknown) => {
    log.fatal({ err }, event);
    void exit(1);
  });
}

try {
  await app.listen({ port: config.port, host: config.host });
  log.info(`${config.applicationName} listening on ${config.host}:${config.port}`);
} catch (err) {
  log.fatal({ err }, 'Failed to start');
  await exit(1);
}
