/** 插件页的偏好卡片：通用 / 回放 / 代理三组工作区设置。 */

import { createElement } from 'react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { makeSettingsCard } from '../../src/client/components/settings-card.tsx';
import { DEFAULT_PREFS } from '../../src/shared/prefs.ts';
import { DEFAULT_SETTINGS, type InvestSettings } from '../../src/shared/settings.ts';
import type { InvestSettingsStore } from '../../src/client/settings.ts';
import { createLocaleSource } from '../../src/client/locale-source.ts';
import { DICT_EN, interpolate } from '../../src/client/i18n.ts';
import type { SettingsApi } from '../../src/client/settings-api.ts';
import { flush, mount, type Mounted } from './helpers/kit.ts';

const t = (key: string, params?: Record<string, string | number>): string =>
  interpolate(DICT_EN[key as keyof typeof DICT_EN] ?? key, params);

/** 只读的偏好 store：这张卡片不写偏好，只读它们。 */
function prefsStore(): InvestSettingsStore {
  const snapshot = { ...DEFAULT_PREFS, status: 'ready' as const, writable: true };
  return {
    subscribe: () => () => {},
    getSnapshot: () => snapshot,
    attach: () => () => {},
    set: async () => {},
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
    listSources: vi.fn(async () => []),
    testProxy,
  } as unknown as SettingsApi;
  return { api, read, write, testProxy };
}

function render(api: SettingsApi | undefined): Mounted {
  const Card = makeSettingsCard(prefsStore(), createLocaleSource(), api === undefined ? {} : { workspaceSettings: api });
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

  it('没有设置客户端时如实说不可用', async () => {
    mounted = render(undefined);
    await flush(async () => { await Promise.resolve(); });
    expect(mounted.text()).toContain(t('settings.unavailable'));
    expect(mounted.query('[data-testid="settings-general"]')).toBeNull();
  });
});
