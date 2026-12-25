/** 交易所按万份披露，榜单按元报价。看板内部统一用亿份、亿元，与 etf-flow.json 一致。 */
import type { EtfQuoteRow } from '../market-data.ts';
import type { Translate } from '../i18n.ts';
import type { Shares } from '../../shared/etf-scenes.ts';

export const periods = ['f1', 'w', 'f5', 'f20', 'f60', 'y1', 'y3', 'y5'] as const;
export type Period = typeof periods[number];
export type Metric = 'flow' | 'delta' | 'amount';
export interface Fund {
  code: string;
  name: string;
  category: string;
  industry?: string;
  asset?: string;
  sub?: string;
  shares?: number;
  amount?: number;
  price?: number;
  pct?: number;
  aum?: number;
  flow?: number;
  delta?: number;
  rate?: number;
  since?: string;
  alert?: string;
}

export interface Trend {
  dates: string[];
  total: (number | null)[];
  cats: Map<string, (number | null)[]>;
  weekly: boolean;
}

export interface Snapshot {
  date: string;
  funds: (Fund & { windows: Partial<Record<Period, Pick<Fund, 'flow' | 'delta' | 'rate' | 'since'>>> })[];
  trends: Map<string, Trend>;
}

function record(value: unknown): Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value) ? value as Record<string, unknown> : {};
}

function numberOf(value: unknown): number | undefined {
  return typeof value === 'number' && Number.isFinite(value) ? value : undefined;
}

function label(value: unknown): string | undefined {
  return typeof value === 'string' && value.trim() ? value.trim().slice(0, 120) : undefined;
}

function dateOf(value: unknown): string | undefined {
  return typeof value === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(value) && Number.isFinite(Date.parse(value)) ? value : undefined;
}

/** 只接受模板的结构化数据，不执行 HTML，缺测保留为空。 */
export function parseSnapshot(value: unknown): Snapshot {
  const root = record(value);
  const date = dateOf(record(root.meta).date);
  if (!date || !Array.isArray(root.etfs) || !root.etfs.length || root.etfs.length > 10000) throw new Error('Invalid snapshot');
  const alerts = new Map<string, string>();
  if (Array.isArray(root.anomalies)) {
    for (const item of root.anomalies) {
      const { code, type, detail } = record(item);
      if (typeof code === 'string' && label(type)) alerts.set(code, [label(type), label(detail)].filter(Boolean).join(' · '));
    }
  }
  const seen = new Set<string>();
  const funds = root.etfs.map((raw): Snapshot['funds'][number] => {
    const r = record(raw);
    const code = label(r.code);
    const name = label(r.name);
    const category = label(r.cat);
    if (!code || !/^\d{6}$/.test(code) || seen.has(code) || !name || !category) throw new Error('Invalid ETF');
    seen.add(code);
    const windows: Snapshot['funds'][number]['windows'] = {};
    for (const key of periods) {
      const point = record(r[key]);
      windows[key] = {
        flow: numberOf(point.flow), delta: numberOf(point.ds), rate: numberOf(point.chg), since: dateOf(point.d0),
      };
    }
    return {
      code, name, category, industry: label(r.sw), sub: label(r.sub), asset: label(r.ac), windows,
      shares: numberOf(r.shares), amount: numberOf(r.amount), price: numberOf(r.price), pct: numberOf(r.pct),
      aum: numberOf(r.aum), alert: alerts.get(code),
    };
  });
  const trends = new Map<string, Trend>();
  for (const [key, raw] of Object.entries(record(root.flowwin))) {
    if (!['1m', '3m', '1y', '3y', '5y'].includes(key)) continue;
    const { dates, total, cats, bucket } = record(raw);
    if (!Array.isArray(dates) || dates.length < 2 || dates.length > 2000 || !dates.every(dateOf)) continue;
    const series = (input: unknown) => Array.isArray(input) && input.length === dates.length
      ? input.map((v) => numberOf(v) ?? null) : undefined;
    const values = series(total);
    if (!values) continue;
    const lines: Trend['cats'] = new Map();
    for (const [cat, points] of Object.entries(record(cats))) {
      const line = series(points);
      if (line) lines.set(cat, line);
    }
    trends.set(key, { dates, total: values, cats: lines, weekly: bucket === 'w' });
  }
  return { date, funds, trends };
}

