/**
 * 全球指数报价 tab：读 sina:world-indices，按模板给「有图/无图」说明。
 *
 * @module dsh-invest-market/tests/client/detail-tabs/world-quote
 */

import { afterEach, describe, expect, it, vi } from 'vitest';
import { createElement } from 'react';
import type { DetailContext, InvestDataApi } from 'dsh-invest/client/service';
import { WorldQuoteTab } from '../../../src/client/detail-tabs/world-quote.tsx';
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

/** 固定载荷的 data 替身，记录订阅。 */
function fakeData(payload: unknown): { readonly api: InvestDataApi; readonly calls: Array<{ id: string }> } {
  const calls: Array<{ id: string }> = [];
  const api = {
    subscribe(id: string, _params: unknown, onData: (frame: unknown) => void, _onError?: unknown, onStatus?: (status: string) => void) {
      calls.push({ id });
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

/** 挂 tab。 */
function tab(data: InvestDataApi, target: { readonly venue: string; readonly ticker: string }, template: string): ReturnType<typeof createElement> {
  cache = createDatasetCacheClient({ storage: null, flushMs: 60_000 });
  return createElement(WorldQuoteTab, {
    ctx: { target, template } as unknown as DetailContext,
    deps: { data, cache, localeSource: createLocaleSource() },
  });
}

const PAYLOAD = {
  quotes: [{ id: 'hsi', price: 22410.8, change: -430.8, changePct: -1.89, previousClose: 22841.6, open: 22800, high: 22900, low: 22300 }],
  unavailable: [],
};

describe('market:world-quote', () => {
  it('tencent.index 的指数页：读 sina:world-indices，显示报价并说明两段来源', async () => {
    const fake = fakeData(PAYLOAD);
    mounted = mount(tab(fake.api, { venue: 'tencent.index.world', ticker: 'hkHSI' }, 'market:index'));
    await settle();
    expect(fake.calls[0]?.id).toBe('sina:world-indices');
    expect(mounted.text()).toContain('22,410.8');
    expect(mounted.text()).toContain('-1.89%');
    expect(mounted.text()).toContain(DICT_EN['globalQuote.worldSource']);
  });

  it('quote-only 页：说清没有可用的 K 线', async () => {
    const nikkei = { ...PAYLOAD, quotes: [{ ...PAYLOAD.quotes[0]!, id: 'nikkei', price: 44946.64 }] };
    mounted = mount(tab(fakeData(nikkei).api, { venue: 'sina.world-indices', ticker: 'nikkei' }, 'market:quote'));
    await settle();
    expect(mounted.text()).toContain(DICT_EN['globalQuote.worldNoChart']);
  });

  it('不是全球指数时不画', async () => {
    mounted = mount(tab(fakeData(PAYLOAD).api, { venue: 'sina', ticker: 'hk:00700' }, 'market:quote'));
    await settle();
    expect(mounted.text()).toContain(DICT_EN['globalQuote.notGlobal']);
  });
});
