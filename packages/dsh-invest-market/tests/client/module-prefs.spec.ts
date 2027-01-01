/**
 * 行情设置模型：默认顺序、开关、排序、恢复默认、本地持久化。
 *
 * @module dsh-invest-market/tests/client/module-prefs
 */

import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { createElement } from 'react';
import {
  MODULE_PREFS_KEY,
  PAGE_MODULES,
  defaultOrderOf,
  settingsPageKeysOf,
  syncFromStorage,
  useModulePrefs,
} from '../../src/client/module-prefs.ts';
import { flush, mount, type Mounted } from './helpers/kit.ts';

/** jsdom 的 localStorage 在这个环境里没有 clear；换一个内存实现。 */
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

let mounted: Mounted | undefined;

beforeEach(() => {
  storage.clear();
  syncFromStorage();
});

afterEach(() => {
  mounted?.unmount();
  mounted = undefined;
  storage.clear();
});

/** 用一个按钮看到 hook 的当前视图。 */
function Harness({ pageKey }: { readonly pageKey: string }): ReturnType<typeof createElement> {
  const prefs = useModulePrefs(pageKey);
  const order = prefs.rows.map((row) => `${row.id}:${row.enabled ? '1' : '0'}`).join(',');
  return createElement('div', null,
    createElement('span', { 'data-testid': 'order' }, order),
    createElement('button', { 'data-testid': 'toggle-first', onClick: () => { prefs.toggle(prefs.rows[0]!.id); } }),
    createElement('button', { 'data-testid': 'up-last', onClick: () => { prefs.move(prefs.rows[prefs.rows.length - 1]!.id, -1); } }),
    createElement('button', { 'data-testid': 'reset', onClick: () => { prefs.reset(); } }),
  );
}

const globalOrder = [
  'cross-asset', 'heat', 'futures', 'rank', 'events',
  'breadth', 'sectors', 'movers', 'tech', 'chinaStocks', 'earnings',
  'clock', 'indices', 'holidays',
  'compare', 'risk', 'flows', 'etfs', 'valuation',
  'cny', 'fx', 'bonds', 'curve', 'policy', 'liquidity',
  'commodities', 'crypto', 'ratios', 'inventory', 'correlation', 'economies',
].map(id => 'global.' + id);
const defaults = globalOrder.map(id => id + ':1');

describe('PAGE_MODULES', () => {
  it('每个分类都有模块表；A 股按分段拆三页', () => {
    for (const key of ['global', 'hk', 'us', 'etf', 'convertible', 'crypto']) {
      expect(PAGE_MODULES[key]?.groups[0]?.modules.length).toBeGreaterThan(1);
    }
    expect(settingsPageKeysOf('a-share')).toEqual(['a-share/market', 'a-share/sectors', 'a-share/stocks']);
    expect(settingsPageKeysOf('futures')).toEqual([]);
    expect(settingsPageKeysOf('gold')).toEqual([]);
  });

  it('默认顺序就是表里的顺序，全部显示', () => {
    expect(defaultOrderOf('global')).toEqual(globalOrder);
    expect(defaultOrderOf('crypto')).toHaveLength(13);
  });
});

