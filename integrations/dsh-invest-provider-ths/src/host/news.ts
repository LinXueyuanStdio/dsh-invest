import type { DetailFacet, DetailPorts, DetailQuery, DetailResult, NewsFeed, NewsItem } from 'dsh-invest';
import { ApiError, items, malformed, type ThsClient } from './api-client.ts';
import type { Market } from './catalog.ts';

export function articleUrl(value: unknown): string | undefined {
  if (typeof value !== 'string' || !URL.canParse(value)) return undefined;
  const url = new URL(value);
  return ['https:', 'http:'].includes(url.protocol) ? url.href : undefined;
}

export function newsOf(client: ThsClient, market: Market): DetailFacet {
  async function page(q: DetailQuery, ports: DetailPorts, notice: boolean): Promise<DetailResult<NewsFeed>> {
    const thscode = market.fullCode(q.ticker);
    if (!thscode) return { ok: false, code: 'not-covered', message: 'Unknown THS stock' };
    const limit = Math.max(1, Math.min(100, q.limit ?? 20));
    try {
      const data = notice
        ? await client.get(ports, '/api/news/notice/list', { thscode, ctime: q.cursor ?? '0', limit }, q)
        : await client.get(ports, '/api/news/stock/timeline-list', { thscode, offset: q.cursor ?? 'first', size: limit }, q);
      const entries = new Map<string, NewsItem>();
      const rows = items(data, 'items');
      let cursor = notice ? data.next_ctime : data.has_more ? data.offset : undefined;
      for (const [index, row] of rows.entries()) {
        const id = notice ? row.seq : row.id;
        // Notice time is an opaque cursor. Only date is a public business date.
        const publishedAt = notice ? Date.parse(String(row.date) + 'T00:00:00+08:00') : row.publish_time_ms;
        if (typeof id !== 'string' || !id || typeof row.title !== 'string' || !row.title.trim()
            || typeof publishedAt !== 'number' || !Number.isFinite(publishedAt) || publishedAt <= 0) continue;
        entries.set(id, {
          id, publishedAt, title: row.title, kind: notice ? 'announcement' : 'news',
          source: typeof row.source === 'string' && row.source ? row.source : '同花顺金融数据',
          summary: typeof row.summary === 'string' ? row.summary : undefined,
          url: articleUrl(notice ? row.pc_url : row.jump_url),
        });
        // The notice endpoint can return a full default page despite a smaller
        // limit. Advancing to next_ctime would skip every undisplayed notice.
        if (notice && entries.size === limit && index + 1 < rows.length) {
          if (typeof row.time !== 'string' || !row.time.trim() || row.time === (q.cursor ?? '0')) malformed();
          cursor = row.time;
          break;
        }
      }
      const nextCursor = rows.length && typeof cursor === 'string' && cursor && cursor !== q.cursor ? cursor : undefined;
      return { ok: true, data: { items: [...entries.values()], nextCursor }, asOf: ports.now() };
    } catch (error) {
      if (!(error instanceof ApiError)) return { ok: false, code: 'upstream-error', message: 'THS news unavailable' };
      return { ok: false, code: error.code === 'unconfigured' ? 'not-covered' : error.code, message: error.message };
    }
  }
  return {
    caps: { sections: ['news', 'announcements'], planes: ['stock:cn'] },
    accepts: ref => ref.venue === market.id && !!market.fullCode(ref.symbol),
    news: (query, ports) => page(query, ports, false),
    announcements: (query, ports) => page(query, ports, true),
  };
}
