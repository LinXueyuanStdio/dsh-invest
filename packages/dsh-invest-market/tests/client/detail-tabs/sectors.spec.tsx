/**
 * 所属板块 tab：venue 归一、BK 行、点行开板块。
 */

import { afterEach, describe, expect, it, vi } from 'vitest';
import { createElement } from 'react';
import type { DetailContext, InvestDataApi } from 'dsh-invest/client/service';
import { SectorsTab } from '../../../src/client/detail-tabs/sectors.tsx';
import { createDatasetCacheClient, type DatasetCache } from '../../../src/client/dataset-cache.ts';
import { createLocaleSource } from '../../../src/client/i18n.ts';
import { aShareParamsOf } from '../../../src/client/instrument-link.ts';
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
  const at = instrumentId.indexOf(':');
  return createElement(SectorsTab, {
    ctx: {
      target: {
        instrumentId,
        venue: at < 0 ? '' : instrumentId.slice(0, at),
        ticker: at < 0 ? instrumentId : instrumentId.slice(at + 1),
      },
      openSymbol: open,
    } as unknown as DetailContext,
    deps: { data, cache, localeSource: createLocaleSource() },
  });
}

describe('aShareParamsOf', () => {
  it('只回答「是不是 A 股」，原样透传 venue/ticker，不拼别的 venue', () => {
    expect(aShareParamsOf({ venue: 'tencent', ticker: '600519' })).toEqual({ venue: 'tencent', ticker: '600519' });
    expect(aShareParamsOf({ venue: 'tencent', ticker: 'sh600519' })).toEqual({ venue: 'tencent', ticker: 'sh600519' });
    expect(aShareParamsOf({ venue: 'eastmoney.sh.etf', ticker: '510050' })).toEqual({ venue: 'eastmoney.sh.etf', ticker: '510050' });
    expect(aShareParamsOf({ venue: 'fmp', ticker: 'AAPL' })).toBeUndefined();
    expect(aShareParamsOf({ venue: 'longbridge', ticker: '0700.HK' })).toBeUndefined();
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
      params: { venue: 'tencent', ticker: '600519' },
    });
    expect(mounted.text()).toContain('银行Ⅱ');
    expect(mounted.text()).toContain('1.23%');
    await flush(() => {
      (mounted!.queryAll('.dsh-invest-market-board-row')[1] as HTMLElement | undefined)?.click();
    });
    expect(open).toHaveBeenCalledWith({ instrumentId: 'eastmoney.board:BK0896', venue: 'eastmoney.board', ticker: 'BK0896' });
  });
});
