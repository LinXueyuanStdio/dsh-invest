import { items, object } from './api-client.ts';
import { articleUrl } from './news.ts';
import { fact, ratio, project, shanghaiDate, stockTarget, text } from './research.ts';

const reportDates = project(r => ({ name: shanghaiDate(r.end_date_ms), code: text(r.report_type), note: text(r.report_type_name) }));
const holdings = project(r => ({ name: r.name, code: text(r.thscode), date: shanghaiDate(r.end_date_ms),
  target: r.asset_type === 'stock' ? stockTarget(r) : undefined, facts: [
    fact('占净值', 'Weight', r.hold_ratio, 'percent'), fact('市值', 'Value', r.market_value, 'amount'),
    fact('区间涨跌', 'Change', r.period_increase_pct, 'percent'), fact('排名', 'Rank', r.rank)] }));

const periods = [['1W', 'week'], ['1M', 'month'], ['3M', 'tmonth'], ['6M', 'hyear'], ['1Y', 'year'],
  ['2Y', 'twoyear'], ['3Y', 'tyear'], ['5Y', 'fyear'], ['YTD', 'nowyear'], ['ALL', 'now']] as const;
function performance(data: unknown, returns: boolean) {
  const row = items(data)[0];
  if (!row) return { rows: [] };
  return { rows: periods.map(([name, suffix]) => {
    if (!returns) return { name, facts: [fact('最大回撤', 'Max drawdown', row[suffix], 'percent')] };
    const facts = [{ ...fact('收益率', 'Return', row['return_' + suffix], 'percent'), metric: 'return' }];
    const peer = row['peer_average_' + suffix];
    if (peer != null) facts.push({ ...fact('同类平均', 'Peer average', peer, 'percent'), metric: 'peer' });
    const rank = row['rank_' + suffix];
    const total = row['rank_total_' + suffix];
    if (typeof rank === 'number' && typeof total === 'number') facts.push({ ...fact('同类排名', 'Peer rank', rank + ' / ' + total), metric: 'rank' });
    return { name, facts };
  }) };
}

function quotaList(data: unknown) {
  return { rows: items(data).flatMap(group => items(group, 'sub_tab').flatMap(sub => items(sub, 'fund_list').flatMap(r =>
    text(r.fund_name) ? [{ name: r.fund_name, code: text(r.thscode), note: text(sub.name),
      facts: [r.quota === null ? fact('限额', 'Limit', '∞') : fact('限额', 'Limit', r.quota)] }] : []))) };
}

