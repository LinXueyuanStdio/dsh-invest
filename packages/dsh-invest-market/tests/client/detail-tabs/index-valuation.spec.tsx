/**
 * 指数估值 tab。
 */

import { afterEach, describe, expect, it, vi } from 'vitest';
import { createElement } from 'react';
import type { DetailContext, InvestDataApi } from 'dsh-invest/client/service';
import { IndexValuationTab } from '../../../src/client/detail-tabs/index-valuation.tsx';
import { createDatasetCacheClient, type DatasetCache } from '../../../src/client/dataset-cache.ts';
import { createLocaleSource } from '../../../src/client/i18n.ts';
import { mount, settle, type Mounted } from '../helpers/kit.ts';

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

function tab(data: InvestDataApi) {
  cache = createDatasetCacheClient({ storage: null, flushMs: 60_000 });
  return createElement(IndexValuationTab, {
    ctx: { target: { instrumentId: 'eastmoney.index:000300' } } as unknown as DetailContext,
    deps: { data, cache, localeSource: createLocaleSource() },
  });
}

describe('market:index-valuation', () => {
  it('显示 PE/股息率/日期', async () => {
    const fake = fakeData({
      index: '000300', asOf: '2026-11-19',
      peTotal: 13.77, peCalculation: 15, dividendYieldTotalPercent: 3.04, dividendYieldCalculationPercent: 2.73,
    });
    mounted = mount(tab(fake.api));
    await settle();
    expect(fake.calls[0]).toEqual({ id: 'cnindex:index-valuation', params: { index: '000300' } });
    expect(mounted.text()).toContain('13.77');
    expect(mounted.text()).toContain('3.04%');
    expect(mounted.text()).toContain('2026-11-19');
  });
});
