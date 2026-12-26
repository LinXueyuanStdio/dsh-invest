import { act, createElement } from 'react';
import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import type { InvestDataApi } from 'dsh-invest/client/service';
import { NEWS, NEWS_SCENES } from '../../src/shared/news.ts';
import { NewsTab } from '../../src/client/news/tab.tsx';
import { SUBSCRIBE_DEBOUNCE_MS } from '../../src/client/discover/use-card-data.ts';
import { mount, type Mounted } from './helpers/kit.ts';

let view: Mounted;
beforeEach(() => vi.useFakeTimers());
afterEach(() => {
  view?.unmount();
  vi.useRealTimers();
});

function fixture() {
  const subs: { id: string; params: unknown; emit: (data: unknown) => void; off: ReturnType<typeof vi.fn> }[] = [];
  const peek = vi.fn((_id: string, _params: unknown): unknown => undefined);
  const subscribe = vi.fn((id: string, params: unknown, push: (event: unknown) => void) => {
    const off = vi.fn();
    subs.push({ id, params, off, emit: data => act(() => push({ data, asOf: Date.now() })) });
    return off;
  });
  const data = { scene: { subscribe, peek, refresh: vi.fn() } } as unknown as InvestDataApi;
  const page = (active: boolean) => createElement(NewsTab, { data, active, warm: !active, locale: 'en', search: '' });
  return { page, peek, subs, last: (id: string) => subs.filter(s => s.id === id).at(-1)! };
}

function click(selector: string) {
  act(() => (view.query(selector) as HTMLButtonElement).click());
}

const settle = () => act(() => vi.advanceTimersByTime(SUBSCRIBE_DEBOUNCE_MS + 1));
const item = { id: '1', title: 'Market', time: '2026-12-25 14:31:00', summary: 'Result' };

it('owns the six news scenes, keeps source order and rejects incomplete stories', () => {
  const wire = NEWS_SCENES.find(s => s.id === NEWS.wire)!;
  expect(NEWS_SCENES.map(s => s.id).sort()).toEqual(Object.values(NEWS).sort());
  expect(wire.order).toEqual(['eastmoney:flash', 'sina:news-roll']);
  expect(wire.validate!({ items: [item] })).toBe(true);
  expect(wire.validate!({ items: [{ ...item, summary: null }] })).not.toBe(true);
  expect(wire.validate!({ items: 'bad' })).not.toBe(true);
});

it('warms the adjacent panel from cache without starting a feed, then releases active subscriptions', () => {
  const { page, peek, subs, last } = fixture();
  peek.mockImplementation(id => id === NEWS.wire ? { data: { items: [item] }, asOf: Date.now() } : undefined);
  view = mount(page(false));
  settle();
  expect(view.text()).toContain('Market');
  expect(view.query('.dsh-invest-home-news-summary')?.textContent).toBe(item.summary);
  expect(view.query('details')).toBeNull();
  expect(subs).toHaveLength(0);
  view.rerender(page(true));
  settle();
  last(NEWS.wire).emit({ items: [{ ...item, title: 'Updated', summary: '【Updated】 【Source】Result', url: 'javascript:alert(1)' }] });
  expect(view.text()).toContain('Updated');
  expect(view.query('.dsh-invest-home-news-summary')?.textContent).toBe('【Source】Result');
  expect(view.query('a')).toBeNull();
  view.rerender(page(false));
  expect(subs.every(s => s.off.mock.calls.length === 1)).toBe(true);
});

it('loads more on demand, ignores duplicate cursors, opens articles as text and cancels on channel change', () => {
  const { page, last } = fixture();
  view = mount(page(true));
  click('[data-news-section="headlines"]');
  settle();
  const live = last(NEWS.headlines);
  const list = '[data-news-feed="headlines"]';
  const first = { name: 'First', cursor: '90071992547409931', ref: 'abc', published: 1700000000000 };
  last(NEWS.headlines).emit({ rows: [first] });
  expect(last(NEWS.article)).toBeUndefined();
  click(list + ' .dsh-invest-home-news-more');
  settle();
  const older = last(NEWS.headlines);
  expect(older.params).toEqual({ channel: 'a-share', before: first.cursor });
  older.emit({ rows: [first, { name: 'Earlier', cursor: '42' }] });
  expect(view.queryAll(list + ' li')).toHaveLength(2);
  expect(older.off).toHaveBeenCalledOnce();
  click(list + ' header button');
  settle();
  expect(last(NEWS.updates).params).toEqual({ channel: 'a-share', cursor: first.cursor, published: first.published });
  last(NEWS.updates).emit({ rows: [{ name: 'Later', cursor: '98' }, first] });
  expect(view.queryAll(list + ' li')).toHaveLength(3);
  expect(view.query(list + ' li')?.textContent).toContain('Later');
  live.emit({ rows: [{ name: 'Newest', cursor: '99' }, { name: 'Later', cursor: '98' }, first] });
  expect(view.query(list + ' li')?.textContent).toContain('Newest');
  expect(view.queryAll(list + ' li')).toHaveLength(4);
  click(list + ' button.dsh-invest-home-news-title');
  settle();
  expect(last(NEWS.article).params).toEqual({ article: 'abc' });
  last(NEWS.article).emit({ rows: [{ name: 'Title', note: '<img src="untrusted">' }] });
  expect(view.query('[data-news-article] p')?.textContent).toBe('<img src="untrusted">');
  expect(view.query('img')).toBeNull();
  click('[data-news-channel="hk"]');
  expect(last(NEWS.article).off).toHaveBeenCalledOnce();
  older.emit({ rows: [{ name: 'Stale response' }] });
  settle();
  expect(last(NEWS.headlines).params).toEqual({ channel: 'hk' });
  expect(view.text()).not.toContain('Stale response');
  expect(view.text()).not.toContain('Earlier');
});
