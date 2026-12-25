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
  // 先按 60、20 个交易日获取真实的区间端点，再细化到 5 日。各级复用同一批截面。
  const sample = (step: number) => weekly.filter((d, i) => i % step === 0 || d === end);
  const coarse = sample(12);
  const medium = sample(4);
  const targets = [...new Set([
    ...recent.slice(0, 4), ...since, ...coarse.slice().reverse(), ...recent, ...medium.slice().reverse(), ...weekly.slice().reverse(),
  ])]
    .filter((d): d is string => d !== null);
  return { daily, weekly, since, targets, medium, coarse };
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

function series(days: string[], shares: History, nav: History, themes: Map<string, string>): FlowSeries {
  const dates = days.slice(1);
  const total = Array<number | null>(dates.length).fill(null);
  const coverage = Array<number>(dates.length).fill(0);
  const cats: FlowSeries['cats'] = {};
  dates.forEach((end, i) => {
    const start = days[i]!;
    const first = shares.get(start);
    const last = shares.get(end);
    if (!first || !last) return;
    for (const [code, units] of last) {
      const key = themes.get(code);
      if (!key || key === 'cash') continue;
      const old = first.get(code);
      const values = nav.get(code);
      const price = values?.get(end);
      if (old === undefined || !price) continue;
      const value = (units - old * split(old, units, values?.get(start), price)) * price;
      const line = cats[key] ??= Array<number | null>(dates.length).fill(null);
      line[i] = (line[i] ?? 0) + value;
      total[i] = (total[i] ?? 0) + value;
      coverage[i]!++;
    }
  });
  return { dates, total, cats, coverage };
}

export function calculate(
  sh: Shares, sz: Shenzhen | undefined, shares: History, nav: History, schedule: ReturnType<typeof plan>, stale: boolean,
): FlowPanel {
  const { daily, weekly, medium, coarse, targets, since } = schedule;
  // 按实际取到的两端计算，不给尚未加载的日期插值。个别缺日也不应永久锁在粗粒度。
  const covered = (dates: string[]) => dates.filter((date) => shares.has(date)).length >= dates.length * 0.95;
  const step = covered(weekly) ? 5 : covered(medium) ? 20 : 60;
  const sampled = step === 5 ? weekly : step === 20 ? medium : coarse;
  const themes = new Map(sh.rows.map((r) => [r.code, themeOf(r.name)]));
  const cutoff = shift(sh.date, -1840);
  const available = [...shares.keys()].filter((day) => day <= sh.date && day >= cutoff).sort().reverse();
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
          const old = shares.get(date)?.get(code);
          if (old === undefined) continue;
          // 回填期间两张表有时相隔整年，不能据此判定一次拆分。
          if (next && next <= splitLimit.get(date)!) factor *= split(old, shares.get(next)!.get(code)!, prices?.get(date), prices?.get(next));
          if (bases.has(date)) values.set(date, old * factor);
          next = date;
        }
      }
      rows.push({
        code, name, shares: shares10k / 10000, nav: prices?.get(sheet.date) ?? null,
        bases: since.map((d) => d ? values.get(d) ?? null : null),
      });
    }
  }
  return {
    date: sh.date, szDate: sz?.sheet.date ?? null, szSource: sz?.source ?? null, rows, since,
    daily: series(daily, shares, nav, themes), weekly: series(sampled, shares, nav, themes), step,
    navPlanned: [...themes.values()].filter((theme) => theme !== 'cash').length,
    loaded: targets.filter((d) => shares.has(d)).length, planned: targets.length, stale,
  };
}
