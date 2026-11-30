import { STATUS_CODES } from 'node:http';
import { Agent, request, type Dispatcher } from 'undici';
import type { BackendConfig } from '../config.js';
import { HttpError } from '../errors.js';
import type { Logger } from '../logger.js';
import { isInstantNumber, isInstantString } from './jackson-instant.js';

export const CJSCPPUID_HEADER = 'CJSCPPUID';
const ACCEPT = 'application/vnd.systemid.mapping+json';
const BODY_PREVIEW_LENGTH = 200;
// The Java client follows up to 5 redirects to any host, resending CJSCPPUID. This one follows them
// only within the backend's origin (scheme, host and port), so the header never leaves it.
const MAX_REDIRECTIONS = 5;
const REDIRECT_STATUSES = new Set([301, 302, 303, 307, 308]);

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
    }),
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
      response = await this.send(url);
    } catch (err) {
      const cause = err instanceof Error ? (err.cause instanceof Error ? err.cause : err) : undefined;
      throw new HttpError(500, `I/O error on GET request for "${url}": ${cause?.message ?? String(err)}`, {
        cause: err,
        expose: false,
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
        { expose: false },
      );
    }

    const contentType = response.headers['content-type'];
    return readMapping(await response.body.text(), typeof contentType === 'string' ? contentType : undefined);
  }

  // GET, following same-origin redirects. A redirect to another origin, or too many, is an error.
  private async send(url: string): Promise<Dispatcher.ResponseData> {
    // headersTimeout and bodyTimeout each restart on every phase and redirect; this bounds the whole call.
    const signal = AbortSignal.timeout(this.config.timeoutMs);
    const { origin } = new URL(url);
    let current = url;
    for (let redirects = 0; ; redirects++) {
      const response = await request(current, {
        method: 'GET',
        headers: { accept: ACCEPT, [CJSCPPUID_HEADER]: this.config.cjscppuid },
        dispatcher: this.dispatcher,
        signal,
      });
      const { location } = response.headers;
      if (!REDIRECT_STATUSES.has(response.statusCode) || typeof location !== 'string') return response;
      await response.body.dump();
      if (redirects === MAX_REDIRECTIONS) throw new Error(`More than ${MAX_REDIRECTIONS} redirects`);
      const next = new URL(location, current);
      if (next.origin !== origin) throw new Error(`Redirect to another origin not followed: ${next.origin}`);
      current = next.toString();
    }
  }
}

// Holds a JSON number's source text, so "1.50" can be read as the string "1.50" as Jackson does.
class JsonNumber {
  constructor(readonly source: string) {}
}

const STRING_FIELDS = ['mappingId', 'sourceId', 'sourceType', 'targetId', 'targetType'] as const;

// Reads the body as Jackson reads it into the Java UrnMapperResponse: strings are kept, numbers and
// booleans become strings, null stays absent, unknown fields are ignored, and anything else
// (an object, an array, malformed JSON, a createdAt that Jackson would not read as an Instant,
// such as 2025-02-29T00:00:00Z) fails the request.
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
  if (createdAt instanceof JsonNumber) {
    if (!isInstantNumber(createdAt.source)) return fail();
    mapping.createdAt = createdAt.source;
  } else if (typeof createdAt === 'string') {
    if (!isInstantString(createdAt)) return fail();
    mapping.createdAt = createdAt;
  } else if (createdAt !== undefined && createdAt !== null) return fail();
  return mapping;
}

function joinPaths(base: string, path: string): string {
  return `${base.replace(/\/+$/, '')}/${path.replace(/^\/+/, '')}`;
}
