import { act } from 'react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import type { InvestDataApi } from 'dsh-invest/client/service';
import { useDataset, FIRST_FRAME_TIMEOUT_MS } from '../../src/client/use-dataset.ts';
import { mount, settle } from './helpers/kit.ts';
import { worldData } from './helpers/world-data.ts';

function Probe({ api, active = true }: { readonly api: InvestDataApi; readonly active?: boolean }) {
  const view = useDataset<unknown>(api, 'worldbank:countries', {}, { active });
  return (
    <button
      type="button"
      data-status={view.status}
      data-error={view.error?.code ?? ''}
      data-stale={view.stale ? '1' : '0'}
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
    const data = worldData(['worldbank:countries']);
    const mounted = mount(<Probe api={data.api} />);
    await settle();
    const button = (): HTMLButtonElement => mounted.query('button') as HTMLButtonElement;
    expect(button().dataset['status']).toBe('loading');
    expect(data.countOf('worldbank:countries')).toBe(1);
    await act(async () => { await vi.advanceTimersByTimeAsync(FIRST_FRAME_TIMEOUT_MS + 10); });
    expect(button().dataset['status']).toBe('error');
    expect(button().dataset['error']).toBe('timeout');
    act(() => { button().click(); });
    await settle();
    expect(button().dataset['status']).toBe('loading');
    expect(data.countOf('worldbank:countries')).toBe(2);
    mounted.unmount();
  });

  it('超时不拆订阅，迟到的数据能恢复，同一请求再次失败才沿用旧帧', async () => {
    vi.useFakeTimers();
    const { api } = worldData();
    let deliver!: Parameters<InvestDataApi['subscribe']>[2];
    let fail!: Parameters<InvestDataApi['subscribe']>[3];
    api.subscribe = (_id, _params, onData, onError) => {
      deliver = onData;
      fail = onError;
      return () => {};
    };
    const mounted = mount(<Probe api={api} />);
    try {
      const button = mounted.query('button') as HTMLButtonElement;
      await act(async () => { await vi.advanceTimersByTimeAsync(FIRST_FRAME_TIMEOUT_MS + 1); });
      expect(button.dataset['status']).toBe('error');
      act(() => deliver({ data: {}, asOf: 100 }));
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
      api.subscribe = (_id, _params, onData, onError) => {
        deliver = onData;
        onError?.({ code: 'upstream-error', message: 'offline', retryable: true });
        return () => {};
      };
      page.rerender(<Probe api={api} />);
      expect(button.dataset['status']).toBe('ready');
      expect(button.dataset['stale']).toBe('1');
      act(() => deliver({ data: {}, asOf: 1_790_000_000_001 }));
      expect(button.dataset['stale']).toBe('0');
    } finally { page.unmount(); }
  });

  it('active=false 不订阅', async () => {
    const data = worldData();
    const mounted = mount(<Probe api={data.api} active={false} />);
    await settle();
    expect(data.countOf('worldbank:countries')).toBe(0);
    expect((mounted.query('button') as HTMLButtonElement).dataset['status']).toBe('loading');
    mounted.unmount();
  });
});
