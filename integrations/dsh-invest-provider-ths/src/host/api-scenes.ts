import type { SceneBinding } from 'dsh-invest';
import { invalid, malformed, object, type Row, type ThsClient } from './api-client.ts';
import { annualReports, batchCodes, batchQuery, closingPrices } from './batch.ts';
import { subscriptions } from './calendar.ts';
import { derivativeResearch } from './derivative-research.ts';
import { equityResearch } from './equity-research.ts';
import { fundResearch } from './fund-research.ts';
import { auctionDates, auctionFilter, comparisonFilter, diagnosis, indicatorLine, indicatorTable, opportunities, researchQuery, seriesFilter } from './market-research.ts';
import { newsResearch } from './news-research.ts';
import { defaultLimitUpDay, tradingDayOnOrBefore } from './datasets.ts';
import { articleUrl } from './news.ts';
import { research, shanghaiDate } from './research.ts';
import { etfCode, indexCode, stockCode } from './symbols.ts';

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
  covers?: (params: Row) => boolean;
}

function company(params: Row) {
  return params.market === 'cn' && typeof params.ticker === 'string' ? stockCode(params.ticker) : undefined;
}

function otcFund(params: Row) {
  return typeof params.fund === 'string' && /^\d{6}\.OF$/u.test(params.fund) ? params.fund : undefined;
}

