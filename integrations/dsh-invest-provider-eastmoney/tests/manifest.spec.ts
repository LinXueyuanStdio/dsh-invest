/** manifest：每个 venue 一份，品种/资产类别/市场声明都取自 venue。 */

import { describe, expect, it } from 'vitest';
import { VENUES } from '../src/shared/descriptor.ts';
import { eastmoneyManifests } from '../src/shared/manifest.ts';

describe('manifests', () => {
  it('七个 venue 各一份，marketType 与 venue 对齐', () => {
    const manifests = eastmoneyManifests();
    const listed = manifests.filter((m) => VENUES.some((v) => v.id === m.id));
    expect(listed.map((m) => m.id)).toEqual(VENUES.map((v) => v.id));
    for (const manifest of listed) {
      const venue = VENUES.find((v) => v.id === manifest.id)!;
      expect(manifest.marketType).toBe(venue.marketType === 'stock' ? 'stock' : undefined);
      expect(manifest.assetClass).toBe(venue.marketType === 'etf' ? 'etf' : 'equity');
      expect(manifest.markets.map((m) => m.family)).toEqual([venue.marketType]);
    }
    const extra = manifests.filter((m) => !VENUES.some((v) => v.id === m.id));
    expect(extra.map((m) => m.id)).toEqual(['eastmoney.index', 'eastmoney.board']);
    for (const manifest of extra) {
      expect(manifest.assetClass).toBe('index');
      expect(manifest.facets.history).toBeDefined();
      expect(manifest.facets.catalog).toBeUndefined();
    }
    // 指数/板块复用 stock 市场轴，但代码形态不同：不能用股票 matcher，
    // 否则上证 000001 / 板块 BK0475 都会被判成「不属于该 venue」。
    const index = extra.find((m) => m.id === 'eastmoney.index')!;
    const board = extra.find((m) => m.id === 'eastmoney.board')!;
    const matcher = (m: typeof index) =>
      (m.markets[0]?.symbols as { matches?: (ticker: string) => boolean }).matches!;
    expect(matcher(index)('000001')).toBe(true);
    expect(matcher(index)('600519')).toBe(true);
    expect(matcher(index)('BK0475')).toBe(false);
    expect(matcher(board)('BK0475')).toBe(true);
    expect(matcher(board)('000001')).toBe(false);
  });

  it('detail 只挂一份（股票侧），避免合并式 profile 读三遍', () => {
    const manifests = eastmoneyManifests();
    const withDetail = manifests.filter((m) => m.facets.detail !== undefined);
    expect(withDetail.map((m) => m.id)).toEqual(['eastmoney.sh.stock']);
  });
});
