import type { SceneDeclaration } from 'dsh-invest';
import { isNumber, isRecord, isText } from './scene-validate.ts';
import { scenePath, type SceneCategoryId } from './scene-title.ts';
import { companyParamsOf } from './stock-identity.ts';

export interface Manager {
  id?: string;
  name: string;
  since?: string;
  until?: string;
  days?: number;
  returnPct?: number;
}

const metrics = ['return', 'peer', 'rank', 'open', 'high', 'low', 'volume'] as const;

export interface ResearchRow {
  companyId?: string;
  ref?: string;
  cursor?: string;
  published?: number;
  seats?: { id: string; name: string; side: 'buy' | 'sell' }[];
  facts?: { trend?: boolean; metric?: typeof metrics[number]; zh: string; en: string; value: number | string | null; format?: 'amount' | 'percent' }[];
  name: string;
  code?: string;
  note?: string;
  date?: string;
  time?: string;
  url?: string;
  target?: { ticker: string; venue: string };
  changePct?: number;
  price?: number;
  amount?: number;
  count?: number;
  subscriptionCode?: string;
  subscription?: string;
  listing?: string;
  company?: string;
  manager?: string;
  managers?: Manager[];
  inception?: string;
  nav?: number;
  weight?: number;
  basis?: number;
  exchange?: string;
  listed?: string;
  lastTrade?: string;
  end?: string;
  multiplier?: number;
  unit?: string;
}

export interface ResearchPage {
  rows: ResearchRow[];
  date?: string;
  total?: number;
  hasNext?: boolean;
  sealed?: number;
  touched?: number;
  opened?: number;
  sealPct?: number;
}

