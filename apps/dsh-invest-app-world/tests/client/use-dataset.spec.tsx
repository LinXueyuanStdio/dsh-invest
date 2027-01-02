import { act } from 'react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import type { InvestDataApi } from 'dsh-invest/client/service';
import { useDataset, FIRST_FRAME_TIMEOUT_MS } from '../../src/client/use-dataset.ts';
import { mount, settle } from './helpers/kit.ts';
import { TEST_COUNTRIES_PAYLOAD, worldData } from './helpers/world-data.ts';

function Probe({ api, active = true }: { readonly api: InvestDataApi; readonly active?: boolean }) {
  const view = useDataset<unknown>(api, 'world:countries', {}, { active });
  return (
    <button
      type="button"
      data-status={view.status}
      data-error={view.error?.code ?? ''}
      data-stale={view.stale ? '1' : '0'}
      data-source={view.source}
      data-time={view.asOf}
      onClick={view.retry}
    >
      {view.status}
    </button>
  );
}

describe('useDataset', () => {
  afterEach(() => { vi.useRealTimers(); });

  it('没有首帧时 12 秒后转可重试错误；retry 重新订阅', async () => {
    vi.useFakeTimers();
    const data = worldData(['world:countries']);
    const mounted = mount(<Probe api={data.api} />);
    await settle();
    const button = (): HTMLButtonElement => mounted.query('button') as HTMLButtonElement;
    expect(button().dataset['status']).toBe('loading');
    expect(data.countOf('world:countries')).toBe(1);
    await act(async () => { await vi.advanceTimersByTimeAsync(FIRST_FRAME_TIMEOUT_MS + 10); });
    expect(button().dataset['status']).toBe('error');
    expect(button().dataset['error']).toBe('timeout');
    act(() => { button().click(); });
    await settle();
    expect(button().dataset['status']).toBe('loading');
    expect(data.countOf('world:countries')).toBe(2);
    mounted.unmount();
  });

  it('超时不拆订阅，迟到的数据能恢复，同一请求再次失败才沿用旧帧', async () => {
    vi.useFakeTimers();
    const { api } = worldData();
    let deliver!: Parameters<InvestDataApi['subscribe']>[2];
    let fail!: Parameters<InvestDataApi['subscribe']>[3];
    api.scene.subscribe = (_id, _params, onData, onError) => {
      deliver = onData;
      fail = onError;
      return () => {};
    };
    const mounted = mount(<Probe api={api} />);
    try {
      const button = mounted.query('button') as HTMLButtonElement;
      await act(async () => { await vi.advanceTimersByTimeAsync(FIRST_FRAME_TIMEOUT_MS + 1); });
      expect(button.dataset['status']).toBe('error');
      act(() => deliver({ data: TEST_COUNTRIES_PAYLOAD, asOf: 100 }));
      expect(button.dataset['status']).toBe('ready');
      expect(button.dataset['stale']).toBe('0');
      act(() => fail?.({ code: 'upstream-error', message: 'offline', retryable: true }));
      expect(button.dataset['status']).toBe('ready');
      expect(button.dataset['stale']).toBe('1');
    } finally { mounted.unmount(); }
  });

  it('重新启用时不会将退订前的旧帧当作新行情', () => {
    const { api } = worldData();
    const page = mount(<Probe api={api} />);
    try {
      const button = page.query('button') as HTMLButtonElement;
      expect(button.dataset['status']).toBe('ready');
      page.rerender(<Probe api={api} active={false} />);
      let deliver!: Parameters<InvestDataApi['subscribe']>[2];
      api.scene.subscribe = (_id, _params, onData, onError) => {
        deliver = onData;
        onError?.({ code: 'upstream-error', message: 'offline', retryable: true });
        return () => {};
      };
      page.rerender(<Probe api={api} />);
      expect(button.dataset['status']).toBe('ready');
      expect(button.dataset['stale']).toBe('1');
      act(() => deliver({ data: TEST_COUNTRIES_PAYLOAD, asOf: 1_790_000_000_001 }));
      expect(button.dataset['stale']).toBe('0');
    } finally { page.unmount(); }
  });

  it('丢弃旧版本和坏缓存，首帧出错后仍可回读，换源后不接受更早的旧帧', async () => {
    const { api } = worldData();
    const cache = { data: TEST_COUNTRIES_PAYLOAD, version: 1, asOf: 10, source: 'old' };
    let diskReady = false;
    const release = vi.fn();
    let push!: Parameters<InvestDataApi['scene']['subscribe']>[2];
    let status!: Parameters<InvestDataApi['scene']['subscribe']>[4];
    api.scene.peek = () => diskReady ? cache : { ...cache, version: 2 };
    api.scene.subscribe = (_id, _params, send, error, onStatus) => {
      push = send;
      status = onStatus;
      error?.({ code: 'unconfigured', message: 'offline', retryable: false });
      return release;
    };
    api.ready = async () => { diskReady = true; };
    const page = mount(<Probe api={api} />);
    const button = page.query('button') as HTMLButtonElement;
    try {
      expect(button.dataset['status']).toBe('error');
      await settle();
      expect(button.dataset).toMatchObject({ stale: '1', error: 'unconfigured', source: 'old', time: '10' });
      act(() => push({ ...cache, asOf: 20, source: 'new', degraded: true }));
      act(() => push({ ...cache, stale: true }));
      expect(button.dataset).toMatchObject({ stale: '0', error: '', source: 'new', time: '20' });
      act(() => status?.('down'));
      expect(button.dataset).toMatchObject({ stale: '1', error: 'down', source: 'new', time: '20' });
      act(() => push({ ...cache, asOf: 21, data: { countries: [null] } }));
      expect(button.dataset).toMatchObject({ stale: '1', error: 'malformed', source: 'new', time: '20' });
      act(() => push({ ...cache, asOf: 22, source: 'recovered' }));
      expect(button.dataset).toMatchObject({ stale: '0', error: '', source: 'recovered', time: '22' });
      const next = worldData(['world:countries']);
      next.api.scene.peek = () => ({ ...cache, data: { countries: [null] } });
      page.rerender(<Probe api={next.api} />);
      expect(release).toHaveBeenCalledOnce();
      act(() => push(cache));
      expect(button.dataset['status']).toBe('loading');
      expect(button.dataset['source']).toBeUndefined();
    } finally { page.unmount(); }
  });

  it('缓存端口同步抛错时仍能订阅', () => {
    const { api } = worldData();
    let push!: Parameters<InvestDataApi['scene']['subscribe']>[2];
    api.ready = vi.fn(() => { throw new Error('no storage'); });
    api.scene.peek = () => undefined;
    api.scene.subscribe = (_id, _params, send) => { push = send; return () => {}; };
    const page = mount(<Probe api={api} />);
    try {
      expect(api.ready).toHaveBeenCalledOnce();
      act(() => push({ data: TEST_COUNTRIES_PAYLOAD, asOf: 42 }));
      expect((page.query('button') as HTMLButtonElement).dataset).toMatchObject({ status: 'ready', time: '42' });
    } finally { page.unmount(); }
  });

  it('订阅与渲染之间错过的共享帧也可恢复', () => {
    const { api } = worldData();
    let subscribed = false;
    api.scene.peek = () => subscribed ? { data: TEST_COUNTRIES_PAYLOAD, asOf: 12 } : undefined;
    api.scene.subscribe = () => {
      subscribed = true;
      return () => {};
    };
    const page = mount(<Probe api={api} />);
    try {
      expect((page.query('button') as HTMLButtonElement).dataset).toMatchObject({ status: 'ready', time: '12' });
    } finally { page.unmount(); }
  });

  it('active=false 不订阅', async () => {
    const data = worldData();
    const mounted = mount(<Probe api={data.api} active={false} />);
    await settle();
    expect(data.countOf('world:countries')).toBe(0);
    expect((mounted.query('button') as HTMLButtonElement).dataset['status']).toBe('loading');
    mounted.unmount();
  });
});