export const fundResearch = {
  fundSearch: project(r => ({ name: typeof r.thscode === 'string' && /^\d{6}\.OF$/u.test(r.thscode) ? r.name : undefined,
    code: text(r.thscode) })),
  managerHistory(data: unknown) {
    const rows = items(data).flatMap(r => object(r.investment_history)
      ? Object.values(r.investment_history).filter(object).flatMap(record => text(record.name) ? [{
        name: record.name, code: text(record.code), facts: [fact('任职开始', 'From', record.start), fact('任职结束', 'Until', record.end)],
      }] : []) : []);
    return { rows };
  },
  navLatest: project(r => ({ name: r.thscode, date: shanghaiDate(r.nav_date), facts: [
    fact('单位净值', 'NAV', r.unit_nav), fact('复权净值', 'Adjusted NAV', r.adj_nav),
    fact('日涨幅', 'Change', r.chg_pct, 'percent'), fact('涨幅日期', 'Change date', shanghaiDate(r.chg_pct_date))] })),
  navHistory: project(r => ({ name: shanghaiDate(r.nav_date), facts: [{ ...fact('单位净值', 'NAV', r.unit_nav), trend: true }, fact('复权净值', 'Adjusted NAV', r.adj_nav)] })),
  navVolatility: project(r => ({ name: r.thscode, facts: [fact('净值波动 RSI', 'NAV RSI', ratio(r.rsi), 'percent')] })),
  returns: (data: unknown) => performance(data, true),
  drawdowns: (data: unknown) => performance(data, false),
  fundIndicators: project(r => ({ name: shanghaiDate(r.date_ms), facts: [fact('RSI', 'RSI', r.rsi_pct, 'percent'),
    fact('唐奇安通道', 'Donchian channel', r.donchian_channel), fact('跟踪指数 PE 五年分位', '5Y index PE percentile', r.track_index_pe_ttm_five_year_percentile)]
      .filter(f => f.value != null) })),
  allocation: project(r => ({ name: shanghaiDate(r.report_date_ms) ?? '—', facts: [
    fact('股票', 'Stocks', r.stock_ratio_pct, 'percent'), fact('债券', 'Bonds', r.bond_ratio_pct, 'percent'),
    fact('存款', 'Deposits', r.deposit_ratio_pct, 'percent'), fact('其他', 'Other', r.other_ratio_pct, 'percent')] })),
  industries: project(r => ({ name: r.industry_name, date: text(r.report_period), facts: [fact('占比', 'Weight', r.ratio_pct, 'percent')] })),
  holders: project(r => ({ name: shanghaiDate(r.report_date_ms) ?? '—', code: text(r.merge_scope), facts: [
    fact('机构', 'Institutions', r.ins_position, 'percent'), fact('个人', 'Individuals', r.psnl_rate, 'percent'),
    fact('持有人户数', 'Holders', r.holder_amount), fact('户均份额', 'Average units', r.avg_holder_share)] })),
  topHolders: project(r => ({ name: r.holder_name, date: shanghaiDate(r.report_date_ms), facts: [
    fact('持有份额', 'Units', r.hold_share, 'amount'), fact('持有比例', 'Weight', r.hold_rate_pct, 'percent')] })),
  fundResults: project(r => ({ name: shanghaiDate(r.end_date_ms), facts: [
    fact('本期利润', 'Profit', r.current_profit, 'amount'), fact('可分配利润', 'Distributable', r.distribution_profit, 'amount'),
    fact('单位净值', 'NAV', r.share_nav), fact('资产净值', 'Net assets', r.asset_nav, 'amount'),
    fact('本期已实现收益', 'Realized income', r.current_income, 'amount')] })),
  fundIncome: project(r => ({ name: shanghaiDate(r.end_date_ms), facts: [fact('收入', 'Income', r.total_income, 'amount'),
    fact('费用', 'Expenses', r.total_fee, 'amount'), fact('净利润', 'Net profit', r.net_profit, 'amount'),
    fact('投资收益', 'Investment income', r.investment_income, 'amount'), fact('管理人报酬', 'Management fees', r.manager_reward, 'amount'),
    fact('托管费', 'Custody fees', r.custodian_fee, 'amount'), fact('交易费用', 'Trading costs', r.transaction_cost, 'amount')] })),
  fundBalance: project(r => ({ name: shanghaiDate(r.end_date_ms), facts: [fact('资产', 'Assets', r.total_assets, 'amount'),
    fact('负债', 'Liabilities', r.total_liability, 'amount'), fact('净资产', 'Net assets', r.owner_total_equity, 'amount'),
    fact('股票投资', 'Stocks', r.stock_investment, 'amount'), fact('债券投资', 'Bonds', r.bond_investment, 'amount'),
    fact('银行存款', 'Deposits', r.bank_deposit, 'amount'), fact('基金投资', 'Funds', r.fund_investment, 'amount')] })),
  payouts: project(r => ({ name: shanghaiDate(r.ex_dividend_date_ms) ?? shanghaiDate(r.publish_date_ms), note: text(r.progress),
    facts: [fact('每十份税前', 'Gross per 10 units', r.per_ten_cash_before_tax), fact('发放日', 'Payment', shanghaiDate(r.payment_date_ms))] })),
  fundNews: project(r => ({ name: r.title, url: articleUrl(r.url), date: shanghaiDate(r.publish_time_ms), note: text(r.summary) })),
  offers: project(r => ({ name: r.thscode, facts: [fact('认购开始', 'Opens', shanghaiDate(r.subscription_start_ms)),
    fact('认购结束', 'Closes', shanghaiDate(r.subscription_end_ms))] })),
  quota: project(r => ({ name: r.name, facts: [fact('基金数', 'Funds', r.total), fact('可购', 'Available', r.buy),
    fact('不限额', 'Uncapped', r.unlimited), fact('限额合计', 'Total limit', r.total_limit)] })),
  quotaList,
  company: project(r => ({ name: r.company_name, date: shanghaiDate(r.established_date_ms), facts: [
    fact('基金数量', 'Funds', r.fund_count), fact('管理规模', 'AUM', r.scale, 'amount')] })),
  managerInfo: project(r => ({ name: r.manager_name, note: text(r.company_name), facts: [
    fact('年化收益', 'Annualized', r.annual_return_pct, 'percent'), fact('最大收益', 'Max return', r.maximum_return_pct, 'percent')] })),
  managerReturns: project(r => ({ name: shanghaiDate(r.date_ms), facts: [{ ...fact('经理', 'Manager', r.manager_return_pct, 'percent'), trend: true },
    fact('同类', 'Peers', r.peer_return_pct, 'percent'), fact('基准', 'Benchmark', r.benchmark_return_pct, 'percent')] })),
  managerStyle: project(r => ({ name: r.representative_fund_name ?? r.representative_fund_thscode, code: text(r.representative_fund_thscode),
    note: text(r.investment_idea), facts: [fact('管理基金规模', 'AUM', r.total_fund_scale, 'amount')] })),
  stockDates: reportDates, bondDates: reportDates, stockHoldings: holdings, bondHoldings: holdings,
};
