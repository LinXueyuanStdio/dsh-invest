import { items, malformed, object, type Row } from './api-client.ts';
import { fact, project, ratio, shanghaiDate, stockTarget, text } from './research.ts';

function equity(row: Row) {
  return { name: row.name ?? row.stock_name, code: text(row.thscode), target: stockTarget(row) };
}

function ladder(data: unknown) {
  const rows = items(data).flatMap(day => {
    if (!object(day.boards)) malformed();
    const boards = day.boards;
    return ['seven_over', 'six_board', 'five_board', 'four_board', 'three_board', 'two_board']
      .flatMap(key => items(boards, key).flatMap(row => text(row.name) ? [{
        ...equity(row), date: text(day.date), facts: [fact('连板数', 'Streak', row.board_num)],
      }] : []));
  });
  rows.sort((a, b) => (b.date ?? '').localeCompare(a.date ?? ''));
  return { rows };
}

function institutions(data: unknown) {
  const rows = items(data).flatMap(row => {
    const name = [text(row.start_date), text(row.end_date)].filter(Boolean).join(' – ');
    if (!name) return [];
    const seats = ['buy_departments', 'sell_departments'].flatMap((side, i) =>
      Array.isArray(row[side]) ? items(row, side).flatMap(d => {
        const id = text(d.department_id);
        return id ? [{ id, name: text(d.name) ?? id, side: i === 0 ? 'buy' : 'sell' }] : [];
      }) : []);
    return [{ name, seats, facts: [fact('机构买入', 'Bought', row.org_buy_value, 'amount'),
      fact('机构卖出', 'Sold', row.org_sell_value, 'amount'), fact('净买入', 'Net', row.org_net_value, 'amount'),
      fact('净买入比例', 'Net ratio', ratio(row.org_net_rate), 'percent')] }];
  });
  return { rows };
}

const indicators: Record<string, [string, string, 'percent'?]> = {
  total_assets_growth_ratio: ['总资产增长', 'Asset growth', 'percent'],
  net_profit_yoy_growth_ratio: ['净利润同比', 'Profit YoY', 'percent'],
  operating_income_yoy_growth_ratio: ['营收同比', 'Revenue YoY', 'percent'],
  operating_profit_yoy_growth_ratio: ['营业利润同比', 'Operating profit YoY', 'percent'],
  sale_gross_margin: ['销售毛利率', 'Gross margin', 'percent'],
  sale_net_interest_ratio: ['销售净利率', 'Net margin', 'percent'],
  total_assets_net_ratio: ['总资产收益率', 'ROA', 'percent'],
  index_weighted_avg_roe: ['净资产收益率', 'ROE', 'percent'],
  index_deduct_weighted_avg_roe: ['扣非加权 ROE', 'Adjusted ROE', 'percent'],
  current_ratio: ['流动比率', 'Current ratio'],
  quick_ratio: ['速动比率', 'Quick ratio'],
  assets_debt_ratio: ['资产负债率', 'Debt to assets', 'percent'],
  cash_ratio: ['现金比率', 'Cash ratio', 'percent'],
  earned_interest_multiple: ['已获利息倍数', 'Interest coverage'],
  long_term_debt_equity_ratio: ['长期负债权益比率', 'Long-term debt to equity'],
  receive_account_turnover_ratio: ['应收账款周转率', 'Receivables turnover'],
  total_assets_turnover_ratio: ['总资产周转率', 'Asset turnover'],
  inventory_turnover_ratio: ['存货周转率', 'Inventory turnover'],
  current_assets_turnover_ratio: ['流动资产周转率', 'Current asset turnover'],
  cash_operating_index: ['现金营运指数', 'Cash operating index'],
  operating_cash_flow_net_divide_income: ['销售现金比率', 'Cash flow to sales', 'percent'],
  net_profit_cash_content: ['净利润现金含量', 'Cash flow to net income'],
  cash_meet_invest_ratio: ['现金满足投资比率', 'Cash flow to investment'],
  operating_cash_net_yoy_growth_ratio: ['经营现金流同比', 'Operating cash flow YoY', 'percent'],
};

