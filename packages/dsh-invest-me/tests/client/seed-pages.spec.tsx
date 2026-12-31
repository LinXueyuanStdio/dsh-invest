/**
 * 首批条目自带的三个二级页:可读状态、可复制路径、健康检查失败可重试。
 */

import { afterEach, describe, expect, it, vi } from 'vitest';
import { act, createElement, type ReactElement } from 'react';
import type { InvestUpdateFace, InvestUpdateState } from 'dsh-invest/client/service';
import { createAboutPage } from '../../src/client/seed/about-page.tsx';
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
function makeUpdate(overrides: Partial<InvestUpdateState> = {}) {
  const state = createValueStore<InvestUpdateState>({
    phase: 'available',
    allowed: true,
    channel: 'latest' as const,
    channelWritable: true,
    channelSwitching: false,
    check: {
      check: {
        state: 'available' as const,
        bundle: { name: 'dsh-invest-workbench', installed: '0.2.0' },
        latest: '0.2.1',
      },
      channel: 'latest' as const,
      checkedAt: Date.UTC(2026, 11, 31),
      cached: false,
    },
    ...overrides,
  });
  return {
    ...state,
    subscribe: vi.fn(state.subscribe),
    check: vi.fn(async () => undefined),
    start: vi.fn(async () => undefined),
    setChannel: vi.fn(async () => undefined),
    dismiss: vi.fn(),
    setAllowed: () => undefined,
    dispose: () => undefined,
  };
}


/** 造关于页。 */
function makeAbout(store: ValueStore<InvestUpdateFace | undefined>) {
  return createAboutPage(store, fallbackTranslate);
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
    expect(update.subscribe).toHaveBeenCalledTimes(1);
    expect(view.text()).toContain('0.2.0');
    expect(view.text()).toContain('latest');
    expect(view.query('[role=status]')?.textContent).toContain('Version 0.2.1 available');
    expect(view.query('time')?.getAttribute('datetime')).toBe('2026-12-31T00:00:00.000Z');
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
    expect(fallback.query('.dsh-invest-me-about-name span')?.textContent).toBe('—');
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
    expect(view.text()).toContain('Online updates are unavailable');
    expect(view.query('.dsh-invest-me-about-update')).toBeNull();
    expect(view.queryAll('.dsh-invest-me-about-links a')).toHaveLength(5);
    view.unmount();
  });

  it('安装失败只提供一次重试，重新检查时先收起旧回执', async () => {
    const update = makeUpdate({
      phase: 'failed',
      receipt: { bundle: 'dsh-invest-workbench', from: '0.2.0', to: '0.2.1', at: 1, outcome: 'failed', message: 'Disk full' },
    });
    const view = mount(createElement(makeAbout(createValueStore(update)), pageProps({}) as never));
    expect(view.query('[role=status]')?.textContent).toContain('Last update failed');
    expect(view.text()).toContain('Disk full');
    const actions = view.queryAll('.dsh-invest-me-actions button');
    expect(actions.map(button => button.textContent)).toEqual(['Check for updates', 'Retry update']);
    await flush(() => (actions[0] as HTMLElement).click());
    expect(update.dismiss).toHaveBeenCalledBefore(update.check);
    view.unmount();
  });

  it('权限变化、重查、切换通道和重启阶段都不能沿用旧确认', async () => {
    const update = makeUpdate();
    const base = update.getSnapshot();
    const view = mount(createElement(makeAbout(createValueStore(update)), pageProps({}) as never));
    await flush(() => (view.query('.dsh-invest-me-actions button:last-child') as HTMLElement).click());
    expect(view.text()).toContain('Update now');
    await flush(() => update.set({ ...base, allowed: false }));
    expect(view.text()).toContain('cannot install updates');
    expect(view.text()).not.toContain('Update now');
    for (const patch of [
      { phase: 'checking' }, { phase: 'updating', step: 'installing' },
      { channel: 'next', channelSwitching: true }, { channel: 'next' }, { phase: 'restart-required' },
    ] as const) {
      await flush(() => update.set({ ...base, ...patch }));
      expect(view.text()).not.toContain('Update to v0.2.1');
      expect(view.text()).not.toContain('Update now');
    }
    expect(update.start).not.toHaveBeenCalled();
    view.unmount();
  });

  it('设置文件路径可直接复制', async () => {
    const writeText = vi.fn(async () => undefined);
    vi.stubGlobal('navigator', { clipboard: { writeText } });
    const view = mount(createElement(makeAbout(createValueStore(undefined)), pageProps({}) as never));
    await flush(() => (view.query('.dsh-invest-me-field-action button') as HTMLElement).click());
    expect(writeText).toHaveBeenCalledWith('.dsh/invest/settings.json');
    expect(view.text()).toContain('Copied');
    view.unmount();
  });

});

describe('诊断与日志', () => {
  it('读到健康信息时显示版本、构建时间与数据目录路径', async () => {
    vi.stubGlobal('fetch', vi.fn(async () => ({
      ok: true,
      status: 200,
      json: async () => ({ ok: true, name: 'dsh-invest', version: '0.2.0', build: 'B', storage: { state: 'ready' } }),
    })));
    const Page = createDiagnosticsPage(fallbackTranslate);
    const view = mount(createElement(Page, pageProps({ workspace: '/w/' }) as never));
    expect(view.text()).toContain('Reading health');
    await flush();
    await flush();
    expect(view.text()).toContain('0.2.0');
    expect(view.text()).toContain('B');
    expect(view.text()).toContain('ready');
    expect(view.text()).toContain('/w/.dsh/invest');
    expect(view.text()).toContain('/w/.dsh/invest/charts');
    expect(view.text()).toContain('/w/.dsh/invest/client.log');
    expect(view.text()).toContain('$DSH_HOME/invest/logs');
    view.unmount();
  });

  it('复制路径写入剪贴板并给出已复制', async () => {
    const writeText = vi.fn(async () => undefined);
    Object.defineProperty(globalThis.navigator, 'clipboard', {
      configurable: true,
      value: { writeText },
    });
    vi.stubGlobal('fetch', vi.fn(async () => ({
      ok: true,
      status: 200,
      json: async () => ({ ok: true, name: 'dsh-invest', version: '0.2.0', build: 'B' }),
    })));
    const Page = createDiagnosticsPage(fallbackTranslate);
    const view = mount(createElement(Page, pageProps({ workspace: '/w' }) as never));
    await flush();
    await flush();
    await flush(() => {
      const button = [...view.queryAll('button')].find((one) => one.textContent === 'Copy');
      (button as HTMLElement | undefined)?.click();
    });
    expect(writeText).toHaveBeenCalledWith('/w/.dsh/invest');
    await flush();
    expect(view.text()).toContain('Copied');
    view.unmount();
  });

  it('工作区缺席时只说没有工作区信息,宿主日志照常可复制', async () => {
    vi.stubGlobal('fetch', vi.fn(async () => ({ ok: false, status: 503, json: async () => ({}) })));
    const Page = createDiagnosticsPage(fallbackTranslate);
    const view = mount(createElement(Page, pageProps({}) as never));
    await flush();
    await flush();
    expect(view.text()).toContain('no workspace');
    expect(view.text()).toContain('$DSH_HOME/invest/logs');
    expect([...view.queryAll('button')].some((one) => one.textContent === 'Copy')).toBe(true);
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
