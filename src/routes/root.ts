import type { FastifyInstance } from 'fastify';
import { namedLogger, type Logger } from '../logger.js';

export function rootRoutes(app: FastifyInstance, logger: Logger): void {
  const log = namedLogger(logger, 'RootController');

  // Azure App Service "Always On" pings the root path; answer 200 instead of 404.
  app.get('/', async (_request, reply) => {
    log.info('START');
    return reply.type('text/plain; charset=utf-8').send('Welcome to service-cp-caseadmin-case-urn-mapper');
  });

  // Spring Actuator endpoints were exposed on the root path (/health, /info), so keep those paths
  // and Actuator's content type. There are no downstream dependencies to check, so the service is
  // UP whenever it can respond.
  const ACTUATOR_JSON = 'application/vnd.spring-boot.actuator.v3+json';
  const UP = { status: 'UP' };
  app.get('/health', async (_request, reply) =>
    reply.type(ACTUATOR_JSON).send({
      components: { livenessState: UP, ping: UP, readinessState: UP },
      groups: ['liveness', 'readiness'],
      status: 'UP',
    }),
  );
  app.get('/health/liveness', async (_request, reply) => reply.type(ACTUATOR_JSON).send(UP));
  app.get('/health/readiness', async (_request, reply) => reply.type(ACTUATOR_JSON).send(UP));
  app.get('/info', async (_request, reply) => reply.type(ACTUATOR_JSON).send({}));
}
