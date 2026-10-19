import type { FastifyInstance } from 'fastify';
import { HttpError } from '../errors.js';
import { namedLogger, type Logger } from '../logger.js';
import type { CaseMapperResponse, CaseUrnMapperService } from '../services/case-urn-mapper-service.js';

const CASE_URN_REGEX = /^(?=.{1,30}$)[0-9a-zA-Z]+(-[0-9]+)?$/;
const INVALID_URN_MESSAGE = 'Case urn must be between 1 and 30 alphanumerics';

// Same values Spring's StringToBooleanConverter accepts for a Boolean request param.
const TRUE_VALUES = new Set(['true', 'on', 'yes', '1']);
const FALSE_VALUES = new Set(['false', 'off', 'no', '0']);

export function parseRefresh(value: unknown): boolean {
  const raw = (Array.isArray(value) ? value[0] : value) as string | undefined;
  const normalised = raw?.trim().toLowerCase() ?? '';
  if (normalised === '' || FALSE_VALUES.has(normalised)) return false;
  if (TRUE_VALUES.has(normalised)) return true;
  throw new HttpError(400, `Invalid boolean value for refresh: ${raw}`);
}

export function validateCaseUrn(caseUrn: string | undefined, log: Logger): string {
  if (caseUrn == null || !CASE_URN_REGEX.test(caseUrn)) {
    log.info({ caseUrn }, `CaseUrn does not match expected caseRegex:${CASE_URN_REGEX.source}`);
    throw new HttpError(400, INVALID_URN_MESSAGE);
  }
  return caseUrn;
}

interface UrnMapperRoute {
  Params: { case_urn: string };
  Querystring: { refresh?: string };
  Reply: CaseMapperResponse;
}

// GET /urnmapper/{case_urn}: operation getCaseIdByCaseUrn in api-cp-caseadmin-case-urn-mapper.
export function caseUrnMapperRoutes(app: FastifyInstance, service: CaseUrnMapperService, logger: Logger): void {
  const log = namedLogger(logger, 'CaseUrnMapperController');

  app.get<UrnMapperRoute>('/urnmapper/:case_urn', async (request, reply) => {
    // Fastify matches /urnmapper/ with an empty param; Spring treated it as an unknown endpoint.
    if (request.params.case_urn === '') {
      return reply.callNotFound();
    }
    const caseUrn = validateCaseUrn(request.params.case_urn, log);
    const refresh = parseRefresh(request.query.refresh);
    const response = await service.getCaseIdByCaseUrn(caseUrn, refresh);
    log.info(`Mapped caseUrn:${response.caseUrn} to caseId:${response.caseId}`);
    return response;
  });
}
