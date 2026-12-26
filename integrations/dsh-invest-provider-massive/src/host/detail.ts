/**
 * 详情切面：个股新闻（`/v2/reference/news`，游标翻页）与公司简况
 * （`/v3/reference/tickers/{ticker}`）。
 *
 * 新闻与简况是两个 section：都可以各自失败而不拖垮对方 —— 这里按核心的约定返回
 * `DetailResult`，不抛。
 */

import type {
  DetailFacet,
  DetailPorts,
  DetailQuery,
  DetailResult,
  NewsFeed,
  NewsItem,
  ProfileDocument,
  ProfileSection,
} from 'dsh-invest';
import { NEWS_DEFAULT_LIMIT, NEWS_MAX_LIMIT, SOURCE_ID } from '../shared/descriptor.ts';
import type { MassiveAuthOptions } from './auth.ts';
import type { TokenGate } from './gate.ts';
import { callMassive, endpoint, MassiveError } from './http.ts';
import { numberOf, recordOf, resultsOf, textOf } from './parse.ts';
import { massiveStockSymbolOf } from './symbols.ts';

function failure(code: 'bad-args' | 'not-covered' | 'rate-limited' | 'upstream-error', message: string): DetailResult<never> {
  return { ok: false, code, message, retryable: code !== 'not-covered' && code !== 'bad-args' };
}

function failureOf(error: unknown, what: string): DetailResult<never> {
  if (error instanceof MassiveError) {
    if (error.code === 'rate-limited') return failure('rate-limited', `${what}：${error.message}`);
    if (error.code === 'missing-key' || error.code === 'unauthorized' || error.code === 'forbidden') {
      return failure('not-covered', `${what}：${error.message}`);
    }
  }
  if (error instanceof Error && /rate-limited/.test(error.message)) {
    return failure('rate-limited', `${what}：${error.message}`);
  }
  return failure('upstream-error', `${what}：${error instanceof Error ? error.message : String(error)}`);
}

function httpUrlOf(value: unknown): string | undefined {
  const text = textOf(value);
  return text !== undefined && /^https?:\/\//i.test(text) ? text : undefined;
}

function moneyText(value: number): string {
  if (value >= 1e12) return `${(value / 1e12).toFixed(2)} 万亿`;
  if (value >= 1e8) return `${(value / 1e8).toFixed(2)} 亿`;
  if (value >= 1e4) return `${(value / 1e4).toFixed(2)} 万`;
  return String(Math.round(value));
}

/** 游标从 `next_url` 的 query 里取；上游没有下一页时 undefined。 */
function cursorOfNextUrl(next: unknown): string | undefined {
  if (typeof next !== 'string' || next === '') return undefined;
  try {
    const cursor = new URL(next).searchParams.get('cursor');
    return cursor === null || cursor === '' ? undefined : cursor;
  } catch {
    return undefined;
  }
}

/** 一条新闻 → `NewsItem`。 */
function newsItemOf(raw: unknown): NewsItem | undefined {
  const row = recordOf(raw);
  if (row === undefined) return undefined;
  const title = textOf(row['title']);
  const id = textOf(row['id']);
  const published = textOf(row['published_utc']);
  const time = published === undefined ? NaN : Date.parse(published);
  if (title === undefined || id === undefined || !Number.isFinite(time)) return undefined;
  const publisher = recordOf(row['publisher']);
  const source = textOf(publisher?.['name']) ?? 'Massive';
  const description = textOf(row['description']);
  const url = httpUrlOf(row['article_url']);
  return {
    id,
    title,
    ...(description === undefined ? {} : { summary: description }),
    source,
    publishedAt: time,
    ...(url === undefined ? {} : { url }),
    kind: 'news',
  };
}

/** 新闻响应 → 一页。 */
export function newsFeedOf(body: unknown): NewsFeed {
  const items: NewsItem[] = [];
  for (const raw of resultsOf(body)) {
    const item = newsItemOf(raw);
    if (item !== undefined) items.push(item);
  }
  const next = cursorOfNextUrl(recordOf(body)?.['next_url']);
  return { items, ...(next === undefined ? {} : { nextCursor: next }) };
}

/**
 * 造详情切面。
 * @param options - 认证面、令牌闸、origin 与时钟。
 * @returns 只有美股 venue 的 detail（news + profile）。
 */
