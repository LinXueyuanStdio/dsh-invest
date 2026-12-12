import { afterEach, describe, expect, it, vi } from 'vitest';
import { createElement } from 'react';
import { flush, mount } from '../helpers/kit.ts';
import { DICT_ZH, interpolate } from '../../../src/client/i18n.ts';
import type { ChartApi, IndicatorHandleView, NativeIndicatorMeta } from '../../../src/shared/chart-contributions/types.ts';
import { IndicatorPicker } from '../../../src/client/chart/indicator-picker/picker.tsx';

const t = (key: string, params?: Record<string, string | number>): string =>
  interpolate(DICT_ZH[key as keyof typeof DICT_ZH] ?? key, params);

const metas: readonly NativeIndicatorMeta[] = [
  { type: 'moving-average', title: 'Moving Average', supported: true, present: false, multiInstance: true },
  { type: 'bollinger-bands', title: 'Bollinger Bands', supported: true, present: false },
  { type: 'rsi', title: 'Relative Strength Index', supported: true, present: false },
];

function makeApi() {
  let handles: IndicatorHandleView[] = [];
  const remove = vi.fn((id: string) => { handles = handles.filter((handle) => handle.id !== id); });
  const api = {
    indicators: {
      supported: true,
      native: async () => metas,
      handles: () => handles,
      add: async (input: { kind: string; type?: string }) => {
        const handle = { id: `h${handles.length + 1}`, title: input.type ?? 'x', nativeType: input.type, visible: true, inputs: {} };
        handles = [...handles, handle];
        return handle.id;
      },
      remove,
    },
    toast: vi.fn(),
    onMarketChange: () => () => {},
  } as unknown as ChartApi;
  return { api, remove };
}

afterEach(() => { document.body.innerHTML = ''; });

describe('native 指标选择器', () => {
  it('默认热门；双击添加后行状态和 tab 计数更新', async () => {
    const { api } = makeApi();
    const view = mount(createElement(IndicatorPicker, { api, t, close: () => {} }));
    await flush(() => {});
    expect(document.querySelectorAll('.dsh-invest-indicator-row')).toHaveLength(3);
    const row = [...document.querySelectorAll<HTMLElement>('.dsh-invest-indicator-row')]
      .find((element) => element.textContent?.includes('Moving Average'));
    await flush(() => { row?.dispatchEvent(new MouseEvent('dblclick', { bubbles: true })); });
    expect(document.querySelector('.dsh-invest-indicator-tab')?.textContent).toContain('1');
    expect(document.body.textContent).toContain('已在图上');
    view.unmount();
  });

  it('已在图上按实例列出，主按钮移除', async () => {
    const { api, remove } = makeApi();
    const view = mount(createElement(IndicatorPicker, { api, t, close: () => {} }));
    await flush(() => {});
    const row = [...document.querySelectorAll<HTMLElement>('.dsh-invest-indicator-row')]
      .find((element) => element.textContent?.includes('Moving Average'));
    await flush(() => { row?.dispatchEvent(new MouseEvent('dblclick', { bubbles: true })); });
    const tabs = [...document.querySelectorAll<HTMLButtonElement>('[role="tab"]')];
    await flush(() => tabs[0]?.click());
    expect(document.querySelectorAll('.dsh-invest-indicator-row')).toHaveLength(1);
    const primary = [...document.querySelectorAll<HTMLButtonElement>('.dsh-invest-indicator-btn')].at(-1);
    await flush(() => primary?.click());
    expect(remove).toHaveBeenCalledWith('h1');
    view.unmount();
  });
});
