import type { SceneDeclaration } from 'dsh-invest';
import { validateToday } from './card-scenes.ts';

// Keep the existing scene identities so provider bindings and source preferences survive the move.
export const NEWS = {
  wire: 'market:flash',
  lead: 'market:headlines',
  topics: 'market:topics',
  headlines: 'market:news-by-category',
  updates: 'market:flash-refresh',
  article: 'market:article',
  coindesk: 'home:crypto-news:coindesk',
  theblock: 'home:crypto-news:theblock',
} as const;

export interface Story {
  name: string;
  note?: string;
  url?: string;
  date?: string;
  code?: string;
  ref?: string;
  cursor?: string;
  published?: number;
}

type Item = { id: string; title: string; summary: string; time: string; url?: string };

function validateItems(value: unknown) {
  const valid = validateToday(value);
  if (valid !== true) return valid;
  for (const item of (value as { items: Item[] }).items) {
    if (typeof item.summary !== 'string') return 'item.summary 不是字符串';
    if (item.url !== undefined && typeof item.url !== 'string') return 'item.url 不是字符串';
  }
  return true;
}

function validateRows(value: unknown) {
  if (!value || typeof value !== 'object' || !('rows' in value) || !Array.isArray(value.rows)) return 'Expected rows';
  for (const row of value.rows) {
    if (!row || typeof row.name !== 'string' || !row.name.trim()) return 'Expected a title';
    for (const key of ['note', 'url', 'date', 'code', 'ref', 'cursor']) {
      if (row[key] !== undefined && typeof row[key] !== 'string') return 'Invalid ' + key;
    }
    if (row.published !== undefined && !Number.isFinite(row.published)) return 'Invalid timestamp';
  }
  return true;
}

function scene(key: keyof typeof NEWS, zh: string, en: string, order?: string[]): SceneDeclaration {
  return {
    id: NEWS[key], version: 1,
    title: { zh: '主页 > 资讯 > ' + zh, en: 'Home > News > ' + en },
    validate: order ? validateItems : validateRows,
    ...(order ? { order } : {}),
  };
}

export const CRYPTO_INTERVAL_MS = 60_000;

// Each scene selects one source. Separate subscriptions keep both publishers visible.
function cryptoScene(key: 'coindesk' | 'theblock', publisher: string): SceneDeclaration {
  return {
    ...scene(key, '加密 > ' + publisher, 'Crypto > ' + publisher),
    budgetMs: 8_000,
    minIntervalMs: CRYPTO_INTERVAL_MS,
  };
}

export const NEWS_SCENES = [
  cryptoScene('coindesk', 'CoinDesk'),
  cryptoScene('theblock', 'The Block'),
  scene('lead', '要闻', 'Headlines', ['eastmoney:headlines', 'sina:news-roll']),
  scene('wire', '7×24 快讯', '7×24 wire', ['eastmoney:flash', 'sina:news-roll']),
  scene('topics', '热门专题', 'Trending stories'),
  scene('headlines', '分类快讯', 'By category'),
  scene('updates', '后续快讯', 'Newer stories'),
  scene('article', '资讯正文', 'Full story'),
];

export function stories(value: unknown): Story[] {
  if (validateRows(value) === true) return (value as { rows: Story[] }).rows;
  if (validateItems(value) !== true) return [];
  return (value as { items: Item[] }).items.map(item => ({
    name: item.title, note: item.summary, date: item.time, url: item.url,
  }));
}
