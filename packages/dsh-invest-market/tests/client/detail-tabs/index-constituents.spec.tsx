/**
 * 成分股 tab：多来源回退、权重、板块、分页、点行切标的。
 */

import { afterEach, describe, expect, it, vi } from 'vitest';
import { createElement } from 'react';
import type { DetailContext, InvestDataApi } from 'dsh-invest/client/service';
import { ConstituentsTab } from '../../../src/client/detail-tabs/index-constituents.tsx';
import { createDatasetCacheClient, type DatasetCache } from '../../../src/client/dataset-cache.ts';
import { createLocaleSource, DICT_EN } from '../../../src/client/i18n.ts';
import { flush, mount, settle, type Mounted } from '../helpers/kit.ts';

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

const CSI = {
  index: '000300',
  asOf: '2026-11-19',
  source: 'csi',
  rows: [
    { code: '600519', name: '贵州茅台', exchange: '上海证券交易所', weightPercent: 0.5 },
    { code: '000001', name: '平安银行', exchange: '深圳证券交易所', weightPercent: 0.3 },
  ],
};

const BOARD = {
  board: 'BK0475',
  rows: [{ code: '601288', name: '农业银行', market: 1 }],
};

type Behavior = { kind: 'ready'; data: unknown } | { kind: 'empty' } | { kind: 'error' };

function fakeData(behaviors: Record<string, Behavior>) {
  const calls = new Map<string, number>();
  const api = {
    subscribe(id: string, _params: unknown, onData: (frame: unknown) => void, onError?: (error: unknown) => void, onStatus?: (status: string) => void) {
      calls.set(id, (calls.get(id) ?? 0) + 1);
      onStatus?.('live');
      const behavior = behaviors[id] ?? { kind: 'error' };
      if (behavior.kind === 'error') onError?.({ code: 'upstream-error', message: id });
      else if (behavior.kind === 'empty') onData({ data: null, asOf: 1 });
      else onData({ data: behavior.data, asOf: 1 });
      return () => {};
    },
    refresh: vi.fn(),
    peek: () => undefined,
    status: () => 'live',
  } as unknown as InvestDataApi;
  return { api, calls: (id: string) => calls.get(id) ?? 0 };
}

function context(instrumentId: string) {
  const openSymbol = vi.fn();
  const ctx = { target: { instrumentId }, openSymbol } as unknown as DetailContext;
  return { ctx, openSymbol };
}

function tab(data: InvestDataApi, instrumentId: string, open = vi.fn()) {
  return createElement(ConstituentsTab, {
    ctx: { target: { instrumentId }, openSymbol: open } as unknown as DetailContext,
    deps: { data, cache: freshCache(), localeSource: createLocaleSource() },
  });
}

describe('market:constituents', () => {
  it('东财失败后回退到中证，显示权重，点行切标的', async () => {
    const fake = fakeData({
      'eastmoney:index-constituents': { kind: 'error' },
      'cnindex:csi-constituents': { kind: 'ready', data: CSI },
    });
    const { open } = { open: vi.fn() };
    mounted = mount(tab(fake.api, 'eastmoney.index:000300', open));
    await settle();
    const root = mounted.query('[data-testid="market-constituents"]');
    expect(root?.textContent).toContain('2 constituents');
    expect(root?.textContent).toContain('0.50%');
    expect(root?.textContent).toContain('official');
    expect(fake.calls('cnindex:csi-constituents')).toBe(1);

    await flush(() => {
      (mounted!.query('[data-testid="market-constituent"]') as HTMLElement | null)?.click();
    });
    expect(open).toHaveBeenCalledWith('tencent:sh600519');
  });

  it('空态不继续请求下一个来源', async () => {
    const fake = fakeData({
      'eastmoney:index-constituents': { kind: 'empty' },
      'cnindex:csi-constituents': { kind: 'ready', data: CSI },
    });
    mounted = mount(tab(fake.api, 'tencent:sh000300'));
    await settle();
    expect(mounted.text()).toContain(DICT_EN['state.empty']);
    expect(fake.calls('cnindex:csi-constituents')).toBe(0);
  });

  it('板块 target 只订阅 board-members', async () => {
    const fake = fakeData({
      'eastmoney:board-members': { kind: 'ready', data: BOARD },
    });
    mounted = mount(tab(fake.api, 'eastmoney.board:BK0475'));
    await settle();
    expect(mounted.text()).toContain('农业银行');
    expect(fake.calls('eastmoney:board-members')).toBe(1);
    expect(fake.calls('eastmoney:index-constituents')).toBe(0);
  });

  it('大名单默认只画 200 行，点“更多”再加', async () => {
    const rows = Array.from({ length: 250 }, (_, at) => ({
      code: String(600000 + at), name: `股票${at}`, market: 1,
    }));
    const fake = fakeData({
      'eastmoney:index-constituents': { kind: 'ready', data: { index: '000001', rows } },
    });
    mounted = mount(tab(fake.api, 'eastmoney.index:000001'));
    await settle();
    expect(mounted.queryAll('[data-testid="market-constituent"]')).toHaveLength(200);
    await flush(() => {
      (mounted!.query('.dsh-invest-market-constituent-more') as HTMLElement | null)?.click();
    });
    expect(mounted.queryAll('[data-testid="market-constituent"]')).toHaveLength(250);
  });

  it('非指数 target 给出可断言说明', () => {
    mounted = mount(tab(fakeData({}).api, 'tencent:600519'));
    expect(mounted.text()).toContain(DICT_EN['constituents.notIndex']);
  });
});
