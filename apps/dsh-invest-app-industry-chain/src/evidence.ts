import type { DatasetProvider, InvestReadsService, NewsFeed, ProfileDocument } from 'dsh-invest';
import type { Market } from './catalog.ts';
import { maps } from './shared/chains.ts';
import type { Evidence } from './shared/discovery.ts';
import { matchRoles } from './discovery.ts';

function details(profile: ProfileDocument) {
  const lines: string[] = [];
  if (profile.subtitle) lines.push(profile.subtitle);
  for (const s of profile.sections ?? []) {
    if (s.kind === 'table' && s.id === 'business') {
      lines.push(s.columns.join(' · '), ...s.rows.slice(0, 12).map((row) => row.join(' · ')));
    }
    if (s.kind === 'facts')
      for (const { label, value } of s.facts) {
        if (/行业|主营|业务|产品|行业分类|SIC|industry|sector|business|products/i.test(label))
          lines.push(label + ' · ' + value);
      }
  }
  for (const s of profile.sections ?? [])
    if (
      s.kind === 'text' &&
      /review|description|business|overview|profile|summary|经营|简介/i.test(s.id + s.title)
    )
      lines.push(s.text);
  return lines.slice(0, 20).map((s) => s.slice(0, 600));
}

// 详情只在用户点开后读取，避免对成百上千家企业扇出请求。
export function evidenceDataset(market: Pick<Market, 'catalog'>, reads: Pick<InvestReadsService, 'detail'>): DatasetProvider {
  return {
    id: 'industry:evidence',
    plugin: 'dsh-invest-app-industry-chain',
    title: { zh: '主营与公告', en: 'Business & filings' },
    params: {
      chain: { type: 'string', description: 'Map' },
      venue: { type: 'string', description: 'Venue' },
      ticker: { type: 'string', description: 'Ticker' },
      locale: { type: 'string', description: 'Language' },
    },
    minIntervalMs: 300000,
    cacheTtlMs: 300000,
    readTimeoutMs: 18000,
    async read({ params, signal, workspace }) {
      const { ticker, venue, locale } = params;
      const chain = maps.find((c) => c.id === params.chain);
      if (
        !chain ||
        typeof ticker !== 'string' ||
        !ticker ||
        typeof venue !== 'string' ||
        !venue ||
        !(locale === 'zh' || locale === 'en')
      )
        throw new Error('Invalid subject');
      const row = market
        .catalog?.()
        ?.search({ q: '', tickers: [ticker], venues: [venue], classes: ['equity'], market: 'stock', limit: 1 })
        .rows[0];
      if (row?.venue !== venue || row.ticker !== ticker) throw new Error('Unknown listing');
      const subject = { ticker, venue, locale, assetClass: 'equity', market: 'stock', limit: 8 } as const;
      const [profile, news] = await Promise.all([
        reads.detail('profile', subject, { workspace, signal }),
        reads.detail('announcements', subject, { workspace, signal }),
      ]);
      if (!profile.ok && !news.ok) throw new Error('No coverage');
      const lines = profile.ok ? details(profile.data as ProfileDocument) : [];
      const filings = news.ok
        ? ((news.data as NewsFeed).items ?? [])
            .slice(0, 8)
            .map(({ title, publishedAt, url, source }) => ({
              title,
              publishedAt,
              source,
              url: url?.startsWith('https://') ? url : undefined,
            }))
        : [];
      return {
        chain: chain.id,
        ticker,
        venue,
        lines,
        filings,
        matches: matchRoles(chain, { products: lines.join(' ') }),
        stale: !!((news.ok && news.stale) || (profile.ok && profile.stale)),
      } satisfies Evidence;
    },
  };
}
