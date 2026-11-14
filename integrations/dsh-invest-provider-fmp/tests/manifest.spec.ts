import { describe, expect, it, vi } from 'vitest';
import type { FmpAuth } from '../src/host/auth.ts';
import { fmpManifests } from '../src/shared/manifest.ts';

/** 只会 resolve 的凭据替身；不触网。 */
const auth = { resolve: vi.fn(async () => 'test-key'), refName: () => 'TEST_KEY' } as unknown as FmpAuth;

describe('fmpManifests', () => {
  it('一份 manifest：catalog + history，没有 stream', () => {
    const [manifest] = fmpManifests({ auth, intraday: true });
    expect(manifest!.id).toBe('fmp');
    expect(manifest!.assetClass).toBe('equity');
    expect(manifest!.marketType).toBe('stock');
    expect(manifest!.markets[0]!.family).toBe('stock');
    expect(manifest!.facets.catalog).toBeDefined();
    expect(manifest!.facets.history).toBeDefined();
    expect(manifest!.facets.stream).toBeUndefined();
  });

  it('intraday 开：caps 含分钟周期与 4h', () => {
    const [manifest] = fmpManifests({ auth, intraday: true });
    expect(manifest!.facets.history!.caps.timeframes)
      .toEqual(['1m', '5m', '15m', '30m', '60m', '4h', '1d', '1w', '1M']);
  });

  it('intraday 关：caps 只有日/周/月，不含任何分钟周期', () => {
    const [manifest] = fmpManifests({ auth, intraday: false });
    const timeframes = manifest!.facets.history!.caps.timeframes;
    expect(timeframes).toEqual(['1d', '1w', '1M']);
    for (const minute of ['1m', '5m', '15m', '30m', '60m', '4h'] as const) {
      expect(timeframes).not.toContain(minute);
    }
  });

  it('adjust 只有 none，pageSize 是上游上限', () => {
    const [manifest] = fmpManifests({ auth, intraday: true });
    const caps = manifest!.facets.history!.caps;
    expect(caps.adjust).toEqual(['none']);
    expect(caps.pageSize).toBe(5000);
  });

  it('缺 Key 的失败消息不包含 Key 值', async () => {
    const missing = {
      resolve: vi.fn(async () => { throw new Error('FMP 缺少 API Key（凭据/环境 FMP_API_KEY 都为空）。'); }),
      refName: () => 'FMP_API_KEY',
    } as unknown as FmpAuth;
    const [manifest] = fmpManifests({ auth: missing, intraday: true });
    await expect(manifest!.facets.catalog!.list('stock', { fetchJson: vi.fn() }))
      .rejects.toThrow(/API Key/);
  });
});
