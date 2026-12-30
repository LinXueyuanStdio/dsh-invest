/** 插件页的偏好卡片：通用 / 回放 / 代理三组工作区设置。 */

import { createElement } from 'react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { makeSettingsCard } from '../../src/client/components/settings-card.tsx';
import { DEFAULT_PREFS } from '../../src/shared/prefs.ts';
import { DEFAULT_SETTINGS, type InvestSettings } from '../../src/shared/settings.ts';
import { createInvestSettings, type InvestSettingsStore } from '../../src/client/settings.ts';
import { createSessionPanel } from '../../src/client/invest/session-panel.ts';
import { TestCtx, TestScope } from './helpers/harness.ts';
import { createLocaleSource } from '../../src/client/locale-source.ts';
import { DICT_EN, interpolate } from '../../src/client/i18n.ts';
import type { SettingsApi } from '../../src/client/settings-api.ts';
import type { InvestUpdateFace, InvestUpdateState } from '../../src/client/update/types.ts';
import { flush, mount, type Mounted } from './helpers/kit.ts';

const t = (key: string, params?: Record<string, string | number>): string =>
  interpolate(DICT_EN[key as keyof typeof DICT_EN] ?? key, params);

/** 偏好 store：卡片读偏好；体验改善开关会写回 Host。 */
function prefsStore(): { store: InvestSettingsStore; set: ReturnType<typeof vi.fn> } {
  const snapshot = { ...DEFAULT_PREFS, status: 'ready' as const, writable: true };
  const set = vi.fn(async () => {});
  return {
    set,
    store: {
      subscribe: () => () => {},
      getSnapshot: () => snapshot,
      attach: () => () => {},
      set,
    },
  };
}

/** 记录读写的工作区设置客户端。 */
function fakeApi(initial: InvestSettings = DEFAULT_SETTINGS) {
  let current = initial;
  const read = vi.fn(async () => current);
  const write = vi.fn(async (next: InvestSettings) => { current = next; return current; });
  const testProxy = vi.fn(async () => ({ ok: true, target: 'binance.test:443', latencyMs: 12 }));
  const api = {
    read,
    write,
    testProxy,
  } as unknown as SettingsApi;
  return { api, read, write, testProxy };
}

/**
 * 假的更新面:通道读写走内存,重查计数,安装计数。
 * @param initial - 初始状态覆盖。
 * @returns 面与三个调用记录。
 */
function fakeUpdate(initial: Partial<InvestUpdateState> = {}): {
  face: InvestUpdateFace;
  setChannel: ReturnType<typeof vi.fn>;
  start: ReturnType<typeof vi.fn>;
  check: ReturnType<typeof vi.fn>;
} {
  let state: InvestUpdateState = {
    phase: 'idle',
    allowed: true,
    channel: 'latest',
    channelWritable: true,
    channelSwitching: false,
    ...initial,
  };
  const listeners = new Set<() => void>();
  const emit = (): void => { for (const listener of [...listeners]) listener(); };
  const setChannel = vi.fn(async (channel: 'latest' | 'next') => { state = { ...state, channel }; emit(); });
  const start = vi.fn(async () => {});
  const check = vi.fn(async () => {});
  return {
    face: {
      subscribe(listener) { listeners.add(listener); return () => { listeners.delete(listener); }; },
      getSnapshot: () => state,
      check,
      start,
      setChannel,
      dismiss() {},
      setAllowed(allowed) { state = { ...state, allowed }; emit(); },
      dispose() {},
    },
    setChannel,
    start,
    check,
  };
}

function render(api: SettingsApi | undefined, update?: InvestUpdateFace, prefs = prefsStore()): Mounted {
  const Card = makeSettingsCard(prefs.store, createLocaleSource(), {
    ...(api === undefined ? {} : { workspaceSettings: api }),
    ...(update === undefined ? {} : { update }),
  });
  return mount(createElement(Card));
}

let mounted: Mounted | undefined;
afterEach(() => {
  mounted?.unmount();
  mounted = undefined;
  document.body.innerHTML = '';
});

/** 受控 input 赋值（原生 setter，React 才会收到 onChange）。 */
function typeInto(input: Element, value: string): void {
  const setter = Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value')!.set!;
  setter.call(input, value);
  input.dispatchEvent(new Event('input', { bubbles: true }));
}

