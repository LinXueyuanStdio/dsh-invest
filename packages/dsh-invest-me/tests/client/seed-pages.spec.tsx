/**
 * 首批条目自带的三个二级页:可读状态、可复制路径、健康检查失败可重试。
 */

import { afterEach, describe, expect, it, vi } from 'vitest';
import { act, createElement, type ReactElement } from 'react';
import type { InvestUpdateFace, RuntimeSnapshot } from 'dsh-invest/client/service';
import { createAboutPage } from '../../src/client/seed/about-page.tsx';
import { createDataPage } from '../../src/client/seed/data-page.tsx';
import { createDiagnosticsPage } from '../../src/client/seed/diagnostics-page.tsx';
import { createValueStore, type ValueStore } from '../../src/client/store.ts';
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
    subscribe: vi.fn(() => () => undefined),
    getSnapshot: () => state,
    check: vi.fn(async () => undefined),
    start: vi.fn(async () => undefined),
    setChannel: vi.fn(async () => undefined),
    dismiss: () => undefined,
    setAllowed: () => undefined,
    dispose: () => undefined,
  };
}


/** 造一份运行详情。 */
function makeRuntime(): RuntimeSnapshot {
  return {
    ok: true,
    sampledAt: '2026-11-30T00:00:00.000Z',
    process: {
      pid: 42,
      cpu: { userMs: 1000, systemMs: 500, totalMs: 1500, percent: 0.4, cores: 8, load: [1.5, 0.5, 0.25] },
      memory: {
        rss: 128 * 1024 * 1024,
        heapUsed: 64 * 1024 * 1024,
        heapTotal: 96 * 1024 * 1024,
        external: 2 * 1024 * 1024,
        arrayBuffers: 0,
      },
      uptimeMs: 3_600_000,
      startedAt: '2026-11-29T23:00:00.000Z',
      node: 'v22.0.0',
      platform: 'darwin',
      arch: 'arm64',
    },
    disk: { path: '/ws', totalBytes: 500 * 1024 ** 3, freeBytes: 120 * 1024 ** 3 },
    plugin: {
      version: '0.4.0',
      build: '2026-11-29T18:00:00.000Z',
      code: { hostBytes: 3 * 1024 * 1024, clientBytes: Math.round(5.8 * 1024 * 1024), totalBytes: Math.round(8.8 * 1024 * 1024) },
      data: { workspaceBytes: 3 * 1024 * 1024, globalBytes: Math.round(21.6 * 1024 * 1024), totalBytes: Math.round(24.6 * 1024 * 1024) },
      counts: { routes: 10, actions: 4, venues: 3 },
    },
  };
}

/** 造关于页,默认给一份成功的运行详情。 */
function makeAbout(
  store: ValueStore<InvestUpdateFace | undefined>,
  readRuntime: () => Promise<RuntimeSnapshot> = async () => makeRuntime(),
) {
  return createAboutPage(store, fallbackTranslate, { readRuntime });
}

afterEach(() => {
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
});

