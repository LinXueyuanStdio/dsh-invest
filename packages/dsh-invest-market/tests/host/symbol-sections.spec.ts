import { describe, expect, it } from 'vitest';
import type { SceneDeclaration } from 'dsh-invest';
import { apply } from '../../src/index.ts';

function register() {
  const scenes = new Map<string, SceneDeclaration>();
  const disposers: Array<() => void> = [];
  const invest = {
    provideScene(scene: SceneDeclaration) {
      scenes.set(scene.id, scene);
      return () => { scenes.delete(scene.id); };
    },
  };
  apply({
    effect() {},
    inject(names, inject) {
      if (names.length !== 1 || names[0] !== 'invest') return;
      const dispose = inject({ get: () => invest });
      if (dispose) disposers.push(dispose);
    },
  });
  function sections(symbol: { venue: string; market: string; ticker: string }) {
    const result: Record<string, unknown> = {};
    for (const { id, instrumentSections } of scenes.values()) {
      for (const [section, map] of Object.entries(instrumentSections ?? {})) {
        const params = map(symbol, 7);
        if (params) result[section] = { id, params };
      }
    }
    return result;
  }
  return { sections, dispose: () => disposers.forEach(dispose => dispose()) };
}

describe('标的分区注册', () => {
  it('同一个 A 股标的分别按来源代码和公司市场映射，卸载时撤销全部分区', () => {
    const { sections, dispose } = register();
    const symbol = { venue: 'tencent', market: 'stock', ticker: 'sh600519' };
    const company = { market: 'cn', ticker: '600519' };
    const stock = { venue: 'tencent', ticker: '600519' };
    expect(sections(symbol)).toEqual({
      reports: { id: 'instrument:stock-research', params: { ...stock, limit: 7 } },
      industry: { id: 'instrument:stock-sectors', params: stock },
      themes: { id: 'instrument:stock-sectors', params: stock },
      valuation: { id: 'instrument:company-fundamental', params: company },
      financials: { id: 'instrument:financials', params: company },
      events: { id: 'instrument:stock-events', params: company },
    });
    dispose();
    expect(sections(symbol)).toEqual({});
  });

  it.each([
    ['longbridge', '700.HK', 'hk', '700'],
    ['fmp', 'AAPL', 'us', 'AAPL'],
  ])('海外公司 %s %s 只映射财务与估值', (venue, ticker, market, code) => {
    const params = { market, ticker: code };
    expect(register().sections({ venue, ticker, market: 'stock' })).toEqual({
      valuation: { id: 'instrument:company-fundamental', params },
      financials: { id: 'instrument:financials', params },
    });
  });

  it('指数关联跟踪基金，ETF 保留所属板块，二者都不映射个股基本面', () => {
    const { sections } = register();
    expect(sections({ venue: 'tencent.index', market: 'stock', ticker: 'sh000001' })).toEqual({
      related: { id: 'instrument:tracking-fund', params: { index: '000001' } },
    });
    const params = { venue: 'sse', ticker: '510300' };
    expect(sections({ ...params, market: 'etf' })).toEqual({
      industry: { id: 'instrument:stock-sectors', params },
      themes: { id: 'instrument:stock-sectors', params },
    });
  });

  it.each([
    ['tencent', 'stock', 'sh000001'],
    ['eastmoney.sh.stock', 'stock', '000001'],
    ['tencent', 'stock', '510300'],
    ['tencent', 'spot', '600519'],
    ['other', 'stock', '600519'],
    ['binance', 'linear-usdt', 'TSLA/USDT:USDT'],
  ])('不为未覆盖的 %s %s %s 猜测场景', (venue, market, ticker) => {
    expect(register().sections({ venue, market, ticker })).toEqual({});
  });
});
