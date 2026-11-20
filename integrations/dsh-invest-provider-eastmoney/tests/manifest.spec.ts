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
  });

  it('detail 只挂一份（股票侧），避免合并式 profile 读三遍', () => {
    const manifests = eastmoneyManifests();
    const withDetail = manifests.filter((m) => m.facets.detail !== undefined);
    expect(withDetail.map((m) => m.id)).toEqual(['eastmoney.sh.stock']);
  });
});
