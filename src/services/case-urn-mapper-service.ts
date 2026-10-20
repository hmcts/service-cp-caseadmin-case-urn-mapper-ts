import type { CaseUrnMapperClient } from '../client/case-urn-mapper-client.js';
import { HttpError } from '../errors.js';
import type { components } from '../generated/api.js';
import type { Logger } from '../logger.js';

// caseUrn is null when the backend response has no sourceId, which is what the Java service sends.
export type CaseMapperResponse = Omit<components['schemas']['CaseMapperResponse'], 'caseUrn'> & {
  caseUrn: string | null;
};

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

// Replaces CaseUrnMapperService, InMemoryCaseUrnMapperRepositoryImpl and CaseUrnCacheService.
// Cache-aside: refresh=false reads the cache and fills it on a miss; refresh=true always calls
// the backend and overwrites the cached entry. Like Spring's default ConcurrentMapCache there is
// no TTL or size limit, and failures are not cached.
//
// Each backend call takes a sequence number when it starts, and a result is cached only if no call
// that started later has already been cached. A slow lookup therefore cannot replace the result of
// a newer refresh. (The Java service has this race: both paths write whenever the call finishes.)
export class CaseUrnMapperService {
  private readonly cache = new Map<string, { response: CaseMapperResponse; sequence: number }>();
  private nextSequence = 0;

  constructor(
    private readonly client: CaseUrnMapperClient,
    private readonly log: Logger,
  ) {}

  async getCaseIdByCaseUrn(caseUrn: string, refresh: boolean): Promise<CaseMapperResponse> {
    if (!caseUrn) {
      this.log.warn('No case urn provided');
      throw new HttpError(400, 'caseUrn is required');
    }

    const cached = refresh ? undefined : this.cache.get(caseUrn);
    if (cached) {
      return cached.response;
    }

    const sequence = this.nextSequence++;
    const response = await this.fetchFromBackend(caseUrn);
    if ((this.cache.get(caseUrn)?.sequence ?? -1) < sequence) {
      this.cache.set(caseUrn, { response, sequence });
    }
    this.log.info(`Case Mapper response: ${JSON.stringify(response)}`);
    return response;
  }

  private async fetchFromBackend(caseUrn: string): Promise<CaseMapperResponse> {
    const body = await this.client.getCaseFileByCaseUrn(caseUrn);
    const targetId = body?.targetId;
    if (typeof targetId !== 'string' || !UUID.test(targetId)) {
      throw new Error(`Invalid UUID string: ${targetId}`);
    }
    return {
      // Java's UUID.toString() always lower-cases.
      caseId: targetId.toLowerCase(),
      caseUrn: body.sourceId ?? null,
    };
  }
}
