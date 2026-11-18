/**
 * dataset hook：订阅/退订、四态、重试与旧帧。
 */

import { afterEach, describe, expect, it, vi } from 'vitest';
import { createElement } from 'react';
import type { InvestDataApi } from 'dsh-invest/client/service';
import { useDataset } from '../../src/client/use-dataset.ts';
import { flush, mount, settle, type Mounted } from './helpers/kit.ts';

let mounted: Mounted | undefined;

afterEach(() => {
  mounted?.unmount();
  mounted = undefined;
});

interface Frame {
  data: unknown;
  asOf: number;
  stale?: true;
}

/** 一个可手动推帧的数据面替身。 */
function fakeData(seed?: Frame) {
  let handlers: {
    onData?: (frame: Frame) => void;
    onError?: (error: unknown) => void;
    onStatus?: (status: string) => void;
  } = {};
  let closed = 0;
  const subscribe = vi.fn((
    _id: string,
    _params: unknown,
    onData: (frame: Frame) => void,
    onError?: (error: unknown) => void,
    onStatus?: (status: string) => void,
  ) => {
    handlers = { onData, ...(onError === undefined ? {} : { onError }), ...(onStatus === undefined ? {} : { onStatus }) };
    onStatus?.('live');
    return () => {
      closed += 1;
      handlers = {};
    };
  });
  const api: InvestDataApi = {
    subscribe: subscribe as unknown as InvestDataApi['subscribe'],
    refresh: vi.fn(),
    peek: vi.fn(() => seed as never),
    status: () => 'live',
  };
  return {
    api,
    subscribe,
    closed: () => closed,
    emit: (frame: Frame) => { handlers.onData?.(frame); },
    fail: (error: unknown) => { handlers.onError?.(error); },
    status: (status: string) => { handlers.onStatus?.(status); },
  };
}

/** 探针：把 hook 的四态与重试按钮画出来。 */
function Probe(props: { data: InvestDataApi; nonce?: number }) {
  const state = useDataset<{ n: number }>(props.data, 'demo:one', undefined, props.nonce ?? 0);
  return createElement('div', null,
    createElement('span', { 'data-testid': 'status' }, state.status),
    state.status === 'ready'
      ? createElement('span', { 'data-testid': 'value' }, String(state.value.n))
      : null,
    state.status === 'error'
      ? createElement('button', {
        'data-testid': 'retry',
        onClick: state.retry,
        type: 'button',
      }, 'retry')
      : null);
}

describe('useDataset', () => {
  it('初始 loading；收到帧后 ready；空帧是 empty', async () => {
    const fake = fakeData();
    mounted = mount(createElement(Probe, { data: fake.api }));
    expect(mounted.query('[data-testid="status"]')?.textContent).toBe('loading');

    await flush(() => { fake.emit({ data: { n: 7 }, asOf: 123 }); });
    expect(mounted.query('[data-testid="status"]')?.textContent).toBe('ready');
    expect(mounted.query('[data-testid="value"]')?.textContent).toBe('7');

    await flush(() => { fake.emit({ data: null, asOf: 124 }); });
    expect(mounted.query('[data-testid="status"]')?.textContent).toBe('empty');
  });

  it('peek 有旧帧时首帧就是 ready，不闪加载', () => {
    const fake = fakeData({ data: { n: 3 }, asOf: 99 });
    mounted = mount(createElement(Probe, { data: fake.api }));
    expect(mounted.query('[data-testid="status"]')?.textContent).toBe('ready');
    expect(mounted.query('[data-testid="value"]')?.textContent).toBe('3');
  });

  it('失败 → error；retry 重新订阅；down 不覆盖已有数据', async () => {
    const fake = fakeData();
    mounted = mount(createElement(Probe, { data: fake.api }));
    await flush(() => { fake.fail({ code: 'rate-limited', message: 'slow down' }); });
    expect(mounted.query('[data-testid="status"]')?.textContent).toBe('error');
    expect(fake.subscribe).toHaveBeenCalledTimes(1);

    await flush(() => { (mounted!.query('[data-testid="retry"]') as HTMLElement | null)?.click(); });
    expect(fake.subscribe).toHaveBeenCalledTimes(2);

    await flush(() => { fake.emit({ data: { n: 1 }, asOf: 1 }); });
    await flush(() => { fake.status('down'); });
    expect(mounted.query('[data-testid="status"]')?.textContent).toBe('ready');
  });

  it('loading 时 down → error；卸载退订', async () => {
    const fake = fakeData();
    mounted = mount(createElement(Probe, { data: fake.api }));
    await flush(() => { fake.status('down'); });
    expect(mounted.query('[data-testid="status"]')?.textContent).toBe('error');

    mounted.unmount();
    mounted = undefined;
    expect(fake.closed()).toBe(1);
  });

  it('nonce 变化时重新订阅', async () => {
    const fake = fakeData();
    mounted = mount(createElement(Probe, { data: fake.api, nonce: 0 }));
    expect(fake.subscribe).toHaveBeenCalledTimes(1);
    mounted.rerender(createElement(Probe, { data: fake.api, nonce: 1 }));
    await settle();
    expect(fake.subscribe).toHaveBeenCalledTimes(2);
  });
});
