/**
 * 拖拽排序:120ms / 5px 激活、插入位置线、松手才 commit、容器乐观排序与失败回滚。
 */

import { createElement, type ReactElement } from 'react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import type { InvestDataApi } from 'dsh-invest/client/service';
import type { HomeCardView } from '../../../src/shared/cards.ts';
import type { HomeLayoutPatch, HomeLayoutSnapshot } from '../../../src/host/registry.ts';
import { DiscoverContainer } from '../../../src/client/discover/container.tsx';
import { DICT_ZH } from '../../../src/client/i18nZh.ts';
import { fullCardId } from '../../../src/shared/card-id.ts';
import { flush, mount, type Mounted } from '../helpers/kit.ts';

let mounted: Mounted | undefined;

afterEach(() => {
  mounted?.unmount();
  mounted = undefined;
  document.body.innerHTML = '';
  vi.useRealTimers();
  vi.restoreAllMocks();
});

/** 三张目录卡(全为占位,不订阅数据)。 */
function viewOf(local: string, name: string, position: number): HomeCardView {
  return {
    id: fullCardId('dsh-invest-provider-eastmoney', local),
    local,
    variants: [],
    name: { zh: name, en: name },
    description: { zh: name, en: name },
    available: false,
    reason: 'no-provider',
    provider: 'probe',
    enabled: true,
    position,
    span: 1,
  };
}

/** 一份三张卡、全部启用的布局。 */
function snapshotOf(revision = 1): HomeLayoutSnapshot {
  const ids = [
    ['hot-stocks', '热门股票'],
    ['hot-sectors', '热门板块'],
    ['limit-up', '涨停聚焦'],
  ] as const;
  return {
    revision,
    persisted: true,
    status: 'ready',
    cards: ids.map(([local]) => ({
      local,
      selected: fullCardId('dsh-invest-provider-eastmoney', local),
      enabled: true,
      span: 1 as const,
    })),
    catalog: ids.map(([local, name], position) => viewOf(local, name, position)),
  };
}

/** 一份只用于渲染容器的数据面。 */
function fakeData(): InvestDataApi {
  return {
    subscribe: vi.fn(() => () => undefined) as unknown as InvestDataApi['subscribe'],
    refresh: vi.fn(),
    peek: vi.fn(),
    scene: {
      subscribe: vi.fn(() => () => undefined) as unknown as InvestDataApi['subscribe'],
      refresh: vi.fn(),
      peek: vi.fn(),
    },
    status: () => 'live' as const,
  };
}

/** 容器里某张卡的拖拽把手。 */
function handleOf(cardId: string): HTMLButtonElement | null {
  return (mounted?.query(`article[data-card-local="${cardId}"] button.dsh-invest-home-card-handle`)
    ?? null) as HTMLButtonElement | null;
}

/** 当前 masonry 的卡顺序。 */
function slotOrder(): string[] {
  return (mounted?.queryAll('.dsh-invest-home-masonry-item') ?? [])
    .map((slot) => slot.getAttribute('data-card-local') ?? '');
}

/** 在容器里按下第一张卡的把手。 */
async function grabFirstCard(): Promise<void> {
  mounted?.queryAll('.dsh-invest-home-masonry-item').forEach((node, i) => {
    node.getBoundingClientRect = () => new DOMRect(i * 100, 0, 100, 100);
  });
  await flush(() => {
    handleOf('hot-stocks')?.dispatchEvent(new PointerEvent('pointerdown', { pointerId: 1, isPrimary: true,
      bubbles: true,
      clientX: 0,
      clientY: 0,
    }));
  });
}

/** 在 window 上派发一个指针事件(hook 在按下后自己收移动/抬起)。 */
async function pointerOnWindow(type: 'pointermove' | 'pointerup' | 'pointercancel', clientX: number): Promise<void> {
  await flush(() => {
    window.dispatchEvent(new PointerEvent(type, { bubbles: true, pointerId: 1, isPrimary: true, clientX, clientY: 0 }));
  });
}

/** 容器 props。 */
function containerProps(
  config: HomeLayoutSnapshot,
  onSaveLayout: (patch: HomeLayoutPatch) => Promise<HomeLayoutSnapshot>,
): ReactElement {
  return createElement(DiscoverContainer, {
    active: true,
    data: fakeData(),
    config,
    components: new Map(),
    locale: 'zh',
    openCardDetail: () => false,
    openInstrument: () => false,
    openPage: () => false,
    onSaveLayout,
  });
}

