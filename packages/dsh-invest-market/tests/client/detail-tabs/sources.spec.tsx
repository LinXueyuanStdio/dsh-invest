/**
 * useDetailSources：失败前进、空态停止、换标的重新开始。
 */

import { afterEach, describe, expect, it, vi } from 'vitest';
import { createElement } from 'react';
import type { InvestDataApi } from 'dsh-invest/client/service';
import { createDatasetCacheClient, type DatasetCache } from '../../../src/client/dataset-cache.ts';
import { useDetailSources } from '../../../src/client/detail-tabs/use-detail-sources.ts';
import type { DetailSource } from '../../../src/client/detail-tabs/use-detail-dataset.ts';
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

type Behavior = 'ready' | 'empty' | 'error';

/** 一个按 id 行为的 fake；记录每个 id 被订阅几次。 */
function fakeData(behaviors: Record<string, Behavior>) {
  const calls = new Map<string, number>();
  const api = {
    subscribe(id: string, _params: unknown, onData: (frame: unknown) => void, onError?: (error: unknown) => void, onStatus?: (status: string) => void) {
      calls.set(id, (calls.get(id) ?? 0) + 1);
      onStatus?.('live');
      const behavior = behaviors[id] ?? 'error';
      if (behavior === 'error') onError?.({ code: 'upstream-error', message: id });
      else if (behavior === 'empty') onData({ data: null, asOf: 1 });
      else onData({ data: { value: id }, asOf: 1 });
      return () => {};
    },
    refresh: vi.fn(),
    peek: () => undefined,
    status: () => 'live',
  } as unknown as InvestDataApi;
  return { api, calls: (id: string) => calls.get(id) ?? 0 };
}

function source(id: string, index = '000300'): DetailSource {
  return { id, params: { index } };
}

function Probe(props: { data: InvestDataApi; sources: readonly [DetailSource, ...DetailSource[]] }) {
  const state = useDetailSources(props.data, cache!, props.sources);
  return createElement('div', null,
    createElement('span', { 'data-testid': 'status' }, state.status),
    createElement('span', { 'data-testid': 'source' }, state.sourceId),
    state.status === 'ready'
      ? createElement('span', { 'data-testid': 'value' }, String((state.value as { value: string }).value))
      : null);
}

describe('useDetailSources', () => {
  it('第一个来源 error 时前进到第二个；只订阅当前来源', async () => {
    const fake = fakeData({ a: 'error', b: 'ready' });
    mounted = mount(createElement(Probe, { data: fake.api, sources: [source('a'), source('b')] }));
    await settle();
    expect(mounted.query('[data-testid="status"]')?.textContent).toBe('ready');
    expect(mounted.query('[data-testid="source"]')?.textContent).toBe('b');
    expect(mounted.query('[data-testid="value"]')?.textContent).toBe('b');
    expect(fake.calls('a')).toBe(1);
    expect(fake.calls('b')).toBe(1);
  });

  it('empty 是合法终态，不再请求第二个来源', async () => {
    const fake = fakeData({ a: 'empty', b: 'ready' });
    mounted = mount(createElement(Probe, { data: fake.api, sources: [source('a'), source('b')] }));
    await settle();
    expect(mounted.query('[data-testid="status"]')?.textContent).toBe('empty');
    expect(fake.calls('b')).toBe(0);
  });

  it('全部来源 error 时停在最后一个，不无限回退', async () => {
    const fake = fakeData({ a: 'error', b: 'error' });
    mounted = mount(createElement(Probe, { data: fake.api, sources: [source('a'), source('b')] }));
    await settle();
    expect(mounted.query('[data-testid="status"]')?.textContent).toBe('error');
    expect(mounted.query('[data-testid="source"]')?.textContent).toBe('b');
  });

  it('换标的参数时重新从第一个来源开始', async () => {
    const fake = fakeData({ a: 'error', b: 'ready' });
    mounted = mount(createElement(Probe, { data: fake.api, sources: [source('a', '000300'), source('b', '000300')] }));
    await settle();
    expect(mounted.query('[data-testid="source"]')?.textContent).toBe('b');

    mounted.rerender(createElement(Probe, {
      data: fake.api,
      sources: [source('a', '399001'), source('b', '399001')],
    }));
    await flush();
    expect(mounted.query('[data-testid="source"]')?.textContent).toBe('b');
    expect(fake.calls('a')).toBe(2);
  });
});