describe('插件页的工作区设置', () => {
  it('会话面板按插件声明的顺序排列，独立保存各分区范围并跟随会话归属', async () => {
    const ctx = new TestCtx();
    const settings = createInvestSettings();
    const scope = new TestScope();
    scope.accept({});
    settings.attach(scope);
    const panel = createSessionPanel(ctx, settings, vi.fn());
    const Card = makeSettingsCard(settings, createLocaleSource(), { sessionPanel: panel });
    const View = panel.View;
    mounted = mount(<div>
      <Card />
      <View id="watch" session={{ sessionId: 's' }}><span data-watch="" /></View>
      <View id="trade" session={{ sessionId: 's' }}><span data-trade="" /></View>
    </div>);
    const root = mounted;
    const selectors = () => root.queryAll('[data-testid="settings-session-panel"] button') as HTMLButtonElement[];
    const click = async (button: Element) => flush(() => { (button as HTMLButtonElement).click(); });
    const choose = (label: string) => click(root.queryAll('[role="menuitem"]').find((el) => el.textContent === label)!);
    const guide = () => root.query('[data-testid="settings-session-panel"] svg[role="img"]');
    expect(selectors()).toHaveLength(0);
    expect(guide()).toBeNull();
    let remove: () => void;
    await flush(() => {
      remove = panel.register({ id: 'trade', order: 140, label: () => 'Trading' });
      panel.register({ id: 'watch', order: 120, label: () => 'Watchlist' });
    });
    expect(root.text()).toContain(t('settings.panelGuide'));
    expect(root.text()).toContain(t('settings.panelEmptyHint'));
    expect(guide()?.getAttribute('aria-label')).toBe(t('settings.panelIllustration'));
    expect(guide()?.textContent).toBe('WatchlistTrading');
    expect(selectors().map((button) => button.getAttribute('aria-label'))).toEqual([
      'Watchlist:Show everywhere', 'Trading:Show everywhere',
    ]);
    expect(root.query('[data-watch]')).not.toBeNull();
    await click(selectors()[1]!);
    await choose('Hide everywhere');
    expect(root.query('[data-trade]')).toBeNull();

    const items = [
      { workspaceId: 'a', title: 'Alpha', sessionIds: ['s'] },
      { workspaceId: 'b', title: 'Beta', sessionIds: [] as string[] },
      { workspaceId: 'c', title: 'Gamma', sessionIds: [] as string[] },
    ];
    let notify = () => {};
    await flush(() => ctx.provide('workspaces', { list: {
      getSnapshot: () => ({ items }),
      subscribe: (fn: () => void) => { notify = fn; return () => {}; },
    } }));
    await click(selectors()[0]!);
    await choose('Beta');
    expect(root.query('[data-watch]')).toBeNull();
    await choose('Alpha');
    expect(root.query('[data-watch]')).not.toBeNull();
    expect(root.queryAll('[data-selected="true"]')).toHaveLength(2);
    const restored = createInvestSettings();
    restored.attach(scope);
    expect(JSON.parse(restored.getSnapshot().sessionPanelViews)).toEqual({ watch: ['b', 'a'], trade: [] });
    items[0]!.sessionIds = [];
    items[2]!.sessionIds = ['s'];
    await flush(notify);
    expect(root.query('[data-watch]')).toBeNull();
    await choose('Alpha');
    await choose('Beta');
    expect(selectors()[0]?.textContent).toContain('Hide everywhere');
    await choose('Show everywhere');
    expect(root.query('[data-watch]')).not.toBeNull();
    expect(root.query('[data-trade]')).toBeNull();
    await flush(() => remove());
    expect(selectors()).toHaveLength(1);
    expect(guide()?.textContent).toBe('Watchlist');
    await flush(() => scope.accept({}, 'ready', false));
    expect(selectors()[0]?.disabled).toBe(true);
    await flush(() => ctx.disposeAll());
  });

  it('画出通用 / 回放 / 代理三组，改一项就写回完整设置', async () => {
    const fake = fakeApi();
    mounted = render(fake.api);
    await flush(async () => { await Promise.resolve(); });

    expect(mounted.query('[data-testid="settings-general"]')).not.toBeNull();
    expect(mounted.query('[data-testid="settings-replay"]')).not.toBeNull();
    expect(mounted.query('[data-testid="settings-proxy"]')).not.toBeNull();

    const compact = mounted.query('[data-testid="settings-general-compact"] [role="switch"]') as HTMLButtonElement;
    await flush(() => { compact.click(); });
    expect(fake.write).toHaveBeenLastCalledWith(expect.objectContaining({
      general: expect.objectContaining({ compact: true }),
    }));

    const watermark = mounted.query('[data-testid="settings-replay-watermark"] [role="switch"]') as HTMLButtonElement;
    await flush(() => { watermark.click(); });
    expect(fake.write).toHaveBeenLastCalledWith(expect.objectContaining({
      replay: expect.objectContaining({ watermark: false }),
    }));
  });

  it('回放速度是宿主 Menu：选中后写 intervalMs', async () => {
    const fake = fakeApi();
    mounted = render(fake.api);
    await flush(async () => { await Promise.resolve(); });

    const trigger = mounted.query('[data-testid="settings-replay-speed"] [aria-haspopup="menu"]') as HTMLButtonElement;
    await flush(() => { trigger.click(); });
    const option = [...document.querySelectorAll('[role="menuitem"]')]
      .find((item) => item.textContent?.includes(t('prefs.replay.speedFast'))) as HTMLButtonElement | undefined;
    expect(option).toBeDefined();
    await flush(() => { option!.click(); });
    expect(fake.write).toHaveBeenLastCalledWith(expect.objectContaining({
      replay: expect.objectContaining({ intervalMs: 500 }),
    }));
  });

  it('代理：编辑地址、保存、测试', async () => {
    const fake = fakeApi({ ...DEFAULT_SETTINGS, proxy: { enabled: false, url: 'http://127.0.0.1:7890' } });
    mounted = render(fake.api);
    await flush(async () => { await Promise.resolve(); });

    const toggle = mounted.query('[data-testid="settings-proxy-enabled"] [role="switch"]') as HTMLButtonElement;
    await flush(() => { toggle.click(); });
    expect(fake.write).toHaveBeenLastCalledWith(expect.objectContaining({
      proxy: expect.objectContaining({ enabled: true }),
    }));

    const input = mounted.query('[data-testid="settings-proxy-url"]') as HTMLInputElement;
    await flush(() => { typeInto(input, 'http://127.0.0.1:7891'); });
    const save = [...mounted.queryAll('[data-testid="settings-proxy-url-row"] button')]
      .find((button) => button.textContent === t('prefs.save')) as HTMLButtonElement;
    await flush(() => { save.click(); });
    expect(fake.write).toHaveBeenLastCalledWith(expect.objectContaining({
      proxy: { enabled: true, url: 'http://127.0.0.1:7891' },
    }));

    const test = mounted.query('[data-testid="settings-proxy-test"]') as HTMLButtonElement;
    await flush(() => { test.click(); });
    await flush(async () => { await Promise.resolve(); });
    expect(fake.testProxy).toHaveBeenCalledWith({ enabled: true, url: 'http://127.0.0.1:7891' });
    expect(mounted.query('[data-testid="settings-proxy-status"]')?.textContent)
      .toContain(interpolate(DICT_EN['prefs.proxy.testOk'], { ms: 12, target: 'binance.test:443' }));
  });

  it('体验改善计划开关:默认开,点一下写 false', async () => {
    const prefs = prefsStore();
    mounted = render(undefined, undefined, prefs);
    await flush(async () => { await Promise.resolve(); });

    const row = mounted.query('[data-testid="settings-experience-improvement"]');
    expect(row?.textContent).toContain(t('settings.experienceImprovement'));
    expect(row?.textContent).toContain(t('settings.experienceImprovementHint'));
    const toggle = row?.querySelector('[role="switch"]') as HTMLButtonElement;
    expect(toggle.getAttribute('aria-checked')).toBe('true');
    await flush(() => { toggle.click(); });
    expect(prefs.set).toHaveBeenCalledWith('experienceImprovement', false);
  });

  it('偏好写入异常会提示，重试成功后提示消失', async () => {
    const prefs = prefsStore();
    prefs.set.mockRejectedValueOnce(new Error('offline'));
    mounted = render(undefined, undefined, prefs);
    const toggle = mounted.query('[data-testid="settings-experience-improvement"] [role="switch"]') as HTMLButtonElement;
    await flush(() => { toggle.click(); });
    expect(mounted.query('[role="alert"]')?.textContent).toContain(t('prefs.saveFailed', { message: 'offline' }));
    await flush(() => { toggle.click(); });
    expect(mounted.query('[role="alert"]')).toBeNull();
  });

  it('设置没读到时只说正在读取，不画默认值；失败可重试', async () => {
    let fail = true;
    const fake = fakeApi();
    fake.read.mockImplementation(async () => {
      if (fail) throw new Error('settings down');
      return DEFAULT_SETTINGS;
    });
    mounted = render(fake.api);
    await flush(async () => { await Promise.resolve(); });
    expect(mounted.text()).toContain(t('prefs.loadFailed', { message: 'settings down' }));
    expect(mounted.query('[data-testid="settings-general"]')).toBeNull();

    fail = false;
    const retry = [...mounted.queryAll('button')].find((button) => button.textContent === t('prefs.retry')) as HTMLButtonElement;
    await flush(() => { retry.click(); });
    await flush(async () => { await Promise.resolve(); });
    expect(mounted.query('[data-testid="settings-general"]')).not.toBeNull();
  });

  it('通用分区有更新通道行:通道名就是 dist-tag,切到 next 走 setChannel', async () => {
    const fake = fakeApi();
    const update = fakeUpdate();
    mounted = render(fake.api, update.face);
    await flush(async () => { await Promise.resolve(); });

    const row = mounted.query('[data-testid="settings-general-channel"]');
    expect(row).not.toBeNull();
    expect(row?.textContent).toContain(t('prefs.about.channel'));
    const menu = mounted.query('[data-testid="settings-channel-menu"]') as HTMLButtonElement;
    expect(menu.textContent).toContain('latest');
    await flush(() => { menu.click(); });
    const items = [...document.querySelectorAll('[role="menuitem"]')];
    expect(items.map((item) => item.textContent)).toEqual(['latest', 'next']);
    const next = items.find((item) => item.textContent === 'next') as HTMLButtonElement | undefined;
    await flush(() => { next!.click(); });
    expect(update.setChannel).toHaveBeenCalledWith('next');
  });

  it('有可装版本时更新按钮先确认再装', async () => {
    const fake = fakeApi();
    const update = fakeUpdate({
      phase: 'available',
      check: {
        check: {
          state: 'available',
          bundle: { name: 'dsh-invest-workbench', installed: '0.2.0' },
          latest: '0.2.1',
        },
        channel: 'latest',
        checkedAt: 1,
        cached: false,
      },
    });
    mounted = render(fake.api, update.face);
    await flush(async () => { await Promise.resolve(); });

    const button = mounted.query('[data-testid="settings-channel-update"]') as HTMLButtonElement;
    expect(button.textContent).toBe(interpolate(DICT_EN['prefs.about.updateNow'], { version: '0.2.1' }));
    await flush(() => { button.click(); });
    const dialog = document.querySelector('[role="dialog"]');
    expect(dialog).not.toBeNull();
    const confirm = [...dialog!.querySelectorAll('button')]
      .find((one) => one.textContent === t('prefs.about.updateConfirmAction')) as HTMLButtonElement | undefined;
    await flush(() => { confirm!.click(); });
    expect(update.start).toHaveBeenCalledOnce();
  });

  it('next 通道:按钮文案带（next）', async () => {
    const fake = fakeApi();
    const update = fakeUpdate({
      phase: 'available',
      channel: 'next',
      check: {
        check: {
          state: 'available',
          bundle: { name: 'dsh-invest-workbench', installed: '0.2.0' },
          latest: '0.2.1',
        },
        channel: 'next',
        checkedAt: 1,
        cached: false,
      },
    });
    mounted = render(fake.api, update.face);
    await flush(async () => { await Promise.resolve(); });
    const button = mounted.query('[data-testid="settings-channel-update"]') as HTMLButtonElement;
    expect(button.textContent).toBe(interpolate(DICT_EN['prefs.about.updateNowNext'], { version: '0.2.1' }));
  });

  it('没有更新面时不画通道行', async () => {
    const fake = fakeApi();
    mounted = render(fake.api);
    await flush(async () => { await Promise.resolve(); });
    expect(mounted.query('[data-testid="settings-general-channel"]')).toBeNull();
  });

  it('没有设置客户端时如实说不可用', async () => {
    mounted = render(undefined);
    await flush(async () => { await Promise.resolve(); });
    expect(mounted.text()).toContain(t('settings.unavailable'));
    expect(mounted.query('[data-testid="settings-general"]')).toBeNull();
  });
});
