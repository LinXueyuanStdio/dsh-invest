import type { SceneBinding } from 'dsh-invest';
import { invalid, malformed, object, type Row, type ThsClient } from './api-client.ts';
import { defaultLimitUpDay } from './datasets.ts';
import { articleUrl } from './news.ts';
import { etfCode, indexCode, stockCode } from './symbols.ts';

export function shanghaiDate(value: unknown) {
  if (typeof value !== 'number' || !Number.isFinite(value) || value <= 0 || value > 8e15) return undefined;
  return new Date(value + 28_800_000).toISOString().slice(0, 10);
}

function list(data: unknown, key = 'item'): Row[] {
  if (!object(data)) malformed();
  const rows = data[key];
  if (!Array.isArray(rows) || !rows.every(object)) malformed();
  return rows;
}
const num = (x: unknown) => typeof x === 'number' && Number.isFinite(x) ? x : undefined;
const text = (x: unknown) => typeof x === 'string' && x.trim() ? x.trim() : undefined;

function stock(row: Row) {
  const code = text(row.thscode);
  if (!code || stockCode(code) !== code || !text(row.name)) return undefined;
  return { ticker: code.slice(0, 6), name: text(row.name), market: code.slice(7).toLowerCase() };
}

function hot(data: unknown) {
  return { items: list(data).flatMap(row => {
    const target = stock(row);
    if (!target || !num(row.rank)) return [];
    return [{ ...target, rank: row.rank, rankChange: num(row.rank_change), heat: num(Number(text(row.heat))) }];
  }) };
}

function pool(data: unknown) {
  const rows = list(data).flatMap(row => {
    const target = stock(row);
    const price = num(row.last_price);
    const changePct = num(row.price_change_ratio_pct);
    if (!target || price === undefined || changePct === undefined) return [];
    // limit_up_time does not distinguish first from last seal.
    return [{ ...target, price, changePct, sealAmount: num(row.seal_money),
      streak: num(row.continue_day_cnt), reason: text(row.limit_up_reason) }];
  });
  if (!object(data) || !object(data.pagination) || num(data.pagination.total) === undefined) malformed();
  return { count: data.pagination.total, rows };
}

function leaderboard(data: unknown) {
  const rows = list(data, 'stock_items').flatMap(row => {
    const target = stock(row);
    const ratio = num(row.change);
    return target ? [{ ...target, netBuy: num(row.net_value), buy: num(row.buy_value),
      sell: num(row.sell_value), changePct: ratio === undefined ? undefined : ratio * 100 }] : [];
  });
  return { date: object(data) ? text(data.trade_date) : undefined, rows };
}

function financials(data: unknown) {
  return { ticker: object(data) ? data.ticker : undefined, rows: list(data).flatMap(row => {
    const period = shanghaiDate(row.period_end_ms);
    return period && row.period === 'annual' ? [{ period, revenue: num(row.operating_income),
      netProfit: num(row.parent_holder_net_profit), eps: num(row.basic_eps) }] : [];
  }) };
}

function dividends(data: unknown) {
  return { ticker: object(data) ? data.ticker : undefined, rows: list(data).flatMap(row => {
    const date = shanghaiDate(row.ex_date_ms);
    const dividendPerShare = num(row.dividend_per_share);
    return date && dividendPerShare && dividendPerShare > 0 ? [{ date, exDate: date, dividendPerShare }] : [];
  }) };
}

function valuation(data: unknown) {
  const row = list(data)[0];
  if (!row) malformed();
  return { ticker: row.ticker, peTtm: num(row.pe_ttm), pb: num(row.pb_mrq), psTtm: num(row.ps_ttm) };
}

function constituents(data: unknown) {
  const rows = list(data).flatMap(row => {
    const target = stock(row);
    return target ? [{ code: target.ticker, name: target.name, market: target.market === 'sh' ? 1 : 0 }] : [];
  });
  return { index: object(data) ? data.index : undefined, rows };
}

function holdings(data: unknown) {
  const stocks = list(data).filter(row => row.asset_type === 'stock');
  const dates = stocks.map(row => shanghaiDate(row.end_date_ms)).filter((d): d is string => !!d);
  const asOf = dates.sort().at(-1);
  const rows = stocks.flatMap(row => {
    if (shanghaiDate(row.end_date_ms) !== asOf) return [];
    const target = stock({ ...row, name: row.stock_name });
    return target ? [{ code: target.ticker, name: target.name,
      market: target.market === 'sh' ? 1 : 0, weightPercent: num(row.hold_ratio) }] : [];
  });
  return { ticker: object(data) ? data.ticker : undefined, asOf, rows };
}

