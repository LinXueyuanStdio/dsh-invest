/** 看板统一使用亿份和亿元。 */
import type { EtfQuoteRow } from '../market-data.ts';
import type { Translate } from '../i18n.ts';
import { periods, themeOf, type FlowPanel, type Period } from '../../shared/etf-flow.ts';

export type Metric = 'flow' | 'delta' | 'amount';
export interface Fund {
  code: string;
  name: string;
  category: string;
  industry?: string;
  asset?: string;
  shares?: number;
  amount?: number;
  price?: number;
  pct?: number;
  aum?: number;
  flow?: number;
  delta?: number;
  rate?: number;
  since?: string;
  estimated?: boolean;
  alert?: string;
}

function classify(name: string, t: Translate) {
  const key = themeOf(name);
  const asset = key === 'cash' || key === 'bonds' ? key
    : /黄金|上海金|^金ETF|白银|豆粕|商品|原油/.test(name) ? 'commodity'
      : /港股|HK|纳指|纳斯达克|恒生|标普|日经|海外|跨境|美股|德国|法国|东南亚/.test(name) ? 'overseas' : 'equity';
  const industry = /半导体|芯片|机器人|计算机|软件|电子|通信|军工|机械|航空|汽车|白酒|食品|银行|证券|保险|地产|煤炭|有色|化工|医药|医疗|生物|光伏|电池|电力|钢铁|农业|养殖|传媒|家电|建材|旅游|游戏/.exec(name)?.[0];
  return { category: t('etf.theme.' + key), industry, asset: t('etf.theme.' + asset) };
}

export function fundsOf(panel: FlowPanel | undefined, period: Period, quotes: readonly EtfQuoteRow[], t: Translate) {
  const funds = new Map<string, Fund>();
  const index = periods.indexOf(period);
  for (const { code, name, shares, nav, bases, estimated } of panel?.rows ?? []) {
    const before = bases[index];
    const delta = before == null ? undefined : shares - before;
    const rate = before && delta !== undefined ? delta / before * 100 : undefined;
    funds.set(code, {
      code, name, ...classify(name, t), shares, delta, rate,
      estimated: !!((estimated ?? 0) & (1 << index)),
      since: delta === undefined ? undefined : panel?.since[index] ?? undefined,
      aum: nav === null ? undefined : shares * nav,
      flow: nav === null || delta === undefined ? undefined : nav * delta,
      alert: rate !== undefined && Math.abs(rate) >= 20 ? t('etf.flow.jump') : undefined,
    });
  }
  for (const { code, name, price, changePct, amount } of quotes) {
    const row = funds.get(code) ?? { code, name, ...classify(name, t) };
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
