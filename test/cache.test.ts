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
