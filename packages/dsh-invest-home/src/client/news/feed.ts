import { NEWS, stories, type Story } from '../../shared/news.ts';
import type { HomeCardData, HomeCardResolved } from '../../shared/cards.ts';

export const sections = ['wire', 'lead', 'topics', 'headlines'] as const;
export const channels = ['a-share', 'filings', 'futures', 'signals', 'hk', 'us', 'crypto'] as const;
export type Channel = typeof channels[number];
export type Section = typeof sections[number];

export function scene(key: keyof typeof NEWS, params: Record<string, unknown>): HomeCardResolved {
  return { via: 'scene', id: NEWS[key], params };
}

export function firstPage(section: Section, channel: Channel): [HomeCardResolved, HomeCardResolved?] {
  if (section === 'headlines') {
    if (channel === 'crypto') return [scene('coindesk', {}), scene('theblock', {})];
    return [scene(section, { channel })];
  }
  return [scene(section, { limit: section === 'wire' ? 50 : section === 'lead' ? 20 : 10 })];
}

/** RSS snapshots have no history cursor. Keep the newest copy of each link or headline. */
export function cryptoFeed(a: HomeCardData, b: HomeCardData, unavailable: string): HomeCardData {
  const ready = [a, b].filter(state => state.status === 'ready');
  if (!ready.length) {
    if (a.status === 'loading' || b.status === 'loading') return { status: 'loading' };
    const errors = [a, b].filter(state => state.status === 'error');
    return errors.length ? {
      status: 'error', code: errors[0]!.code, message: unavailable,
      retry: () => errors.forEach(error => error.retry()),
    } : { status: 'empty' };
  }
  const titles = new Set<string>();
  const links = new Set<string>();
  const rows = ready.flatMap(state => stories(state.value))
    .sort((left, right) => (right.published ?? 0) - (left.published ?? 0))
    .filter(row => {
      const title = row.name.trim().replace(/\s+/gu, ' ').toLowerCase();
      const link = row.url?.split('#')[0];
      if (titles.has(title) || (link && links.has(link))) return false;
      titles.add(title);
      if (link) links.add(link);
      return true;
    });
  return {
    status: 'ready', value: { rows }, asOf: Math.max(...ready.map(state => state.asOf)),
    ...(ready.some(state => state.stale || state.cached) ? { stale: true } : {}),
  };
}

export function pageOf(section: Section, value: unknown) {
  const rows = stories(value);
  const next = section === 'headlines' ? rows.at(-1)?.cursor
    : section === 'topics' && value && typeof value === 'object' && 'next' in value
      && typeof value.next === 'string' ? value.next : undefined;
  return { rows, next };
}

export function identity(row: Story) {
  return row.cursor || row.ref || row.url || JSON.stringify([row.name, row.date]);
}

/** Pages can overlap when the provider pushes a new first page during a history read. */
export function merge(...pages: Story[][]) {
  const seen = new Set<string>();
  return pages.flat().filter(row => {
    const id = identity(row);
    if (seen.has(id)) return false;
    seen.add(id);
    return true;
  });
}
