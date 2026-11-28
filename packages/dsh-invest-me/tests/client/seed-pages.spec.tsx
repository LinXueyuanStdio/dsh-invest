/**
 * 首批条目自带的三个二级页:可读状态、可复制路径、健康检查失败可重试。
 */

import { afterEach, describe, expect, it, vi } from 'vitest';
import { act, createElement, type ReactElement } from 'react';
import type { InvestUpdateFace } from 'dsh-invest/client/service';
import { createAboutPage } from '../../src/client/seed/about-page.tsx';
import { createDataPage } from '../../src/client/seed/data-page.tsx';
import { createDiagnosticsPage } from '../../src/client/seed/diagnostics-page.tsx';
import { createValueStore } from '../../src/client/store.ts';
import { fallbackTranslate } from '../../src/client/i18n.ts';
import { flush, mount } from './helpers/kit.ts';

/** 造一个只读的页面渲染环境。 */
function pageProps<P>(params: P): {
  params: P;
  back: () => void;
  t: (key: string) => string;
} {
  return { params, back: vi.fn(), t: (key: string) => key };
}

/** 造一个更新面。 */
function makeUpdate(overrides: Partial<{ phase: string; installed: string; latest: string }> = {}): InvestUpdateFace {
  const installed = overrides.installed ?? '0.2.0';
  const latest = overrides.latest ?? '0.2.1';
  const state = {
    phase: (overrides.phase ?? 'available') as never,
    allowed: true,
    channel: 'latest' as const,
    channelWritable: true,
    channelSwitching: false,
    check: {
      check: {
        state: 'available' as const,
        bundle: { name: 'dsh-invest-workbench', installed },
        latest,
      },
      channel: 'latest' as const,
      checkedAt: 0,
      cached: false,
    },
  };
  return {
    subscribe: () => () => undefined,
    getSnapshot: () => state,
    check: vi.fn(async () => undefined),
    start: async () => undefined,
    setChannel: async () => undefined,
    dismiss: () => undefined,
    setAllowed: () => undefined,
    dispose: () => undefined,
  };
}

afterEach(() => {
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
});

describe('更新与关于', () => {
  it('显示版本、通道与检查结论;按钮触发一次强制检查', async () => {
    const update = makeUpdate();
    const store = createValueStore<InvestUpdateFace | undefined>(update);
    const Page = createAboutPage(store, fallbackTranslate);
    const view = mount(createElement(Page, pageProps({}) as never));
    expect(view.text()).toContain('0.2.0');
    expect(view.text()).toContain('latest');
    expect(view.text()).toContain('Update to 0.2.1');
    await flush(() => {
      const button = [...view.queryAll('button')].find((one) => one.textContent === 'Check for updates');
      (button as HTMLElement | undefined)?.click();
    });
    expect(update.check).toHaveBeenCalledWith({ force: true });
    view.unmount();
  });

  it('没有更新面时只说这个部署不支持,不画假按钮', () => {
    const store = createValueStore<InvestUpdateFace | undefined>(undefined);
    const Page = createAboutPage(store, fallbackTranslate);
    const view = mount(createElement(Page, pageProps({}) as never));
    expect(view.text()).toContain('no update capability');
    expect(view.queryAll('button')).toHaveLength(1); // 只剩返回
    view.unmount();
  });
});

describe('数据目录', () => {
  it('按工作区拼出路径;复制按钮写入剪贴板并给出已复制', async () => {
    const writeText = vi.fn(async () => undefined);
    Object.defineProperty(globalThis.navigator, 'clipboard', {
      configurable: true,
      value: { writeText },
    });
    const Page = createDataPage(fallbackTranslate);
    const view = mount(createElement(Page, pageProps({ workspace: '/w/' }) as never));
    expect(view.text()).toContain('/w/.dsh/invest/charts');
    expect(view.text()).toContain('$DSH_HOME/invest/logs');
    await flush(() => {
      const button = [...view.queryAll('button')].find((one) => one.textContent === 'Copy');
      (button as HTMLElement | undefined)?.click();
    });
    expect(writeText).toHaveBeenCalledWith('/w/.dsh/invest');
    await flush();
    expect(view.text()).toContain('Copied');
    view.unmount();
  });

  it('工作区缺席时只说没有工作区信息', () => {
    const Page = createDataPage(fallbackTranslate);
    const view = mount(createElement(Page, pageProps({}) as never));
    expect(view.text()).toContain('no workspace');
    view.unmount();
  });
});

describe('诊断与日志', () => {
  it('读到健康信息时显示版本与构建时间', async () => {
    vi.stubGlobal('fetch', vi.fn(async () => ({
      ok: true,
      status: 200,
      json: async () => ({ ok: true, name: 'dsh-invest', version: '0.2.0', build: 'B', storage: { state: 'ready' } }),
    })));
    const Page = createDiagnosticsPage(fallbackTranslate);
    const view = mount(createElement(Page, pageProps({ workspace: '/w' }) as never));
    expect(view.text()).toContain('Reading health');
    await flush();
    await flush();
    expect(view.text()).toContain('0.2.0');
    expect(view.text()).toContain('B');
    expect(view.text()).toContain('ready');
    view.unmount();
  });

  it('健康检查失败落成可重试的状态', async () => {
    const fetchMock = vi.fn(async () => ({ ok: false, status: 503, json: async () => ({}) }));
    vi.stubGlobal('fetch', fetchMock);
    const Page = createDiagnosticsPage(fallbackTranslate);
    const view = mount(createElement(Page, pageProps({}) as never));
    await flush();
    await flush();
    expect(view.text()).toContain('Read failed');
    await flush(() => {
      const button = [...view.queryAll('button')].find((one) => one.textContent === 'Retry');
      (button as HTMLElement | undefined)?.click();
    });
    expect(fetchMock).toHaveBeenCalledTimes(2);
    view.unmount();
  });
});
