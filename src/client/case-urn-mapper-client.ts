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

    return (await response.body.json()) as UrnMapperResponse;
  }
}

function joinPaths(base: string, path: string): string {
  return `${base.replace(/\/+$/, '')}/${path.replace(/^\/+/, '')}`;
}
