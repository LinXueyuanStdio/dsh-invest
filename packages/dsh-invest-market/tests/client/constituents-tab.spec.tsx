/**
 * 指数详情页「成分股」tab：数据来自 dataset、四种状态、点行切标的。
 */

import { afterEach, describe, expect, it, vi } from 'vitest';
import { createElement } from 'react';
import type { InvestDataApi } from 'dsh-invest/client/service';
import { ConstituentsTab } from '../../src/client/components/constituents-tab.tsx';
import { createDatasetCacheClient, type DatasetCache } from '../../src/client/dataset-cache.ts';
import { createLocaleSource, DICT_EN } from '../../src/client/i18n.ts';
import { flush, mount, settle, type Mounted } from './helpers/kit.ts';

let mounted: Mounted | undefined;
let cache: DatasetCache | undefined;

afterEach(() => {
  mounted?.unmount();
  mounted = undefined;
  cache?.dispose();
  cache = undefined;
});

function freshCache(): DatasetCache {
  cache = createDatasetCacheClient({ storage: null, flushMs: 60_000 });
  return cache;
}

/** 一帧成分名单。 */
const PAYLOAD = {
  index: '000001',
  rows: [
    { code: '600519', name: '贵州茅台', market: 1 },
    { code: '000001', name: '平安银行', market: 0 },
  ],
};

/** 一个按 id 同步推一帧的数据面。 */
function dataWith(payload: unknown, fail = false) {
  let calls = 0;
  const api = {
    subscribe(_id: string, _params: unknown, onData: (frame: unknown) => void, onError?: (error: unknown) => void, onStatus?: (status: string) => void) {
      calls += 1;
      onStatus?.('live');
      if (fail) {
        onError?.({ code: 'upstream-error', message: 'boom' });
        return () => {};
      }
      onData({ data: payload, asOf: Date.now() });
      return () => {};
    },
    refresh: vi.fn(),
    peek: () => undefined,
    status: () => 'live',
  } as unknown as InvestDataApi;
  return { api, calls: () => calls };
}

function tab(data: InvestDataApi, instrumentId = 'tencent:sh000001', onOpenSymbol = vi.fn()) {
  return createElement(ConstituentsTab, {
    data,
    cache: freshCache(),
    localeSource: createLocaleSource(),
    instrumentId,
    onOpenSymbol,
  });
}

describe('ConstituentsTab', () => {
  it('画出成分名单与只数；点一行切到那只股票', async () => {
    const onOpen = vi.fn();
    mounted = mount(tab(dataWith(PAYLOAD).api, 'tencent:sh000001', onOpen));
    await settle();
    const root = mounted.query('[data-testid="market-constituents"]');
    expect(root?.textContent).toContain('2 constituents');
    expect(root?.textContent).toContain('贵州茅台');
    expect(root?.textContent).toContain('600519');
    expect(mounted.queryAll('[data-testid="market-constituent"]')).toHaveLength(2);

    await flush(() => {
      (mounted!.query('[data-testid="market-constituent"]') as HTMLElement | null)?.click();
    });
    expect(onOpen).toHaveBeenCalledWith('tencent:sh600519');
  });

  it('失败时给可重试说明，重试重新订阅', async () => {
    const fake = dataWith(PAYLOAD, true);
    mounted = mount(tab(fake.api));
    await settle();
    const root = mounted.query('[data-testid="market-constituents"]');
    expect(root?.textContent).toContain(DICT_EN['state.error']);
    expect(root?.textContent).toContain(DICT_EN['state.retry']);
    expect(fake.calls()).toBe(1);

    await flush(() => {
      (mounted!.query('.dsh-invest-market-text-button') as HTMLElement | null)?.click();
    });
    expect(fake.calls()).toBe(2);
  });

  it('空名单是空态，不是错误', async () => {
    mounted = mount(tab(dataWith({ index: '000001', rows: [] }).api));
    await settle();
    const root = mounted.query('[data-testid="market-constituents"]');
    expect(root?.textContent).toContain(DICT_EN['state.empty']);
    expect(root?.textContent).not.toContain(DICT_EN['state.error']);
  });

  it('非 A 股指数给出可断言的说明', () => {
    mounted = mount(tab(dataWith(PAYLOAD).api, 'tencent:600519'));
    expect(mounted.text()).toContain(DICT_EN['constituents.notIndex']);
  });
});
