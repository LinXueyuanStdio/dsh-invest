/**
 * Trending tab:同花顺热榜 + 东财 7×24 快讯。
 *
 * 数据全部来自其它 provider 的 dataset(`ths:hot-list` / `eastmoney:flash`),
 * Viben 只提供 tab 外壳与登录,不再自带金融接口。任一 dataset 缺席时只少一块,
 * 不把整个 tab 变成空白。
 *
 * @module dsh-invest-provider-viben/client/trending-panel
 */

import { createElement, useEffect, useState, type ReactElement } from 'react';
import type { InvestHomeTabProps } from 'dsh-invest-home/client/service';
import type { InvestDataApi } from 'dsh-invest/client/service';
import type { LocaleSource } from './i18n.ts';
import { translateWith } from './i18n.ts';

/** 热榜 dataset。 */
export const TRENDING_HOT_DATASET = 'ths:hot-list';
/** 7×24 dataset。 */
export const TRENDING_WIRE_DATASET = 'eastmoney:flash';

interface HotRow {
  readonly ticker: string;
  readonly name: string;
  readonly rank: number;
  readonly changePct?: number;
  readonly heat?: number;
  readonly reason?: string;
}
interface WireRow {
  readonly id: string;
  readonly title: string;
  readonly time: string;
  readonly summary?: string;
  readonly url?: string;
}

type Loaded<T> =
  | { readonly status: 'loading' }
  | { readonly status: 'ready'; readonly rows: readonly T[] }
  | { readonly status: 'error'; readonly message: string };

