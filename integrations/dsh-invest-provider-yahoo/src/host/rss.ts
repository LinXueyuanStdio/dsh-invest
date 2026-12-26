import type { DatasetProvider } from 'dsh-invest';
import { PLUGIN_NAME } from '../shared/descriptor.ts';
import { classifyYahooError, readYahoo } from './parse.ts';

const categories = ['news', 'tw-market', 'intl-markets', 'funds-news', 'personal-finance', 'column', 'research'];
const base = 'https://tw.stock.yahoo.com/rss';
const source = 'Yahoo股市';

function feedUrl(category: unknown, feed: unknown): string {
  if (feed === undefined) {
    if (category === undefined) return base + '?category=news';
    if (typeof category === 'string' && categories.includes(category)) return base + '?category=' + category;
  } else if (category === undefined && typeof feed === 'string' && feed.startsWith(base + '?')) {
    // 只接受官方生成器在同一 RSS 路径生成的订阅，不接受任意 URL。
    const url = new URL(feed);
    if (url.search.length > 1 && !url.hash && url.search.length <= 1024) return base + url.search;
  }
  throw Object.assign(new Error('Invalid Yahoo RSS subscription'), { code: 'bad-args' });
}

/** 本源的标题使用 CDATA，普通文本只解一次 XML 实体。保留署名和原文，不抓文章。 */
function field(item: string, tag: 'title' | 'link' | 'pubDate'): string {
  const raw = new RegExp('<' + tag + '>([\\s\\S]*?)</' + tag + '>').exec(item)?.[1]?.trim() ?? '';
  if (raw.startsWith('<![CDATA[') && raw.endsWith(']]>')) return raw.slice(9, -3);
  return raw.replaceAll('&lt;', '<').replaceAll('&gt;', '>').replaceAll('&quot;', '"')
    .replaceAll('&apos;', "'").replaceAll('&amp;', '&');
}

function headlines(body: unknown) {
  if (typeof body !== 'string' || !body.includes('<rss ') || !body.includes('</channel>'))
    throw new Error('Invalid Yahoo RSS');
  const rows = new Map<string, { source: string; title: string; link: string; publishedAt: number }>();
  for (const [, item] of body.matchAll(/<item>([\s\S]*?)<\/item>/g)) {
    if (!item) continue;
    const title = field(item, 'title');
    const link = field(item, 'link');
    const publishedAt = Date.parse(field(item, 'pubDate'));
    if (!title || !Number.isFinite(publishedAt) || !/^https:\/\/[^\s]+$/i.test(link) || !URL.canParse(link)) continue;
    const previous = rows.get(link);
    if (!previous || publishedAt > previous.publishedAt) rows.set(link, { source, title, link, publishedAt });
  }
  return [...rows.values()].sort((a, b) => b.publishedAt - a.publishedAt);
}

export const financeNews: DatasetProvider = {
  id: 'yahoo:finance-news', plugin: PLUGIN_NAME,
  title: { zh: 'Yahoo股市 · 财经新闻', en: 'Yahoo股市 · Finance headlines' },
  description: {
    zh: '仅限私人非商业阅读。展示时须保留 Yahoo股市、原始标题与文章链接。',
    en: 'Private non-commercial reading only. Keep Yahoo股市 attribution, original titles and links.',
  },
  params: {
    category: { type: 'string', enum: categories, description: 'Defaults to news. Omit when using feed.' },
    feed: { type: 'string', description: 'Optional stock or keyword RSS link from https://tw.stock.yahoo.com/rss-index/' },
  },
  minIntervalMs: 300_000, cacheTtlMs: 300_000,
  classifyError: classifyYahooError,
  async read({ params, port, signal }) {
    signal?.throwIfAborted();
    const body = await readYahoo(port, feedUrl(params.category, params.feed), { Accept: 'application/rss+xml, text/xml' });
    signal?.throwIfAborted();
    return { source, terms: 'https://tw.stock.yahoo.com/rss-help', items: headlines(body) };
  },
};