describe('useModulePrefs', () => {
  it.each(['a.pulse', 'a-share.pulse'])('沿用 %s 的位置和隐藏状态，之后可单独开启涨跌家数', async id => {
    storage.setItem(MODULE_PREFS_KEY, JSON.stringify({
      version: 1, pages: { 'a-share/market': [{ id, enabled: false }, { id: 'a-share.indices', enabled: true }] },
    }));
    syncFromStorage();
    mounted = mount(createElement(Harness, { pageKey: 'a-share/market' }));
    const firstThree = () => mounted?.query('[data-testid="order"]')?.textContent?.split(',').slice(0, 3);
    expect(firstThree()).toEqual(['a-share.breadth:0', 'a-share.turnover:0', 'a-share.indices:1']);
    await flush(() => (mounted!.query('[data-testid="toggle-first"]') as HTMLElement).click());
    await flush(syncFromStorage);
    expect(firstThree()).toEqual(['a-share.breadth:1', 'a-share.turnover:0', 'a-share.indices:1']);
  });

  it('切换第一个模块：视图更新，并写进 localStorage', async () => {
    mounted = mount(createElement(Harness, { pageKey: 'global' }));
    expect(mounted.query('[data-testid="order"]')?.textContent).toBe(defaults.join(','));
    await flush(() => { (mounted?.query('[data-testid="toggle-first"]') as HTMLElement | null)?.click(); });
    expect(mounted.query('[data-testid="order"]')?.textContent).toBe(['global.cross-asset:0', ...defaults.slice(1)].join(','));
    const raw = storage.getItem(MODULE_PREFS_KEY);
    expect(raw).toContain('"id":"global.cross-asset"');
    expect(raw).toContain('"enabled":false');
  });

  it('把最后一个模块上移一位', async () => {
    mounted = mount(createElement(Harness, { pageKey: 'global' }));
    await flush(() => { (mounted?.query('[data-testid="up-last"]') as HTMLElement | null)?.click(); });
    expect(mounted.query('[data-testid="order"]')?.textContent).toBe([...defaults.slice(0, -2), 'global.economies:1', 'global.correlation:1'].join(','));
  });

  it('恢复默认：清掉这一页的记录', async () => {
    mounted = mount(createElement(Harness, { pageKey: 'global' }));
    await flush(() => { (mounted?.query('[data-testid="toggle-first"]') as HTMLElement | null)?.click(); });
    await flush(() => { (mounted?.query('[data-testid="reset"]') as HTMLElement | null)?.click(); });
    expect(mounted.query('[data-testid="order"]')?.textContent).toBe(defaults.join(','));
    const parsed = JSON.parse(storage.getItem(MODULE_PREFS_KEY) ?? '{"pages":{}}') as { pages: Record<string, unknown> };
    expect(parsed.pages['global']).toBeUndefined();
  });

  it('旧版短前缀 id 仍然生效，并折成新 id', async () => {
    storage.setItem(MODULE_PREFS_KEY, JSON.stringify({
      version: 1,
      pages: { global: [{ id: 'g.movers', enabled: false }, { id: 'g.indices', enabled: false }] },
    }));
    syncFromStorage();
    mounted = mount(createElement(Harness, { pageKey: 'global' }));
    // 旧顺序保留；缺的模块按默认表补在后面。
    expect(mounted.query('[data-testid="order"]')?.textContent).toBe(
      ['global.movers:0', 'global.indices:0', ...defaults.filter(row => !['global.movers:1', 'global.indices:1'].includes(row))].join(','),
    );
    await flush(() => { (mounted?.query('[data-testid="toggle-first"]') as HTMLElement | null)?.click(); });
    const raw = storage.getItem(MODULE_PREFS_KEY) ?? '';
    expect(raw).toContain('"id":"global.movers"');
    expect(raw).not.toContain('"id":"g.movers"');
  });

  it('已有的全球页排序和隐藏项原样保留，重读偏好也不改写存储', () => {
    const rows = [...globalOrder].reverse().map(id => ({ id, enabled: id !== 'global.heat' }));
    const stored = JSON.stringify({ version: 1, pages: { global: rows } });
    storage.setItem(MODULE_PREFS_KEY, stored);
    syncFromStorage();
    mounted = mount(createElement(Harness, { pageKey: 'global' }));
    expect(mounted.query('[data-testid="order"]')?.textContent).toBe(
      rows.map(row => row.id + ':' + Number(row.enabled)).join(','),
    );
    expect(storage.getItem(MODULE_PREFS_KEY)).toBe(stored);
  });

  it('坏 JSON 不影响默认表', () => {
    storage.setItem(MODULE_PREFS_KEY, '{oops');
    syncFromStorage();
    mounted = mount(createElement(Harness, { pageKey: 'hk' }));
    expect(mounted.query('[data-testid="order"]')?.textContent).toBe('hk.quotes:1,hk.movers:1,hk.valuation:1');
  });
});
