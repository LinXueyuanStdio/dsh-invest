import { periods, themeOf, type FlowPanel, type FlowRow, type FlowSeries } from '../shared/etf-flow.ts';
import type { Shares } from '../shared/etf-scenes.ts';

export type Panel = Map<string, number>;
export type History = Map<string, Panel>;
export type Shenzhen = { sheet: Shares; source: 'szse' | 'tencent' };

export function shift(day: string, n: number) {
  return new Date(Date.parse(day) + n * 86400000).toISOString().slice(0, 10);
}

/** 按净值披露日取交易日，5 日采样锚定在固定交易日，次日只补新增截面。 */
export function plan(sessions: string[], end: string) {
  const days = sessions.filter((date) => date <= end);
  const before = (day: string) => days.filter((date) => date <= day).at(-1);
  const since = periods.map((key) => {
    if (key === 'w') return before(shift(end, -7)) ?? null;
    const n = Number(key.slice(1));
    if (key.startsWith('f')) return days.at(-1 - n) ?? null;
    return before(String(Number(end.slice(0, 4)) - n) + end.slice(4)) ?? null;
  });
  const dailyStart = shift(end, -90);
  const weeklyStart = shift(end, -1827);
  const daily = days.filter((date) => date >= dailyStart);
  const anchor = days.findIndex((d) => d >= (Number(end.slice(0, 4)) - 4) + '-01-01');
  const weekly = days.filter((date, i) => date >= weeklyStart && ((i - anchor) % 5 === 0 || date === end));
  const recent = daily.slice().reverse();
  // 先按季末、20 个交易日获取真实的区间端点，再细化到 5 日。
  const sample = (step: number) => weekly.filter((d, i) => i % step === 0 || d === end);
  // 季末报告期落在休市日时，两市统一取该季度最后一个交易日。
  const quarters = new Map<string, string>();
  for (const date of days) {
    if (date < weeklyStart) continue;
    const month = Number(date.slice(5, 7));
    const suffix = ['03-31', '06-30', '09-30', '12-31'][Math.floor((month - 1) / 3)];
    quarters.set(date.slice(0, 5) + suffix, date);
  }
  const coarse = [...quarters.values()];
  const medium = sample(4);
  const targets = [...new Set([
    ...recent.slice(0, 4), ...since, ...coarse.slice().reverse(), ...recent, ...medium.slice().reverse(), ...weekly.slice().reverse(),
  ])]
    .filter((d): d is string => d !== null);
  return { daily, weekly, since, targets, medium, coarse, quarters };
}

/** 腾讯总份额可能比报价日期早一天。至少两个沪市对照品种同日吻合才收录。 */
export function alignQuotes(sheet: Shares, quotes: (Shares['rows'][number] & { quoteDate: string; exchange: string })[]): Shares | undefined {
  const byCode = new Map(sheet.rows.map((row) => [row.code, row.shares10k]));
  const matches = new Map<string, Set<string>>();
  const compared = new Set<string>();
  for (const row of quotes) {
    const units = byCode.get(row.code);
    if (units === undefined || row.quoteDate < sheet.date) continue;
    compared.add(row.code);
    if (Math.abs(units - row.shares10k) > 0.0051) continue;
    const codes = matches.get(row.quoteDate) ?? new Set<string>();
    codes.add(row.code);
    matches.set(row.quoteDate, codes);
  }
  const day = [...matches].find(([, codes]) => codes.size >= 2 && codes.size >= compared.size * 0.9)?.[0];
  if (!day) return;
  const rows = quotes.filter((row) => row.quoteDate === day && row.exchange === 'szse' && row.shares10k > 0);
  if (rows.length) return { date: sheet.date, rows };
}

// 只复合区间内已确认的折算。不能由起止两端规模接近推断没有申赎。
function adjustment(events: Panel | undefined, start: string, end: string) {
  if (!events?.size) return 1;
  let factor = 1;
  for (const [date, ratio] of events) if (date > start && date <= end) factor *= ratio;
  return factor;
}

type Line = (number | null)[];
type Extra = { reports: History; estimates: History; indices: History; splits?: History; szShares?: History };

