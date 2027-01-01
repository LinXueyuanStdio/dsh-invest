/**
 * 发现页 7×24 信息流:标题就是原文链接,没有原文地址时退回纯文本。
 *
 * @module tests/client/discover/feed
 */

import { afterEach, describe, expect, it, vi } from 'vitest';
import { createElement } from 'react';
import type { DatasetEvent, InvestDataApi, InvestSceneApi } from 'dsh-invest/client/service';
import { DiscoverFeed } from '../../../src/client/discover/feed.tsx';
import { flush, mount, type Mounted } from '../helpers/kit.ts';

let mounted: Mounted | undefined;

afterEach(() => {
  mounted?.unmount();
  mounted = undefined;
  vi.useRealTimers();
});

/** 订阅时立刻推一帧;其余方法用不到。 */
function dataOf(items: readonly unknown[]): InvestDataApi {
  return { scene: {
    subscribe: (_dataset: string, _params: unknown, onData: (frame: { readonly data: unknown }) => void) => {
      expect(_dataset).toBe('market:flash');
      onData({ data: { items } });
      return () => undefined;
    },
  } } as unknown as InvestDataApi;
}

function frame(title: string, asOf: number, count = 1): DatasetEvent {
  return { asOf, data: { items: Array.from({ length: count }, (_, i) => ({
    id: String(i), title: title + i, time: '2026-12-30 09:30',
  })) } };
}

function setup() {
  vi.useFakeTimers();
  let release!: () => void;
  const ready = new Promise<void>(resolve => { release = resolve; });
  const stop = vi.fn();
  const peek = vi.fn<InvestSceneApi['peek']>();
  const subscribe = vi.fn<InvestSceneApi['subscribe']>(() => stop);
  const refresh = vi.fn();
  const data = { scene: { peek, subscribe, refresh }, ready: () => ready } as unknown as InvestDataApi;
  const render = (active: boolean) => createElement(DiscoverFeed, { data, active });
  return { release, stop, peek, subscribe, refresh, render };
}

