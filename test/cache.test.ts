import { describe, expect, it, vi } from 'vitest';
import { loadConfig } from '../src/config.js';
import { createLogger } from '../src/logger.js';
import { CaseUrnMapperService } from '../src/services/case-urn-mapper-service.js';

const CASE_ID = 'f552dee6-f092-415b-839c-5e5b5f46635e';

function setup(ttlMs = 1000, maxEntries = 3) {
  let time = 0;
  const client = {
    getCaseFileByCaseUrn: vi.fn((urn: string) => Promise.resolve({ sourceId: urn, targetId: CASE_ID })),
  };
  const service = new CaseUrnMapperService(client, createLogger('silent'), { ttlMs, maxEntries }, () => time);
  const advance = (ms: number) => (time += ms);
  return { service, client, advance };
}

describe('mapping cache', () => {
  it('serves a cached mapping until it expires, then fetches it again', async () => {
    const { service, client, advance } = setup(1000);
    await service.getCaseIdByCaseUrn('A1', false);
    advance(999);
    await service.getCaseIdByCaseUrn('A1', false);
    expect(client.getCaseFileByCaseUrn).toHaveBeenCalledTimes(1);

    advance(1);
    await service.getCaseIdByCaseUrn('A1', false);
    expect(client.getCaseFileByCaseUrn).toHaveBeenCalledTimes(2);
  });

  it('restarts the expiry when refresh=true replaces an entry', async () => {
    const { service, client, advance } = setup(1000);
    await service.getCaseIdByCaseUrn('A1', false);
    advance(800);
    await service.getCaseIdByCaseUrn('A1', true);
    advance(800);
    await service.getCaseIdByCaseUrn('A1', false);
    expect(client.getCaseFileByCaseUrn).toHaveBeenCalledTimes(2);
  });

  it('holds at most maxEntries, evicting the least recently used', async () => {
    const { service, client } = setup(60_000, 3);
    for (const urn of ['A1', 'A2', 'A3']) await service.getCaseIdByCaseUrn(urn, false);
    await service.getCaseIdByCaseUrn('A1', false); // A1 is now the most recently used
    await service.getCaseIdByCaseUrn('A4', false); // evicts A2
    expect(service.size).toBe(3);
    expect(client.getCaseFileByCaseUrn).toHaveBeenCalledTimes(4);

    await service.getCaseIdByCaseUrn('A1', false);
    await service.getCaseIdByCaseUrn('A3', false);
    await service.getCaseIdByCaseUrn('A4', false);
    expect(client.getCaseFileByCaseUrn).toHaveBeenCalledTimes(4);

    await service.getCaseIdByCaseUrn('A2', false);
    expect(client.getCaseFileByCaseUrn).toHaveBeenCalledTimes(5);
    expect(service.size).toBe(3);
  });

  it('stays bounded under many distinct URNs', async () => {
    const { service } = setup(60_000, 100);
    for (let i = 0; i < 1000; i++) await service.getCaseIdByCaseUrn(`URN${i}`, false);
    expect(service.size).toBe(100);
  });
});

// Backend replies held until the test releases them, in any order.
function heldBackend(maxEntries: number) {
  const held: { urn: string; release: (targetId: string) => void; fail: (err: Error) => void }[] = [];
  const client = {
    getCaseFileByCaseUrn: vi.fn(
      (urn: string) =>
        new Promise<{ sourceId: string; targetId: string }>((resolve, reject) => {
          held.push({ urn, release: (targetId) => resolve({ sourceId: urn, targetId }), fail: reject });
        }),
    ),
  };
  const service = new CaseUrnMapperService(client, createLogger('silent'), { ttlMs: 3_600_000, maxEntries }, () => 0);
  // Lets the service reach its backend call (and, after a release, finish caching).
  const settle = () => new Promise((resolve) => setImmediate(resolve));
  return { service, client, held, settle };
}

const OLD_ID = '00000000-0000-4000-8000-000000000001';
const NEW_ID = '00000000-0000-4000-8000-000000000002';
const B_ID = '00000000-0000-4000-8000-00000000000b';