function series(days: string[], shares: History, nav: History, szCodes: ReadonlySet<string>, themes: Map<string, string>, estimated: History, indices: History, splits?: History): FlowSeries {
  const dates = days.slice(1);
  const blank = () => Array<number | null>(dates.length).fill(null);
  const counts = () => Array<number>(dates.length).fill(0);
  const total = blank(), sh = blank(), sz = blank();
  const coverage = counts(), szCount = counts(), estimatedCount = counts(), szEligible = counts();
  const szFunds = [...themes].filter(([code, key]) => szCodes.has(code) && key !== 'cash')
    .map(([code]) => nav.get(code)).filter((values): values is Panel => !!values);
  const cats: Record<string, Line> = {}, reported: Record<string, Line> = {}, prices: Record<string, Line> = {};
  const add = (line: Line, i: number, value: number) => { line[i] = (line[i] ?? 0) + value; };
  for (const [id, values] of indices) prices[id] = dates.map((d) => values.get(d) ?? null);
  const levels = new Map<string, number>();
  dates.forEach((end, i) => {
    const start = days[i]!;
    // 深市分母随上市日期变化，只计两端都有净值的存续样本。
    for (const values of szFunds) if (values.has(start) && values.has(end)) szEligible[i]!++;
    const first = shares.get(start);
    const last = shares.get(end);
    if (!first || !last) return;
    const weights = new Map<string, { base: number; change: number }>();
    for (const [code, units] of last) {
      const key = themes.get(code);
      if (!key || key === 'cash') continue;
      const old = first.get(code);
      const values = nav.get(code);
      const price = values?.get(end);
      if (old === undefined || !price) continue;
      const previous = values?.get(start);
      const factor = adjustment(splits?.get(code), start, end);
      const value = (units - old * factor) * price;
      const isSz = szCodes.has(code);
      add(cats[key] ??= blank(), i, value);
      add(total, i, value);
      add(isSz ? sz : sh, i, value);
      if (isSz) {
        szCount[i]!++;
        if (!previous) szEligible[i]!++;
      }
      if (estimated.get(start)?.has(code) || estimated.get(end)?.has(code)) estimatedCount[i]!++;
      else add(reported[key] ??= blank(), i, value);
      coverage[i]!++;
      // 价格线按期初规模加权，剔除折算等导致的极端净值跳变。
      if (previous && old > 0 && Math.abs(price * factor / previous - 1) <= 0.25) {
        const weight = weights.get(key) ?? { base: 0, change: 0 };
        weight.base += old * previous;
        weight.change += old * (price * factor - previous);
        weights.set(key, weight);
      }
    }
    for (const [key, weight] of weights) {
      const level = (levels.get(key) ?? 100) * (1 + weight.change / weight.base);
      levels.set(key, level);
      (prices[key] ??= blank())[i] = level;
    }
  });
  for (const line of [sh, sz, total, ...Object.values(cats), ...Object.values(reported), ...Object.values(prices)]) {
    line.forEach((v, i) => { if (v !== null) line[i] = Number(v.toFixed(5)); });
  }
  return { dates, total, cats, coverage, sh, sz, szCount, szEligible, estimatedCount, reported, prices };
}

export function calculate(
  sh: Shares, sz: Shenzhen | undefined, shares: History, nav: History, schedule: ReturnType<typeof plan>, stale: boolean, extra?: Extra,
): FlowPanel {
  const { daily, weekly, medium, coarse, targets, since } = schedule;
  // 按实际取到的两端计算，不给尚未加载的日期插值。个别缺日也不应永久锁在粗粒度。
  const covered = (dates: string[]) => dates.filter((date) => shares.has(date)).length >= dates.length * 0.95;
  const step = covered(weekly) ? 5 : covered(medium) ? 20 : 60;
  const sampled = step === 5 ? weekly : step === 20 ? medium : coarse;
  const szCodes = new Set(sz?.sheet.rows.map(row => row.code));
  const themes = new Map([...sh.rows, ...(sz?.sheet.rows ?? [])].map((r) => [r.code, themeOf(r.name)]));
  // 不将推算行写入交易所截面，否则补深市会把缺失的沪市日期误报为已完成。
  const combined: History = new Map();
  const estimated: History = new Map();
  const indices = extra?.indices ?? new Map();
  for (const day of targets) {
    const panel = new Map(shares.get(day));
    const official = extra?.szShares?.get(day);
    if (official) {
      // 完整日表优先于曾缓存的行情快照。上市前或未在当日表内的基金不填零。
      for (const code of szCodes) panel.delete(code);
      for (const [code, units] of official) panel.set(code, units);
    }
    combined.set(day, panel);
  }
  for (const [code, history] of extra?.reports ?? []) {
    for (const [quarter, units] of history) {
      const day = schedule.quarters.get(quarter);
      if (!day || extra?.szShares?.has(day) || quarter > sh.date || shift(quarter, -10) > day) continue;
      const panel = combined.get(day);
      if (panel && !panel.has(code)) panel.set(code, units);
    }
  }
  for (const [code, history] of extra?.estimates ?? []) {
    for (const [date, panel] of combined) {
      const units = history.get(date);
      if (extra?.szShares?.has(date) || units === undefined || panel.has(code) || date >= sh.date) continue;
      panel.set(code, units);
      const mask = estimated.get(date) ?? new Map<string, number>();
      mask.set(code, units);
      estimated.set(date, mask);
    }
  }
  const rows: FlowRow[] = [];
  for (const sheet of [sh, sz?.sheet]) {
    if (!sheet) continue;
    for (const { code, name, shares10k } of sheet.rows) {
      const prices = nav.get(code);
      const bases = since.map((date) => {
        if (!date || sheet.date !== sh.date) return null;
        const old = combined.get(date)?.get(code);
        if (old === undefined) return null;
        const factor = adjustment(extra?.splits?.get(code), date, sh.date);
        return Number((old * factor).toFixed(8));
      });
      const mask = since.reduce((bits, d, i) => d && estimated.get(d)?.has(code) ? bits | (1 << i) : bits, 0);
      rows.push({
        ...(mask ? { estimated: mask } : {}),
        code, name, shares: Number((shares10k / 10000).toFixed(8)), nav: prices?.get(sheet.date) ?? null,
        bases,
      });
    }
  }
  const quarterly = series(coarse, combined, nav, szCodes, themes, estimated, indices, extra?.splits);
  return {
    date: sh.date, szDate: sz?.sheet.date ?? null, szSource: sz?.source ?? null, rows, since,
    daily: series(daily, combined, nav, szCodes, themes, estimated, indices, extra?.splits),
    weekly: step === 60 ? quarterly : series(sampled, combined, nav, szCodes, themes, estimated, indices, extra?.splits), step, quarterly,
    navPlanned: [...themes.values()].filter((theme) => theme !== 'cash').length,
    loaded: targets.filter((d) => shares.has(d)).length, planned: targets.length, stale,
  };
}
