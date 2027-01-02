import { createElement } from 'react';
import { describe, expect, it, vi } from 'vitest';
import { CARD_SCENES } from '../../../src/client/card-scenes.ts';
import { MARKET_CATEGORIES } from '../../../src/client/categories.tsx';
import { PAGE_MODULES, resetPages } from '../../../src/client/module-prefs.ts';
import { createLocaleSource } from '../../../src/client/i18n.ts';
import { MARKET_SCENES } from '../../../src/shared/scenes.ts';
import { framesData } from '../helpers/data.ts';
import { ModuleGrid, ModuleTile } from '../../../src/client/components/module-slot.tsx';
import { MASONRY_ROW_HEIGHT } from 'dsh-invest-ui-primitives';
import { flush, mount, settle } from '../helpers/kit.ts';

// 财经日历的声明由独立日历插件持有。
const declared = new Set([...MARKET_SCENES.map(scene => scene.id), 'calendar:macro']);

it('设置、卡片和目录引用同一组已声明场景', () => {
  const ids = Object.values(PAGE_MODULES).flatMap(page => page.groups.flatMap(group => group.modules.map(row => row.id)));
  expect([...ids].sort()).toEqual(Object.keys(CARD_SCENES).sort());
  for (const category of MARKET_CATEGORIES) {
    for (const id of category.datasets) expect(declared.has(id), id).toBe(true);
    for (const id of ids.filter(id => id.startsWith(category.id + '.'))) {
      expect(CARD_SCENES[id].length).toBeGreaterThan(0);
      expect(category.datasets).toEqual(expect.arrayContaining([...CARD_SCENES[id]]));
    }
  }
});

describe.each(MARKET_CATEGORIES)('$id 卡片编排', category => {
  it('数据卡有对应的活跃场景，目录只引用目标场景，卸载后全部退订', async () => {
    const data = framesData({});
    const view = mount(createElement(category.component, {
      data: data.api, active: true, nonce: 0, activeId: category.id, categories: MARKET_CATEGORIES,
      localeSource: createLocaleSource(), selectTab: () => {},
    }));
    try {
      await settle();
      if (category.id === 'all') {
        expect(data.calls()).toBe(0);
        expect(view.queryAll('[data-category][data-scenes]').length).toBe(MARKET_CATEGORIES.length - 1);
      } else {
        const cards = view.queryAll('.dsh-invest-market-module-grid > [data-module-slot]');
        expect(cards.length).toBeGreaterThan(0);
        for (const card of cards) {
          const scene = card.getAttribute('data-scene')!;
          expect(category.datasets).toContain(scene);
          expect(data.liveOf(scene), scene).toBeGreaterThan(0);
          if (card.childElementCount === 0) continue;
          const grips = [...card.querySelectorAll('.dsh-invest-market-module-handle')]
            .filter(grip => grip.closest('[data-module-slot]') === card);
          const id = card.getAttribute('data-module-slot')!;
          const sortable = (id in CARD_SCENES && id !== 'crypto.stats') || id === 'etf.rankings';
          expect(grips, id).toHaveLength(sortable ? 1 : 0);
          if (sortable) expect(grips[0]?.getAttribute('aria-label')).toContain('Drag ');
        }
      }
    } finally {
      view.unmount();
    }
    expect(data.live()).toBe(0);
  });
});

it('同排拖动 ETF 榜单只在松手时换位，取消不改布局，外层移动保留榜单次序', async () => {
  const category = MARKET_CATEGORIES.find(row => row.id === 'etf')!;
  const view = mount(createElement(category.component, {
    data: framesData().api, active: true, nonce: 0, activeId: category.id, categories: MARKET_CATEGORIES,
    localeSource: createLocaleSource(), selectTab: () => {},
  }));
  const tile = (name: string) => view.query(`[data-module-slot="etf.${name}"]`) as HTMLElement;
  const order = (name: string) => Number(tile(name).style.order);
  const drag = async (from: string, x: number, y: number, cancel: boolean) => {
    const grip = tile(from).querySelector('button.dsh-invest-market-module-handle')!;
    const point = { bubbles: true, pointerId: 1, isPrimary: true, clientX: x, clientY: y };
    const previous = order(from);
    grip.dispatchEvent(new PointerEvent('pointerdown', { ...point, clientX: 5, clientY: 5 }));
    window.dispatchEvent(new PointerEvent('pointermove', point));
    expect(order(from)).toBe(previous);
    expect(view.queryAll('[data-drop]')).toHaveLength(1);
    await flush(() => { window.dispatchEvent(new PointerEvent(cancel ? 'pointercancel' : 'pointerup', point)); });
    expect(view.queryAll('[data-drop], [data-dragging]')).toHaveLength(0);
  };
  try {
    await settle();
    for (const [i, name] of ['amount', 'gainers', 'losers'].entries()) {
      tile(name).getBoundingClientRect = () => new DOMRect(i * 100, 100, 100, 100);
    }
    tile('flow').getBoundingClientRect = () => new DOMRect(0, 0, 300, 100);
    tile('rankings').getBoundingClientRect = () => new DOMRect(0, 100, 300, 100);
    tile('profiles').getBoundingClientRect = () => new DOMRect(0, 200, 300, 100);
    await drag('amount', 240, 120, true);
    expect(order('amount')).toBe(1);
    await drag('amount', 240, 120, false);
    expect(['flow', 'gainers', 'losers', 'amount', 'profiles'].map(order)).toEqual([0, 1, 2, 3, 4]);
    await drag('flow', 150, 150, false);
    expect(['gainers', 'losers', 'amount', 'flow', 'profiles'].map(order)).toEqual([0, 1, 2, 3, 4]);
  } finally {
    view.unmount();
    resetPages(['etf']);
  }
});

it('内容高度变化时重算跨行数，卡片隐藏后停止测量', async () => {
  let measure: () => void;
  let observed: Element | undefined;
  vi.stubGlobal('ResizeObserver', class {
    constructor(callback: () => void) { measure = callback; }
    observe(node: Element) { observed = node; }
    disconnect() { observed = undefined; }
  });
  const grid = (hidden: boolean) => createElement(ModuleGrid, {
    children: createElement(ModuleTile, { id: 'group', scenes: ['market:metals'], hidden, children: 'Gold' }),
  });
  const view = mount(grid(false));
  try {
    const tile = view.query('[data-module-slot="group"]') as HTMLElement;
    expect(observed).toBe(tile);
    for (const rows of [5, 2]) {
      tile.getBoundingClientRect = () => new DOMRect(0, 0, 330, rows * MASONRY_ROW_HEIGHT - 1);
      await flush(() => measure());
      expect(tile.style.getPropertyValue('--market-rows')).toBe(String(rows));
    }
    view.rerender(grid(true));
    expect(observed).toBeUndefined();
    expect(tile.style.display).toBe('none');
  } finally {
    view.unmount();
    vi.unstubAllGlobals();
  }
});
