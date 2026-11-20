import { describe, expect, it } from 'vitest';
import { tencentManifests } from '../src/shared/manifest.ts';

/*
 * 行情路由按 `VENUE:TICKER` 读历史；多市场 venue 的 ticker 不带市场前缀时，
 * 核心只能用 `defaultMarket` 补那一段（`host/invest/directory.ts` 的
 * `marketOfRead`）。缺了它，裸 `tencent:000002` 会被判成 no-timeframe，
 * 图表页整张空白 —— 2026-11-21 加 ETF 市场时踩过。
 */
describe('tencent manifest 的市场轴', () => {
  it('多市场的行情 venue 声明 defaultMarket，且它是已声明的市场', () => {
    for (const manifest of tencentManifests()) {
      const readsData = manifest.facets.history !== undefined || manifest.facets.snapshot !== undefined;
      if (!readsData || manifest.markets.length <= 1) continue;
      expect(
        manifest.defaultMarket,
        `${manifest.id} 有 ${manifest.markets.length} 个市场却没有 defaultMarket`,
      ).toBeDefined();
      const keys = manifest.markets.map((decl) => decl.family);
      expect(keys).toContain(manifest.defaultMarket);
    }
  });

  it('主 venue 的默认市场是 stock：ETF 与 A 股共用同一批代码', () => {
    const main = tencentManifests().find((one) => one.id === 'tencent');
    expect(main?.markets.map((decl) => decl.family)).toEqual(['stock', 'etf']);
    expect(main?.defaultMarket).toBe('stock');
  });
});