describe('发现页信息流', () => {
  it('冷开从持久层补首帧，断线保留旧值并可恢复，隐藏后忽略迟到事件', async () => {
    const h = setup();
    mounted = mount(h.render(true));
    expect(h.peek).toHaveBeenCalledWith('market:flash', { limit: 20 });
    h.peek.mockReturnValue({ ...frame('回放', 100), stale: true });
    await flush(h.release);
    expect(mounted.text()).toContain('回放0');
    expect(mounted.query('.dsh-invest-home-feed-state time')?.getAttribute('datetime')).toBe(new Date(100).toISOString());
    await flush(() => { vi.advanceTimersByTime(220); });
    const call = h.subscribe.mock.calls[0]!;
    await flush(() => call[2](frame('实时', 200)));
    expect(mounted.query('[data-feed-status=ready]')).not.toBeNull();
    await flush(() => call[4]?.('down'));
    expect(mounted.text()).toContain('实时0');
    expect(mounted.text()).toContain('显示上次快讯');
    await flush(() => call[2](frame('恢复', 300)));
    expect(mounted.text()).not.toContain('显示上次快讯');
    mounted.rerender(h.render(false));
    expect(h.stop).toHaveBeenCalledTimes(1);
    await flush(() => { call[2](frame('迟到', 400)); call[4]?.('down'); });
    expect(mounted.text()).toContain('恢复0');
    expect(mounted.query('[data-feed-status=ready]')).not.toBeNull();
  });

  it('同步快照首屏直出，旧形状或刷新失败不清空快讯', async () => {
    const h = setup();
    h.peek.mockReturnValue(frame('内存', 100));
    mounted = mount(h.render(true));
    expect(mounted.text()).toContain('内存0');
    await flush(() => { vi.advanceTimersByTime(220); });
    const call = h.subscribe.mock.calls[0]!;
    await flush(() => call[2]({ asOf: 200, data: { unexpected: [] } }));
    expect(mounted.text()).toContain('内存0');
    expect(mounted.text()).toContain('重试');
    await flush(() => call[2](frame('实时', 300)));
    await flush(() => call[3]?.({ code: 'rate-limited', retryable: true, message: '' }));
    expect(mounted.text()).toContain('实时0');
    expect(mounted.text()).toContain('重试');
  });

  it('加载更多时防止回退，超时重试仍请求同一页且保留已显示的快讯', async () => {
    const h = setup();
    mounted = mount(h.render(true));
    await flush(() => { vi.advanceTimersByTime(220); });
    const old = h.subscribe.mock.calls[0]!;
    await flush(() => old[2](frame('第一页', 200, 20)));
    expect(h.stop).toHaveBeenCalledTimes(1);
    h.peek.mockReturnValue({ ...frame('旧快讯', 100, 40), stale: true });
    await flush(h.release);
    expect(mounted.text()).toContain('第一页0');
    await flush(() => { vi.advanceTimersByTime(10_001); });
    expect(h.subscribe.mock.calls[1]?.[1]).toEqual({ limit: 40 });
    expect(mounted.text()).toContain('重试');
    await flush(() => (mounted!.query('button') as HTMLButtonElement).click());
    await flush(() => { vi.advanceTimersByTime(220); });
    expect(h.refresh).toHaveBeenCalledWith('market:flash', { limit: 40 });
    expect(mounted.text()).toContain('第一页0');
    await flush(() => h.subscribe.mock.calls.at(-1)![2](frame('第二页', 300, 23)));
    await flush(() => old[2](frame('迟到', 400)));
    expect(mounted.text()).toContain('第二页22');
    expect(mounted.text()).not.toContain('迟到');
  });

  it('首帧先于镜像就绪，不允许回放覆盖实时快讯', async () => {
    const h = setup();
    mounted = mount(h.render(true));
    await flush(() => { vi.advanceTimersByTime(220); });
    await flush(() => h.subscribe.mock.calls[0]![2](frame('新快讯', 200)));
    h.peek.mockReturnValue({ ...frame('旧快讯', 100), stale: true });
    await flush(h.release);
    expect(h.peek).toHaveBeenCalledTimes(1);
    expect(mounted.text()).toContain('新快讯0');
  });

  it('无缓存无首帧超时可重试，未配置和合法空列表分别展示', async () => {
    const h = setup();
    mounted = mount(h.render(true));
    await flush(() => { vi.advanceTimersByTime(10_001); });
    expect(mounted.text()).toContain('信息流读取失败');
    await flush(() => (mounted!.query('button') as HTMLButtonElement).click());
    await flush(() => { vi.advanceTimersByTime(220); });
    expect(h.refresh).toHaveBeenCalledWith('market:flash', { limit: 20 });
    const call = h.subscribe.mock.calls.at(-1)!;
    await flush(() => call[3]?.({ code: 'unconfigured', message: '', retryable: false }));
    expect(mounted.text()).toContain('需要配置数据源');
    await flush(() => call[4]?.('down'));
    expect(mounted.text()).toContain('保存后自动刷新');
    await flush(() => call[2](frame('空', 200, 0)));
    expect(mounted.text()).toContain('暂时没有新的快讯');
  });
  it('标题就是原文链接:新标签页打开,不再另挂「查看原文」', async () => {
    vi.useFakeTimers();
    mounted = mount(createElement(DiscoverFeed, {
      data: dataOf([{ id: 'n1', title: '快讯标题', time: '2026-11-20 09:30:00', url: 'https://example.com/n1' }]),
      active: true,
      locale: 'zh',
    }));
    await flush(() => { vi.advanceTimersByTime(300); });

    const title = mounted.query('.dsh-invest-home-feed-item-title a');
    expect(title?.getAttribute('href')).toBe('https://example.com/n1');
    expect(title?.getAttribute('target')).toBe('_blank');
    expect(title?.textContent).toBe('快讯标题');
  });

  it('整条快讯都可点:时间、标题与摘要同在一条可点的卡片里', async () => {
    vi.useFakeTimers();
    mounted = mount(createElement(DiscoverFeed, {
      data: dataOf([{
        id: 'n3',
        title: '整卡可点',
        time: '2026-11-20 09:32:00',
        summary: '摘要也在点击面积里',
        url: 'https://example.com/n3',
      }]),
      active: true,
    }));
    await flush(() => { vi.advanceTimersByTime(300); });

    const card = mounted.query('.dsh-invest-home-feed-item');
    // 点击面积由样式表铺满整张卡(styles.spec 钉住);这里是它依赖的结构。
    expect(card?.classList.contains('is-link')).toBe(true);
    expect(card?.querySelector('.dsh-invest-home-feed-item-title a')?.getAttribute('href'))
      .toBe('https://example.com/n3');
    expect(card?.querySelector('.dsh-invest-home-feed-time')?.textContent).toBe('09:32');
    expect(card?.querySelector('.dsh-invest-home-feed-summary')?.textContent).toBe('摘要也在点击面积里');
  });

  it('没有原文地址的行退回纯文本', async () => {
    vi.useFakeTimers();
    mounted = mount(createElement(DiscoverFeed, {
      data: dataOf([{ id: 'n2', title: '无链接快讯', time: '2026-11-20 09:31:00' }]),
      active: true,
    }));
    await flush(() => { vi.advanceTimersByTime(300); });

    expect(mounted.query('.dsh-invest-home-feed-item-title a')).toBeNull();
    expect(mounted.query('.dsh-invest-home-feed-item')?.classList.contains('is-link')).toBe(false);
    expect(mounted.query('.dsh-invest-home-feed-item-title')?.textContent).toBe('无链接快讯');
  });
});
