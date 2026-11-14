import { describe, expect, it, vi } from 'vitest';
import type { FmpAuth } from '../src/host/auth.ts';
import { fmpManifests } from '../src/shared/manifest.ts';

/** 只会 resolve 的凭据替身；不触网。 */
const auth = { resolve: vi.fn(async () => 'test-key'), refName: () => 'TEST_KEY' } as unknown as FmpAuth;

describe('fmpManifests', () => {
  it('一份 manifest：catalog + history，没有 stream', () => {
    const [manifest] = fmpManifests({ auth, intraday: () => true });
    expect(manifest!.id).toBe('fmp');
    expect(manifest!.assetClass).toBe('equity');
    expect(manifest!.marketType).toBe('stock');
    expect(manifest!.markets[0]!.family).toBe('stock');
    expect(manifest!.facets.catalog).toBeDefined();
    expect(manifest!.facets.history).toBeDefined();
    expect(manifest!.facets.stream).toBeUndefined();
  });

  it('周期表是全集，含 4h；adjust 只有 none', () => {
    const [manifest] = fmpManifests({ auth, intraday: () => false });
    const caps = manifest!.facets.history!.caps;
    expect(caps.timeframes).toEqual(['1m', '5m', '15m', '30m', '60m', '4h', '1d', '1w', '1M']);
    expect(caps.adjust).toEqual(['none']);
    expect(caps.pageSize).toBe(5000);
  });

  it('intraday 关闭时分钟请求在本地拒绝，且不触网', async () => {
    const [manifest] = fmpManifests({ auth, intraday: () => false });
    const fetchJson = vi.fn();
    await expect(manifest!.facets.history!.fetch({
      series: { venue: 'fmp', family: 'stock', symbol: 'AAPL', timeframe: '1m', adjust: 'none' },
    }, { fetchJson })).rejects.toMatchObject({ code: 'not-covered' });
    expect(fetchJson).not.toHaveBeenCalled();
  });

  it('缺 Key 的失败消息不包含 Key 值', async () => {
    const missing = {
      resolve: vi.fn(async () => { throw new Error('FMP 缺少 API Key（凭据/环境 FMP_API_KEY 都为空）。'); }),
      refName: () => 'FMP_API_KEY',
    } as unknown as FmpAuth;
    const [manifest] = fmpManifests({ auth: missing, intraday: () => true });
    await expect(manifest!.facets.catalog!.list('stock', { fetchJson: vi.fn() }))
      .rejects.toThrow(/API Key/);
  });
});
