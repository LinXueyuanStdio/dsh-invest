import { items, malformed, object, type Row } from './api-client.ts';
import { articleUrl } from './news.ts';
import { indexCode, stockCode } from './symbols.ts';

export function text(value: unknown) {
  return typeof value === 'string' && value.trim() ? value.trim() : undefined;
}
// Keep numeric cells numeric. Percentages here are in percentage points.
export function fact(zh: string, en: string, value: unknown, format?: 'amount' | 'percent') {
  const valid = typeof value === 'number' && Number.isFinite(value) ? value : text(value);
  return { zh, en, value: valid ?? null, format };
}

export function ratio(value: unknown) {
  return typeof value === 'number' ? value * 100 : undefined;
}

function number(value: unknown) {
  return typeof value === 'number' && Number.isFinite(value) ? value : undefined;
}
export function shanghaiDate(value: unknown) {
  if (typeof value !== 'number' || !Number.isFinite(value) || value <= 0 || value > 8e15) return undefined;
  return new Date(value + 28_800_000).toISOString().slice(0, 10);
}

export function stockTarget(row: Row) {
  const code = text(row.thscode);
  if (!code || stockCode(code) !== code) return undefined;
  return { venue: 'ths.' + code.slice(7).toLowerCase() + '.stock', ticker: code.slice(0, 6) };
}

type Projection = (row: Row) => Row;
export function project(fields: Projection, key = 'item') {
  return (data: unknown) => {
    if (!object(data)) malformed();
    const rows = items(data, key).flatMap(row => {
      const mapped = fields(row);
      const name = text(mapped.name);
      return name ? [{ ...mapped, name }] : [];
    });
    const more = object(data.pagination) ? data.pagination.has_next : undefined;
    return { rows, hasNext: typeof more === 'boolean' ? more : undefined, total: number(data.total), date: text(data.date) ?? text(data.trade_date) };
  };
}

function review(data: unknown) {
  if (!object(data)) malformed();
  const rate = number(data.seal_rate);
  return {
    date: text(data.trade_date),
    sealed: number(data.limit_up_stock_count), opened: number(data.open_stock_count),
    touched: number(data.touched_limit_up_stock_count), sealPct: rate === undefined ? undefined : rate * 100,
    rows: items(data, 'page_boards').flatMap(row => {
      const name = text(row.board_level);
      const count = number(row.stock_count);
      return name && count !== undefined ? [{ name, count }] : [];
    }),
  };
}

function fund(data: unknown) {
  if (!object(data)) malformed();
  const row = items(data)[0];
  if (!row) return { rows: [] };
  const name = text(row.fund_name);
  if (!name) malformed();
  const managers = Array.isArray(row.manager_info) ? row.manager_info.filter(object).flatMap(m => {
    const name = text(m.manager_name);
    return name ? [{ name, id: text(m.manager_id), since: shanghaiDate(m.start_date_ms), days: number(m.tenure_days),
      returnPct: number(m.tenure_return_pct) }] : [];
  }) : [];
  return { rows: [{ name, code: text(row.thscode), company: text(row.mgmt_name), companyId: text(row.company_id), manager: text(row.manager_name),
    nav: number(row.unit_nav), inception: shanghaiDate(row.estab_date), managers }] };
}

const pool = project(row => ({ name: row.name, target: stockTarget(row), code: text(row.ticker),
  changePct: number(row.price_change_ratio_pct), count: number(row.open_times), time: text(row.last_limit_time) }));

export const research = {
  auction: project(row => ({ name: row.name, code: text(row.ticker), target: stockTarget(row),
    changePct: number(row.auction_pct), price: number(row.auction_price), amount: number(row.auction_amount),
    note: Array.isArray(row.tags) ? row.tags.map(text).filter(Boolean).join(' · ') : undefined })),
  ipo: project(row => ({ name: row.name, code: text(row.ticker), subscriptionCode: text(row.subscription_code),
    subscription: text(row.subscription_date), listing: text(row.listing_date), price: number(row.issue_price) })),
  topics: project(row => ({ name: row.title, url: articleUrl(row.url), note: text(row.propagation_chain) }), 'items'),
  review,
  pool,
  boards: project(row => {
    const code = text(row.thscode);
    const target = code && code.includes('.') && indexCode(code) === code ? { venue: 'ths.cn.index', ticker: code } : undefined;
    return { name: row.name, code, target };
  }),
  fund,
  holdings: project(row => ({ name: row.stock_name, code: text(row.ticker), date: shanghaiDate(row.end_date_ms),
    weight: number(row.hold_ratio), target: row.asset_type === 'stock' ? stockTarget(row) : undefined })),
  basis: project(row => ({ name: row.name, code: text(row.thscode), date: text(row.spot_publish_date),
    price: number(row.close_price), basis: number(row.close_basis) })),
  contracts: project(row => ({ name: row.name, code: text(row.thscode), exchange: text(row.exchange_code),
    lastTrade: text(row.last_trade_date), end: text(row.end_date) })),
  varieties: project(row => ({ name: row.name, code: text(row.variety_code), exchange: text(row.exchange_name),
    multiplier: number(row.contract_multiplier), unit: text(row.price_unit) })),
  events: project(row => ({ name: row.tag_name, note: text(row.analysis_content), date: shanghaiDate(row.create_time) }), 'items'),
};
