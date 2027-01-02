// @vitest-environment jsdom
import { act, type ReactNode } from 'react';
import { createRoot } from 'react-dom/client';
import { afterEach, expect, it, vi } from 'vitest';
import type { ClientCtx, DatasetEvent, InvestDataApi, InvestNavEntry, InvestSceneApi } from 'dsh-invest/client/service';
import { apply } from '../src/client/index.tsx';
import { SentimentPage } from '../src/client/page.tsx';
import { sceneId, sourceId } from '../src/shared/sentiment.ts';

// 只替换由宿主提供的 UI 原语。组件、订阅和交互均走插件源码。
vi.mock('@deepseek-ai/dsh-client-ui-primitives', () => ({
  Button: 'button',
  SegmentedControl: ({ options, onChange }: { options: { label: string; value: string }[]; onChange: (v: string) => void }) =>
    options.map(option => <button key={option.value} onClick={() => onChange(option.value)}>{option.label}</button>),
}));

afterEach(() => {
  vi.useRealTimers();
  vi.unstubAllGlobals();
});

it('服务晚到时注册一级导航，重复注入不重复注册，标题跟随宿主语言', () => {
  let active = 'zh';
  const remove = vi.fn();
  const register = vi.fn((_entry: InvestNavEntry) => remove);
  const services = {
    invest: { features: ['nav'], nav: { register, has: () => register.mock.calls.length > 0 } },
    locale: { getSnapshot: () => ({ active }) },
  };
  const attach = new Map<string, Parameters<NonNullable<ClientCtx['inject']>>[1]>();
  apply({ effect() {}, inject: (deps, fn) => { attach.set(deps[0]!, fn); } });
  const context = { get: (key: string) => services[key as keyof typeof services] };
  const dispose = attach.get('invest')!(context);
  attach.get('invest')!(context);
  attach.get('locale')!(context);
  expect(register).toHaveBeenCalledOnce();
  const title = register.mock.calls[0]![0].title as () => string;
  expect(title()).toBe('市场情绪');
  active = 'en';
  expect(title()).toBe('Mood');
  dispose?.();
  expect(remove).toHaveBeenCalledOnce();
});

function frame(value: number, asOf = 1): DatasetEvent {
  return { source: sourceId, version: 1, asOf, data: { points: [
    { date: '2026-02-01', value, classification: 'Fear' },
  ] } };
}

function mount(overrides: Partial<InvestDataApi> = {}) {
  vi.stubGlobal('IS_REACT_ACT_ENVIRONMENT', true);
  const host = document.createElement('div');
  const root = createRoot(host);
  const off = vi.fn();
  const subscribe = vi.fn<InvestSceneApi['subscribe']>(() => off);
  const refresh = vi.fn();
  const data: InvestDataApi = {
    subscribe: vi.fn(), refresh: vi.fn(), peek: vi.fn(), status: () => 'live',
    scene: { subscribe, peek: vi.fn(), refresh },
    ...overrides,
  };
  const render = (node: ReactNode) => act(() => root.render(node));
  render(<SentimentPage locale="zh" data={data} />);
  const click = (label: string) => act(() => Array.from(host.querySelectorAll('button')).find(b => b.textContent === label)!.click());
  const value = () => host.querySelector('[data-testid="sentiment-value"]')?.textContent;
  return { host, render, click, value, data, off, refresh, calls: subscribe.mock.calls, unmount: () => act(() => root.unmount()) };
}

it('切换周期立即隔离旧帧和迟到回调，切换语言不重订，卸载停止订阅', () => {
  const page = mount();
  try {
    const [id, params, deliver] = page.calls[0]!;
    expect([id, params]).toEqual([sceneId, { limit: 30 }]);
    act(() => deliver(frame(0)));
    expect(page.value()).toBe('0');
    expect(page.host.textContent).toContain('恐慌');
    page.click('7 日');
    expect(page.calls[1]![1]).toEqual({ limit: 7 });
    act(() => deliver(frame(23)));
    expect(page.value()).toBeUndefined();
    act(() => page.calls[1]![2](frame(12)));
    page.render(<SentimentPage locale="en" data={page.data} />);
    expect(page.host.textContent).toContain('Fear');
    expect(page.value()).toBe('12');
    expect(page.calls).toHaveLength(2);
    page.click('90D');
    expect(page.calls[2]![1]).toEqual({ limit: 90 });
  } finally { page.unmount(); }
  expect(page.off).toHaveBeenCalledTimes(3);
});

it('恢复同周期缓存，断线标旧，重试重新订阅并强刷，空帧清除旧值', async () => {
  let cached: DatasetEvent | undefined;
  const page = mount({ ready: async () => { cached = frame(19); } });
  try {
    page.data.scene.peek = () => cached;
    await act(async () => {});
    expect(page.value()).toBe('19');
    act(() => page.calls[0]![4]?.('down'));
    expect(page.host.textContent).toContain('上次读数');
    page.click('重试');
    expect(page.calls).toHaveLength(2);
    expect(page.refresh).toHaveBeenCalledWith(sceneId, { limit: 30 });
    act(() => page.calls[1]![2]({ asOf: 2, data: { points: [] } }));
    expect(page.value()).toBeUndefined();
    expect(page.host.textContent).toContain('没有记录');
  } finally { page.unmount(); }
});

it('超时后仍能接住迟到的有效帧，缺源和无效载荷均有提示', () => {
  vi.useFakeTimers();
  const page = mount();
  try {
    const [, , deliver, fail] = page.calls[0]!;
    act(() => { vi.advanceTimersByTime(12_001); });
    expect(page.host.textContent).toContain('仍在等待');
    act(() => fail?.({ code: 'not-covered', message: '', retryable: false }));
    expect(page.host.textContent).toContain('请启用');
    act(() => deliver({ ...frame(1), version: 2 }));
    expect(page.host.textContent).toContain('暂时无法读取');
    act(() => deliver(frame(32)));
    expect(page.value()).toBe('32');
    expect(page.host.querySelector('[role="status"]')?.textContent).toBe('');
  } finally { page.unmount(); }
});
