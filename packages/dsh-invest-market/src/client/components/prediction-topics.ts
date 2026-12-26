import type { PredictionMarket, PredictionVenue } from '../../shared/prediction-scenes.ts';

/** One primary topic per market. Prefer a specific tag over a broad one such as politics. */
const tags = {
  world: ['geopolitics', 'foreign-policy', 'diplomacy-ceasefire', 'military-action'],
  politics: ['elections', 'global-elections', 'primaries', 'presidential-election'],
  sports: ['sports', 'esports', 'soccer', 'basketball', 'football', 'tennis'],
  crypto: ['crypto', 'bitcoin', 'ethereum', 'crypto-prices', 'tge'],
  finance: ['economy', 'economics', 'finance', 'stocks', 'fed', 'inflation', 'business'],
  science: ['ai', 'tech', 'technology', 'science', 'space'],
  weather: ['weather', 'temperature'],
  culture: ['pop-culture', 'culture', 'movies', 'entertainment', 'music', 'games'],
} as const;
const known = Object.keys(tags) as (keyof typeof tags)[];
export type Topic = keyof typeof tags | 'other';
export const topics: Topic[] = [...known, 'other'];

export function topicOf(row: PredictionMarket): Topic {
  const keys = new Set(row.topics?.map(tag => tag.toLowerCase()));
  return known.find(key => tags[key].some(tag => keys.has(tag)))
    ?? (keys.has('politics') ? 'politics' : keys.has('world') ? 'world' : 'other');
}

export function groupTopics(boards: ReadonlyMap<PredictionVenue, readonly PredictionMarket[]>, now: number, selected: Topic | 'all') {
  const counts = new Map<Topic, number>();
  const active = new Map<PredictionVenue, PredictionMarket[]>();
  for (const [venue, rows] of boards) {
    const open = rows.filter(row => row.endsAt === undefined || row.endsAt > now);
    active.set(venue, open);
    for (const row of open) {
      const topic = topicOf(row);
      counts.set(topic, (counts.get(topic) ?? 0) + 1);
    }
  }
  // Refresh or hiding a venue can remove the last match. Keep the other markets accessible.
  const filter: Topic | 'all' = selected !== 'all' && counts.has(selected) && counts.size > 1 ? selected : 'all';
  if (filter !== 'all') {
    for (const [venue, rows] of active) active.set(venue, rows.filter(row => topicOf(row) === filter));
  }
  return { counts, active, filter };
}
