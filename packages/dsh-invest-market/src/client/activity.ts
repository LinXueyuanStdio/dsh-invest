import { tickerOfConstituent } from './instrument-link.ts';
import type { BatchQuotesPayload, MoversPayload, IndexTrend, LimitPoolsPayload, LimitUpPayload, PoolStock } from './market-data.ts';

export function candidates(movers: MoversPayload) {
  const names = new Map<string, string>();
  for (const row of [...movers.gainers.slice(0, 50), ...movers.losers.slice(0, 50)]) {
    const symbol = tickerOfConstituent({ code: row.ticker });
    if (symbol) names.set(symbol, row.name);
  }
  return names;
}

/** 只比较同一份行情的现价与实际限价。已触板、未设限价的不在预警范围。 */
export function nearLimits(names: Map<string, string>, batch: BatchQuotesPayload) {
  return batch.quotes.flatMap(q => {
    const name = names.get(q.symbol);
    if (!name || !Number.isFinite(q.changePct) || !(q.price > 0) || typeof q.marketTime !== 'string') return [];
    const up = q.changePct > 0;
    const limit = up ? q.limitUp : q.limitDown;
    if (typeof limit !== 'number' || limit <= 0) return [];
    const distance = (up ? limit - q.price : q.price - limit) / limit * 100;
    if (!(distance > 0 && distance <= 2 + 1e-8)) return [];
    return [{ ticker: q.symbol.slice(2), name, up, distance, price: q.price,
      changePct: q.changePct, time: q.marketTime.slice(-8), day: q.marketTime.slice(0, 10) }];
  }).sort((a, b) => a.distance - b.distance);
}

export type LimitEvent = {
  stock: PoolStock;
  time: string;
  kind: 'up' | 'down' | 'reseal' | 'opened';
  theme: string;
};

/** 同一交易日按标的合并。炸板池只有首次封板时间，不能据此推断开板时刻。 */
export function limitEvents(pools?: LimitPoolsPayload, timeline?: LimitUpPayload) {
  const date = [pools?.date, timeline?.date].filter(Boolean).sort().at(-1);
  const details = pools?.date === date ? pools : undefined;
  const seals = timeline?.date === date ? timeline?.rows ?? [] : [];
  const stocks = new Map<string, PoolStock>();
  const events: LimitEvent[] = [];
  function add(stock: PoolStock, time: string | undefined, kind: LimitEvent['kind']) {
    if (!time || !/^\d{2}:\d{2}:[0-5]\d$/u.test(time) || minute(time) === undefined) return;
    const theme = (stock.reason || stock.industry || stock.name).split(/[+＋、]/u)[0]!.trim();
    events.push({ stock, time, kind, theme: theme || stock.name });
  }
  for (const row of details?.limitUp.rows ?? []) stocks.set(row.ticker, row);
  for (const row of seals) stocks.set(row.ticker, { ...stocks.get(row.ticker), ...row });
  for (const row of details?.broken.rows ?? []) {
    stocks.delete(row.ticker);
    add(row, row.firstSeal, 'opened');
  }
  for (const row of details?.limitDown.rows ?? []) {
    stocks.delete(row.ticker);
    add(row, row.lastSeal, 'down');
  }
  for (const row of stocks.values()) {
    add(row, row.time, 'up');
    if (row.time && row.lastSeal && row.lastSeal > row.time) add(row, row.lastSeal, 'reseal');
  }
  events.sort((a, b) => b.time.localeCompare(a.time));
  return { date, events };
}

/** 开盘集合竞价贴左端，午休不占横轴。 */
export function minute(stamp: string) {
  const match = /^(?:\d{4}-\d{2}-\d{2} )?(\d{2}):([0-5]\d)(?::[0-5]\d)?$/u.exec(stamp);
  if (!match) return;
  const m = Number(match[1]) * 60 + Number(match[2]);
  if (m >= 565 && m <= 690) return Math.max(0, m - 570);
  if (m >= 780 && m <= 900) return m - 660;
  return;
}

/** 每个时段选一个题材，按实际分钟锚定，不将未收盘的曲线拉满。 */
export function activityPlot(line: IndexTrend, date: string | undefined, events: LimitEvent[]) {
  const day = line.date ?? line.points[0]?.time.match(/^\d{4}-\d{2}-\d{2}/u)?.[0];
  if (!(line.previousClose > 0) || !date || day !== date) return;
  const points = line.points.flatMap(p => {
    if (p.time.includes(' ') && !p.time.startsWith(date + ' ')) return [];
    const m = minute(p.time);
    return m === undefined || !(p.price > 0) ? [] : [{
      ...p, time: p.time.split(' ').at(-1)!.slice(0, 5), m, pct: (p.price / line.previousClose - 1) * 100,
    }];
  });
  if (points.length < 2) return;
  const range = Math.max(0.01, ...points.map(p => Math.abs(p.pct)));
  const path = points.map(p => ({ ...p, x: p.m / 2.4, y: 50 - 44 * p.pct / range }));
  const tags = new Map<number, { event: LimitEvent; point: typeof path[number] }>();
  const seen = new Set<string>();
  for (const event of events) {
    const m = minute(event.time);
    if (m === undefined || m > points.at(-1)!.m || seen.has(event.theme)) continue;
    const slot = Math.min(5, Math.floor(m / 40));
    if (tags.has(slot)) continue;
    // 午间两端的横坐标重合，下午事件只能匹配下午报价。
    const i = points.findIndex(p => p.m >= m && p.m <= m + 1 && (p.time >= '13:00') === (event.time >= '13:00'));
    if (i < 0) continue;
    seen.add(event.theme);
    tags.set(slot, { event, point: path[i]! });
  }
  return { path, tags, previousClose: line.previousClose };
}

export type ActivityPlot = NonNullable<ReturnType<typeof activityPlot>>;

/** 用压缩午休后的真实横坐标找最近报价，缺分钟时不按数组下标等距分配。 */
export function nearestMinute(path: ActivityPlot['path'], x: number) {
  return path.reduce((best, p) => Math.abs(p.x - x) < Math.abs(best.x - x) ? p : best);
}
