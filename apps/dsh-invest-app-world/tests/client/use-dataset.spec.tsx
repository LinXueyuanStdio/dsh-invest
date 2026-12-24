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

  it('active=false 不订阅', async () => {
    const data = worldData();
    const mounted = mount(<Probe api={data.api} active={false} />);
    await settle();
    expect(data.countOf('worldbank:countries')).toBe(0);
    expect((mounted.query('button') as HTMLButtonElement).dataset['status']).toBe('loading');
    mounted.unmount();
  });
});
