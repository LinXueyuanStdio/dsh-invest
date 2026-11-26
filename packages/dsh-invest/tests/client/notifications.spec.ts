/**
 * 插件级通知面:一个挂在 `shell.overlay` 上的 toaster,文案/配色/去重都在这一层定。
 *
 * Vela 的套件 toaster 真的跑在 jsdom 里(它只碰 DOM 与计时器),所以这里断言的是
 * 用户会看到的那几个节点,而不是模块内部状态。
 *
 * @module tests/client/notifications
 */

import { createElement } from 'react';
import { afterEach, describe, expect, it } from 'vitest';

import { ChartPage } from '../../src/client/components/chart-page.tsx';
import { InvestToastHost } from '../../src/client/components/toast-host.tsx';
import { applyColorScheme, clearColorScheme } from '../../src/client/color-scheme.ts';
import { showDetailToast, showToast } from '../../src/client/notifications.ts';
import { flush, mount, type Mounted } from './helpers/kit.ts';

const t = (key: string): string => key;

let view: Mounted | undefined;

const render = (): Mounted => {
  view = mount(createElement(InvestToastHost, { t }));
  return view;
};

const items = (): Element[] => [...document.querySelectorAll('[data-slot="toast-item"]')];

afterEach(() => {
  view?.unmount();
  view = undefined;
  clearColorScheme();
  document.body.innerHTML = '';
});

describe('通知面', () => {
  it('展示标题与描述', async () => {
    render();
    showToast({ title: '画线未能保存', description: '磁盘满', duration: Infinity });
    await flush(async () => {});

    expect(items()).toHaveLength(1);
    expect(items()[0]!.querySelector('[data-slot="toast-title"]')?.textContent).toBe('画线未能保存');
    expect(items()[0]!.querySelector('[data-slot="toast-description"]')?.textContent).toBe('磁盘满');
  });

  it('同一 id 原地更新,不叠第二张', async () => {
    render();
    showToast({ title: '第一次', id: 'chart.save', duration: Infinity });
    await flush(async () => {});
    showToast({ title: '第二次', id: 'chart.save', duration: Infinity });
    await flush(async () => {});

    expect(items()).toHaveLength(1);
    expect(items()[0]!.querySelector('[data-slot="toast-title"]')?.textContent).toBe('第二次');
  });

  it('详情页的 ctx.toast 落到同一面,error 是 error', async () => {
    render();
    showDetailToast('取数失败', 'error');
    await flush(async () => {});

    expect(items()).toHaveLength(1);
    expect(items()[0]!.getAttribute('data-type')).toBe('error');
    // 详情页一次只留一张:连续失败不该一人一张卡。
    showDetailToast('补数据也失败', 'error');
    await flush(async () => {});
    expect(items()).toHaveLength(1);
    expect(items()[0]!.textContent).toContain('补数据也失败');
  });

  it('换涨跌配色后重新上色,不停在创建时的那一套', async () => {
    render();
    // 列表是第一条通知到达时才建的:先发一条,才有元素可查。
    showToast({ title: '占位', duration: Infinity });
    await flush(async () => {});
    const themeOf = (): string | null =>
      document.querySelector('[data-slot="toast-list"]')?.closest('[data-vela-theme]')?.getAttribute('data-vela-theme') ?? null;
    const cn = themeOf();
    expect(cn).not.toBeNull();

    applyColorScheme('intl');
    await flush(async () => {});
    expect(themeOf()).not.toBe(cn);

    applyColorScheme('cn');
    await flush(async () => {});
    expect(themeOf()).toBe(cn);
  });

  it('图表页卸载之后通知仍然出现(宿主在 shell.overlay 上,不随页卸载)', async () => {
    render();
    const page = mount(createElement(ChartPage, { slug: 'btc-1h', t }));
    page.unmount();

    showToast({ title: '切走之后也看得见', duration: Infinity });
    await flush(async () => {});
    expect(items()).toHaveLength(1);
  });

  it('kind 落到 data-type 上', async () => {
    render();
    showDetailToast('取数失败', 'error');
    await flush(async () => {});

    expect(items()[0]!.getAttribute('data-type')).toBe('error');
    // richColors 开着:error 的底色/描边才取当前涨跌配色的「跌色」。
    expect(items()[0]!.hasAttribute('data-rich-colors')).toBe(true);
  });
});
