import { items, malformed, object } from './api-client.ts';
import { articleUrl } from './news.ts';
import { plainText } from 'dsh-invest-html';
import { project, shanghaiDate, text } from './research.ts';

function stories(data: unknown) {
  const rows = items(data, 'items').flatMap(row => {
    const name = text(row.title);
    const url = articleUrl(row.encoded_url);
    const ref = url && /\/([\w.~+=-]+)\.shtml$/u.exec(new URL(url).pathname)?.[1];
    const tags = Array.isArray(row.tags) ? row.tags.filter(object).map(tag => text(tag.name)).filter(Boolean) : [];
    const summary = text(row.summary);
    return name ? [{ name, url, ref, code: tags.join(' · ') || undefined, note: summary === name ? undefined : summary, date: shanghaiDate(row.create_time_ms),
      cursor: text(row.seq), published: typeof row.create_time_ms === 'number' ? row.create_time_ms : undefined }] : [];
  });
  return { rows };
}

export const newsResearch = {
  headlines: stories, updates: stories,
  article(data: unknown) {
    if (!object(data)) malformed();
    return { rows: [{ name: text(data.title) ?? text(data.encoded_seq), date: shanghaiDate(data.publish_time_ms),
      note: plainText(text(data.content) ?? text(data.summary) ?? ''), published: typeof data.publish_time_ms === 'number' ? data.publish_time_ms : undefined,
      code: [...new Set([text(data.source), text(data.author)].filter(Boolean))].join(' · ') }] };
  },
  filings: project(r => ({ name: r.title, ref: text(r.seq), date: text(r.date), url: articleUrl(r.pc_url) }), 'items'),
  filing(data: unknown) {
    if (!object(data)) malformed();
    const summary = data.summary;
    if (!object(summary) || !Array.isArray(summary.items)) return { rows: [] };
    return { rows: items(summary, 'items').flatMap(r => text(r.title) || text(r.content)
      ? [{ name: text(r.title) ?? text(data.title), note: plainText(text(r.content) ?? '') }] : []) };
  },
};
