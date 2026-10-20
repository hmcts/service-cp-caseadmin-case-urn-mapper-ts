import { STATUS_CODES } from 'node:http';
import { Agent, interceptors, request, type Dispatcher } from 'undici';
import type { BackendConfig } from '../config.js';
import { HttpError } from '../errors.js';
import type { Logger } from '../logger.js';

export const CJSCPPUID_HEADER = 'CJSCPPUID';
const ACCEPT = 'application/vnd.systemid.mapping+json';
const BODY_PREVIEW_LENGTH = 200;
// Unlike fetch(), request() does not follow redirects by itself. The Java client follows them (5 hops).
const MAX_REDIRECTIONS = 5;

// Response from the CP system-id-mapper.
export interface UrnMapperResponse {
  mappingId?: string;
  sourceId?: string;
  sourceType?: string;
  targetId?: string;
  targetType?: string;
  createdAt?: string;
}

// Uses undici's request() rather than the built-in fetch(): same library and connection pool, but
// without the WHATWG Request/Response/Headers layer, which made fetch() about 4x slower per call.
export class CaseUrnMapperClient {
  // Backend URL without the query string; only sourceId changes per request.
  private readonly endpoint: string;

  constructor(
    private readonly config: BackendConfig,
    private readonly log: Logger,
    // Keep-alive connection pool for the backend (RestTemplate + JDK HttpClient in the Java service).
    private readonly dispatcher: Dispatcher = new Agent({
      headersTimeout: config.timeoutMs,
      bodyTimeout: config.timeoutMs,
    }).compose(interceptors.redirect({ maxRedirections: MAX_REDIRECTIONS })),
  ) {
    const url = new URL(config.url);
    url.pathname = joinPaths(url.pathname, config.path);
    url.search = '';
    this.endpoint = url.toString();
  }

  close(): Promise<void> {
    return this.dispatcher.close();
  }

  buildCaseUrnMapperUrl(sourceId: string): string {
    const query = new URLSearchParams({ sourceId, targetType: 'CASE_FILE_ID' });
    return `${this.endpoint}?${query.toString()}`;
  }

  async getCaseFileByCaseUrn(sourceId: string): Promise<UrnMapperResponse> {
    const url = this.buildCaseUrnMapperUrl(sourceId);
    this.log.info(`getCaseFileByCaseUrn at url:${url}`);

    let response: Dispatcher.ResponseData;
    try {
      response = await request(url, {
        method: 'GET',
        headers: { accept: ACCEPT, [CJSCPPUID_HEADER]: this.config.cjscppuid },
        dispatcher: this.dispatcher,
        // headersTimeout and bodyTimeout each restart on every phase and redirect; this bounds the whole call.
        signal: AbortSignal.timeout(this.config.timeoutMs),
      });
    } catch (err) {
      const cause = err instanceof Error ? (err.cause instanceof Error ? err.cause : err) : undefined;
      throw new HttpError(500, `I/O error on GET request for "${url}": ${cause?.message ?? String(err)}`, {
        cause: err,
      });
    }

    if (response.statusCode >= 400) {
      // Pass the backend status through, as RestTemplate's error handling did (404 -> 404, 500 -> 500).
      this.log.error(`getCaseFileByCaseUrn response:${response.statusCode}`);
      const body = await response.body.text().catch(() => '');
      const statusText = STATUS_CODES[response.statusCode] ?? '';
      const preview =
        body.length > BODY_PREVIEW_LENGTH ? `${body.slice(0, BODY_PREVIEW_LENGTH)}... (${body.length} bytes)` : body;
      // Same message format as Spring's RestTemplate (URL without the query string).
      const target = url.split('?')[0];
      throw new HttpError(
        response.statusCode,
        `${response.statusCode} ${statusText} on GET request for "${target}": ${body ? `"${preview}"` : '[no body]'}`,
      );
    }

    const contentType = response.headers['content-type'];
    return readMapping(await response.body.text(), typeof contentType === 'string' ? contentType : undefined);
  }
}

// Holds a JSON number's source text, so "1.50" can be read as the string "1.50" as Jackson does.
class JsonNumber {
  constructor(readonly source: string) {}
}

const STRING_FIELDS = ['mappingId', 'sourceId', 'sourceType', 'targetId', 'targetType'] as const;
// What Jackson's InstantDeserializer accepts as text: an ISO date-time with a zone or offset.
const INSTANT = /^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}(:\d{2}(\.\d{1,9})?)?(Z|[+-]\d{2}(:?\d{2})?)$/i;

// Reads the body as Jackson reads it into the Java UrnMapperResponse: strings are kept, numbers and
// booleans become strings, null stays absent, unknown fields are ignored, and anything else
// (an object, an array, malformed JSON, a createdAt that is not an instant) fails the request.
export function readMapping(text: string, contentType = 'application/octet-stream'): UrnMapperResponse {
  const fail = (): never => {
    throw new Error(
      `Error while extracting response for type [class uk.gov.hmcts.cp.client.UrnMapperResponse] and content type [${contentType}]`,
    );
  };
  let body: unknown;
  try {
    body = JSON.parse(text, (_key, value: unknown, context?: { source?: string }) =>
      typeof value === 'number' ? new JsonNumber(context?.source ?? String(value)) : value,
    );
  } catch {
    return fail();
  }
  if (body === null) return {};
  if (typeof body !== 'object' || Array.isArray(body) || body instanceof JsonNumber) return fail();

  const fields = body as Record<string, unknown>;
  const mapping: UrnMapperResponse = {};
  for (const name of STRING_FIELDS) {
    const value = fields[name];
    if (value === undefined || value === null) continue;
    if (typeof value === 'string') mapping[name] = value;
    else if (typeof value === 'boolean') mapping[name] = String(value);
    else if (value instanceof JsonNumber) mapping[name] = value.source;
    else return fail();
  }
  const createdAt = fields.createdAt;
  if (createdAt instanceof JsonNumber) mapping.createdAt = createdAt.source;
  else if (typeof createdAt === 'string') {
    if (!INSTANT.test(createdAt) || Number.isNaN(Date.parse(createdAt))) return fail();
    mapping.createdAt = createdAt;
  } else if (createdAt !== undefined && createdAt !== null) return fail();
  return mapping;
}

function joinPaths(base: string, path: string): string {
  return `${base.replace(/\/+$/, '')}/${path.replace(/^\/+/, '')}`;
}