describe('更新与关于', () => {
  it('显示关于信息、自动订阅检查,并支持强制检查与通道切换', async () => {
    const update = makeUpdate();
    const store = createValueStore<InvestUpdateFace | undefined>(update);
    const Page = makeAbout(store);
    const view = mount(createElement(Page, pageProps({}) as never));
    expect(update.subscribe).toHaveBeenCalled();
    expect(view.text()).toContain('0.2.0');
    expect(view.text()).toContain('latest');
    expect(view.text()).toContain('Update to 0.2.1');
    expect(view.text()).toContain('MIT');
    expect(view.text()).toContain('Changelog');
    await flush(() => {
      const button = [...view.queryAll('button')].find((one) => one.textContent === 'Check for updates');
      (button as HTMLElement | undefined)?.click();
    });
    expect(update.check).toHaveBeenCalledWith({ force: true });
    await flush(() => {
      const button = [...view.queryAll('button')].find((one) => one.textContent === 'next');
      (button as HTMLElement | undefined)?.click();
    });
    expect(update.setChannel).toHaveBeenCalledWith('next');
    view.unmount();
  });

  it('顶部优先展示 workbench;没有 workbench 时退回核心插件', async () => {
    const workbench = createValueStore<InvestUpdateFace | undefined>(makeUpdate());
    const view = mount(createElement(makeAbout(workbench), pageProps({}) as never));
    await flush();
    expect(view.query('.dsh-invest-me-about-name b')?.textContent).toBe('dsh-invest-workbench');
    expect(view.query('.dsh-invest-me-about-name span')?.textContent).toBe('v0.2.0');
    expect(view.text()).not.toContain('dsh-invest-me');
    view.unmount();

    const standalone = createValueStore<InvestUpdateFace | undefined>(undefined);
    const fallback = mount(createElement(makeAbout(standalone), pageProps({}) as never));
    await flush();
    expect(fallback.query('.dsh-invest-me-about-name b')?.textContent).toBe('dsh-invest');
    expect(fallback.query('.dsh-invest-me-about-name span')?.textContent).toBe('v0.4.0');
    fallback.unmount();
  });

  it('有更新时给出更新按钮,确认后调用 start()', async () => {
    const update = makeUpdate();
    const store = createValueStore<InvestUpdateFace | undefined>(update);
    const Page = makeAbout(store);
    const view = mount(createElement(Page, pageProps({}) as never));
    await flush(() => {
      const button = [...view.queryAll('button')].find((one) => one.textContent === 'Update to v0.2.1');
      (button as HTMLElement | undefined)?.click();
    });
    expect(view.text()).toContain('This replaces v0.2.0 with v0.2.1');
    await flush(() => {
      const button = [...view.queryAll('button')].find((one) => one.textContent === 'Update now');
      (button as HTMLElement | undefined)?.click();
    });
    expect(update.start).toHaveBeenCalled();
    view.unmount();
  });

  it('没有更新面时只说这个部署不支持,不画假按钮', async () => {
    const store = createValueStore<InvestUpdateFace | undefined>(undefined);
    const Page = makeAbout(store);
    const view = mount(createElement(Page, pageProps({}) as never));
    await flush();
    expect(view.text()).toContain('no update capability');
    expect(view.text()).toContain('Runtime');
    expect(view.queryAll('button')).toHaveLength(1); // 只剩返回
    view.unmount();
  });

  it('运行详情显示 CPU/内存/存储/版本/环境/启动时间/插件占用', async () => {
    const store = createValueStore<InvestUpdateFace | undefined>(makeUpdate());
    const Page = makeAbout(store);
    const view = mount(createElement(Page, pageProps({}) as never));
    await flush();
    const text = view.text();
    expect(text).toContain('0.4%');
    expect(text).toContain('8 cores');
    expect(text).toContain('128 MB');
    expect(text).toContain('heap 64 MB / 96 MB');
    expect(text).toContain('120 GB free of 500 GB');
    expect(text).toContain('v0.4.0');
    expect(text).toContain('Node v22.0.0 · darwin arm64');
    expect(text).toContain('1h 0m');
    expect(text).toContain('Code 8.8 MB');
    expect(text).toContain('Data 24.6 MB');
    expect(text).toContain('10 routes · 4 actions · 3 venues');
    for (const field of ['cpu', 'memory', 'storage', 'version', 'environment', 'started', 'plugin']) {
      expect(view.query(`[data-field="${field}"]`), field).not.toBeNull();
    }
    view.unmount();
  });

  it('运行详情 404 时提示重启,而不是只说不可用', async () => {
    const store = createValueStore<InvestUpdateFace | undefined>(makeUpdate());
    const Page = createAboutPage(store, fallbackTranslate, {
      readRuntime: async () => { throw new Error('runtime-http-404'); },
    });
    const view = mount(createElement(Page, pageProps({}) as never));
    await flush();
    expect(view.text()).toContain('Restart DSH to load runtime details');
    view.unmount();
  });

  it('运行详情读取失败显示重试;重试成功后画出字段', async () => {
    const store = createValueStore<InvestUpdateFace | undefined>(makeUpdate());
    let calls = 0;
    const readRuntime = vi.fn(async () => {
      calls += 1;
      if (calls === 1) throw new Error('offline');
      return makeRuntime();
    });
    const Page = createAboutPage(store, fallbackTranslate, { readRuntime });
    const view = mount(createElement(Page, pageProps({}) as never));
    await flush();
    expect(view.text()).toContain('Runtime details unavailable');
    await flush(() => {
      const button = [...view.queryAll('button')].find((one) => one.textContent === 'Retry');
      (button as HTMLElement | undefined)?.click();
    });
    await flush();
    expect(readRuntime).toHaveBeenCalledTimes(2);
    expect(view.text()).toContain('0.4%');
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
