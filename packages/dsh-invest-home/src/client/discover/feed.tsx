/**
 * 发现页末尾的 7×24 信息流。
 *
 * 数据来自宿主的 `market:flash` 场景(同一份推送面,不新开 HTTP):首屏取
 * 20 条,哨兵进入一屏预取范围就加 20 条,直到 dataset 上限 100 条。预取与自动
 * 加载是同一件事 —— 页面短到哨兵一直在视野里时,会连续补到填满一屏。
 *
 * @module dsh-invest-home/client/discover/feed
 */

import { createElement, useEffect, useRef, useState, type ReactElement } from 'react';
import type { DatasetEvent, InvestDataApi } from 'dsh-invest/client/service';
import { DICT_EN } from '../i18nEn.ts';
import { DICT_ZH, type DictKey } from '../i18nZh.ts';

import { useHomeSources } from './scene-sources.tsx';
import { NEWS } from '../../shared/news.ts';

/** 每页条数。 */
export const FEED_PAGE_SIZE = 20;

/** 最多加载多少条;超过就没有更多可读的了。 */
export const FEED_MAX = 100;

/** 一条快讯。 */
interface FeedItem {
  readonly id: string;
  readonly title: string;
  readonly time: string;
  readonly summary?: string;
  readonly url?: string;
}

interface FeedSnapshot {
  readonly data: InvestDataApi;
  readonly status: 'ready' | 'stale' | 'error' | 'unconfigured';
  readonly items: readonly FeedItem[];
  readonly limit: number;
  readonly asOf?: number;
  readonly source?: string | undefined;
}

function itemsOf(value: unknown): FeedItem[] | undefined {
  if (typeof value !== 'object' || value === null) return undefined;
  const items = (value as { items?: unknown }).items;
  if (!Array.isArray(items)) return undefined;
  const out: FeedItem[] = [];
  for (const item of items) {
    if (typeof item !== 'object' || item === null) return undefined;
    const record = item as Record<string, unknown>;
    const id = typeof record['id'] === 'string' ? record['id'] : '';
    const title = typeof record['title'] === 'string' ? record['title'].trim() : '';
    const time = typeof record['time'] === 'string' ? record['time'] : '';
    if (id === '' || title === '' || time === '') return undefined;
    const summary = typeof record['summary'] === 'string' && record['summary'].trim() !== ''
      ? record['summary'].trim()
      : undefined;
    const url = typeof record['url'] === 'string' && /^https?:\/\//.test(record['url'])
      ? record['url']
      : undefined;
    out.push({ id, title, time, ...(summary === undefined ? {} : { summary }), ...(url === undefined ? {} : { url }) });
  }
  return out;
}

/** 时间戳 → `HH:MM`;只认 `YYYY-MM-DD HH:MM` 前缀,其它原样返回。 */
function clockOf(time: string): string {
  const match = /^\d{4}-\d{2}-\d{2} (\d{2}:\d{2})/.exec(time);
  return match?.[1] ?? time;
}

function dictOf(locale: string | undefined): Readonly<Record<DictKey, string>> {
  return locale === 'en' ? DICT_EN : DICT_ZH;
}

/** 信息流组件 props。 */
export interface DiscoverFeedProps {
  readonly data: InvestDataApi;
  readonly active: boolean;
  readonly locale?: string;
}

/**
 * 7×24 信息流。
 * @param props - 数据面、是否活跃与语言。
 * @returns 信息流区块。
 */