const mappings: Mapping[] = [
  { source: 'ths:api-auction-opportunity-dates', scenes: ['market:auction-dates'], adapt: auctionDates, covers: p => !Object.keys(p).length },
  { source: 'ths:api-auction-opportunities', scenes: ['market:auction-opportunities'], adapt: opportunities, covers: auctionFilter },
  { source: 'ths:api-fund-indicators-line', scenes: ['market:fund-rsi'], adapt: indicatorLine, covers: seriesFilter },
  { source: 'ths:api-fund-indicators-table', scenes: ['market:fund-drawdown-comparison'], adapt: indicatorTable, covers: comparisonFilter },
  { source: 'ths:api-fund-diagnosis', scenes: ['market:fund-diagnosis'], adapt: diagnosis, symbol: otcFund, covers: p => Object.keys(p).length === 1 },
  { source: 'ths:api-income-batch', scenes: ['instrument:member-income'],
    symbol: params => batchCodes(params, 'stock'), adapt: data => annualReports(data, 'income') },
  { source: 'ths:api-balance-batch', scenes: ['instrument:member-balance'],
    symbol: params => batchCodes(params, 'stock'), adapt: data => annualReports(data, 'balance') },
  { source: 'ths:api-cash-flow-batch', scenes: ['instrument:member-cash-flow'],
    symbol: params => batchCodes(params, 'stock'), adapt: data => annualReports(data, 'cashFlow') },
  { source: 'ths:api-index-history-batch', scenes: ['market:index-closes'],
    symbol: params => batchCodes(params, 'index'), adapt: data => closingPrices(data, 'index') },
  { source: 'ths:api-fund-history-batch', scenes: ['market:etf-closes'],
    symbol: params => batchCodes(params, 'etf'), adapt: data => closingPrices(data, 'etf') },
  { source: 'ths:api-ipo-calendar', scenes: ['calendar:ipo'], adapt: data => data },
  { source: 'ths:api-ipo-calendar', scenes: ['home:ipo-calendar'], adapt: subscriptions },
  { source: 'ths:api-hk-ipo-calendar', scenes: ['calendar:hk-ipo'], adapt: data => data },
  { source: 'ths:api-fund-calendar', scenes: ['calendar:fund'], adapt: data => data },
  { source: 'ths:api-search', scenes: ['market:fund-search'], adapt: fundResearch.fundSearch },
  { source: 'ths:api-manager-experience', scenes: ['market:manager-experience'], adapt: fundResearch.managerHistory },
  { source: 'ths:api-skyrocket', scenes: ['home:skyrocket', 'market:skyrocket'], adapt: equityResearch.skyrocket },
  { source: 'ths:api-abnormal-stocks', scenes: ['market:abnormal-stocks'], adapt: equityResearch.monitor },
  { source: 'ths:api-ladder', scenes: ['market:ladder'], adapt: equityResearch.ladder },
  { source: 'ths:api-anomalies', scenes: ['market:anomalies'], adapt: equityResearch.signals },
  { source: 'ths:api-hot-history', scenes: ['market:hot-history'], adapt: equityResearch.hotPast },
  { source: 'ths:api-trading-days', scenes: ['market:trading-days'], adapt: equityResearch.tradingDays },
  { source: 'ths:api-hk-applications', scenes: ['market:hk-applications'], adapt: equityResearch.hkFilings },
  { source: 'ths:api-hk-ipo', scenes: ['market:hk-ipo'], adapt: equityResearch.hkOffers },
  { source: 'ths:api-hk-issue', scenes: ['market:hk-issue'], adapt: equityResearch.hkTerms },
  { source: 'ths:api-hot-trend', scenes: ['instrument:hot-trend'], adapt: equityResearch.rankTrend, symbol: company },
  { source: 'ths:api-stock-anomalies', scenes: ['instrument:stock-anomalies'], adapt: equityResearch.stockSignals, symbol: company },
  { source: 'ths:api-institutional-trades', scenes: ['instrument:institutional-trades'], adapt: equityResearch.institutions, symbol: company },
  { source: 'ths:api-department-record', scenes: ['instrument:department-record'], adapt: equityResearch.department },
  { source: 'ths:api-department-history', scenes: ['instrument:department-history'], adapt: equityResearch.departmentHistory },
  { source: 'ths:api-balance', scenes: ['instrument:balance'], adapt: equityResearch.balance, symbol: company },
  { source: 'ths:api-cash-flow', scenes: ['instrument:cash-flow'], adapt: equityResearch.cashFlow, symbol: company },
  { source: 'ths:api-financial-indicators', scenes: ['instrument:financial-indicators'], adapt: equityResearch.ratios, symbol: company },
  { source: 'ths:api-fund-nav', scenes: ['market:fund-nav'], adapt: fundResearch.navHistory, symbol: otcFund },
  { source: 'ths:api-fund-nav-snapshot', scenes: ['market:fund-nav-snapshot'], adapt: fundResearch.navLatest, symbol: otcFund },
  { source: 'ths:api-fund-volatility', scenes: ['market:fund-volatility'], adapt: fundResearch.navVolatility, symbol: otcFund },
  { source: 'ths:api-fund-returns', scenes: ['market:fund-returns'], adapt: fundResearch.returns, symbol: otcFund },
  { source: 'ths:api-fund-drawdowns', scenes: ['market:fund-drawdowns'], adapt: fundResearch.drawdowns, symbol: otcFund },
  { source: 'ths:api-fund-indicators', scenes: ['market:fund-indicators'], adapt: fundResearch.fundIndicators, symbol: otcFund },
  { source: 'ths:api-fund-allocation', scenes: ['market:fund-allocation'], adapt: fundResearch.allocation, symbol: otcFund },
  { source: 'ths:api-fund-industries', scenes: ['market:fund-industries'], adapt: fundResearch.industries, symbol: otcFund },
  { source: 'ths:api-fund-holders', scenes: ['market:fund-holders'], adapt: fundResearch.holders, symbol: otcFund },
  { source: 'ths:api-fund-top-holders', scenes: ['market:fund-top-holders'], adapt: fundResearch.topHolders, symbol: otcFund },
  { source: 'ths:api-fund-financials', scenes: ['market:fund-financials'], adapt: fundResearch.fundResults, symbol: otcFund },
  { source: 'ths:api-fund-income', scenes: ['market:fund-income'], adapt: fundResearch.fundIncome, symbol: otcFund },
  { source: 'ths:api-fund-balance', scenes: ['market:fund-balance'], adapt: fundResearch.fundBalance, symbol: otcFund },
  { source: 'ths:api-fund-dividends', scenes: ['market:fund-dividends'], adapt: fundResearch.payouts, symbol: otcFund },
  { source: 'ths:api-fund-news', scenes: ['market:fund-news'], adapt: fundResearch.fundNews, symbol: otcFund },
  { source: 'ths:api-fund-offerings', scenes: ['market:fund-offerings'], adapt: fundResearch.offers },
  { source: 'ths:api-qdii-summary', scenes: ['market:qdii-summary'], adapt: fundResearch.quota },
  { source: 'ths:api-qdii-list', scenes: ['market:qdii-list'], adapt: fundResearch.quotaList },
  { source: 'ths:api-fund-company', scenes: ['market:fund-company'], adapt: fundResearch.company },
  { source: 'ths:api-manager-profile', scenes: ['market:manager-profile'], adapt: fundResearch.managerInfo },
  { source: 'ths:api-manager-performance', scenes: ['market:manager-performance'], adapt: fundResearch.managerReturns },
  { source: 'ths:api-manager-style', scenes: ['market:manager-style'], adapt: fundResearch.managerStyle },
  { source: 'ths:api-fund-stock-dates', scenes: ['market:fund-stock-dates'], adapt: fundResearch.stockDates, symbol: otcFund },
  { source: 'ths:api-fund-bond-dates', scenes: ['market:fund-bond-dates'], adapt: fundResearch.bondDates, symbol: otcFund },
  { source: 'ths:api-fund-stocks', scenes: ['market:fund-stocks'], adapt: fundResearch.stockHoldings, symbol: otcFund },
  { source: 'ths:api-fund-bonds', scenes: ['market:fund-bonds'], adapt: fundResearch.bondHoldings, symbol: otcFund },
  { source: 'ths:api-futures-varieties', scenes: ['market:futures-varieties'], adapt: derivativeResearch.futVarieties },
  { source: 'ths:api-futures-plates', scenes: ['market:futures-plates'], adapt: derivativeResearch.plates },
  { source: 'ths:api-futures-contracts', scenes: ['market:futures-contracts'], adapt: derivativeResearch.futContracts },
  { source: 'ths:api-futures-continuous', scenes: ['market:futures-continuous'], adapt: derivativeResearch.continuous },
  { source: 'ths:api-futures-secondary', scenes: ['market:futures-secondary'], adapt: derivativeResearch.secondary },
  { source: 'ths:api-futures-indices', scenes: ['market:futures-indices'], adapt: derivativeResearch.commodities },
  { source: 'ths:api-futures-contract', scenes: ['market:futures-contract'], adapt: derivativeResearch.futInfo },
  { source: 'ths:api-futures-daily', scenes: ['market:futures-daily'], adapt: derivativeResearch.futDay },
  { source: 'ths:api-futures-intraday', scenes: ['market:futures-intraday'], adapt: derivativeResearch.futPoints },
  { source: 'ths:api-futures-session', scenes: ['market:futures-session'], adapt: derivativeResearch.futSession },
  { source: 'ths:api-futures-trading-schedule', scenes: ['market:futures-trading-schedule'], adapt: derivativeResearch.schedule },
  { source: 'ths:api-futures-basis-history', scenes: ['market:futures-basis-history'], adapt: derivativeResearch.basisHistory },
  { source: 'ths:api-futures-warehouse', scenes: ['market:futures-warehouse'], adapt: derivativeResearch.warehouse },
  { source: 'ths:api-futures-positions', scenes: ['market:futures-positions'], adapt: derivativeResearch.positions },
  { source: 'ths:api-futures-company-positions', scenes: ['market:futures-company-positions'], adapt: derivativeResearch.companyPositions },
  { source: 'ths:api-futures-contract-positions', scenes: ['market:futures-contract-positions'], adapt: derivativeResearch.contractPositions },
  { source: 'ths:api-futures-position-history', scenes: ['market:futures-position-history'], adapt: derivativeResearch.positionHistory },
  { source: 'ths:api-futures-companies', scenes: ['market:futures-companies'], adapt: derivativeResearch.brokers },
  { source: 'ths:api-options-contract', scenes: ['market:options-contract'], adapt: derivativeResearch.optInfo },
  { source: 'ths:api-options-daily', scenes: ['market:options-daily'], adapt: derivativeResearch.optDay },
  { source: 'ths:api-options-intraday', scenes: ['market:options-intraday'], adapt: derivativeResearch.optPoints },
  { source: 'ths:api-options-session', scenes: ['market:options-session'], adapt: derivativeResearch.optSession },
  { source: 'ths:api-notices', scenes: ['instrument:notices'], adapt: newsResearch.filings, symbol: company },
  { source: 'ths:api-notice', scenes: ['instrument:notice'], adapt: newsResearch.filing },
  { source: 'ths:api-flash', scenes: ['market:news-by-category'], adapt: newsResearch.headlines },
  { source: 'ths:api-flash-refresh', scenes: ['market:flash-refresh'], adapt: newsResearch.updates },
  { source: 'ths:api-article', scenes: ['market:article'], adapt: newsResearch.article },
  { source: 'ths:api-auction-benchmark', scenes: ['home:auction', 'market:auction-benchmark'], adapt: research.auction },
  { source: 'ths:api-topics', scenes: ['home:topics', 'market:topics'], adapt: research.topics },
  { source: 'ths:api-ipo', scenes: ['home:ipo', 'market:ipo-calendar'], adapt: research.ipo },
  { source: 'ths:api-limit-statistics', scenes: ['market:limit-statistics'], adapt: research.review },
  { source: 'ths:api-limit-break', scenes: ['market:opened-limits'], adapt: research.pool },
  { source: 'ths:api-limit-down', scenes: ['market:limit-down'], adapt: research.pool },
  { source: 'ths:api-indices', scenes: ['market:sector-directory'], adapt: research.boards },
  { source: 'ths:api-fund-profile', scenes: ['market:fund-profile'], adapt: research.fund, symbol: otcFund },
  { source: 'ths:api-futures-basis', scenes: ['market:futures-basis'], adapt: research.basis },
  { source: 'ths:api-futures-main', scenes: ['market:futures-main'], adapt: research.contracts },
  { source: 'ths:api-options-varieties', scenes: ['market:option-varieties'], adapt: research.varieties },
  { source: 'ths:api-options-contracts', scenes: ['market:option-contracts'], adapt: research.contracts },
  { source: 'ths:api-auction', scenes: ['instrument:auction'], adapt: research.auction, symbol: company },
  { source: 'ths:api-anomaly-history', scenes: ['instrument:stock-events'], adapt: research.events, symbol: company },
  { source: 'ths:api-fund-holdings', scenes: ['instrument:etf-holdings'], adapt: holdings,
    symbol: params => params.market === 'cn' && typeof params.ticker === 'string' ? etfCode(params.ticker) : undefined },
  { source: 'ths:api-fund-holdings', scenes: ['market:fund-portfolio'], adapt: research.holdings,
    symbol: otcFund },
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
  return mappings.flatMap(({ source, scenes, adapt, symbol, covers }) => scenes.map(scene => ({
    scene, source, sceneVersion: 1, adapt,
    available: ({ workspace }: { readonly workspace?: string } = {}) => client.configured(workspace),
    supports: ({ params }: { params: unknown }) => (!symbol && !covers)
      || object(params) && (!symbol || !!symbol(params)) && (!covers || covers(params)),
  })));
}

