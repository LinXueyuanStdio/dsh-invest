/**
 * ETF 持仓 tab：A 股走天天基金、美股走 FMP，权重与点行。
 */

import { afterEach, describe, expect, it, vi } from 'vitest';
import { createElement } from 'react';
import type { DetailContext, InvestDataApi } from 'dsh-invest/client/service';
import { EtfHoldingsTab } from '../../../src/client/detail-tabs/etf-holdings.tsx';
import { createDatasetCacheClient, type DatasetCache } from '../../../src/client/dataset-cache.ts';
import { createLocaleSource, DICT_EN } from '../../../src/client/i18n.ts';
import { etfHoldingsOf } from '../../../src/client/instrument-link.ts';
import { flush, mount, settle, type Mounted } from '../helpers/kit.ts';

let mounted: Mounted | undefined;
let cache: DatasetCache | undefined;

afterEach(() => {
  mounted?.unmount();
  mounted = undefined;
  cache?.dispose();
  cache = undefined;
});

function fakeData(payload: unknown) {
  const calls: Array<{ id: string; params: unknown }> = [];
  const api = {
    subscribe(id: string, params: unknown, onData: (frame: unknown) => void, _onError?: unknown, onStatus?: (status: string) => void) {
      calls.push({ id, params });
      onStatus?.('live');
      onData({ data: payload, asOf: 1 });
      return () => {};
    },
    refresh: vi.fn(),
    peek: () => undefined,
    status: () => 'live',
  } as unknown as InvestDataApi;
  return { api, calls };
}

function tab(data: InvestDataApi, instrumentId: string, open = vi.fn()) {
  cache = createDatasetCacheClient({ storage: null, flushMs: 60_000 });
  return createElement(EtfHoldingsTab, {
    ctx: {
      target: (() => {
        const at = instrumentId.indexOf(':');
        return { instrumentId, venue: at < 0 ? '' : instrumentId.slice(0, at), ticker: at < 0 ? instrumentId : instrumentId.slice(at + 1) };
      })(),
      openSymbol: open,
    } as unknown as DetailContext,
    deps: { data, cache, localeSource: createLocaleSource() },
  });
}

describe('etfHoldingsOf', () => {
  it('只挑数据源，不改写 venue；股票不算 ETF', () => {
    // venue 原样透传（数据集只认 6 位代码），不再拼 `eastmoney.*.etf`。
    expect(etfHoldingsOf({ venue: 'eastmoney.sh.etf', ticker: '510050' }))
      .toEqual({ id: 'eastmoney:etf-holdings', ticker: '510050', venue: 'eastmoney.sh.etf' });
    expect(etfHoldingsOf({ venue: 'sse', ticker: '510050' }))
      .toEqual({ id: 'eastmoney:etf-holdings', ticker: '510050', venue: 'sse' });
    // 腾讯的 ETF 可以是带前缀的写法。
    expect(etfHoldingsOf({ venue: 'tencent', ticker: 'sh510300' }))
      .toEqual({ id: 'eastmoney:etf-holdings', ticker: '510300', venue: 'tencent' });
    expect(etfHoldingsOf({ venue: 'tencent', ticker: '159919' }))
      .toEqual({ id: 'eastmoney:etf-holdings', ticker: '159919', venue: 'tencent' });
    expect(etfHoldingsOf({ venue: 'fmp', ticker: 'SPY' })).toEqual({ id: 'fmp:etf-holdings', ticker: 'SPY' });
    expect(etfHoldingsOf({ venue: 'eastmoney.sh.stock', ticker: '600519' })).toBeUndefined();
    expect(etfHoldingsOf({ venue: 'longbridge', ticker: '0700.HK' })).toBeUndefined();
  });
});

describe('market:etf-holdings', () => {
  it('A 股 ETF 订阅天天基金并显示权重/点击', async () => {
    const fake = fakeData({
      venue: 'eastmoney.sh.etf', ticker: '510050', asOf: '2026-09-30',
      rows: [{ code: '600519', name: '贵州茅台', weightPercent: 9.12 }],
    });
    const open = vi.fn();
    mounted = mount(tab(fake.api, 'eastmoney.sh.etf:510050', open));
    await settle();
    expect(fake.calls[0]).toMatchObject({
      id: 'eastmoney:etf-holdings',
      params: { venue: 'eastmoney.sh.etf', ticker: '510050' },
    });
    expect(mounted.text()).toContain('9.12%');
    expect(mounted.query('.dsh-invest-market-constituent-column-price')).not.toBeNull();
    await flush(() => {
      (mounted!.query('[data-testid="market-constituent"]') as HTMLElement | null)?.click();
    });
    expect(open).toHaveBeenCalledWith({ instrumentId: 'tencent:sh600519', venue: 'tencent', ticker: 'sh600519' });
  });

  it('FMP ETF 用 ticker 参数，点美股行走 FMP 详情', async () => {
    const fake = fakeData({ ticker: 'SPY', rows: [{ code: 'AAPL', name: 'Apple', weightPercent: 7.1 }] });
    const open = vi.fn();
    mounted = mount(tab(fake.api, 'fmp:SPY', open));
    await settle();
    expect(fake.calls[0]).toMatchObject({ id: 'fmp:etf-holdings', params: { ticker: 'SPY' } });
    expect(mounted.text()).toContain('Apple');
    expect(mounted.text()).toContain('7.10%');
    expect(mounted.query('.dsh-invest-market-constituent-column-price')).toBeNull();
    await flush(() => {
      (mounted!.query('[data-testid="market-constituent"]') as HTMLElement | null)?.click();
    });
    expect(open).toHaveBeenCalledWith({ instrumentId: 'fmp:AAPL', venue: 'fmp', ticker: 'AAPL' });
  });

  it('空持仓显示空态', async () => {
    mounted = mount(tab(fakeData({ ticker: 'SPY', rows: [] }).api, 'fmp:SPY'));
    await settle();
    expect(mounted.text()).toContain(DICT_EN['state.empty']);
  });
});
