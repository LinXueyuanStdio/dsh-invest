/** Official REST parameters keep their wire names. Only these paths may be queried. */
type Choices = readonly (string | number)[];
export type Field = {
  type: 'string' | 'integer' | 'boolean';
  required?: boolean;
  minimum?: number;
  maximum?: number;
  enum?: Choices;
  description?: string;
};
export interface Endpoint {
  id: string;
  path: string;
  title: { zh: string; en: string };
  params: Record<string, Field>;
  /** Collection field. Details without a collection use a required scalar instead. */
  collection: string | null;
}
const text: Field = { type: 'string' };
const required = { ...text, required: true };
function int(minimum = 0, maximum = Number.MAX_SAFE_INTEGER): Field {
  return { type: 'integer', minimum, maximum };
}
function choice(...values: (string | number)[]): Field {
  return { type: typeof values[0] === 'number' ? 'integer' : 'string', enum: values };
}
function endpoint(slug: string, path: string, zh: string, en: string, params: Record<string, Field>, collection: string | null = 'item'): Endpoint {
  return { id: 'ths:api-' + slug, path, title: { zh, en }, params, collection };
}

function must(field: Field): Field { return { ...field, required: true }; }

export const endpoints: Endpoint[] = [
  endpoint('tickers', '/api/meta/tickers/list', '标的列表获取', 'Instrument directory',
    { asset_type: text, limit: int(1, 10000), offset: int() }),
  endpoint('search', '/api/meta/tickers/search', '标的检索', 'Instrument search',
    { q: required, exchange: text, asset_type: text, limit: int(1, 50) }),
  endpoint('trading-days', '/api/a-share/calendar/trading-days', '交易日历', 'A-share trading days',
    {}),
  endpoint('snapshot', '/api/a-share/prices/snapshot', '行情快照', 'A-share quotes',
    { thscodes: text, limit: int(1, 1000), offset: int() }),
  endpoint('historical', '/api/a-share/prices/historical', '历史 K 线', 'A-share bars',
    { thscode: required, interval: must(choice('1d')), start: must(int()), end: must(int()), adjust: choice('none', 'forward', 'backward') }),
  endpoint('historical-batch', '/api/a-share/prices/historical-batch', '批量历史 K 线', 'Batch A-share bars',
    { thscodes: required, interval: must(choice('1d', '1w', '1mo')), start: must(int()), end: must(int()), adjust: choice('none', 'forward', 'backward') }),
  endpoint('abnormal-stocks', '/api/a-share/special-data/abnormal-monitor-list', '异动股票', 'Unusual activity',
    { state: choice('current', 'history'), page: int(1), size: int(1, 30) }),
  endpoint('anomalies', '/api/a-share/special-data/anomaly-analysis-list', '个股异动原因列表', 'Activity explanations',
    { tag_codes: text }),
  endpoint('stock-anomalies', '/api/a-share/special-data/anomaly-analysis-stock', '按股票查询个股异动原因', 'Activity by stock',
    { thscodes: required }),
  endpoint('auction', '/api/a-share/auction/snapshot', 'A股集合竞价快照', 'Auction quotes',
    { thscodes: required, stage: choice('live', 'final') }),
  endpoint('auction-benchmark', '/api/a-share/auction/short-term-benchmark', '短线风向标竞价基准', 'Auction benchmark',
    { date: text }),
  endpoint('skyrocket', '/api/a-share/special-data/skyrocket-list', '飙升榜', 'Rising stocks',
    { period: choice('day', 'hour'), limit: int(1, 100) }),
  endpoint('hot-list', '/api/a-share/special-data/hot-stock-list', 'A股热股榜单', 'Popular stocks',
    { period: choice('day', 'hour'), limit: int(1, 100) }),
  endpoint('hot-history', '/api/a-share/special-data/hot-stock-list-history', '历史热股排行', 'Historical popularity',
    { date: required }),
  endpoint('hot-trend', '/api/a-share/special-data/hot-stock-rank-trend', '个股排名走势', 'Rank history',
    { thscode: required, start_date: required, end_date: required }),
  endpoint('dragon-tiger', '/api/a-share/special-data/dragon-tiger-list', '龙虎榜数据', 'Trading leaderboard',
    { board_type: choice('all', 'org', 'hot_money'), date: text }, 'stock_items'),
  endpoint('limit-statistics', '/api/a-share/special-data/limit-up-statistics', '涨停强度与晋级统计', 'Limit-up statistics',
    { date: text }, 'page_boards'),
  endpoint('institutional-trades', '/api/a-share/special-data/dragon-tiger-stock-institution', '个股机构交易详情', 'Institutional trades',
    { thscode: required, date: text, range_days: choice(1, 3) }),
  endpoint('limit-up', '/api/a-share/special-data/limit-up-pool', '涨停股票池', 'Limit-up pool',
    { date_ms: int(), page: int(1), size: int(1, 200), sort_field: choice('last_price', 'continue_day_cnt', 'seal_money', 'limit_up_time'), sort_dir: choice('asc', 'desc') }),
  endpoint('limit-down', '/api/a-share/special-data/limit-down-pool', '跌停股票池', 'Limit-down pool',
    { date_ms: int(), page: int(1), size: int(1, 200), sort_field: choice('last_limit_time', 'first_limit_time', 'last_price', 'price_change_ratio_pct', 'turnover_ratio_pct'), sort_dir: choice('asc', 'desc') }),
  endpoint('limit-break', '/api/a-share/special-data/limit-break-pool', '炸板股票池', 'Broken limits',
    { date_ms: int(), page: int(1), size: int(1, 200), sort_field: choice('price_change_ratio_pct', 'open_times', 'last_price', 'turnover_ratio_pct', 'turnover'), sort_dir: choice('asc', 'desc') }),
  endpoint('ladder', '/api/a-share/special-data/limit-up-ladder', '连板天梯', 'Limit-up streaks',
    {}),
  endpoint('department-record', '/api/a-share/special-data/dragon-tiger-department-classic-record', '营业部经典战绩', 'Broker branch highlights',
    { department_id: required }, null),
  endpoint('department-history', '/api/a-share/special-data/dragon-tiger-department-history', '营业部历史上榜记录', 'Broker branch history',
    { department_id: required, page: int(1), size: int(1, 30), min_net_buy_amount: choice(5000000, 30000000, 50000000, 100000000), sort_field: choice('trade_date', 'change_ratio', 'net_buy_amount'), sort_dir: choice('asc', 'desc') }),
  endpoint('financial-indicators', '/api/a-share/financials/indicators', '财务指标数据', 'Financial indicators',
    { thscode: required, report: required }, 'abilities'),
  endpoint('income', '/api/a-share/financials/income-statements', '利润表', 'Income statements',
    { thscode: required, period: must(choice('annual', 'quarterly')), limit: int(1, 20), start: int(), end: int() }),
  endpoint('balance', '/api/a-share/financials/balance-sheets', '资产负债表', 'Balance sheets',
    { thscode: required, period: must(choice('annual', 'quarterly')), limit: int(1, 20), start: int(), end: int() }),
  endpoint('cash-flow', '/api/a-share/financials/cash-flow-statements', '现金流量表', 'Cash flow statements',
    { thscode: required, period: must(choice('annual', 'quarterly')), limit: int(1, 20), start: int(), end: int() }),
  endpoint('income-batch', '/api/a-share/financials/income-statements-batch', '批量利润表', 'Batch income statements',
    { thscodes: required, period: must(choice('annual', 'quarterly')), limit: int(1, 20), start: int(), end: int() }),
  endpoint('balance-batch', '/api/a-share/financials/balance-sheets-batch', '批量资产负债表', 'Batch balance sheets',
    { thscodes: required, period: must(choice('annual', 'quarterly')), limit: int(1, 20), start: int(), end: int() }),
  endpoint('cash-flow-batch', '/api/a-share/financials/cash-flow-statements-batch', '批量现金流量表', 'Batch cash flow statements',
    { thscodes: required, period: must(choice('annual', 'quarterly')), limit: int(1, 20), start: int(), end: int() }),
  endpoint('valuations', '/api/a-share/valuations/snapshot', '估值数据', 'Valuations',
    { thscodes: required }),
  endpoint('adjustment-factors', '/api/a-share/corporate-actions/adjustment-factors', '除复权数据', 'Corporate actions',
    { thscode: required, from: text, to: text }),
  endpoint('indices', '/api/a-share-index/catalog/ths-index-list', '同花顺指数列表', 'Indices and sectors',
    { tag: choice('cn_concept', 'region', 'tszs', 'industry') }),
  endpoint('index-members', '/api/a-share-index/constituents/ths-stock-list', '同花顺指数成分股', 'Index constituents',
    { thscode: required }),
  endpoint('index-snapshot', '/api/a-share-index/prices/snapshot', '指数行情快照', 'Index quotes',
    { thscodes: required }),
  endpoint('index-history', '/api/a-share-index/prices/historical', '指数历史 K 线', 'Index bars',
    { thscode: required, interval: must(choice('1d')), start: must(int()), end: must(int()) }),
  endpoint('index-history-batch', '/api/a-share-index/prices/historical-batch', '指数批量历史 K 线', 'Batch index bars',
    { thscodes: required, interval: must(choice('1d')), start: must(int()), end: must(int()) }),
  endpoint('article', '/api/news/article/detail', '资讯详情', 'News article',
    { client_type: must(choice('WEB', 'WEB_ENCRYPTED', 'PC', 'PC_LIST')), encoded_seq: required }, null),
  endpoint('topics', '/api/news/topic/hot-list', '热门深度专题', 'Trending topics',
    { cursor: text, limit: int(1, 10), important_only: { type: 'boolean' } }, 'items'),
  endpoint('anomaly-history', '/api/news/anomaly/analysis', '日期范围异动解读', 'Activity history',
    { begin_date: required, end_date: required, thscode: text }, 'items'),
  endpoint('timeline', '/api/news/stock/timeline-list', '个股分时新闻', 'Stock news',
    { thscode: required, offset: required, size: int(1, 100) }, 'items'),
  endpoint('flash', '/api/news/flash/list', '快讯列表', 'News flashes',
    { tag_id: must(choice(21103, 34843, 33775, 21111, 21105, 21107)), seq: required }, 'items'),
  endpoint('flash-refresh', '/api/news/flash/refresh', '快讯刷新', 'News updates',
    { tag_id: must(choice(21103, 34843, 33775, 21111, 21105, 21107)), seq: required, create_time_ms: must(int()) }, 'items'),
  endpoint('notices', '/api/news/notice/list', '个股公告列表', 'Announcements',
    { thscode: required, ctime: text, limit: int(1, 100), classify: text }, 'items'),
  endpoint('notice', '/api/news/notice/detail', '公告详情与解读', 'Announcement analysis',
    { seq: required }, null),
  endpoint('ipo', '/api/a-share/ipo/calendar-list', '新股发行与申购', 'A-share IPO calendar',
    { market: must(choice('sh_sz', 'bj')), status: must(choice('upcoming', 'subscribable', 'awaiting_listing')) }),
  endpoint('hk-applications', '/api/hk-share/ipo/application-list', '港股新股递表记录', 'HK listing applications',
    { page: int(1) }),
  endpoint('hk-ipo', '/api/hk-share/ipo/calendar-list', '港股认购与待上市日历', 'HK IPO calendar',
    { status: must(choice('subscribable', 'awaiting_listing')) }),
  endpoint('hk-issue', '/api/hk-share/ipo/issue-detail', '港股新股发行详情', 'HK offering details',
    { issue_code: required }, null),
];