function validate(data: unknown): true | string {
  if (!isRecord(data) || !Array.isArray(data.rows)) return 'Expected rows';
  if (data.hasNext !== undefined && typeof data.hasNext !== 'boolean') return 'Invalid pagination';
  if (data.date !== undefined && !isText(data.date)) return 'Invalid date';
  for (const key of ['total', 'sealed', 'touched', 'opened', 'sealPct']) {
    if (data[key] !== undefined && !isNumber(data[key])) return 'Invalid ' + key;
  }
  for (const row of data.rows) {
    if (!isRecord(row) || !isText(row.name)) return 'Expected a named row';
    for (const key of ['published', 'changePct', 'price', 'amount', 'count', 'nav', 'weight', 'basis', 'multiplier']) {
      if (row[key] !== undefined && !isNumber(row[key])) return 'Invalid ' + key;
    }
    for (const key of ['companyId', 'ref', 'cursor', 'code', 'note', 'date', 'time', 'subscriptionCode', 'subscription', 'listing',
      'company', 'manager', 'inception', 'exchange', 'listed', 'lastTrade', 'end', 'unit']) {
      if (row[key] !== undefined && typeof row[key] !== 'string') return 'Invalid ' + key;
    }
    if (row.url !== undefined && (!isText(row.url) || !/^https?:\/\//iu.test(row.url))) return 'Invalid URL';
    if (row.target !== undefined && (!isRecord(row.target) || !isText(row.target.ticker) || !isText(row.target.venue))) return 'Invalid target';
    if (row.facts !== undefined && (!Array.isArray(row.facts) || !row.facts.every(f => isRecord(f) && isText(f.zh) && isText(f.en)
      && (f.value === null || isNumber(f.value) || isText(f.value))
      && (f.metric === undefined || metrics.some(key => key === f.metric))
      && (f.trend === undefined || typeof f.trend === 'boolean')
      && (f.format === undefined || f.format === 'amount' || f.format === 'percent')))) return 'Invalid figures';
    if (row.seats !== undefined && (!Array.isArray(row.seats) || !row.seats.every(s => isRecord(s) && isText(s.name)
      && isText(s.id) && (s.side === 'buy' || s.side === 'sell')))) return 'Invalid seats';
    if (row.managers !== undefined && (!Array.isArray(row.managers) || !row.managers.every(m => isRecord(m) && isText(m.name)
      && (m.id === undefined || isText(m.id)) && (m.since === undefined || isText(m.since)) && (m.until === undefined || isText(m.until)) && (m.days === undefined || isNumber(m.days))
      && (m.returnPct === undefined || isNumber(m.returnPct))))) return 'Invalid manager';
  }
  return true;
}

function entry(id: string, category: SceneCategoryId, zh: string, en: string, order?: string[]): SceneDeclaration {
  return { id, version: 1, title: scenePath(category, { zh, en }), validate,
    ...(order ? { order, budgetMs: 8_000 } : {}) };
}

export const MEMBER_REPORTS = {
  income: 'instrument:member-income',
  balance: 'instrument:member-balance',
  cashFlow: 'instrument:member-cash-flow',
} as const;

export const RESEARCH_SCENES: readonly SceneDeclaration[] = [
  entry('market:auction-dates', 'a-share', '竞价可选交易日', 'Auction trading dates'),
  entry('market:auction-opportunities', 'a-share', '竞价机会', 'Auction opportunities'),
  entry('market:fund-rsi', 'etf', '基金 RSI 走势', 'Fund RSI history'),
  entry('market:fund-drawdown-comparison', 'etf', '基金周最大回撤对比', 'Weekly fund drawdowns'),
  entry('market:fund-diagnosis', 'etf', '基金诊断', 'Fund diagnostics'),
  entry(MEMBER_REPORTS.income, 'a-share', '成分股年报 · 利润表', 'Member annual income statements'),
  entry(MEMBER_REPORTS.balance, 'a-share', '成分股年报 · 资产负债表', 'Member annual balance sheets'),
  entry(MEMBER_REPORTS.cashFlow, 'a-share', '成分股年报 · 现金流量表', 'Member annual cash flows'),
  entry('market:fund-search', 'etf', '查找场外基金', 'Find mutual funds'),
  entry('market:manager-experience', 'etf', '任职履历', 'Management history'),
  entry('market:skyrocket', 'a-share', '人气飙升', 'Rising popularity'),
  entry('market:abnormal-stocks', 'a-share', '重点监控', 'Stocks under monitoring'),
  entry('market:ladder', 'a-share', '连板天梯', 'Limit-up streaks'),
  entry('market:anomalies', 'a-share', '盘中异动', 'Market activity'),
  entry('market:hot-reason', 'a-share', '强势股题材归因', 'Themes behind strong stocks'),
  entry('market:hot-history', 'a-share', '历史人气', 'Past rankings'),
  entry('market:trading-days', 'a-share', '交易日历', 'Trading calendar'),
  entry('market:hk-applications', 'hk', '港股递表', 'HK applications'),
  entry('market:hk-ipo', 'hk', '港股新股', 'HK IPOs'),
  entry('market:hk-issue', 'hk', '发行条款', 'Offering terms'),
  entry('instrument:hot-trend', 'a-share', '人气走势', 'Rank history'),
  entry('instrument:stock-anomalies', 'a-share', '当日异动', 'Today’s activity'),
  entry('instrument:institutional-trades', 'a-share', '机构交易', 'Institutional trades'),
  entry('instrument:department-record', 'a-share', '营业部战绩', 'Brokerage record'),
  entry('instrument:department-history', 'a-share', '营业部历史', 'Brokerage history'),
  entry('instrument:balance', 'a-share', '资产负债表', 'Balance sheet'),
  entry('instrument:cash-flow', 'a-share', '现金流量表', 'Cash flows'),
  entry('instrument:financial-indicators', 'a-share', '财务指标', 'Financial ratios'),
  entry('market:fund-nav', 'etf', '历史净值', 'NAV history'),
  entry('market:fund-nav-snapshot', 'etf', '最新净值', 'Latest NAV', ['ths:api-fund-nav-snapshot', 'eastmoney:fund-net-value']),
  entry('market:fund-volatility', 'etf', '净值波动', 'NAV volatility'),
  entry('market:fund-returns', 'etf', '区间收益', 'Returns'),
  entry('market:fund-drawdowns', 'etf', '最大回撤', 'Max drawdown'),
  entry('market:fund-indicators', 'etf', '历史指标', 'Historical indicators'),
  entry('market:fund-allocation', 'etf', '资产配置', 'Asset allocation'),
  entry('market:fund-industries', 'etf', '行业配置', 'Sector allocation'),
  entry('market:fund-holders', 'etf', '持有人结构', 'Ownership'),
  entry('market:fund-top-holders', 'etf', '前十大持有人', 'Top holders'),
  entry('market:fund-financials', 'etf', '财务摘要', 'Financial summary'),
  entry('market:fund-income', 'etf', '利润表', 'Income statement'),
  entry('market:fund-balance', 'etf', '资产负债表', 'Balance sheet'),
  entry('market:fund-dividends', 'etf', '分红', 'Dividends'),
  entry('market:fund-news', 'etf', '基金资讯', 'Fund news'),
  entry('market:fund-offerings', 'etf', '新发基金', 'New funds'),
  entry('market:qdii-summary', 'etf', 'QDII', '额度 QDII quotas'),
  entry('market:qdii-list', 'etf', '可购基金', 'Available funds'),
  entry('market:fund-company', 'etf', '基金公司', 'Fund company'),
  entry('market:manager-profile', 'etf', '经理资料', 'Manager profile'),
  entry('market:manager-performance', 'etf', '经理业绩', 'Manager performance'),
  entry('market:manager-style', 'etf', '投资风格', 'Investing style'),
  entry('market:fund-stock-dates', 'etf', '股票报告期', 'Equity reports'),
  entry('market:fund-bond-dates', 'etf', '债券报告期', 'Bond reports'),
  entry('market:fund-stocks', 'etf', '股票持仓', 'Equity holdings'),
  entry('market:fund-bonds', 'etf', '债券持仓', 'Bond holdings'),
  entry('market:futures-varieties', 'futures', '期货品种', 'Futures classes'),
  entry('market:futures-plates', 'futures', '品种板块', 'Futures sectors'),
  entry('market:futures-contracts', 'futures', '合约目录', 'Contracts'),
  entry('market:futures-continuous', 'futures', '连续合约', 'Continuous contracts'),
  entry('market:futures-secondary', 'futures', '次主力合约', 'Secondary contracts'),
  entry('market:futures-indices', 'futures', '商品指数', 'Commodity indices'),
  entry('market:futures-contract', 'futures', '合约资料', 'Contract details'),
  entry('market:futures-daily', 'futures', '日行情', 'Daily prices'),
  entry('market:futures-intraday', 'futures', '分时明细', 'Intraday prices'),
  entry('market:futures-session', 'futures', '交易时段', 'Trading hours'),
  entry('market:futures-trading-schedule', 'futures', '交易日程', 'Trading dates'),
  entry('market:futures-basis-history', 'futures', '基差历史', 'Basis history'),
  entry('market:futures-warehouse', 'futures', '仓单历史', 'Warehouse receipts'),
  entry('market:futures-positions', 'futures', '品种持仓', 'Positions'),
  entry('market:futures-company-positions', 'futures', '公司持仓', 'Broker positions'),
  entry('market:futures-contract-positions', 'futures', '合约持仓', 'Contract positions'),
  entry('market:futures-position-history', 'futures', '持仓历史', 'Position history'),
  entry('market:futures-companies', 'futures', '期货公司', 'Brokers'),
  entry('market:options-contract', 'options', '合约资料', 'Contract details'),
  entry('market:options-daily', 'options', '日行情', 'Daily prices'),
  entry('market:options-intraday', 'options', '分时明细', 'Intraday prices'),
  entry('market:options-session', 'options', '交易时段', 'Trading hours'),
  entry('instrument:notices', 'a-share', '公告列表', 'Announcements'),
  entry('instrument:notice', 'a-share', '公告解读', 'Announcement notes'),
  entry('market:auction-benchmark', 'a-share', '竞价风向标', 'Opening auction'),
  entry('market:limit-statistics', 'a-share', '涨停强度', 'Limit-up strength', ['ths:api-limit-statistics', 'eastmoney:limit-pools']),
  entry('market:opened-limits', 'a-share', '炸板池', 'Reopened limits', ['ths:api-limit-break', 'eastmoney:limit-pools']),
  entry('market:limit-down', 'a-share', '跌停池', 'Limit-down pool', ['ths:api-limit-down', 'eastmoney:limit-pools']),
  entry('market:sector-directory', 'a-share', '板块目录', 'Sector directory'),
  entry('market:ipo-calendar', 'a-share', '新股日历', 'IPO calendar'),
  entry('market:fund-profile', 'etf', '场外公募', 'Mutual funds', ['ths:api-fund-profile', 'eastmoney:fund-profile']),
  entry('market:fund-portfolio', 'etf', '披露持仓', 'Disclosed holdings'),
  entry('market:futures-basis', 'futures', '主连基差', 'Continuous futures basis'),
  entry('market:futures-main', 'futures', '主力合约', 'Active contracts'),
  entry('market:option-varieties', 'options', '期权品种', 'Option classes'),
  entry('market:option-contracts', 'options', '期权合约', 'Option contracts'),
  entry('instrument:auction', 'a-share', '个股集合竞价', 'Stock opening auction'),
  {
    ...entry('instrument:stock-events', 'a-share', '近期异动解读', 'Recent stock events'),
    instrumentSections: {
      events(symbol) {
        const company = companyParamsOf(symbol);
        return company?.market === 'cn' ? company : undefined;
      },
    },
  },
];
