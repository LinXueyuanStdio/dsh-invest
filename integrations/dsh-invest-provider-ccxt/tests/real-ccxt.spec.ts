/**
 * 真实 ccxt 的 104 所构造矩阵（**不联网**）。
 *
 * 前面的合同测试都用假 ccxt;这一条回答的是另一个问题:真的 ccxt 表里每个交易所
 * 能不能被我们实例化、读能力、造出 venue / 湖驱动 / 执行器工厂。构造函数不联网,
 * 所以这里不产生任何请求;`loadMarkets`/`fetchOHLCV` 留给网络烟测。
 *
 * @module tests/real-ccxt
 */

import { describe, expect, it } from 'vitest';
import { discoverExchanges, resolvedMarketTypes } from '../src/host/discovery.ts';
import { ccxtExecutorMarketKey, ccxtExecutorModes, createCcxtExchangeAdapter } from '../src/host/exchange.ts';
import { ccxtExecutorMarkets, createCcxtExecutorFactory } from '../src/host/executors.ts';
import { createCcxtBarSource } from '../src/host/lake.ts';
import { ccxtVenue } from '../src/host/venue.ts';
import { CURATED_IDS } from '../src/shared/catalog.ts';

const http = async () => ({ status: 200, body: {} });

/**
 * 规范市场身份：发现阶段的粗键（`future-usdt` / `option-usdt`）与真加载市场后
 * 的精确键（`future-linear-usdt-20250328` …）都要允许。
 */
const MARKET_TYPE_PATTERN = /^(?:spot|(?:linear|inverse)-[a-z0-9]+|future-(?:[a-z0-9]+|(?:linear|inverse)-[a-z0-9]+-\d{8})|option-(?:[a-z0-9]+|(?:linear|inverse)-[a-z0-9]+-\d{8}-[0-9.eE+-]+-[CP]))$/;