// The host forwards scene parameters unchanged. Keep REST-only callers on the
// exact upstream contract and translate only the known scene argument sets.
export function sceneQuery(id: string, input: Readonly<Row>) {
  const query = researchQuery(id, input);
  if (query) return query;
  if ('tickers' in input) {
    if (['ths:api-income-batch', 'ths:api-balance-batch', 'ths:api-cash-flow-batch'].includes(id)) return batchQuery(input, 'stock');
    if (id === 'ths:api-index-history-batch') return batchQuery(input, 'index');
    if (id === 'ths:api-fund-history-batch') return batchQuery(input, 'etf');
  }
  if (id === 'ths:api-search' && 'query' in input) {
    return { q: input.query, asset_type: 'fund-otc', limit: 20 };
  }
  if ('fund' in input && mappings.some(m => m.source === id && m.symbol === otcFund)) {
    const code = otcFund(input);
    const { fund: _, ...rest } = input;
    if (!code || 'thscode' in rest || 'thscodes' in rest) invalid('Invalid OTC fund');
    if (id === 'ths:api-fund-nav-snapshot' || id === 'ths:api-fund-volatility') return { thscodes: code, ...rest };
    if (id === 'ths:api-fund-indicators') {
      const end = Date.parse(defaultLimitUpDay() + 'T23:59:59+08:00');
      return { thscode: code, start: end - 90 * 86400000, end, ...rest };
    }
    return { thscode: code, ...rest };
  }
  if (input.latest === true && (id === 'ths:api-futures-positions' || id === 'ths:api-futures-contract-positions')) {
    if (Object.keys(input).some(k => k !== 'latest' && (id !== 'ths:api-futures-contract-positions' || k !== 'contract'))) {
      invalid('Invalid latest positions query');
    }
    // 日持仓是盘后数据，上海时间收盘前沿用上一个交易日。
    const date = tradingDayOnOrBefore(Date.now() - 15 * 3_600_000);
    if (id === 'ths:api-futures-positions') return { date };
    input = { contract: input.contract, date };
  }
  if (typeof input.contract === 'string' && (id.startsWith('ths:api-futures-') || id.startsWith('ths:api-options-'))) {
    const { contract, ...rest } = input;
    if ('thscode' in rest) invalid('Duplicate contract');
    if (id === 'ths:api-futures-contract-positions' || id === 'ths:api-futures-position-history') {
      const variety = contract.match(/^[a-z]+/iu)?.[0]?.toUpperCase();
      return { ...rest, thscode: contract, variety };
    }
    return { thscode: contract, ...rest };
  }
  if (typeof input.channel === 'string' && (id === 'ths:api-flash' || id === 'ths:api-flash-refresh')) {
    const channels = new Map([['a-share', 21103], ['hk', 21105], ['us', 21107], ['futures', 33775], ['filings', 34843], ['signals', 21111]]);
    const tag_id = channels.get(input.channel);
    if (!tag_id) invalid('Invalid news category');
    if (id === 'ths:api-flash-refresh') return { tag_id, seq: input.cursor, create_time_ms: input.published };
    if (input.before !== undefined && (typeof input.before !== 'string' || !/^\d+$/u.test(input.before))) invalid('Invalid news cursor');
    return { tag_id, seq: input.before ?? '0' };
  }
  if (id === 'ths:api-article' && 'article' in input) {
    if (typeof input.article !== 'string' || !/^[\w.~+=-]+$/u.test(input.article) || /^\.{1,2}$/u.test(input.article)) invalid('Invalid article id');
    return { client_type: 'WEB', encoded_seq: input.article };
  }
  if ((id === 'ths:api-qdii-list' || id === 'ths:api-qdii-summary') && 'group' in input) {
    if (input.group !== 'popular' && input.group !== 'nasdaq') invalid('Invalid group');
    const tab = JSON.stringify([input.group === 'popular' ? 'remen' : 'nazhi100']);
    return id === 'ths:api-qdii-list' ? { tab, buy: true } : { tab };
  }
  if (id === 'ths:api-auction-benchmark' && input.latest === true) {
    if (Object.keys(input).length !== 1) invalid('Invalid benchmark query');
    return { date: defaultLimitUpDay() };
  }
  const symbol = mappings.find(m => m.source === id && m.symbol !== otcFund)?.symbol;
  if (symbol && ('ticker' in input || 'index' in input)) {
    const code = symbol(input);
    const allowed = ['ticker', 'market', 'venue', 'index'];
    if (id === 'ths:api-balance' || id === 'ths:api-cash-flow') allowed.push('period');
    if (id === 'ths:api-financial-indicators') allowed.push('report');
    if (id === 'ths:api-institutional-trades') allowed.push('date');
    if (!code || Object.keys(input).some(k => !allowed.includes(k))) invalid('Invalid THS target');
    if (id === 'ths:api-balance' || id === 'ths:api-cash-flow') return { thscode: code, period: input.period ?? 'annual', limit: 5 };
    if (id === 'ths:api-financial-indicators') return { thscode: code, report: input.report };
    if (id === 'ths:api-institutional-trades') return { thscode: code, date: input.date };
    if (id === 'ths:api-stock-anomalies') return { thscodes: code };
    if (id === 'ths:api-notices') return { thscode: code, ctime: '0', limit: 20 };
    if (id === 'ths:api-hot-trend') {
      const end_date = defaultLimitUpDay();
      return { thscode: code, start_date: new Date(Date.parse(end_date) - 29 * 86400000).toISOString().slice(0, 10), end_date };
    }
    if (id === 'ths:api-auction') return { thscodes: code, stage: 'final' };
    if (id === 'ths:api-anomaly-history') {
      const day = defaultLimitUpDay();
      return { thscode: code, begin_date: new Date(Date.parse(day) - 2 * 86400000).toISOString().slice(0, 10), end_date: day };
    }
    if (id === 'ths:api-valuations') return { thscodes: code };
    if (id === 'ths:api-income') return { thscode: code, period: 'annual', limit: 5 };
    return { thscode: code };
  }
  if ('limit' in input && (id === 'ths:api-flash' || ['ths:api-limit-up', 'ths:api-limit-down', 'ths:api-limit-break', 'ths:api-dragon-tiger'].includes(id))) {
    const { limit, ...rest } = input;
    if (typeof limit !== 'number' || !Number.isInteger(limit) || limit < 1 || limit > 200) invalid('Invalid THS row limit');
    if (id === 'ths:api-flash') return { tag_id: 21103, seq: '0', ...rest };
    if (id !== 'ths:api-dragon-tiger') {
      const date_ms = Date.parse(defaultLimitUpDay() + 'T00:00:00+08:00');
      return { date_ms, ...rest, size: limit };
    }
    return rest;
  }
  return input;
}
