import { invalid, items, malformed, object, type Row } from './api-client.ts';
import { isDay } from './params.ts';
import { fact, ratio, shanghaiDate, stockTarget, text } from './research.ts';

const otc = (value: unknown): value is string => typeof value === 'string' && /^\d{6}\.OF$/u.test(value);
const boards = new Map([['all', 'a_share'], ['main', 'sh_sz_main'], ['growth', 'gem'], ['star', 'star']]);

export function auctionFilter(p: Row) {
  return isDay(p.day) && typeof p.board === 'string' && boards.has(p.board) && typeof p.excludeSt === 'boolean'
    && typeof p.page === 'number' && Number.isInteger(p.page) && p.page >= 1 && p.page <= 2147483647
    && Object.keys(p).length === 4;
}

export function seriesFilter(p: Row) {
  return otc(p.fund) && (p.days === 30 || p.days === 90 || p.days === 180) && Object.keys(p).length === 2;
}

export function comparisonFilter(p: Row) {
  return Array.isArray(p.funds) && p.funds.length >= 1 && p.funds.length <= 10 && p.funds.every(otc)
    && new Set(p.funds).size === p.funds.length && Object.keys(p).length === 1;
}

export function researchQuery(id: string, p: Row) {
  if (id === 'ths:api-auction-opportunities' && 'day' in p) {
    if (!auctionFilter(p)) invalid('Invalid auction filters');
    return { date: p.day, market: boards.get(String(p.board)), exclude_st: p.excludeSt, page: p.page, size: 20 };
  }
  if (id === 'ths:api-fund-indicators-line' && 'fund' in p) {
    if (!seriesFilter(p)) invalid('Invalid indicator period');
    const end = Date.now();
    return {
      indexes: JSON.stringify([{ thscodes: [p.fund], index_info: [{ index_id: 'rsi_pct' }] }]),
      time_range: JSON.stringify({ time_type: 'DAY_1', start: end - Number(p.days) * 86400000, end }),
    };
  }
  if (id === 'ths:api-fund-indicators-table' && 'funds' in p) {
    if (!comparisonFilter(p)) invalid('Invalid comparison funds');
    return {
      code_selectors: JSON.stringify({ include: [{ type: 'fund_code', thscodes: p.funds }] }),
      indexes: JSON.stringify([{ index_id: 'maxDrawDownWeek' }]),
      page_info: JSON.stringify({ page_begin: 0, page_size: 20, code_begin: 0, code_page_size: 20 }),
    };
  }
}

export function auctionDates(data: unknown) {
  if (!object(data) || !Array.isArray(data.dates) || !data.dates.every(isDay)) malformed();
  const dates = [...new Set<string>(data.dates)].sort().reverse();
  if (data.latest_date != null && (!isDay(data.latest_date) || !dates.includes(data.latest_date))) malformed();
  return { rows: dates.map(name => ({ name })), date: data.latest_date ?? dates[0] };
}

export function opportunities(data: unknown) {
  if (!object(data)) malformed();
  const rows = items(data).map(row => {
    const target = stockTarget(row);
    const name = text(row.name);
    const note = text(row.warn_name) ?? text(row.warn_type);
    if (!target || !name || !note) malformed();
    const time = shanghaiDate(row.warn_timestamp) ? new Date(Number(row.warn_timestamp) + 28_800_000).toISOString().slice(11, 19) : undefined;
    return {
      target, name, code: target.ticker, note, time, changePct: ratio(row.bid_change_ratio),
      facts: [fact('匹配价', 'Matched price', row.bid_price), fact('竞价金额', 'Auction turnover', row.bid_amount, 'amount')],
    };
  });
  if (rows.length && (!isDay(data.trade_date) || !object(data.pagination) || typeof data.pagination.has_next !== 'boolean')) malformed();
  return { rows, date: data.trade_date, hasNext: object(data.pagination) && data.pagination.has_next === true };
}

