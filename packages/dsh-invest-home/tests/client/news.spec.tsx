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
  const subs: { id: string; params: unknown; emit: (data: unknown, source?: string) => void; fail: (code?: string) => void; off: ReturnType<typeof vi.fn> }[] = [];
  const peek = vi.fn((_id: string, _params: unknown): unknown => undefined);
  const subscribe = vi.fn((id: string, params: unknown, push: (event: unknown) => void, error: (event: unknown) => void) => {
    const off = vi.fn();
    subs.push({ id, params, off, emit: (data, source) => act(() => push({ data, source, asOf: Date.now() })),
      fail: (code = 'no-source') => act(() => error({ code })) });
    return off;
  });
  const data = { scene: { subscribe, peek, refresh: vi.fn() } } as unknown as InvestDataApi;
  const page = (active: boolean) => createElement(NewsTab, { data, active, warm: !active, locale: 'en', search: '' });
  return { page, peek, subs, refresh: data.scene.refresh, last: (id: string) => subs.filter(s => s.id === id).at(-1)! };
}

function click(selector: string) {
  act(() => (view.query(selector) as HTMLButtonElement).click());
}

const settle = () => act(() => vi.advanceTimersByTime(SUBSCRIBE_DEBOUNCE_MS + 1));
const item = { id: '1', title: 'Market', time: '2026-12-25 14:31:00', summary: 'Result' };

it('owns the news scenes, keeps source order and rejects incomplete stories', () => {
  const wire = NEWS_SCENES.find(s => s.id === NEWS.wire)!;
  expect(NEWS_SCENES.map(s => s.id).sort()).toEqual(Object.values(NEWS).sort());
  expect(wire.order).toEqual(['eastmoney:flash', 'sina:news-roll']);
  expect(wire.validate!({ items: [item] })).toBe(true);
  expect(wire.validate!({ items: [{ ...item, summary: null }] })).not.toBe(true);
  expect(wire.validate!({ items: 'bad' })).not.toBe(true);
});

it('combines both crypto snapshots newest first, deduplicates links and titles and refreshes both', () => {
  const { page, last, refresh } = fixture();
  view = mount(page(true));
  click('[data-news-section="headlines"]');
  click('[data-news-channel="crypto"]');
  settle();
  expect(last(NEWS.headlines)).toBeUndefined();
  const desk = last(NEWS.coindesk);
  const block = last(NEWS.theblock);
  const list = '[data-news-feed="headlines"]';
  const url = 'https://example.org/news';
  block.emit({ rows: [{ name: 'Older', published: 1, code: 'The Block' },
    { name: 'Earlier title', published: 2, url }, { name: 'SAME   TITLE', published: 3 }] });
  expect(view.text()).toContain('The Block');
  desk.emit({ rows: [{ name: 'Same title', published: 4, code: 'CoinDesk' },
    { name: 'Revised', published: 5, url, note: 'Summary' }] });
  expect(view.queryAll(list + ' .dsh-invest-home-news-title').map(n => n.textContent)).toEqual(['Revised', 'Same title', 'Older']);
  expect(view.query(list + ' a')?.getAttribute('href')).toBe(url);
  expect(view.text()).toContain('Summary');
  expect(view.text()).toContain('CoinDesk');
  click(list + ' header button');
  expect(refresh).toHaveBeenCalledWith(NEWS.coindesk, {});
  expect(refresh).toHaveBeenCalledWith(NEWS.theblock, {});
  expect(last(NEWS.updates)).toBeUndefined();
  click('[data-news-channel="us"]');
  expect(desk.off).toHaveBeenCalledOnce();
  expect(block.off).toHaveBeenCalledOnce();
  expect(view.text()).not.toContain('Revised');
});

it('retries both crypto sources without a key prompt and keeps one healthy feed visible', () => {
  const { page, last, refresh } = fixture();
  view = mount(page(true));
  click('[data-news-section="headlines"]');
  click('[data-news-channel="crypto"]');
  settle();
  last(NEWS.coindesk).fail();
  last(NEWS.theblock).fail();
  expect(view.text()).toContain('Crypto news is unavailable');
  click('[data-news-feed="headlines"] .dsh-invest-home-card-state-action');
  expect(refresh).toHaveBeenCalledTimes(2);
  last(NEWS.theblock).emit({ rows: [{ name: 'Story' }] });
  last(NEWS.coindesk).fail();
  expect(view.text()).toContain('Story');
  const failed = '[data-news-feed="headlines"] header .dsh-invest-home-card-status';
  expect(view.query(failed + ' small')?.getAttribute('title')).toContain('CoinDesk is unavailable');
  click(failed + ' button');
  expect(refresh).toHaveBeenCalledTimes(3);
  expect(refresh).toHaveBeenLastCalledWith(NEWS.coindesk, {});
  last(NEWS.coindesk).emit({ rows: [] });
  expect(view.query(failed)).toBeNull();
});

it('warms the adjacent panel from cache without starting a feed, then releases active subscriptions', () => {
  const { page, peek, subs, last } = fixture();
  peek.mockImplementation(id => id === NEWS.wire ? { data: { items: [item] }, asOf: Date.now() } : undefined);
  view = mount(page(false));
  settle();
  expect(view.text()).toContain('Market');
  const wire = '[data-news-feed="wire"]';
  expect(view.query(wire + ' header small')?.getAttribute('title')).toContain('Last saved');
  expect(view.query(wire + ' header .dsh-invest-home-card-retry')).not.toBeNull();
  expect(view.query('.dsh-invest-home-news-summary')?.textContent).toBe(item.summary);
  expect(view.query('details')).toBeNull();
  expect(subs).toHaveLength(0);
  view.rerender(page(true));
  settle();
  last(NEWS.wire).emit({ items: [{ ...item, title: 'Updated', summary: '【Updated】 【Source】Result', url: 'javascript:alert(1)' }] });
  expect(view.text()).toContain('Updated');
  expect(view.query(wire + ' header small')).toBeNull();
  expect(view.query(wire + ' header button')?.textContent).toBe('Refresh');
  expect(view.query(wire + ' li time')?.textContent).toContain('14:31');
  expect(view.query('.dsh-invest-home-news-summary')?.textContent).toBe('【Source】Result');
  expect(view.query('a')).toBeNull();
  view.rerender(page(false));
  expect(subs.every(s => s.off.mock.calls.length === 1)).toBe(true);
});

it('switches news sources without reusing old cursors or stories', () => {
  const { page, last } = fixture();
  view = mount(page(true));
  click('[data-news-section="headlines"]');
  settle();
  const live = last(NEWS.headlines);
  live.emit({ rows: [{ name: 'First', cursor: '1' }] }, 'sina:list');
  click('[data-news-feed="headlines"] .dsh-invest-home-news-more');
  settle();
  last(NEWS.headlines).emit({ rows: [{ name: 'Earlier', cursor: '2' }] }, 'sina:list');
  expect(view.text()).toContain('Earlier');
  live.emit({ rows: [{ name: 'Fresh' }] }, 'eastmoney:list');
  expect(view.text()).not.toContain('Earlier');
  expect(view.text()).toContain('Eastmoney');
  expect(view.query('[data-news-feed="headlines"] .dsh-invest-home-news-more')).toBeNull();
  live.fail('unconfigured');
  expect(view.text()).toContain('Data source needs setup');
  live.emit({ rows: [{ name: 'Recovered' }] }, 'ths:list');
  expect(view.text()).toContain('Recovered');
  expect(view.text()).not.toContain('Data source needs setup');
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