// 交易所的 ETF 类型是上市方式，无法用来判行业。简称只做主题归组，未知的保留为其他。
const themes = [
  ['cash', /货币|快线|快钱|添利宝|日利|添益|快取/],
  ['bonds', /债|信用|政金/],
  ['resources', /黄金|有色|金属|稀土|矿业|资源|白银|豆粕/],
  ['energy', /能源|煤炭|石油|油气|光伏|电池|电力|碳中和/],
  ['health', /医|药|生物|健康/],
  ['finance', /金融|银行|证券|券商|保险|地产/],
  ['consumer', /消费|食品|酒|旅游|家电|农业|养殖|畜牧/],
  ['tech', /科技|通信|芯片|半导体|电子|软件|计算机|智能|互联网|游戏|传媒|数据|云计|AI|5G/i],
  ['industry', /制造|工业|机器人|军工|机械|航空|航天|汽车|装备/],
  ['style', /红利|价值|低波|成长|质量|基本面|策略/],
  ['broad', /沪深|上证|中证(50|100|200|500|800|1000|2000|A)|创业板|科创|A(50|100|500)|纳指|纳斯达克|恒生|标普|日经|深证|深成|北证|全指/],
] as const;

export function liveFunds(
  sh: Shares | undefined, sz: Shares | undefined, base: Shares | undefined, quotes: readonly EtfQuoteRow[], t: Translate,
): Fund[] {
  const funds = new Map<string, Fund>();
  const old = new Map(base?.rows.map((r) => [r.code, r.shares10k]));
  const theme = (name: string) => t(`etf.theme.${themes.find(([, pattern]) => pattern.test(name))?.[0] ?? 'other'}`);
  for (const sheet of [sh, sz]) {
    if (!sheet) continue;
    for (const { code, name, shares10k } of sheet.rows) {
      if (!Number.isFinite(shares10k) || shares10k < 0) continue;
      const before = sheet === sh && base && base.date < sheet.date ? old.get(code) : undefined;
      const delta = before !== undefined && before >= 0 ? (shares10k - before) / 10000 : undefined;
      funds.set(code, {
        code, name, category: theme(name), shares: shares10k / 10000, delta, since: delta === undefined ? undefined : base?.date,
        rate: before !== undefined && before > 0 ? (shares10k / before - 1) * 100 : undefined,
      });
    }
  }
  for (const { code, name, price, changePct, amount } of quotes) {
    const row = funds.get(code) ?? { code, name, category: theme(name) };
    funds.set(code, { ...row, price, pct: changePct, amount: amount === undefined ? undefined : amount / 1e8 });
  }
  return [...funds.values()];
}

export function totals(rows: readonly Fund[], key: Metric | 'shares' | 'aum') {
  let inc = 0, dec = 0, count = 0, positive = 0, negative = 0;
  for (const row of rows) {
    const value = row[key];
    if (value === undefined) continue;
    count++;
    if (value > 0) { inc++; positive += value; }
    if (value < 0) { dec++; negative += value; }
  }
  return { inc, dec, count, positive, negative, sum: count ? positive + negative : undefined };
}

export function groupsOf(rows: readonly Fund[], metric: Metric, industry: boolean) {
  const groups = new Map<string, Fund[]>();
  for (const row of rows) {
    const group = industry ? row.industry : row.category;
    if (!group) continue;
    const bucket = groups.get(group) ?? [];
    bucket.push(row);
    groups.set(group, bucket);
  }
  return [...groups].map(([name, funds]) => ({ name, size: funds.length, ...totals(funds, metric) }))
    .sort((a, b) => (b.sum ?? -Infinity) - (a.sum ?? -Infinity));
}
