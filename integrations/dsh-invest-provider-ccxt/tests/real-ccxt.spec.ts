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
import { discoverExchanges } from '../src/host/discovery.ts';
import { createCcxtExchangeAdapter } from '../src/host/exchange.ts';
import { ccxtExecutorMarkets, createCcxtExecutorFactory } from '../src/host/executors.ts';
import { createCcxtBarSource } from '../src/host/lake.ts';
import { ccxtVenue } from '../src/host/venue.ts';
import { CURATED_IDS } from '../src/shared/catalog.ts';

const http = async () => ({ status: 200, body: {} });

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
      expect(typeof info.spot).toBe('boolean');
      expect(typeof info.perp).toBe('boolean');
      expect(Array.isArray(info.requiredCredentials)).toBe(true);
      expect(Number.isFinite(info.rateLimitMs)).toBe(true);
      expect(info.apiUrl).toMatch(/^https?:\/\//);
    }

    const capable = infos.filter((info) => info.hasFetchOHLCV);
    const conservative = infos.filter((info) => info.timeframes.length === 0);
    const spotOnly = infos.filter((info) => info.spot && !info.perp);
    const perpOnly = infos.filter((info) => !info.spot && info.perp);
    console.info(
      `[real-ccxt] ${infos.length} exchanges | OHLCV ${capable.length}`
      + ` | spot ${infos.filter((info) => info.spot).length}`
      + ` | perp ${infos.filter((info) => info.perp).length}`
      + ` | sandbox ${infos.filter((info) => info.sandbox).length}`
      + ` | credentials ${infos.filter((info) => info.requiredCredentials.length > 0).length}`
      + ` | 保守默认 ${conservative.length}${conservative.length === 0 ? '' : `: ${conservative.map((info) => info.id).join(',')}`}`,
    );
    // 真实表里两种单市场交易所都存在;能力过滤必须有可观察的两种结果,
    // 否则「过滤」可能只是把所有交易所都判成同一档。
    expect(spotOnly.length).toBeGreaterThan(0);
    expect(perpOnly.length).toBeGreaterThan(0);
    expect(infos.filter((info) => !info.spot && !info.perp)).toEqual([]);
    // 绝大多数 ccxt 交易所都该有 K 线;如果这个数掉到一半,是 ccxt 版本形状变了。
    expect(capable.length).toBeGreaterThan(80);
  }, 60_000);

  it('每个交易所都能造出适配器 / venue / 湖驱动 / 执行器工厂', async () => {
    const infos = await discoverExchanges();
    let adapters = 0;
    let drivers = 0;
    let factories = 0;
    for (const info of infos) {
      const adapter = createCcxtExchangeAdapter(info);
      expect(adapter.id).toBe(info.id);
      expect(adapter.executorIds).toEqual([`ccxt:${info.id}:spot`, `ccxt:${info.id}:perp`]);
      adapters += 1;

      const venue = ccxtVenue({ id: info.id, market: 'any' });
      expect(venue.id).toBe(info.id);
      expect(venue.timeframes.length).toBeGreaterThan(0);

      if (info.hasFetchOHLCV) {
        const driver = createCcxtBarSource({ id: info.id, http, rateLimitMs: info.rateLimitMs });
        expect(driver.marketTypes).toEqual(['spot', 'perp']);
        expect(driver.limits.weightPerMinute).toBeGreaterThan(0);
        drivers += 1;
      }

      const markets = ccxtExecutorMarkets(info);
      expect(markets.length).toBeGreaterThan(0);
      for (const market of markets) {
        const factory = createCcxtExecutorFactory(info, market);
        expect(factory.id).toBe(`ccxt:${info.id}:${market}`);
        expect(factory.venue).toBe(info.id);
        factories += 1;
      }
    }
    expect(adapters).toBe(104);
    expect(drivers).toBeGreaterThan(80);
    // 不再是 104 × 2:只支持一边的交易所只注册一条。
    expect(factories).toBe(
      infos.reduce((count, info) => count + ccxtExecutorMarkets(info).length, 0),
    );
    expect(factories).toBeGreaterThan(104);
    expect(factories).toBeLessThan(208);
  }, 60_000);
});