// 原始查询允许动态值和空标识。页面指定基金时，拒绝在错误标的下缓存其他基金的数据。
export function validateIndicatorData(data: Row, kind: 'line' | 'table', params: Readonly<Row>) {
  if (!Array.isArray(data.data) || (data.indexes != null && !Array.isArray(data.indexes))) malformed();
  const times = data.time_range;
  if (kind === 'line' && (!Array.isArray(times) || !times.every(t => t === null || shanghaiDate(t)))) malformed();
  const selected = Array.isArray(params.funds) ? params.funds : params.fund ? [params.fund] : undefined;
  const seen = new Set<string>();
  for (const row of data.data) {
    if (row === null) continue;
    if (!object(row) || !Array.isArray(row.values)) malformed();
    if (selected && row.thscode != null) {
      if (!selected.includes(row.thscode) || seen.has(String(row.thscode))) malformed();
      seen.add(String(row.thscode));
    }
    for (const cell of row.values) {
      if (!object(cell) || !Number.isSafeInteger(cell.idx)) malformed();
      if (kind === 'line') {
        if (!Array.isArray(cell.values) || !Array.isArray(times) || cell.values.length !== times.length) malformed();
      } else if (!('value' in cell)) malformed();
    }
  }
}

// 两个指标接口按 idx 关联元数据。缺少元数据时只保留原始数据集，不给页面猜指标。
function indicatorRows(data: unknown, id: string) {
  if (!object(data) || !Array.isArray(data.data)) malformed();
  const records = data.data.filter(row => row != null);
  if (!records.length) return [];
  if (!Array.isArray(data.indexes)) malformed();
  const idx = data.indexes.findIndex(meta => object(meta) && meta.index_id === id);
  if (idx < 0) malformed();
  return records.map(row => {
    if (!object(row) || !Array.isArray(row.values)) malformed();
    const cell = row.values.find(v => object(v) && v.idx === idx);
    if (!object(cell)) malformed();
    return { code: text(row.thscode), cell };
  });
}

export function indicatorLine(data: unknown) {
  if (!object(data) || !Array.isArray(data.time_range)) malformed();
  const dates = data.time_range;
  const groups = indicatorRows(data, 'rsi_pct');
  if (!groups.length) return { rows: [] };
  const values = groups[0]!.cell.values;
  if (groups.length !== 1 || !groups[0]!.code || !Array.isArray(values) || values.length !== dates.length) malformed();
  return { rows: dates.flatMap((stamp, i) => {
    if (stamp === null) return [];
    const name = shanghaiDate(stamp);
    const value: unknown = values[i];
    if (!name || (value !== null && !Number.isFinite(value) && !text(value))) malformed();
    return [{ name, facts: [{ ...fact('RSI', 'RSI', value), trend: true }] }];
  }) };
}

export function indicatorTable(data: unknown) {
  return { rows: indicatorRows(data, 'maxDrawDownWeek').flatMap(({ code, cell }) => {
    if (!('value' in cell) || (cell.value !== null && !Number.isFinite(cell.value) && !text(cell.value))) malformed();
    if (!code) return [];
    return [{ name: code, facts: [fact('周最大回撤（原值）', 'Weekly max drawdown (raw)', cell.value)] }];
  }) };
}

const scores = [
  ['integrate_score', '综合', 'Overall'], ['anti_risk_score', '抗风险', 'Risk resilience'],
  ['performance_capability_score', '业绩能力', 'Performance'], ['fundamentals_score', '基本面', 'Fundamentals'],
  ['company_score', '公司', 'Company'], ['manager_score', '经理', 'Manager'],
] as const;

function dimensions(value: unknown) {
  if (value == null || (object(value) && !Object.keys(value).length)) return [];
  if (!Array.isArray(value) || !value.every(object)) malformed();
  return value;
}

export function diagnosis(data: unknown) {
  return { rows: items(data).flatMap(row => {
    if (!text(row.thscode) || !('dimensions' in row)) malformed();
    const peers = dimensions(row.peer_dimensions);
    return dimensions(row.dimensions).flatMap(group => {
      const name = String(group.year);
      if (!/^[1-9]\d*$/u.test(name)) return [];
      const peer = peers.find(p => String(p.year) === name);
      const facts = scores.flatMap(([key, zh, en]) => [
        fact(zh, en, group[key]), fact('同类 · ' + zh, 'Peer · ' + en, peer?.[key]),
      ]);
      return facts.some(f => f.value !== null) ? [{ name, code: text(row.thscode), note: text(row.peer_code), facts }] : [];
    });
  }) };
}
