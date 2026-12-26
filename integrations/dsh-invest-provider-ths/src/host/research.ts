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
    return { rows, hasNext: typeof more === 'boolean' ? more : undefined, total: number(data.total) ?? (object(data.pagination) ? number(data.pagination.total) : undefined), date: text(data.date) ?? text(data.trade_date) };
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

const feeNames: Record<string, [string, string]> = {
  purchase: ['申购', 'Purchase'], redemption: ['赎回', 'Redemption'], recurring_investment: ['定投', 'Recurring'],
  management: ['管理', 'Management'], custody: ['托管', 'Custody'],
};

function fundFacts(row: Row) {
  const facts = [fact('基金规模', 'Fund size', row.fund_scale, 'amount'),
    fact('跟踪指数', 'Tracked index', [text(row.main_index_name), text(row.main_index_thscode)].filter(Boolean).join(' · '))];
  if (Array.isArray(row.trade_rule)) for (const rule of row.trade_rule.filter(object)) {
    const title = text(rule.title);
    if (title && text(rule.display_time)) facts.push(fact(title, title, rule.display_time));
  }
  if (Array.isArray(row.rate_info)) for (const rate of row.rate_info.filter(object)) {
    const type = text(rate.rate_type);
    if (!type) continue;
    const [zh, en] = Object.hasOwn(feeNames, type) ? feeNames[type]! : [type, type];
    const condition = text(rate.condition);
    const label = (name: string) => [name, condition].filter(Boolean).join(' · ');
    const rates = new Set([text(rate.standard_rate), text(rate.discounted_rate)].filter(Boolean));
    if (rates.size) facts.push(fact(label(zh), label(en), [...rates].join(' → ')));
  }
  return facts;
}

export function tradingHours(row: Row) {
  if (!Array.isArray(row.trade_sessions)) return [];
  const time = (s: unknown) => typeof s === 'string' && /^\d{6}$/u.test(s) ? s.slice(0, 2) + ':' + s.slice(2, 4) : undefined;
  const ranges = row.trade_sessions.filter(object).flatMap(session => {
    const start = time(session.start_time);
    const end = time(session.end_time);
    return start && end ? [start + '–' + end] : [];
  });
  return ranges.length ? [fact('交易时段', 'Trading hours', ranges.join(' · '))] : [];
}

function fund(data: unknown) {
  if (!object(data)) malformed();
  const row = items(data)[0];
  if (!row) return { rows: [] };
  const name = text(row.fund_name);
  if (!name) malformed();
  const managers = Array.isArray(row.manager_info) ? row.manager_info.filter(object).flatMap(m => {
    const name = text(m.manager_name);
    return name ? [{ name, id: text(m.manager_id), since: shanghaiDate(m.start_date_ms), until: shanghaiDate(m.end_date_ms), days: number(m.tenure_days),
      returnPct: number(m.tenure_return_pct) }] : [];
  }) : [];
  return { rows: [{ name, code: text(row.thscode), company: text(row.mgmt_name), companyId: text(row.company_id), manager: text(row.manager_name),
    nav: number(row.unit_nav), inception: shanghaiDate(row.estab_date), managers, facts: fundFacts(row) }] };
}

const pool = project(row => ({ name: row.name, target: stockTarget(row), code: text(row.ticker),
  changePct: number(row.price_change_ratio_pct), count: number(row.open_times), time: text(row.last_limit_time) ?? text(row.last_seal_time),
  facts: [fact('最新价', 'Last', row.last_price), fact('换手率', 'Turnover rate', row.turnover_ratio_pct, 'percent'),
    fact('首次封板', 'First hit', row.first_limit_time ?? row.first_seal_time), fact('成交额', 'Turnover', row.turnover, 'amount')].filter(f => f.value != null) }));

const topics = project(row => ({ name: row.title, url: articleUrl(row.url), date: text(row.source_created_at), code: text(row.pin_label),
    note: text(row.propagation_chain) }), 'items');

