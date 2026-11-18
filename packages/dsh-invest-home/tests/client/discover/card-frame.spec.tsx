/**
 * 卡片外框:整卡点击打开、内部 `[data-card-interactive]` 不打开、标题/把手可达、
 * 状态点与语言。
 *
 * 卡片组件只画 body,标题/点击/状态/把手归外框 —— 这几条都在这里钉住。
 */

import { afterEach, describe, expect, it, vi } from 'vitest';
import { createElement } from 'react';
import { CardFrame } from '../../../src/client/discover/card-frame.tsx';
import type { HomeCardView } from '../../../src/shared/cards.ts';
import { flush, mount, type Mounted } from '../helpers/kit.ts';

let mounted: Mounted | undefined;

afterEach(() => {
  mounted?.unmount();
  mounted = undefined;
});

/** 一张可用的静态卡(与宿主 join 出来的视图同形)。 */
function cardOf(overrides: Partial<HomeCardView> = {}): HomeCardView {
  return {
    id: 'eastmoney:hot-stocks',
    name: { zh: '热门股票', en: 'Hot stocks' },
    description: { zh: '涨跌幅与成交额', en: 'Change and turnover' },
    available: true,
    enabled: true,
    position: 0,
    span: 1,
    ...overrides,
  };
}

/** 点一下,让 React 处理事件。 */
async function click(node: Element | null | undefined): Promise<void> {
  await flush(() => { (node as HTMLElement | null)?.click(); });
}

describe('CardFrame', () => {
  it('renders an article with an accessible title button and a status dot', () => {
    mounted = mount(createElement(CardFrame, {
      card: cardOf(),
      openable: true,
      onOpen: () => undefined,
    }, createElement('div', { 'data-card-body': 'true' }, 'body')));

    const article = mounted.query('article');
    expect(article).not.toBeNull();
    expect(article?.getAttribute('role')).toBe('group');
    const title = mounted.query('button.dsh-invest-home-card-title');
    expect(title?.textContent).toBe('热门股票');
    expect(article?.getAttribute('aria-labelledby')).toBe(title?.id);
    expect(mounted.query('.dsh-invest-home-card-dot')?.getAttribute('data-status')).toBe('available');
    expect(mounted.queryAll('button').some((one) => one.textContent === 'body')).toBe(false);
  });

  it('opens on a whole-card click but not on an inner interactive control', async () => {
    const onOpen = vi.fn();
    mounted = mount(createElement(CardFrame, {
      card: cardOf(),
      openable: true,
      onOpen,
    },
    createElement('div', { 'data-card-body': 'true' }, '正文'),
    createElement('button', { 'data-card-interactive': 'true', type: 'button' }, 'inner'),
    // 没写 data-card-interactive 的原生控件也不该打开整卡。
    createElement('button', { type: 'button' }, 'plain'),
    // role=button 的非原生控件同理。
    createElement('div', { role: 'button', tabIndex: 0 }, 'role-button')));

    const inner = mounted.queryAll('button[data-card-interactive]')
      .find((one) => one.textContent === 'inner');
    await click(inner);
    expect(onOpen).not.toHaveBeenCalled();

    const plain = mounted.queryAll('button').find((one) => one.textContent === 'plain');
    await click(plain);
    expect(onOpen).not.toHaveBeenCalled();

    const roleButton = mounted.queryAll('[role="button"]').find((one) => one.textContent === 'role-button');
    await click(roleButton);
    expect(onOpen).not.toHaveBeenCalled();

    await click(mounted.query('button.dsh-invest-home-card-title'));
    expect(onOpen).toHaveBeenCalledTimes(1);

    // 卡片正文不是交互控件:整卡点击仍然打开。
    await click(mounted.query('[data-card-body]'));
    expect(onOpen).toHaveBeenCalledTimes(2);

    await click(mounted.query('article'));
    expect(onOpen).toHaveBeenCalledTimes(3);
  });

  it('does not make the title a button when the card has nowhere to open', async () => {
    const onOpen = vi.fn();
    mounted = mount(createElement(CardFrame, {
      card: cardOf(),
      openable: false,
      onOpen,
    }, createElement('div', { 'data-card-body': 'true' }, '正文')));

    expect(mounted.query('button.dsh-invest-home-card-title')).toBeNull();
    expect(mounted.query('.dsh-invest-home-card-title')?.textContent).toBe('热门股票');
    await click(mounted.query('[data-card-body]'));
    expect(onOpen).not.toHaveBeenCalled();
  });

  it('starts a drag from the handle only', async () => {
    const onDragStart = vi.fn();
    mounted = mount(createElement(CardFrame, {
      card: cardOf(),
      openable: true,
      onOpen: () => undefined,
      onDragStart,
    }, createElement('div', { 'data-card-body': 'true' }, '正文')));

    const handle = mounted.query('button.dsh-invest-home-card-handle');
    expect(handle).not.toBeNull();
    await flush(() => {
      handle?.dispatchEvent(new Event('pointerdown', { bubbles: true }));
    });
    expect(onDragStart).toHaveBeenCalledTimes(1);

    await flush(() => {
      mounted?.query('[data-card-body]')?.dispatchEvent(new Event('pointerdown', { bubbles: true }));
    });
    expect(onDragStart).toHaveBeenCalledTimes(1);
  });

  it('follows the locale for the title and marks unavailable cards', () => {
    mounted = mount(createElement(CardFrame, {
      card: cardOf({ available: false, reason: 'no-provider', provider: 'eastmoney' }),
      openable: true,
      locale: 'en',
      onOpen: () => undefined,
    }, createElement('div', null, 'body')));

    expect(mounted.query('button.dsh-invest-home-card-title')?.textContent).toBe('Hot stocks');
    expect(mounted.query('.dsh-invest-home-card-dot')?.getAttribute('data-status')).toBe('unavailable');
  });
});