function ratios(data: unknown) {
  if (!object(data)) malformed();
  const facts = items(data, 'abilities').flatMap(block => items(block, 'indicators').flatMap(row => {
    const key = text(row.index_id);
    if (!key || !Object.hasOwn(indicators, key)) return [];
    const [zh, en, format] = indicators[key]!;
    const raw = text(row.value);
    // The indicators endpoint preserves source precision, including trailing zeros.
    const value = raw && /^-?\d+(?:\.\d+)?$/u.test(raw) ? raw : undefined;
    return [fact(zh, en, value && format === 'percent' ? value + '%' : value)];
  }));
  return { rows: facts.length ? [{ name: data.report, code: data.thscode, facts }] : [] };
}

const signals = project(r => ({ ...equity(r), note: [text(r.tag_name), text(r.analysis_content)].filter(Boolean).join(' · ') }));
export const equityResearch = {
  skyrocket: project(r => ({ ...equity(r), rank: r.rank, facts: [fact('排名', 'Rank', r.rank),
    fact('排名变化', 'Rank change', r.rank_change), fact('人气值', 'Popularity', r.heat)] })),
  hotPast: project(r => ({ ...equity(r), facts: [fact('排名', 'Rank', r.rank)] })),
  monitor: project(r => ({ ...equity(r), note: text(r.monitor_label), facts: [fact('开始', 'Start', shanghaiDate(r.start_date_ms)),
    fact('结束', 'End', shanghaiDate(r.end_date_ms))] })),
  signals, stockSignals: signals, ladder, institutions, ratios,
  tradingDays(data: unknown) {
    const page = project(r => ({ name: shanghaiDate(r.date_ms) ?? r.date }))(data);
    page.rows.sort((a, b) => b.name.localeCompare(a.name));
    return page;
  },
  rankTrend: project(r => ({ name: r.date, facts: [fact('人气排名', 'Rank', r.rank)] })),
  balance: project(r => ({ name: shanghaiDate(r.period_end_ms), code: text(r.currency),
    facts: [fact('资产', 'Assets', r.assets_total, 'amount'), fact('负债', 'Liabilities', r.total_debt, 'amount'),
      fact('所有者权益', 'Equity', r.holder_equity_total, 'amount'), fact('货币资金', 'Cash', r.cash, 'amount')] })),
  cashFlow: project(r => ({ name: shanghaiDate(r.period_end_ms), code: text(r.currency),
    facts: [fact('经营净额', 'Operating', r.act_cash_flow_net, 'amount'), fact('投资净额', 'Investing', r.invest_cash_flow_net, 'amount'),
      fact('筹资净额', 'Financing', r.financing_cash_flow_net, 'amount'), fact('现金净增', 'Net change', r.cash_equivalents_net_addition, 'amount')] })),
  department(data: unknown) {
    if (!object(data) || !text(data.department_id)) malformed();
    const record = data.classic_record;
    if (record === null) return { rows: [] };
    if (!object(record) || !text(record.name)) malformed();
    return { rows: [{ ...equity(record), note: text(record.board_pattern) }] };
  },
  departmentHistory: project(r => ({ ...equity(r), date: text(r.trade_date), facts: [
    fact('净买入', 'Net bought', r.net_buy_amount, 'amount'), fact('涨跌幅', 'Change', ratio(r.change_ratio), 'percent')] })),
  hkFilings: project(r => ({ name: r.company_name, date: text(r.application_date) })),
  hkOffers: project(r => ({ name: r.name, code: text(r.issue_code), note: text(r.currency), facts: [
    fact('截止申购', 'Closes', r.subscription_end_date), fact('上市', 'Listing', r.listing_date),
    fact('发行价', 'Issue price', r.issue_price_text ?? r.issue_price), fact('入场费', 'Entry fee', r.entry_fee)] })),
  hkTerms(data: unknown) {
    if (!object(data) || !text(data.issue_code)) malformed();
    const price = object(data.issue_price_range) ? data.issue_price_range : {};
    return { rows: [{ name: String(data.issue_code), code: text(data.currency), facts: [
      fact('招股价下限', 'Low', price.lower), fact('招股价上限', 'High', price.upper),
      fact('每手股数', 'Lot size', data.lot_size), fact('入场费', 'Entry fee', data.entry_fee)] }] };
  },
};