function flash(data: unknown) {
  return { items: list(data, 'items').flatMap(row => {
    const ms = num(row.create_time_ms);
    if (!ms || !text(row.id) || !text(row.title)) return [];
    const time = new Date(ms + 28_800_000).toISOString().slice(0, 19).replace('T', ' ');
    return [{ id: row.id, title: row.title, time, summary: text(row.summary) ?? '', url: articleUrl(row.encoded_url) }];
  }) };
}

interface Mapping {
  source: string;
  scenes: string[];
  adapt: NonNullable<SceneBinding['adapt']>;
  symbol?: (params: Row) => string | undefined;
}

function company(params: Row) {
  return params.market === 'cn' && typeof params.ticker === 'string' ? stockCode(params.ticker) : undefined;
}

const mappings: Mapping[] = [
  { source: 'ths:api-fund-holdings', scenes: ['instrument:etf-holdings'], adapt: holdings,
    symbol: params => params.market === 'cn' && typeof params.ticker === 'string' ? etfCode(params.ticker) : undefined },
  { source: 'ths:api-index-members', scenes: ['instrument:index-constituents'], adapt: constituents,
    symbol: params => typeof params.index === 'string' ? indexCode(params.index) : undefined },
  { source: 'ths:api-flash', scenes: ['market:flash'], adapt: flash },
  { source: 'ths:api-hot-list', scenes: ['home:ranking:dsh-invest-home.ths-hot'], adapt: hot },
  { source: 'ths:api-limit-up', scenes: ['market:a-share-limit-up', 'home:limit-up', 'home:ranking:eastmoney.a-share-limit-up'], adapt: pool },
  { source: 'ths:api-dragon-tiger', scenes: ['market:a-share-lhb', 'home:ranking:eastmoney.a-share-lhb'], adapt: leaderboard },
  { source: 'ths:api-income', scenes: ['instrument:financials'], symbol: company, adapt: financials },
  { source: 'ths:api-valuations', scenes: ['instrument:company-fundamental'], symbol: company, adapt: valuation },
  { source: 'ths:api-adjustment-factors', scenes: ['instrument:dividend'], symbol: company, adapt: dividends },
];

export function bindings(client: ThsClient): SceneBinding[] {
  return mappings.flatMap(({ source, scenes, adapt, symbol }) => scenes.map(scene => ({
    scene, source, sceneVersion: 1, adapt,
    // available() has no workspace argument. Check credentials in the scoped hook.
    supports: async ({ params, workspace }: { params: unknown; workspace?: string }) =>
      (!symbol || object(params) && !!symbol(params)) && await client.configured(workspace),
  })));
}

// The host forwards scene parameters unchanged. Keep REST-only callers on the
// exact upstream contract and translate only the known scene argument sets.
export function sceneQuery(id: string, input: Readonly<Row>) {
  const symbol = mappings.find(m => m.source === id)?.symbol;
  if (symbol && ('ticker' in input || 'index' in input)) {
    const code = symbol(input);
    if (!code || Object.keys(input).some(k => !['ticker', 'market', 'venue', 'index'].includes(k))) invalid('Invalid THS target');
    if (id === 'ths:api-valuations') return { thscodes: code };
    if (id === 'ths:api-income') return { thscode: code, period: 'annual', limit: 5 };
    return { thscode: code };
  }
  if ('limit' in input && (id === 'ths:api-flash' || id === 'ths:api-limit-up' || id === 'ths:api-dragon-tiger')) {
    const { limit, ...rest } = input;
    if (typeof limit !== 'number' || !Number.isInteger(limit) || limit < 1 || limit > 200) invalid('Invalid THS row limit');
    if (id === 'ths:api-flash') return { tag_id: 21103, seq: '0', ...rest };
    if (id === 'ths:api-limit-up') {
      const date_ms = Date.parse(defaultLimitUpDay() + 'T00:00:00+08:00');
      return { date_ms, ...rest, size: limit };
    }
    return rest;
  }
  return input;
}
