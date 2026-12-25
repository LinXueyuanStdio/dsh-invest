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
export function alignQuotes(sheet: Shares, quotes: (Shares['rows'][number] & { quoteDate: string })[]): Shares | undefined {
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
  const rows = quotes.filter((row) => row.quoteDate === day && row.code.startsWith('15') && row.shares10k > 0);
  if (rows.length) return { date: sheet.date, rows };
}

// 单位净值反向变化且规模基本不变时，把期初份额换算为期末单位。
function split(start: number, end: number, nav0?: number, nav1?: number) {
  const ratio = start > 0 ? end / start : 1;
  return nav0 && nav1 && Math.abs(ratio - 1) > 0.15 && Math.abs(ratio * nav1 / nav0 - 1) < 0.03 ? ratio : 1;
}

type Line = (number | null)[];
type Extra = { reports: History; estimates: History; indices: History };

function series(days: string[], shares: History, nav: History, themes: Map<string, string>, estimated: History, indices: History): FlowSeries {
  const dates = days.slice(1);
  const blank = () => Array<number | null>(dates.length).fill(null);
  const counts = () => Array<number>(dates.length).fill(0);
  const total = blank(), sh = blank(), sz = blank();
  const coverage = counts(), szCount = counts(), estimatedCount = counts();
  const cats: Record<string, Line> = {}, reported: Record<string, Line> = {}, prices: Record<string, Line> = {};
  const add = (line: Line, i: number, value: number) => { line[i] = (line[i] ?? 0) + value; };
  for (const [id, values] of indices) prices[id] = dates.map((d) => values.get(d) ?? null);
  const levels = new Map<string, number>();
  dates.forEach((end, i) => {
    const start = days[i]!;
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
      const value = (units - old * split(old, units, previous, price)) * price;
      const isSz = code.startsWith('15');
      add(cats[key] ??= blank(), i, value);
      add(total, i, value);
      add(isSz ? sz : sh, i, value);
      if (isSz) szCount[i]!++;
      if (estimated.get(start)?.has(code) || estimated.get(end)?.has(code)) estimatedCount[i]!++;
      else add(reported[key] ??= blank(), i, value);
      coverage[i]!++;
      // 价格线按期初规模加权，剔除折算等导致的极端净值跳变。
      if (previous && old > 0 && Math.abs(price / previous - 1) <= 0.25) {
        const weight = weights.get(key) ?? { base: 0, change: 0 };
        weight.base += old * previous;
        weight.change += old * (price - previous);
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
  return { dates, total, cats, coverage, sh, sz, szCount, estimatedCount, reported, prices };
}

export function calculate(
  sh: Shares, sz: Shenzhen | undefined, shares: History, nav: History, schedule: ReturnType<typeof plan>, stale: boolean, extra?: Extra,
): FlowPanel {
  const { daily, weekly, medium, coarse, targets, since } = schedule;
  // 按实际取到的两端计算，不给尚未加载的日期插值。个别缺日也不应永久锁在粗粒度。
  const covered = (dates: string[]) => dates.filter((date) => shares.has(date)).length >= dates.length * 0.95;
  const step = covered(weekly) ? 5 : covered(medium) ? 20 : 60;
  const sampled = step === 5 ? weekly : step === 20 ? medium : coarse;
  const themes = new Map([...sh.rows, ...(sz?.sheet.rows ?? [])].map((r) => [r.code, themeOf(r.name)]));
  // 不将推算行写入交易所截面，否则补深市会把缺失的沪市日期误报为已完成。
  const combined: History = new Map();
  const estimated: History = new Map();
  const indices = extra?.indices ?? new Map();
  for (const day of targets) combined.set(day, new Map(shares.get(day)));
  for (const [code, history] of extra?.reports ?? []) {
    for (const [quarter, units] of history) {
      const day = schedule.quarters.get(quarter);
      if (!day || quarter > sh.date || shift(quarter, -10) > day) continue;
      const panel = combined.get(day);
      if (panel && !panel.has(code)) panel.set(code, units);
    }
  }
  for (const [code, history] of extra?.estimates ?? []) {
    for (const [date, panel] of combined) {
      const units = history.get(date);
      if (units === undefined || panel.has(code) || date >= sh.date) continue;
      panel.set(code, units);
      const mask = estimated.get(date) ?? new Map<string, number>();
      mask.set(code, units);
      estimated.set(date, mask);
    }
  }
  const cutoff = shift(sh.date, -1840);
  const available = [...combined.keys()].filter((day) => day <= sh.date && day >= cutoff).sort().reverse();
  const bases = new Set(since);
  const splitLimit = new Map(available.map((day) => [day, shift(day, 15)]));
  const rows: FlowRow[] = [];
  for (const sheet of [sh, sz?.sheet]) {
    if (!sheet) continue;
    for (const { code, name, shares10k } of sheet.rows) {
      const prices = nav.get(code);
      const values = new Map<string, number>();
      let factor = 1;
      let next: string | undefined;
      if (sheet.date === sh.date) {
        for (const date of available) {
          const old = combined.get(date)?.get(code);
          if (old === undefined) continue;
          // 回填期间两张表有时相隔整年，不能据此判定一次拆分。
          if (next && next <= splitLimit.get(date)!) factor *= split(old, combined.get(next)!.get(code)!, prices?.get(date), prices?.get(next));
          if (bases.has(date)) values.set(date, Number((old * factor).toFixed(8)));
          next = date;
        }
      }
      const mask = since.reduce((bits, d, i) => d && estimated.get(d)?.has(code) ? bits | (1 << i) : bits, 0);
      rows.push({
        ...(mask ? { estimated: mask } : {}),
        code, name, shares: Number((shares10k / 10000).toFixed(8)), nav: prices?.get(sheet.date) ?? null,
        bases: since.map((d) => d ? values.get(d) ?? null : null),
      });
    }
  }
  const quarterly = series(coarse, combined, nav, themes, estimated, indices);
  return {
    date: sh.date, szDate: sz?.sheet.date ?? null, szSource: sz?.source ?? null, rows, since,
    daily: series(daily, combined, nav, themes, estimated, indices),
    weekly: step === 60 ? quarterly : series(sampled, combined, nav, themes, estimated, indices), step, quarterly,
    navPlanned: [...themes.values()].filter((theme) => theme !== 'cash').length,
    loaded: targets.filter((d) => shares.has(d)).length, planned: targets.length, stale,
  };
}
