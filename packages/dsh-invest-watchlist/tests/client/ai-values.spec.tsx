/**
 * AI 值的前端缓存:先画缓存,宿主结果到了以后不能被更慢的 IndexedDB 读盖回去。
 */

import { describe, expect, it, vi } from 'vitest';
import { createElement } from 'react';
import type { AiApi } from '../../src/client/ai.ts';
import { useAiValues } from '../../src/client/ai-values.ts';
import type { AiGroupSnapshot } from '../../src/shared/ai.ts';
import { flush, mount } from './helpers/kit.ts';

const cacheMock = vi.hoisted(() => ({
  readAiCache: vi.fn(),
  writeAiCache: vi.fn(),
}));

vi.mock('../../src/client/ai-cache.ts', () => cacheMock);

function snapshot(text: string): AiGroupSnapshot {
  return {
    groupId: 'g',
    savedAt: 1,
    stale: [],
    values: [{ columnId: 'c', metricIndex: 0, membershipId: 'm', text, status: 'ok', computedAt: 1 }],
    runs: [],
  };
}

function Probe(props: { readonly api: AiApi }): ReturnType<typeof createElement> {
  const ai = useAiValues({ api: props.api, scopeKey: 's', groupId: 'g', active: false, locale: 'zh' });
  return createElement('span', { 'data-testid': 'value' }, ai.snapshot?.values[0]?.text ?? 'none');
}

function deferred<T>(): { promise: Promise<T>; resolve(value: T): void } {
  let resolve!: (value: T) => void;
  const promise = new Promise<T>((done) => { resolve = done; });
  return { promise, resolve };
}

function apiWith(values: Promise<{ ok: true; snapshot: AiGroupSnapshot }>): AiApi {
  return {
    values: () => values,
    refresh: vi.fn(),
    runs: vi.fn(),
  } as unknown as AiApi;
}

describe('AI 值缓存', () => {
  it('缓存先到就先画缓存;宿主快照到了再覆盖', async () => {
    const host = deferred<{ ok: true; snapshot: AiGroupSnapshot }>();
    const cache = deferred<AiGroupSnapshot | undefined>();
    cacheMock.readAiCache.mockReturnValue(cache.promise);
    const view = mount(createElement(Probe, { api: apiWith(host.promise) }));
    await flush(async () => { cache.resolve(snapshot('缓存')); await Promise.resolve(); });
    expect(view.query('[data-testid="value"]')?.textContent).toBe('缓存');
    await flush(async () => { host.resolve({ ok: true, snapshot: snapshot('宿主') }); await Promise.resolve(); });
    expect(view.query('[data-testid="value"]')?.textContent).toBe('宿主');
    view.unmount();
  });

  it('宿主先到以后,更慢的缓存读不能把新值盖回去', async () => {
    const host = deferred<{ ok: true; snapshot: AiGroupSnapshot }>();
    const cache = deferred<AiGroupSnapshot | undefined>();
    cacheMock.readAiCache.mockReturnValue(cache.promise);
    const view = mount(createElement(Probe, { api: apiWith(host.promise) }));
    await flush(async () => { host.resolve({ ok: true, snapshot: snapshot('宿主') }); await Promise.resolve(); });
    await flush(async () => { cache.resolve(snapshot('旧缓存')); await Promise.resolve(); });
    expect(view.query('[data-testid="value"]')?.textContent).toBe('宿主');
    view.unmount();
  });
});
