/**
 * 所属板块 tab：venue 归一、BK 行、点行开板块。
 */

import { afterEach, describe, expect, it, vi } from 'vitest';
import { createElement } from 'react';
import type { DetailContext, InvestDataApi } from 'dsh-invest/client/service';
import { SectorsTab } from '../../../src/client/detail-tabs/sectors.tsx';
import { createDatasetCacheClient, type DatasetCache } from '../../../src/client/dataset-cache.ts';
import { createLocaleSource } from '../../../src/client/i18n.ts';
import { eastmoneyStockOf } from '../../../src/client/instrument-link.ts';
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
  return createElement(SectorsTab, {
    ctx: { target: { instrumentId }, openSymbol: open } as unknown as DetailContext,
    deps: { data, cache, localeSource: createLocaleSource() },
  });
}

describe('eastmoneyStockOf', () => {
  it('tencent 带/不带市场前缀与东财 ETF 都能归一', () => {
    expect(eastmoneyStockOf('tencent:sh600519')).toEqual({ venue: 'eastmoney.sh.stock', ticker: '600519' });
    expect(eastmoneyStockOf('tencent:600519')).toEqual({ venue: 'eastmoney.sh.stock', ticker: '600519' });
    expect(eastmoneyStockOf('tencent:000001')).toEqual({ venue: 'eastmoney.sz.stock', ticker: '000001' });
    expect(eastmoneyStockOf('eastmoney.sh.etf:510050')).toEqual({ venue: 'eastmoney.sh.stock', ticker: '510050' });
    expect(eastmoneyStockOf('eastmoney.index:000300')).toBeUndefined();
  });
});

describe('market:sectors', () => {
  it('按 venue/ticker 订阅并渲染涨跌', async () => {
    const fake = fakeData({
      venue: 'eastmoney.sh.stock',
      ticker: '600519',
      sectors: [
        { code: 'BK0475', name: '银行Ⅱ', changePct: 1.23 },
        { code: 'BK0896', name: '白酒', changePct: -0.45 },
      ],
    });
    const open = vi.fn();
    mounted = mount(tab(fake.api, 'tencent:600519', open));
    await settle();
    expect(fake.calls[0]).toEqual({
      id: 'eastmoney:stock-sectors',
      params: { venue: 'eastmoney.sh.stock', ticker: '600519' },
    });
    expect(mounted.text()).toContain('银行Ⅱ');
    expect(mounted.text()).toContain('1.23%');
    await flush(() => {
      (mounted!.queryAll('.dsh-invest-market-board-row')[1] as HTMLElement | undefined)?.click();
    });
    expect(open).toHaveBeenCalledWith('eastmoney.board:BK0896');
  });
});