export const research = {
  auction: project(row => ({ name: row.name, code: text(row.ticker), target: stockTarget(row),
    changePct: number(row.auction_pct), price: number(row.auction_price), amount: number(row.auction_amount),
    note: Array.isArray(row.tags) ? row.tags.map(text).filter(Boolean).join(' · ') : undefined })),
  ipo: project(row => ({ name: row.name, code: text(row.ticker), subscriptionCode: text(row.subscription_code),
    subscription: text(row.subscription_date), listing: text(row.listing_date), price: number(row.issue_price) })),
  topics(data: unknown) {
    const page = topics(data);
    const next = object(data) && data.has_more === true ? text(data.next_cursor) : undefined;
    return next ? { ...page, next } : page;
  },
  review,
  pool,
  boards: project(row => {
    const code = text(row.thscode);
    const target = code && code.includes('.') && indexCode(code) === code ? { venue: 'ths.cn.index', ticker: code } : undefined;
    return { name: row.name, code, target };
  }),
  fund,
  holdings: project(row => ({ name: row.stock_name, code: text(row.ticker), date: shanghaiDate(row.end_date_ms),
    weight: number(row.hold_ratio), facts: [fact('持仓市值', 'Value', row.position_capital, 'amount'),
      fact('区间涨跌', 'Change', row.period_increase_rate_pct, 'percent'), fact('持有数量', 'Units', row.position_count),
      fact('排名', 'Rank', row.investment_rank)], target: row.asset_type === 'stock' ? stockTarget(row) : undefined })),
  basis: project(row => ({ name: row.name, code: text(row.thscode), date: text(row.spot_publish_date),
    price: number(row.close_price), basis: number(row.close_basis), note: text(row.reference_site),
    facts: [fact('现货价格', 'Spot', row.spot_price), fact('基差率', 'Basis rate', row.close_basis_rate, 'percent'),
      fact('结算价', 'Settlement', row.settle_price), fact('结算基差', 'Settlement basis', row.settle_basis),
      fact('折算现货', 'Adjusted spot', row.converted_spot_price), fact('结算基差率', 'Settlement rate', row.settle_basis_rate, 'percent'),
      fact('平均收盘基差', 'Average closing basis', row.average_close_basis), fact('平均结算基差', 'Average settlement basis', row.average_settle_basis)] })),
  contracts: project(row => ({ name: row.name, code: text(row.thscode), exchange: text(row.exchange_code),
    listed: text(row.list_date), lastTrade: text(row.last_trade_date), end: text(row.end_date),
    facts: [fact('上市日', 'Listed', row.list_date), fact('最后交割日', 'Last delivery', row.last_delivery_date),
      fact('保证金率', 'Margin', ratio(row.margin_rate), 'percent'), fact('品种代码', 'Class', row.variety_code),
      fact('统计日期', 'As of', row.statistics_date), fact('分时访问量', 'Intraday views', row.minute_visit_count),
      fact('K 线访问量', 'Chart views', row.kline_visit_count)].filter(f => f.value != null) })),
  varieties: project(row => ({ name: row.name, code: text(row.variety_code), exchange: text(row.exchange_name),
    multiplier: number(row.contract_multiplier), unit: text(row.price_unit),
    facts: [fact('最小变动价位', 'Tick size', row.tick_size), fact('交易单位', 'Trading unit', [number(row.trade_amount), text(row.trade_unit)].join('')),
      fact('交易手续费', 'Trading fee', row.transaction_fee), fact('行权手续费', 'Exercise fee', row.exercise_fee),
      fact('交割方式', 'Settlement', row.settlement_type), ...tradingHours(row)].filter(f => f.value != null) })),
  events: project(row => ({ name: row.tag_name, note: text(row.analysis_content), date: shanghaiDate(row.create_time) }), 'items'),
};