describe('真实 ccxt 104 所矩阵', () => {
  it('发现 104 个交易所,能力字段形状正确', async () => {
    const infos = await discoverExchanges();
    expect(infos).toHaveLength(104);
    const ids = infos.map((info) => info.id);
    expect(new Set(ids).size).toBe(104);
    for (const curated of CURATED_IDS) expect(ids).toContain(curated);

    for (const info of infos) {
      expect(info.id).toMatch(/^[a-z0-9]+$/);
      expect(Array.isArray(info.timeframes)).toBe(true);
      expect(typeof info.hasFetchOHLCV).toBe('boolean');
      expect(typeof info.sandbox).toBe('boolean');
      expect(Array.isArray(info.marketTypes)).toBe(true);
      expect(info.marketTypes.length).toBeGreaterThan(0);
      expect(typeof info.spot).toBe('boolean');
      expect(typeof info.perp).toBe('boolean');
      for (const marketType of info.marketTypes) {
        // 只允许规范身份;粗 `perp` 是这次要拆掉的东西。
        expect(marketType).toMatch(MARKET_TYPE_PATTERN);
        expect(marketType).not.toBe('perp');
      }
      expect(info.spot).toBe(info.marketTypes.includes('spot'));
      expect(Array.isArray(info.requiredCredentials)).toBe(true);
      expect(Number.isFinite(info.rateLimitMs)).toBe(true);
      expect(info.apiUrl).toMatch(/^https?:\/\//);
    }

    const capable = infos.filter((info) => info.hasFetchOHLCV);
    const conservative = infos.filter((info) => info.timeframes.length === 0);
    const spotOnly = infos.filter((info) => info.marketTypes.length === 1 && info.marketTypes[0] === 'spot');
    const derivativeOnly = infos.filter((info) => !info.marketTypes.includes('spot'));
    const mixed = infos.filter((info) => info.marketTypes.includes('spot') && info.marketTypes.length > 1);
    const marketTypeCounts = new Map<string, number>();
    for (const info of infos) {
      for (const marketType of info.marketTypes) {
        marketTypeCounts.set(marketType, (marketTypeCounts.get(marketType) ?? 0) + 1);
      }
    }
    const distribution = [...marketTypeCounts.entries()]
      .sort((left, right) => left[0].localeCompare(right[0]))
      .map(([marketType, count]) => `${marketType}:${count}`)
      .join(', ');
    console.info(
      `[real-ccxt] ${infos.length} exchanges | OHLCV ${capable.length}`
      + ` | spot ${infos.filter((info) => info.marketTypes.includes('spot')).length}`
      + ` | derivative ${infos.filter((info) => info.perp).length}`
      + ` | sandbox ${infos.filter((info) => info.sandbox).length}`
      + ` | credentials ${infos.filter((info) => info.requiredCredentials.length > 0).length}`
      + ` | 保守默认 ${conservative.length}${conservative.length === 0 ? '' : `: ${conservative.map((info) => info.id).join(',')}`}`
      + ` | marketTypes { ${distribution} }`,
    );
    // 真实表里现货-only、衍生品-only、两者都有三种都存在;过滤必须有可观察的三种结果。
    expect(spotOnly.length).toBeGreaterThan(0);
    expect(derivativeOnly.length).toBeGreaterThan(0);
    expect(mixed.length).toBeGreaterThan(0);
    // 结算币静态未知时是 unknown,但绝不能退化成粗 `perp`。
    expect(marketTypeCounts.has('perp')).toBe(false);
    // 绝大多数 ccxt 交易所都该有 K 线;如果这个数掉到一半,是 ccxt 版本形状变了。
    expect(capable.length).toBeGreaterThan(80);
  }, 60_000);

  it('每个交易所都能造出适配器 / venue / 湖驱动 / 执行器工厂', async () => {
    const infos = await discoverExchanges();
    let adapters = 0;
    let drivers = 0;
    let factories = 0;
    for (const info of infos) {
      const modes = ccxtExecutorModes(info);
      const adapter = createCcxtExchangeAdapter(info);
      expect(adapter.id).toBe(info.id);
      expect(adapter.executorIds).toEqual(
        resolvedMarketTypes(info.marketTypes).flatMap((market) => modes.map((mode) => `${mode}:ccxt:${info.id}:${ccxtExecutorMarketKey(market)}`)),
      );
      adapters += 1;

      const venue = ccxtVenue({ id: info.id, market: 'any' });
      expect(venue.id).toBe(info.id);
      expect(venue.timeframes.length).toBeGreaterThan(0);

      if (info.hasFetchOHLCV) {
        const driver = createCcxtBarSource({
          id: info.id,
          http,
          rateLimitMs: info.rateLimitMs,
          marketTypes: resolvedMarketTypes(info.marketTypes),
        });
        expect(driver.marketTypes).toEqual(resolvedMarketTypes(info.marketTypes));
        expect(driver.limits.weightPerMinute).toBeGreaterThan(0);
        drivers += 1;
      }

      const markets = resolvedMarketTypes(ccxtExecutorMarkets(info));
      expect(markets.length).toBeGreaterThan(0);
      for (const market of markets) {
        for (const mode of modes) {
          const factory = createCcxtExecutorFactory(info, market, mode);
          expect(factory.id).toBe(`${mode}:ccxt:${info.id}:${market}`);
          expect(factory.venue).toBe(info.id);
          expect(factory.id.endsWith(':perp')).toBe(false);
          factories += 1;
        }
      }
    }
    expect(adapters).toBe(104);
    expect(drivers).toBeGreaterThan(80);
    // 每个交易所 × 真实 marketType × 它支持的模式;不再有粗 spot/perp 两档。
    expect(factories).toBe(
      infos.reduce((count, info) => {
        return count + ccxtExecutorMarkets(info).length * ccxtExecutorModes(info).length;
      }, 0),
    );
    expect(factories).toBeGreaterThan(104);
  }, 60_000);
});