/** 一个 dataset 的极简订阅;切换 tab 时释放。 */
function useRows<T>(
  data: InvestDataApi | undefined,
  dataset: string,
  params: Readonly<Record<string, unknown>>,
  active: boolean,
  parse: (value: unknown) => readonly T[],
): Loaded<T> {
  const [state, setState] = useState<Loaded<T>>({ status: 'loading' });
  const key = JSON.stringify(params);
  useEffect(() => {
    if (data === undefined || !active) return undefined;
    let cancelled = false;
    let timer: ReturnType<typeof setTimeout> | undefined;
    const off = data.subscribe(
      dataset,
      params,
      (frame: { readonly data: unknown }) => {
        if (cancelled) return;
        const rows = parse(frame.data);
        setState({ status: 'ready', rows });
      },
      (error: unknown) => {
        if (cancelled) return;
        setState({ status: 'error', message: error instanceof Error ? error.message : String(error) });
      },
    );
    timer = setTimeout(() => { if (!cancelled) setState((current) => (current.status === 'loading' ? { status: 'error', message: 'timeout' } : current)); }, 10_000);
    return () => {
      cancelled = true;
      if (timer !== undefined) clearTimeout(timer);
      off();
    };
    // key 是 params 的稳定形式;params 对象本身每次渲染都是新的。
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [data, dataset, key, active]);
  return state;
}

function parseHot(value: unknown): HotRow[] {
  if (typeof value !== 'object' || value === null) return [];
  const items = (value as { items?: unknown }).items;
  if (!Array.isArray(items)) return [];
  const rows: HotRow[] = [];
  for (const item of items) {
    if (typeof item !== 'object' || item === null) continue;
    const r = item as Record<string, unknown>;
    if (typeof r['ticker'] !== 'string' || typeof r['name'] !== 'string') continue;
    const rank = typeof r['rank'] === 'number' ? r['rank'] : rows.length + 1;
    rows.push({
      ticker: r['ticker'], name: r['name'], rank,
      ...(typeof r['changePct'] === 'number' ? { changePct: r['changePct'] } : {}),
      ...(typeof r['heat'] === 'number' ? { heat: r['heat'] } : {}),
      ...(typeof r['reason'] === 'string' ? { reason: r['reason'] } : {}),
    });
  }
  return rows.sort((a, b) => a.rank - b.rank);
}

function parseWire(value: unknown): WireRow[] {
  if (typeof value !== 'object' || value === null) return [];
  const items = (value as { items?: unknown }).items;
  if (!Array.isArray(items)) return [];
  const rows: WireRow[] = [];
  for (const item of items) {
    if (typeof item !== 'object' || item === null) continue;
    const r = item as Record<string, unknown>;
    if (typeof r['id'] !== 'string' || typeof r['title'] !== 'string') continue;
    rows.push({
      id: r['id'], title: r['title'],
      time: typeof r['time'] === 'string' ? r['time'] : '',
      ...(typeof r['summary'] === 'string' && r['summary'] !== '' ? { summary: r['summary'] } : {}),
      ...(typeof r['url'] === 'string' && /^https?:\/\//.test(r['url']) ? { url: r['url'] } : {}),
    });
  }
  return rows;
}

function clockOf(time: string): string {
  const match = /^\d{4}-\d{2}-\d{2} (\d{2}:\d{2})/.exec(time);
  return match?.[1] ?? time;
}

/** 造一个 Trending 面板组件。 */
export function makeTrendingPanel(options: {
  readonly data: InvestDataApi;
  readonly localeSource: LocaleSource;
}): (props: InvestHomeTabProps) => ReactElement {
  return function TrendingPanel(props: InvestHomeTabProps): ReactElement {
    const t = (key: Parameters<typeof translateWith>[1]): string => translateWith(options.localeSource, key);
    const hot = useRows(options.data, TRENDING_HOT_DATASET, { limit: 10, period: 'day' }, props.active, parseHot);
    const wire = useRows(options.data, TRENDING_WIRE_DATASET, { limit: 30 }, props.active, parseWire);
    return createElement('div', { className: 'dsh-invest-viben-trending' },
      createElement('section', { className: 'dsh-invest-viben-trending-section', 'data-trending-section': 'hot' },
        createElement('div', { className: 'dsh-invest-viben-trending-head' },
          createElement('h3', null, t('trending.hot')),
          createElement('span', null, t('trending.source.ths'))),
        hot.status === 'loading' ? createElement('p', { className: 'dsh-invest-viben-trending-state' }, t('trending.loading'))
          : hot.status === 'error' ? createElement('p', { className: 'dsh-invest-viben-trending-state' }, t('trending.unavailable'))
            : hot.rows.length === 0 ? createElement('p', { className: 'dsh-invest-viben-trending-state' }, t('trending.empty'))
              : createElement('ol', { className: 'dsh-invest-viben-trending-hot' },
                hot.rows.map((row) => createElement('li', { key: row.ticker, className: 'dsh-invest-viben-trending-hot-row' },
                  createElement('span', { className: 'dsh-invest-viben-trending-rank' }, row.rank),
                  createElement('span', { className: 'dsh-invest-viben-trending-name' },
                    createElement('strong', null, row.name),
                    createElement('small', null, row.ticker)),
                  row.reason === undefined ? null : createElement('span', { className: 'dsh-invest-viben-trending-reason' }, row.reason),
                  createElement('span', {
                    className: `dsh-invest-viben-trending-pct ${(row.changePct ?? 0) >= 0 ? 'is-up' : 'is-down'}`,
                  }, row.changePct === undefined ? '—' : `${row.changePct > 0 ? '+' : ''}${row.changePct.toFixed(2)}%`))))),
      createElement('section', { className: 'dsh-invest-viben-trending-section', 'data-trending-section': 'wire' },
        createElement('div', { className: 'dsh-invest-viben-trending-head' },
          createElement('h3', null, t('trending.wire')),
          createElement('span', null, t('trending.source.eastmoney'))),
        wire.status === 'loading' ? createElement('p', { className: 'dsh-invest-viben-trending-state' }, t('trending.loading'))
          : wire.status === 'error' ? createElement('p', { className: 'dsh-invest-viben-trending-state' }, t('trending.unavailable'))
            : wire.rows.length === 0 ? createElement('p', { className: 'dsh-invest-viben-trending-state' }, t('trending.empty'))
              : createElement('div', { className: 'dsh-invest-viben-trending-wire' },
                wire.rows.map((row) => createElement('article', { key: row.id, className: 'dsh-invest-viben-trending-wire-row' },
                  createElement('time', null, clockOf(row.time)),
                  createElement('div', null,
                    createElement('p', { className: 'dsh-invest-viben-trending-wire-title' }, row.title),
                    row.summary === undefined ? null : createElement('p', { className: 'dsh-invest-viben-trending-wire-summary' }, row.summary),
                    row.url === undefined ? null : createElement('a', { href: row.url, target: '_blank', rel: 'noreferrer noopener' }, t('trending.open'))))))));
  };
}
