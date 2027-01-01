/**
 * 行情设置对话框：按分类列模块、开关、排序、恢复默认、Esc/遮罩关闭。
 *
 * @module dsh-invest-market/tests/client/components/settings-dialog
 */

import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { createElement } from 'react';
import { SettingsDialog } from '../../../src/client/components/settings-dialog.tsx';
import { createLocaleSource, DICT_EN } from '../../../src/client/i18n.ts';
import { MODULE_PREFS_KEY, syncFromStorage } from '../../../src/client/module-prefs.ts';
import { flush, mount, type Mounted } from '../helpers/kit.ts';

let mounted: Mounted | undefined;

/** 内存 storage：jsdom 这份没有 clear。 */
function memoryStorage(): Storage {
  const map = new Map<string, string>();
  return {
    get length() { return map.size; },
    clear: () => { map.clear(); },
    getItem: (key) => map.get(key) ?? null,
    key: (index) => [...map.keys()][index] ?? null,
    removeItem: (key) => { map.delete(key); },
    setItem: (key, value) => { map.set(key, value); },
  };
}

const storage = memoryStorage();
Object.defineProperty(globalThis, 'localStorage', { value: storage, configurable: true });

beforeEach(() => {
  storage.clear();
  syncFromStorage();
});

afterEach(() => {
  mounted?.unmount();
  mounted = undefined;
  storage.clear();
});

/** 挂对话框。 */
function mountDialog(options: {
  readonly open?: boolean;
  readonly pageKeys?: readonly string[];
  readonly onClose?: () => void;
} = {}): Mounted {
  return mount(createElement(SettingsDialog, {
    open: options.open ?? true,
    onClose: options.onClose ?? (() => undefined),
    pageKeys: options.pageKeys ?? ['global'],
    localeSource: createLocaleSource(),
  }));
}

/** 对话框在 body 里（portal），不在 mount 容器里。 */
function dialog(): HTMLElement | null {
  return document.querySelector<HTMLElement>('[data-testid="market-settings-dialog"]');
}

describe('SettingsDialog', () => {
  it('全球设置展示当前分类、卡片总数和排序说明', () => {
    mounted = mountDialog();
    const panel = dialog();
    expect(panel).not.toBeNull();
    expect(panel?.textContent).toContain(DICT_EN['settings.title']);
    expect(panel?.textContent).toContain(DICT_EN['settings.hint']);
    expect(panel?.textContent).toContain('39 of 39 shown');
    expect(panel?.querySelectorAll('[data-settings-row]')).toHaveLength(39);
    expect(panel?.textContent).toContain(DICT_EN['heat.world']);
    expect(panel?.textContent).toContain(DICT_EN['section.globalIndices']);
    expect(panel?.textContent).toContain(DICT_EN['section.crossAsset']);
    expect(panel?.textContent).toContain(DICT_EN['section.indexFutures']);
  });

  it('隐藏卡片后更新计数和存储，筛出隐藏项可直接恢复', async () => {
    mounted = mountDialog();
    const toggle = dialog()?.querySelector<HTMLButtonElement>('[data-settings-toggle="global.futures"] [role="switch"]')!;
    expect(toggle.getAttribute('aria-checked')).toBe('true');
    await flush(() => { toggle.click(); });
    expect(toggle.getAttribute('aria-checked')).toBe('false');
    expect(dialog()?.textContent).toContain('38 of 39 shown');
    expect(storage.getItem(MODULE_PREFS_KEY)).toContain('"id":"global.futures"');
    const filter = dialog()!.querySelector<HTMLButtonElement>('button[aria-pressed]')!;
    await flush(() => filter.click());
    expect(dialog()?.querySelectorAll('[data-settings-row]')).toHaveLength(1);
    await flush(() => toggle.click());
    expect(dialog()?.textContent).toContain(DICT_EN['settings.noHidden']);
    expect(document.activeElement).toBe(filter);
    await flush(() => filter.click());
    expect(dialog()?.querySelectorAll('[data-settings-row]')).toHaveLength(39);
  });

  it('上移一行：DOM 顺序变化', async () => {
    mounted = mountDialog();
    const grip = dialog()!.querySelector<HTMLButtonElement>('[data-settings-row="global.usGainers"] button[aria-haspopup="menu"]')!;
    await flush(() => grip.click());
    const up = [...dialog()!.querySelectorAll<HTMLButtonElement>('[role="menuitem"]')]
      .find(button => button.textContent === DICT_EN['settings.moveUp'])!;
    await flush(() => { up.click(); });
    const ids = [...(dialog()?.querySelectorAll('[data-settings-row]') ?? [])].map((node) => node.getAttribute('data-settings-row'));
    expect(ids.slice(6, 8)).toEqual(['global.usGainers', 'global.sectors']);
  });

  it('短列表省去搜索，隐藏项可以移到底部且保持关闭', async () => {
    mounted = mountDialog({ pageKeys: ['hk'] });
    const panel = dialog()!;
    expect(panel.querySelector('input[type="search"]')).toBeNull();
    const first = panel.querySelector<HTMLElement>('[data-settings-row]')!;
    const toggle = first.querySelector<HTMLButtonElement>('[role="switch"]')!;
    await flush(() => toggle.click());
    await flush(() => first.querySelector<HTMLButtonElement>('button[aria-haspopup="menu"]')!.click());
    const last = [...panel.querySelectorAll<HTMLButtonElement>('[role="menuitem"]')]
      .find(button => button.textContent === DICT_EN['settings.last'])!;
    await flush(() => last.click());
    expect(panel.querySelector('[data-settings-row]:last-child')).toBe(first);
    expect(toggle.getAttribute('aria-checked')).toBe('false');
  });

  it('恢复默认：清掉这一页的记录', async () => {
    mounted = mountDialog();
    const toggle = dialog()?.querySelector<HTMLButtonElement>('[data-settings-toggle="global.indices"] [role="switch"]')!;
    await flush(() => { toggle.click(); });
    const reset = [...(dialog()?.querySelectorAll('button') ?? [])].find((node) => node.textContent === DICT_EN['settings.reset']) as HTMLButtonElement;
    await flush(() => { reset.click(); });
    expect(dialog()?.querySelector('[data-settings-toggle="global.indices"] [role="switch"]')?.getAttribute('aria-checked')).toBe('true');
  });

  it('Esc 与点遮罩都关闭', async () => {
    const onClose = vi.fn();
    mounted = mountDialog({ onClose });
    await flush(() => { document.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', bubbles: true })); });
    expect(onClose).toHaveBeenCalledTimes(1);
    const backdrop = document.querySelector<HTMLElement>('.stub-modal-mask')!;
    await flush(() => { backdrop.click(); });
    expect(onClose).toHaveBeenCalledTimes(2);
  });

  it('关闭时不渲染对话框；A 股三页一起列', async () => {
    mounted = mountDialog({ open: false });
    expect(dialog()).toBeNull();
    mounted.unmount();
    mounted = mountDialog({ pageKeys: ['a-share/market', 'a-share/sectors', 'a-share/stocks'] });
    expect(dialog()?.querySelectorAll('.dsh-invest-market-settings-group')).toHaveLength(3);
    expect(dialog()?.textContent).toContain(DICT_EN['aShare.segment.stocks']);
  });
});
