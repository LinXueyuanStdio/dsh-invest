/**
 * 东财个股新闻 + F10 provider。
 *
 * 这一版先实现 `news`；`profile` 在下一个任务里补。所有东财请求共用一个
 * 串行队列：最小间隔 1s + 0–250ms 抖动。东财不是交易所，它是借用的公开端点，
 * 并发会把 IP 送进风控。
 *
 * @module dsh-invest-provider-eastmoney/host/detail
 */

import type {
  DetailPorts,
  DetailProvider,
  DetailQuery,
  DetailResult,
  NewsFeed,
  NewsItem,
} from 'dsh-invest';
import { DETAIL_LABEL } from '../shared/descriptor.ts';

const UA = 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 Chrome/124.0 Safari/537.36';
const NEWS_URL = 'https://search-api-web.eastmoney.com/search/jsonp';
const MIN_INTERVAL_MS = 1_000;
const CN_VENUES = new Set(['tencent', 'eastmoney', 'sse', 'szse']);

let chain: Promise<void> = Promise.resolve();
let lastAt = 0;

/** 测试用：清掉串行队列。 */
export function resetEastmoneyDetailQueue(): void {
  chain = Promise.resolve();
  lastAt = 0;
}

/** 等待。 */
function sleep(ms: number): Promise<void> {
  return new Promise((resolve) => { setTimeout(resolve, ms); });
}

/** 串行限流：所有东财详情请求共用。 */
async function throttled<T>(now: () => number, task: () => Promise<T>): Promise<T> {
  const run = chain.then(async () => {
    const wait = Math.max(0, MIN_INTERVAL_MS - (now() - lastAt));
    if (wait > 0) await sleep(wait + Math.floor(Math.random() * 250));
    lastAt = now();
    return task();
  });
  chain = run.then(() => undefined, () => undefined);
  return run;
}

/** 对象但不是数组。 */
function recordOf(value: unknown): Record<string, unknown> | undefined {
  return typeof value === 'object' && value !== null && !Array.isArray(value)
    ? value as Record<string, unknown>
    : undefined;
}

/** 数组。 */
function arrayOf(value: unknown): readonly unknown[] | undefined {
  return Array.isArray(value) ? value : undefined;
}

/** 去 HTML 标签。 */
function plain(value: unknown): string {
  return typeof value === 'string'
    ? value.replace(/<[^>]*>/g, '').replace(/\s+/g, ' ').trim()
    : '';
}

/** 6 位 A 股代码（剥掉 sh/sz 前缀）。 */
function codeOf(ticker: string): string | undefined {
  const text = ticker.trim().toLowerCase().replace(/^(sh|sz)/, '');
  if (!/^\d{6}$/.test(text)) return undefined;
  return text.startsWith('0') || text.startsWith('3') || text.startsWith('6') ? text : undefined;
}

/** 代码写法：SH/SZ + 6 位。 */
function marketCodeOf(code: string): string {
  return code.startsWith('6') ? `SH${code}` : `SZ${code}`;
}

/** 东财日期 → epoch（上海）。 */
function timeOf(raw: unknown, fallback: number): number {
  if (typeof raw !== 'string') return fallback;
  const match = /^(\d{4})-(\d{2})-(\d{2})[ T](\d{2}):(\d{2})(?::(\d{2}))?/.exec(raw.trim());
  if (match === null) return fallback;
  const time = Date.parse(`${match[1]}-${match[2]}-${match[3]}T${match[4]}:${match[5]}:${match[6] ?? '00'}+08:00`);
  return Number.isFinite(time) ? time : fallback;
}

/** 状态码 → 失败。 */
function failureOf(status: number): DetailResult<never> | undefined {
  if (status === 404) return { ok: false, code: 'not-covered', message: '东财没有这只标的的资讯。' };
  if (status === 429) return { ok: false, code: 'rate-limited', message: '东财限速，请稍后重试。', retryable: true };
  if (status < 200 || status >= 300) {
    return { ok: false, code: 'upstream-error', message: `东财新闻返回 HTTP ${status}。`, retryable: true };
  }
  return undefined;
}

/** 解析一页新闻。 */
export function parseEastmoneyNews(body: unknown, now: number): { feed: NewsFeed; hitsTotal: number } {
  const result = recordOf(recordOf(body)?.['result']);
  const rows = arrayOf(result?.['cmsArticleWebOld']) ?? [];
  const hitsTotal = typeof body === 'object' && body !== null && typeof (body as Record<string, unknown>)['hitsTotal'] === 'number'
    ? (body as Record<string, unknown>)['hitsTotal'] as number
    : rows.length;
  const items: NewsItem[] = [];
  for (const raw of rows) {
    const item = recordOf(raw);
    if (item === undefined) continue;
    const title = plain(item['title']);
    if (title === '') continue;
    const publishedAt = timeOf(item['date'], now);
    const url = typeof item['url'] === 'string' && /^https?:\/\//i.test(item['url']) ? item['url'] : undefined;
    const summary = plain(item['content']).slice(0, 200);
    items.push({
      id: typeof item['code'] === 'string' && item['code'] !== '' ? item['code'] : `${publishedAt}-${items.length}`,
      title,
      ...(summary === '' ? {} : { summary }),
      source: plain(item['mediaName']) || '东方财富',
      publishedAt,
      ...(url === undefined ? {} : { url }),
      kind: 'news',
    });
  }
  return { feed: { items }, hitsTotal };
}

/** 东财个股新闻 + F10 provider。 */
export function eastmoneyDetailProvider(): DetailProvider {
  return {
    id: 'eastmoney:stock',
    label: DETAIL_LABEL,
    priority: 100,
    accepts: ({ venue, ticker }) => CN_VENUES.has(venue.toLowerCase()) && codeOf(ticker) !== undefined,
    async news(query: DetailQuery, ports: DetailPorts): Promise<DetailResult<NewsFeed>> {
      const code = codeOf(query.ticker);
      if (code === undefined) {
        return { ok: false, code: 'not-covered', message: '东财只提供沪深 A 股的资讯。' };
      }
      const pageSize = Math.max(1, Math.min(20, Math.floor(query.limit ?? 20)));
      const pageIndex = Math.max(1, Number(query.cursor ?? '1') || 1);
      const inner = JSON.stringify({
        uid: '',
        keyword: code,
        type: ['cmsArticleWebOld'],
        client: 'web',
        clientType: 'web',
        clientVersion: 'curr',
        param: {
          cmsArticleWebOld: {
            searchScope: 'default',
            sort: 'default',
            pageIndex,
            pageSize,
            preTag: '',
            postTag: '',
          },
        },
      });
      const url = `${NEWS_URL}?cb=&param=${encodeURIComponent(inner)}`;
      try {
        const { status, body } = await throttled(ports.now, () => ports.fetchJson(url, {
          headers: { 'user-agent': UA, referer: 'https://so.eastmoney.com/' },
        }));
        const failed = failureOf(status);
        if (failed !== undefined) return failed;
        const parsed = parseEastmoneyNews(body, ports.now());
        const nextCursor = pageIndex * pageSize < parsed.hitsTotal
          ? String(pageIndex + 1)
          : undefined;
        const newest = parsed.feed.items.length === 0
          ? ports.now()
          : Math.max(...parsed.feed.items.map((item) => item.publishedAt));
        return {
          ok: true,
          data: { items: parsed.feed.items, ...(nextCursor === undefined ? {} : { nextCursor }) },
          asOf: newest,
        };
      } catch (error) {
        return {
          ok: false,
          code: 'upstream-error',
          message: error instanceof Error ? error.message : String(error),
          retryable: true,
        };
      }
    },
  };
}
