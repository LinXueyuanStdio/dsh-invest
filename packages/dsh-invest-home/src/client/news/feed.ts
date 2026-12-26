import { NEWS, stories, type Story } from '../../shared/news.ts';
import type { HomeCardResolved } from '../../shared/cards.ts';

export const sections = ['wire', 'lead', 'topics', 'headlines'] as const;
export const channels = ['a-share', 'filings', 'futures', 'signals', 'hk', 'us'] as const;
export type Channel = typeof channels[number];
export type Section = typeof sections[number];

export function scene(key: keyof typeof NEWS, params: Record<string, unknown>): HomeCardResolved {
  return { via: 'scene', id: NEWS[key], params };
}

export function firstPage(section: Section, channel: Channel) {
  if (section === 'headlines') return scene(section, { channel });
  return scene(section, { limit: section === 'wire' ? 50 : section === 'lead' ? 20 : 10 });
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