describe('DiscoverContainer:拖拽排序', () => {
  it('activates only on 5px movement or 120ms hold and never saves a cancelled drag', async () => {
    vi.useFakeTimers();
    const save = vi.fn(async () => snapshotOf(2));
    mounted = mount(containerProps(snapshotOf(), save));
    await grabFirstCard();
    await pointerOnWindow('pointermove', 4);
    vi.advanceTimersByTime(119);
    expect(mounted.query('[data-dragging]')).toBeNull();
    vi.advanceTimersByTime(1);
    expect(mounted.query('[data-dragging]')).not.toBeNull();
    await pointerOnWindow('pointercancel', 250);
    expect(mounted.query('[data-dragging]')).toBeNull();
    await grabFirstCard();
    await pointerOnWindow('pointermove', 5);
    expect(mounted.query('[data-dragging]')).not.toBeNull();
    await pointerOnWindow('pointermove', 150);
    expect(mounted.query('[data-drop]')?.getAttribute('data-card-local')).toBe('hot-sectors');
    window.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape' }));
    expect(mounted.query('[data-dragging], [data-drop]')).toBeNull();
    await pointerOnWindow('pointerup', 150);
    expect(save).not.toHaveBeenCalled();
  });

  it('allows an unhurried click but suppresses the click following a drag', async () => {
    vi.useFakeTimers();
    const save = vi.fn(async () => snapshotOf(2));
    mounted = mount(containerProps(snapshotOf(), save));
    const click = () => flush(() => {
      handleOf('hot-stocks')?.dispatchEvent(new MouseEvent('click', { bubbles: true, detail: 1 }));
    });
    await grabFirstCard();
    await pointerOnWindow('pointermove', 150);
    await pointerOnWindow('pointerup', 150);
    await click();
    expect(document.querySelector('.dsh-invest-home-customize-list')).toBeNull();
    await grabFirstCard();
    vi.advanceTimersByTime(180);
    await pointerOnWindow('pointerup', 1);
    await click();
    expect(document.querySelector('.dsh-invest-home-customize-list')).not.toBeNull();
    expect(save).toHaveBeenCalledTimes(1);
  });

  it('ignores the card body, outside drops, focus loss and release after unmount', async () => {
    const save = vi.fn(async () => snapshotOf(2));
    mounted = mount(containerProps(snapshotOf(), save));
    mounted.query('article')?.dispatchEvent(new PointerEvent('pointerdown', { pointerId: 1, isPrimary: true, bubbles: true }));
    await pointerOnWindow('pointermove', 150);
    expect(mounted.query('[data-dragging]')).toBeNull();
    await grabFirstCard();
    await pointerOnWindow('pointermove', 150);
    await pointerOnWindow('pointerup', 340);
    await grabFirstCard();
    await pointerOnWindow('pointermove', 150);
    window.dispatchEvent(new Event('blur'));
    expect(mounted.query('[data-dragging], [data-drop]')).toBeNull();
    await grabFirstCard();
    await pointerOnWindow('pointermove', 150);
    mounted.unmount();
    mounted = undefined;
    await pointerOnWindow('pointerup', 150);
    expect(save).not.toHaveBeenCalled();
  });

  it('shows an insertion line, optimistically reorders and saves the full order', async () => {
    const config = snapshotOf();
    const onSaveLayout = vi.fn(async () => snapshotOf(2));
    mounted = mount(containerProps(config, onSaveLayout));
    expect(slotOrder()).toEqual([
      'hot-stocks',
      'hot-sectors',
      'limit-up',
    ]);

    await grabFirstCard();
    await pointerOnWindow('pointermove', 250);
    expect(mounted.query('[data-drop="right"]')).not.toBeNull();
    expect(slotOrder()).toEqual([
      'hot-stocks',
      'hot-sectors',
      'limit-up',
    ]);

    await pointerOnWindow('pointerup', 250);
    expect(onSaveLayout).toHaveBeenCalledWith({
      baseRevision: 1,
      order: ['hot-sectors', 'limit-up', 'hot-stocks'],
    });
    expect(mounted.query('[data-drop="right"]')).toBeNull();
    // 保存还没推回新快照时先按新顺序画(乐观),不是等下一帧。
    expect(slotOrder()).toEqual([
      'hot-sectors',
      'limit-up',
      'hot-stocks',
    ]);
  });

  it('ignores a second pointer and leaves the order intact when returning to the source', async () => {
    const save = vi.fn(async () => snapshotOf(2));
    mounted = mount(containerProps(snapshotOf(), save));
    await grabFirstCard();
    await pointerOnWindow('pointermove', 150);
    window.dispatchEvent(new PointerEvent('pointerup', { pointerId: 2, clientX: 150 }));
    expect(mounted.query('[data-drop]')).not.toBeNull();
    await pointerOnWindow('pointermove', 20);
    await pointerOnWindow('pointerup', 20);
    expect(mounted.query('[data-drop], [data-dragging]')).toBeNull();
    expect(save).not.toHaveBeenCalled();
  });

  it('keeps disabled cards in their original slots when reordering the visible cards', async () => {
    const config = snapshotOf();
    const save = vi.fn(async () => snapshotOf(2));
    mounted = mount(containerProps({
      ...config,
      cards: config.cards.map(row => ({ ...row, enabled: row.local !== 'hot-sectors' })),
    }, save));
    await grabFirstCard();
    await pointerOnWindow('pointermove', 150);
    await pointerOnWindow('pointerup', 150);
    expect(save).toHaveBeenCalledWith({
      baseRevision: 1,
      order: ['limit-up', 'hot-sectors', 'hot-stocks'],
    });
    expect(slotOrder()).toEqual(['limit-up', 'hot-stocks']);
  });

  it('rolls the order back and says so when the save fails', async () => {
    const config = snapshotOf();
    const onSaveLayout = vi.fn(async () => { throw new Error('409'); });
    mounted = mount(containerProps(config, onSaveLayout));

    await grabFirstCard();
    await pointerOnWindow('pointermove', 250);
    await pointerOnWindow('pointerup', 250);

    expect(onSaveLayout).toHaveBeenCalledTimes(1);
    expect(slotOrder()).toEqual([
      'hot-stocks',
      'hot-sectors',
      'limit-up',
    ]);
    expect(mounted.text()).toContain(DICT_ZH['cards.reorderFailed']);
  });

  it('does not wire dragging when the surface has no save path', async () => {
    mounted = mount(createElement(DiscoverContainer, {
      active: true,
      data: fakeData(),
      config: snapshotOf(),
      components: new Map(),
      locale: 'zh',
      openCardDetail: () => false,
      openInstrument: () => false,
      openPage: () => false,
    }));

    expect(handleOf('hot-stocks')).toBeNull();
  });
});
