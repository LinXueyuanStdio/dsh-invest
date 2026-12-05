/**
 * 资金与股东 tab：五段独立状态、单段失败不拖垮整页。
 */

import { afterEach, describe, expect, it, vi } from 'vitest';
import { createElement } from 'react';
import type { DetailContext, InvestDataApi } from 'dsh-invest/client/service';
import { OwnershipTab } from '../../../src/client/detail-tabs/ownership.tsx';
import { createDatasetCacheClient, type DatasetCache } from '../../../src/client/dataset-cache.ts';
import { createLocaleSource, DICT_EN } from '../../../src/client/i18n.ts';
import { mount, settle, type Mounted } from '../helpers/kit.ts';

let mounted: Mounted | undefined;
let cache: DatasetCache | undefined;

afterEach(() => {
  mounted?.unmount();
  mounted = undefined;
  cache?.dispose();
  cache = undefined;
});

const PAYLOAD = {
  venue: 'eastmoney.sh.stock',
  ticker: '600519',
  sections: {
    dragonTiger: { status: 'ready', rows: [{ date: '2026-11-18', reason: '日涨幅偏离值达7%', netBuy: 12345678 }] },
    margin: { status: 'ready', rows: [{ date: '2026-11-19', financingBalance: 1000000, totalBalance: 1200000 }] },
    holders: { status: 'ready', rows: [{ date: '2026-09-30', holderNum: 120000, changeRatio: -3.2 }] },
    dividends: { status: 'empty', rows: [] },
    blockTrades: { status: 'error', rows: [], message: 'boom' },
  },
};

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

function tab(data: InvestDataApi) {
  cache = createDatasetCacheClient({ storage: null, flushMs: 60_000 });
  return createElement(OwnershipTab, {
    ctx: { target: { instrumentId: 'tencent:600519', venue: 'tencent', ticker: '600519' } } as unknown as DetailContext,
    deps: { data, cache, localeSource: createLocaleSource() },
  });
}

describe('market:ownership', () => {
  it('五段标题都在；单段 error/empty 各有文案', async () => {
    const fake = fakeData(PAYLOAD);
    mounted = mount(tab(fake.api));
    await settle();
    expect(fake.calls[0]?.id).toBe('eastmoney:stock-ownership');
    expect(mounted.text()).toContain(DICT_EN['ownership.dragon']);
    expect(mounted.text()).toContain(DICT_EN['ownership.margin']);
    expect(mounted.text()).toContain(DICT_EN['ownership.holders']);
    expect(mounted.text()).toContain(DICT_EN['ownership.dividends']);
    expect(mounted.text()).toContain(DICT_EN['ownership.block']);
    expect(mounted.text()).toContain('120,000');
    expect(mounted.text()).toContain('-3.20%');
    expect(mounted.text()).toContain(DICT_EN['ownership.sectionError']);
    expect(mounted.text()).toContain(DICT_EN['state.empty']);
  });
});