describe('cache ordering after eviction', () => {
  // The review of 1 December 2026: with CACHE_MAX_ENTRIES=1 and a one-hour TTL, an older lookup that
  // finished after its newer refresh had been evicted put the old mapping back in the cache.
  it('does not let an older in-flight lookup repopulate an evicted key (review sequence)', async () => {
    const { service, client, held, settle } = heldBackend(1);

    // 1. Start a lookup for A and hold its backend response.
    const oldA = service.getCaseIdByCaseUrn('A', false);
    await settle();
    // 2. Complete a newer refresh of A with a new case ID.
    const newA = service.getCaseIdByCaseUrn('A', true);
    await settle();
    held[1]!.release(NEW_ID);
    expect((await newA).caseId).toBe(NEW_ID);
    // 3. Complete a lookup for B, which evicts A.
    const b = service.getCaseIdByCaseUrn('B', false);
    await settle();
    held[2]!.release(B_ID);
    expect((await b).caseId).toBe(B_ID);
    expect(service.size).toBe(1);
    // 4. Release the original A lookup with the old case ID. Its own caller still gets that reply.
    held[0]!.release(OLD_ID);
    expect((await oldA).caseId).toBe(OLD_ID);
    expect(service.inFlightSize).toBe(0);

    // 5. Read A without refresh: the old ID is not served from cache; the backend is asked again.
    const readA = service.getCaseIdByCaseUrn('A', false);
    await settle();
    expect(client.getCaseFileByCaseUrn).toHaveBeenCalledTimes(4);
    held[3]!.release(NEW_ID);
    expect((await readA).caseId).toBe(NEW_ID);
    expect(service.size).toBe(1);
  });

  it('still caches the newest result when it finishes after an older one', async () => {
    const { service, client, held, settle } = heldBackend(1);
    const oldA = service.getCaseIdByCaseUrn('A', false);
    const newA = service.getCaseIdByCaseUrn('A', true);
    await settle();
    held[0]!.release(OLD_ID);
    await oldA;
    held[1]!.release(NEW_ID);
    await newA;
    expect((await service.getCaseIdByCaseUrn('A', false)).caseId).toBe(NEW_ID);
    expect(client.getCaseFileByCaseUrn).toHaveBeenCalledTimes(2);
  });

  it('caches an older result when the newer call fails', async () => {
    const { service, client, held, settle } = heldBackend(1);
    const oldA = service.getCaseIdByCaseUrn('A', false);
    const newA = service.getCaseIdByCaseUrn('A', true);
    await settle();
    held[1]!.fail(new Error('backend down'));
    await expect(newA).rejects.toThrow('backend down');
    held[0]!.release(OLD_ID);
    await oldA;
    expect((await service.getCaseIdByCaseUrn('A', false)).caseId).toBe(OLD_ID);
    expect(client.getCaseFileByCaseUrn).toHaveBeenCalledTimes(2);
    expect(service.inFlightSize).toBe(0);
  });

  it('keeps ordering records only while calls are running', async () => {
    const { service, held, settle } = heldBackend(10);
    const lookups = Array.from({ length: 50 }, (_, i) => service.getCaseIdByCaseUrn(`URN${i}`, false));
    await settle();
    expect(service.inFlightSize).toBe(50);
    held.slice(0, 25).forEach((h) => h.release(CASE_ID));
    held.slice(25).forEach((h) => h.fail(new Error('down')));
    await Promise.allSettled(lookups);
    expect(service.inFlightSize).toBe(0);
    expect(service.size).toBe(10);
  });
});

describe('cache config', () => {
  it('defaults to a one-hour TTL and 10,000 entries', () => {
    expect(loadConfig({}).cache).toEqual({ ttlMs: 3_600_000, maxEntries: 10_000 });
    expect(loadConfig({ CACHE_TTL_SECONDS: '0.5', CACHE_MAX_ENTRIES: '1' }).cache).toEqual({
      ttlMs: 500,
      maxEntries: 1,
    });
  });

  it.each([
    [{ CACHE_TTL_SECONDS: '0' }, 'Invalid CACHE_TTL_SECONDS'],
    [{ CACHE_TTL_SECONDS: 'never' }, 'Invalid CACHE_TTL_SECONDS'],
    [{ CACHE_MAX_ENTRIES: '0' }, 'Invalid CACHE_MAX_ENTRIES'],
    [{ CACHE_MAX_ENTRIES: '1.5' }, 'Invalid CACHE_MAX_ENTRIES'],
    [{ CACHE_MAX_ENTRIES: '' }, 'Invalid CACHE_MAX_ENTRIES'],
  ])('rejects %j', (env, message) => {
    expect(() => loadConfig(env)).toThrow(message);
  });
});
