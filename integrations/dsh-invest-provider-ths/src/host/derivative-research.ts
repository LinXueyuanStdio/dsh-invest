import { items, malformed, object, type Row } from './api-client.ts';
import { fact, project, research, shanghaiDate, text } from './research.ts';

function clock(ms: unknown) {
  const day = shanghaiDate(ms);
  if (!day || typeof ms !== 'number') return undefined;
  return day + ' ' + new Date(ms + 28_800_000).toISOString().slice(11, 16);
}

function session(data: unknown) {
  if (!object(data)) malformed();
  return { date: text(data.trade_date), rows: items(data, 'trade_stages').flatMap(stage =>
    items(stage, 'trade_ranges').map(range => ({ name: text(stage.trade_period) ?? '—', code: text(data.thscode),
      facts: [fact('开始（北京时间）', 'Start (UTC+8)', clock(range.begin_time)), fact('结束（北京时间）', 'End (UTC+8)', clock(range.end_time))] }))) };
}

function schedule(data: unknown) {
  if (!object(data) || !Array.isArray(data.trade_dates)) malformed();
  return { rows: data.trade_dates.filter(date => text(date)).map(name => ({ name, code: text(data.thscode) })) };
}

function contract(data: unknown) {
  if (!object(data)) malformed();
  if (!text(data.thscode)) return { rows: [] };
  const facts = [fact('上市', 'Listed', data.list_date), fact('最后交易日', 'Last trade', data.last_trade_date),
    fact('最后交割日', 'Last delivery', data.last_delivery_date), fact('品种', 'Class', data.variety_name ?? data.variety_code)];
  if ('strike_price' in data) facts.push(fact('行权价格', 'Strike', data.strike_price), fact('方向', 'Side', data.option_type),
    fact('行权方式', 'Exercise', data.exercise_style), fact('标的', 'Underlying', data.underlying_code));
  return { rows: [{ name: text(data.name) ?? data.thscode, code: data.thscode, facts }] };
}

function positions(r: Row) {
  return { name: r.company_name ?? r.variety_name ?? r.date, date: text(r.date), code: text(r.variety_code),
    facts: [fact('多头', 'Long', r.long_position), fact('空头', 'Short', r.short_position),
      fact('净持仓', 'Net', r.net_position), fact('净变化', 'Net change', r.net_position_change)] };
}

const day = project(r => ({ name: shanghaiDate(r.timestamp), facts: [
  fact('开盘', 'Open', r.open_price), fact('最高', 'High', r.high_price), fact('最低', 'Low', r.low_price),
  fact('收盘', 'Close', r.close_price), fact('成交量', 'Volume', r.volume), fact('成交额', 'Turnover', r.turnover, 'amount')] }));
const points = project(r => ({ name: clock(r.timestamp), facts: [
  fact('价格', 'Price', r.price), fact('成交量', 'Volume', r.volume), fact('成交额', 'Turnover', r.turnover, 'amount')] }));

export const derivativeResearch = {
  futVarieties: project(r => ({ name: r.name, code: text(r.variety_code), note: text(r.exchange_name),
    facts: [fact('主力', 'Active', r.main_contract_thscode), fact('乘数', 'Multiplier', r.contract_multiplier),
      fact('最小变动价位', 'Tick size', r.tick_size), fact('报价单位', 'Price unit', r.price_unit)] })),
  plates: project(r => ({ name: r.name, code: text(r.variety_code), note: text(r.plate_name) })),
  futContracts: research.contracts, continuous: research.contracts, secondary: research.contracts, commodities: research.contracts,
  futInfo: contract, optInfo: contract, futSession: session, optSession: session, schedule,
  futDay: day, optDay: day, futPoints: points, optPoints: points,
  positions: project(positions), companyPositions: project(positions),
  contractPositions: project(positions, 'position_item'), positionHistory: project(positions, 'position_item'),
  brokers: project(r => ({ name: r.company_name, code: text(r.company_id) })),
  basisHistory: project(r => ({ name: r.date, facts: [fact('现货', 'Spot', r.spot_price),
    fact('收盘', 'Close', r.close_price), fact('收盘基差', 'Closing basis', r.close_basis), fact('结算基差', 'Settlement basis', r.settle_basis)] })),
  warehouse: project(r => ({ name: r.date, facts: [fact('仓单量', 'Receipts', r.amount),
    fact('变化', 'Change', r.amount_change), fact('折合手数', 'Equivalent lots', r.equivalent_lots)] })),
};