export function DiscoverFeed(props: DiscoverFeedProps): ReactElement {
  const t = (key: DictKey): string => dictOf(props.locale)[key];
  const [limit, setLimit] = useState(FEED_PAGE_SIZE);
  const [attempt, setAttempt] = useState(0);
  const lastAttempt = useRef(0);
  const [snapshot, setSnapshot] = useState<FeedSnapshot>();
  const current = snapshot?.data === props.data ? snapshot : undefined;
  const status = current?.status ?? 'loading';
  const sources = useHomeSources({ id: NEWS.wire, via: 'scene', params: { limit } },
    current?.source, status === 'unconfigured', props.locale, t('feed.title'));
  const items = current?.items ?? [];
  const loadingMore = current?.status === 'ready' && current.limit < limit;
  const sentinel = useRef<HTMLDivElement | null>(null);
  const done = status === 'ready' && !loadingMore && (items.length >= FEED_MAX || items.length < limit);
  const savedAt = status === 'stale' && current?.asOf !== undefined ? new Date(current.asOf) : undefined;
  const retry = () => {
    if (status !== 'stale') setSnapshot(undefined);
    setAttempt(value => value + 1);
  };

  useEffect(() => {
    if (!props.active) return undefined;
    const { data } = props;
    const params = { limit };
    const refresh = lastAttempt.current !== attempt;
    lastAttempt.current = attempt;
    let off: (() => void) | undefined;
    let cancelled = false;
    let received = false;
    let failed = false;
    let needsKey = false;
    // 扩大 limit 时保留已显示的前缀，不能用较早的整页快照把它覆盖掉。
    let latest = current?.asOf;
    const fail = (unconfigured = false) => {
      if (cancelled) return;
      failed = true;
      needsKey ||= unconfigured;
      clearTimeout(watchdog);
      setSnapshot(prev => !needsKey && prev?.data === data && (prev.status === 'ready' || prev.status === 'stale')
        ? { ...prev, status: 'stale' }
        : { data, limit, items: [], status: needsKey ? 'unconfigured' : 'error' });
    };
    const watchdog = setTimeout(fail, 10_000);
    if (typeof data.scene?.subscribe !== 'function') {
      fail();
      return;
    }
    function receive(frame: DatasetEvent, cached = false) {
      if (cancelled) return;
      const next = itemsOf(frame.data);
      if (!next) {
        if (!cached) fail();
        return;
      }
      if ((cached || frame.stale) && latest !== undefined && frame.asOf < latest) return;
      needsKey = false;
      latest = frame.asOf;
      received = true;
      clearTimeout(watchdog);
      setSnapshot({
        data, limit, items: next, asOf: frame.asOf, source: frame.source,
        status: frame.stale || (cached && failed) ? 'stale' : 'ready',
      });
    }
    const seed = () => {
      if (cancelled || received || refresh || needsKey) return;
      try {
        const cached = data.scene.peek(NEWS.wire, params);
        if (cached) receive(cached, true);
      } catch { /* 旧快照不可用时仍订阅。 */ }
    };
    seed();
    if (!received && !refresh) {
      try { void data.ready?.().then(seed, () => {}); } catch { /* 仍能订阅。 */ }
    }
    const timer = setTimeout(() => {
      if (cancelled) return;
      try {
        off = data.scene.subscribe(
          NEWS.wire,
          params,
          receive,
          error => fail(error.code === 'unconfigured'),
          state => { if (state === 'down' || (state === 'retrying' && (received || latest !== undefined))) fail(); },
        );
        if (refresh) data.scene.refresh(NEWS.wire, params);
      } catch { fail(); }
    }, 200);
    return () => {
      cancelled = true;
      clearTimeout(watchdog);
      clearTimeout(timer);
      off?.();
    };
  }, [props.active, props.data, limit, attempt]);

  // 哨兵进入预取范围就加一页;短页面会连续补页直到填满或到上限。
  useEffect(() => {
    if (!props.active || status !== 'ready' || done || loadingMore) return undefined;
    const node = sentinel.current;
    if (node === null) return undefined;
    const load = (): void => {
      setLimit(Math.min(FEED_MAX, limit + FEED_PAGE_SIZE));
    };
    const check = (): void => {
      const rect = node.getBoundingClientRect();
      if (rect.top <= window.innerHeight + 600) load();
    };
    const observer = typeof IntersectionObserver === 'undefined'
      ? undefined
      : new IntersectionObserver((entries) => {
        if (entries.some((entry) => entry.isIntersecting)) load();
      }, { rootMargin: '600px 0px', threshold: 0 });
    observer?.observe(node);
    check();
    return () => { observer?.disconnect(); };
  }, [props.active, status, done, loadingMore, items.length, limit]);

  return createElement('section', {
    className: 'dsh-invest-home-feed',
    'aria-label': t('feed.title'),
    ...sources.events,
    'data-feed-status': status,
    'data-source': current?.source,
  },
  createElement('div', { className: 'dsh-invest-home-feed-head' },
    createElement('span', { className: 'dsh-invest-home-feed-title' }, t('feed.title')),
    createElement('span', { className: 'dsh-invest-home-feed-subtitle' }, t('feed.wire')),
    sources.badge, sources.menu),
  status === 'loading' && items.length === 0
    ? createElement('div', { className: 'dsh-invest-home-feed-state', role: 'status' }, t('feed.loading'))
    : null,
  sources.setup ?? (status === 'error' || status === 'stale'
    ? createElement('div', { className: 'dsh-invest-home-feed-state', role: status === 'stale' ? 'status' : 'alert' },
      createElement('span', null, t(status === 'stale' ? 'feed.stale' : 'feed.error')),
      savedAt && Number.isFinite(savedAt.getTime())
        ? createElement('time', { dateTime: savedAt.toISOString() },
          savedAt.toLocaleString(props.locale === 'en' ? 'en' : 'zh-CN', { dateStyle: 'short', timeStyle: 'short' }))
        : null,
      createElement('button', {
        type: 'button',
        className: 'dsh-invest-home-feed-retry',
        onClick: retry,
      }, t('feed.retry')))
    : null),
  items.length === 0 && status === 'ready'
    ? createElement('div', { className: 'dsh-invest-home-feed-state', role: 'status' }, t('feed.empty'))
    : null,
  items.length > 0
    ? createElement('div', { className: 'dsh-invest-home-feed-list' },
      items.map((item) => createElement('article', {
        key: item.id,
        className: item.url === undefined
          ? 'dsh-invest-home-feed-item'
          : 'dsh-invest-home-feed-item is-link',
        'data-feed-id': item.id,
      },
      createElement('time', { className: 'dsh-invest-home-feed-time', dateTime: item.time }, clockOf(item.time)),
      createElement('div', { className: 'dsh-invest-home-feed-body' },
        // 标题就是原文链接:和发现页卡片里的要闻一致,不必先找「查看原文」。
        // 点击面积由样式表铺满整条 —— 时间、摘要与留白都归这条链接。
        createElement('h3', { className: 'dsh-invest-home-feed-item-title' },
          item.url === undefined
            ? item.title
            : createElement('a', {
              href: item.url,
              target: '_blank',
              rel: 'noreferrer noopener',
            }, item.title)),
        item.summary === undefined ? null : createElement('p', { className: 'dsh-invest-home-feed-summary' }, item.summary)))))
    : null,
  createElement('div', { ref: sentinel, className: 'dsh-invest-home-feed-sentinel', 'aria-hidden': 'true' }),
  loadingMore ? createElement('div', { className: 'dsh-invest-home-feed-state', role: 'status' }, t('feed.loadingMore')) : null,
  done && items.length > 0 ? createElement('div', { className: 'dsh-invest-home-feed-end', role: 'status' }, t('feed.end')) : null);
}
