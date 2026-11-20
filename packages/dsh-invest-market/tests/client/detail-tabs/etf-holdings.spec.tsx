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
    ctx: { target: { instrumentId }, openSymbol: open } as unknown as DetailContext,
    deps: { data, cache, localeSource: createLocaleSource() },
  });
}

describe('etfHoldingsOf', () => {
  it('东财/交易所/ FMP 都能归一', () => {
    expect(etfHoldingsOf('eastmoney.sh.etf:510050')).toMatchObject({ id: 'eastmoney:etf-holdings', ticker: '510050' });
    expect(etfHoldingsOf('sse:510050')).toMatchObject({ id: 'eastmoney:etf-holdings', venue: 'eastmoney.sh.etf' });
    // 行情页打开 ETF 详情用的是带市场前缀的腾讯 id；不带前缀也要继续认。
    expect(etfHoldingsOf('tencent:sh510300')).toMatchObject({ id: 'eastmoney:etf-holdings', ticker: '510300', venue: 'eastmoney.sh.etf' });
    expect(etfHoldingsOf('tencent:159919')).toMatchObject({ id: 'eastmoney:etf-holdings', ticker: '159919', venue: 'eastmoney.sz.etf' });
    expect(etfHoldingsOf('fmp:SPY')).toEqual({ id: 'fmp:etf-holdings', ticker: 'SPY' });
    expect(etfHoldingsOf('eastmoney.sh.stock:600519')).toBeUndefined();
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
    expect(open).toHaveBeenCalledWith('tencent:sh600519');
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
    expect(open).toHaveBeenCalledWith('fmp:AAPL');
  });

  it('空持仓显示空态', async () => {
    mounted = mount(tab(fakeData({ ticker: 'SPY', rows: [] }).api, 'fmp:SPY'));
    await settle();
    expect(mounted.text()).toContain(DICT_EN['state.empty']);
  });
});
