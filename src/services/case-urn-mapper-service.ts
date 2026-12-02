import type { CaseUrnMapperClient } from '../client/case-urn-mapper-client.js';
import type { CacheConfig } from '../config.js';
import { HttpError } from '../errors.js';
import type { components } from '../generated/api.js';
import type { Logger } from '../logger.js';

// caseUrn is null when the backend response has no sourceId, as in the Java service (and the spec).
export type CaseMapperResponse = components['schemas']['CaseMapperResponse'];

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

interface CacheEntry {
  response: CaseMapperResponse;
  sequence: number;
  expiresAt: number;
}

interface InFlight {
  calls: number; // backend calls for the URN still running
  newestCached: number; // highest sequence cached for the URN while they run, or -1
}

// Replaces CaseUrnMapperService, InMemoryCaseUrnMapperRepositoryImpl and CaseUrnCacheService.
// Cache-aside: refresh=false reads the cache and fills it on a miss; refresh=true always calls
// the backend and overwrites the cached entry. Failures are not cached.
//
// Unlike Spring's default ConcurrentMapCache in the Java service, entries expire after
// CACHE_TTL_SECONDS and the cache holds at most CACHE_MAX_ENTRIES, evicting the least recently
// used. (A Map iterates in insertion order, so each hit re-inserts its entry at the end.)
//
// Each backend call takes a sequence number when it starts, and a result is cached only if no call
// that started later has already been cached. A slow lookup therefore cannot replace the result of
// a newer refresh. (The Java service has this race: both paths write whenever the call finishes.)
//
// The newest cached sequence for a URN is also kept in `inFlight` while any backend call for that URN
// is running, so the guard still holds after LRU eviction removes the cache entry: an older call
// that finishes after its newer result was evicted does not put its older mapping back. The record
// is dropped when the URN's last call settles, so `inFlight` holds at most one record per running
// call (after which every later call has a higher sequence than anything cached before).
export class CaseUrnMapperService {
  private readonly cache = new Map<string, CacheEntry>();
  private readonly inFlight = new Map<string, InFlight>();
  private nextSequence = 0;

  constructor(
    private readonly client: Pick<CaseUrnMapperClient, 'getCaseFileByCaseUrn'>,
    private readonly log: Logger,
    private readonly options: CacheConfig,
    private readonly now: () => number = Date.now,
  ) {}

  get size(): number {
    return this.cache.size;
  }

  // URNs with a backend call still running; for tests.
  get inFlightSize(): number {
    return this.inFlight.size;
  }

  async getCaseIdByCaseUrn(caseUrn: string, refresh: boolean): Promise<CaseMapperResponse> {
    if (!caseUrn) {
      this.log.warn('No case urn provided');
      throw new HttpError(400, 'caseUrn is required');
    }

    const cached = refresh ? undefined : this.cache.get(caseUrn);
    if (cached && cached.expiresAt > this.now()) {
      this.cache.delete(caseUrn);
      this.cache.set(caseUrn, cached);
      return cached.response;
    }

    const sequence = this.nextSequence++;
    let pending = this.inFlight.get(caseUrn);
    if (!pending) {
      pending = { calls: 0, newestCached: -1 };
      this.inFlight.set(caseUrn, pending);
    }
    pending.calls++;
    try {
      const response = await this.fetchFromBackend(caseUrn);
      const newest = Math.max(this.cache.get(caseUrn)?.sequence ?? -1, pending.newestCached);
      if (newest < sequence) {
        pending.newestCached = sequence;
        this.cache.delete(caseUrn);
        this.cache.set(caseUrn, { response, sequence, expiresAt: this.now() + this.options.ttlMs });
        if (this.cache.size > this.options.maxEntries) {
          this.cache.delete(this.cache.keys().next().value!);
        }
      }
      this.log.info(`Case Mapper response: ${JSON.stringify(response)}`);
      return response;
    } finally {
      if (--pending.calls === 0) this.inFlight.delete(caseUrn);
    }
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