export function massiveDetailFacet(options: {
  readonly auth: MassiveAuthOptions;
  readonly gate?: TokenGate;
  readonly base?: string;
  readonly now?: () => number;
}): DetailFacet {
  const now = options.now ?? (() => Date.now());
  return {
    caps: { sections: ['news', 'profile'], planes: ['stock:us'] },
    accepts(ref) {
      return ref.venue === SOURCE_ID && massiveStockSymbolOf(ref.symbol) !== undefined;
    },
    async news(q: DetailQuery, ports: DetailPorts): Promise<DetailResult<NewsFeed>> {
      const symbol = massiveStockSymbolOf(q.ticker);
      if (symbol === undefined) return failure('bad-args', `${q.ticker} 不是 Massive 美股代码。`);
      const limit = Math.max(1, Math.min(q.limit ?? NEWS_DEFAULT_LIMIT, NEWS_MAX_LIMIT));
      const url = endpoint('/v2/reference/news', {
        ticker: symbol,
        limit,
        order: 'desc',
        sort: 'published_utc',
        ...(q.cursor === undefined || q.cursor === '' ? {} : { cursor: q.cursor }),
      }, options.base);
      try {
        const body = await callMassive({
          fetch: ports.fetchJson,
          url,
          auth: options.auth,
          bucket: 'stocks',
          ...(options.gate === undefined ? {} : { gate: options.gate }),
          ...(q.credentials === undefined ? {} : { supplied: q.credentials }),
        });
        return { ok: true, data: newsFeedOf(body), asOf: now() };
      } catch (error) {
        return failureOf(error, 'Massive 个股新闻');
      }
    },
    async profile(q: DetailQuery, ports: DetailPorts): Promise<DetailResult<ProfileDocument>> {
      const symbol = massiveStockSymbolOf(q.ticker);
      if (symbol === undefined) return failure('bad-args', `${q.ticker} 不是 Massive 美股代码。`);
      try {
        const body = await callMassive({
          fetch: ports.fetchJson,
          url: endpoint(`/v3/reference/tickers/${encodeURIComponent(symbol)}`, {}, options.base),
          auth: options.auth,
          bucket: 'stocks',
          ...(options.gate === undefined ? {} : { gate: options.gate }),
          ...(q.credentials === undefined ? {} : { supplied: q.credentials }),
        });
        const result = recordOf(body)?.['results'];
        const row = recordOf(result);
        if (row === undefined) return failure('not-covered', `Massive 没有 ${symbol} 的公司资料。`);
        return { ok: true, data: profileOf(symbol, row), asOf: now() };
      } catch (error) {
        return failureOf(error, 'Massive 公司简况');
      }
    },
  };
}

function fact(label: string, value: string | undefined): { label: string; value: string } | undefined {
  return value === undefined || value === '' ? undefined : { label, value };
}

/** 公司资料 → `ProfileDocument`（原文缺失的字段不补空字符串）。 */
export function profileOf(symbol: string, row: Record<string, unknown>): ProfileDocument {
  const name = textOf(row['name']) ?? symbol;
  const sections: ProfileSection[] = [];

  const description = textOf(row['description']);
  if (description !== undefined) {
    sections.push({ id: 'about', title: '公司简介', kind: 'text', text: description });
  }

  const marketCap = numberOf(row['market_cap']);
  const employees = numberOf(row['total_employees']);
  const priceFacts = [
    fact('代码', textOf(row['ticker']) ?? symbol),
    fact('交易所', textOf(row['primary_exchange'])),
    fact('类型', textOf(row['type'])),
    fact('上市日期', textOf(row['list_date'])),
    fact('总市值', marketCap === undefined ? undefined : moneyText(marketCap)),
    fact('员工', employees === undefined ? undefined : moneyText(employees)),
    fact('行业', textOf(row['sic_description'])),
    fact('官网', textOf(row['homepage_url'])),
    fact('电话', textOf(row['phone_number'])),
  ].filter((one): one is { label: string; value: string } => one !== undefined);
  if (priceFacts.length > 0) sections.push({ id: 'facts', title: '基本信息', kind: 'facts', facts: priceFacts });

  const address = recordOf(row['address']);
  const addressText = address === undefined
    ? undefined
    : [textOf(address['address1']), textOf(address['city']), textOf(address['state']), textOf(address['postal_code'])]
        .filter((one): one is string => one !== undefined).join(', ');
  const idFacts = [
    fact('CIK', textOf(row['cik'])),
    fact('Composite FIGI', textOf(row['composite_figi'])),
    fact('Share Class FIGI', textOf(row['share_class_figi'])),
    fact('地址', addressText),
  ].filter((one): one is { label: string; value: string } => one !== undefined);
  if (idFacts.length > 0) sections.push({ id: 'ids', title: '标识', kind: 'facts', facts: idFacts });

  const exchange = textOf(row['primary_exchange']);
  const industry = textOf(row['sic_description']);
  const subtitle = [symbol, exchange, industry].filter((one): one is string => one !== undefined).join(' · ');
  return {
    title: name,
    ...(subtitle === '' ? {} : { subtitle }),
    sections,
  };
}
