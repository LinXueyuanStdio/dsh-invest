/**
 * 首页自己挂的两组榜：同花顺人气（A 股）与四家期货交易所。
 *
 * 期货四家都是 host-only，没有客户端半；这里只声明 dataset、列与涨跌换算，
 * 不写交易所协议。等其中一家有客户端半，把这段目录迁过去即可。
 *
 * @module dsh-invest-home/client/rankings/builtin
 */

import type { RankingEntry, RankingPanelComponent, RankingPanelProps } from './types.ts';

/** 一条内置榜。 */
export interface HomeRankingBuiltin {
  readonly entry: RankingEntry;
  readonly component: RankingPanelComponent;
}

function panelFor(entry: RankingEntry): RankingPanelComponent {
  return Object.assign(
    (props: RankingPanelProps) => props.renderDefault(),
    { ranking: entry },
  );
}

function numberAt(row: Readonly<Record<string, unknown>>, key: string): number | undefined {
  const value = row[key];
  return typeof value === 'number' && Number.isFinite(value) ? value : undefined;
}

function textOf(value: unknown): string | undefined {
  return typeof value === 'string' && value.trim() !== '' ? value.trim() : undefined;
}

function cnInstrument(row: Readonly<Record<string, unknown>>, key = 'ticker'): { id: string; name?: string } | undefined {
  const code = textOf(row[key])?.toLowerCase().replace(/^(?:sh|sz|bj)/, '') ?? '';
  if (!/^\d{6}$/.test(code)) return undefined;
  const venue = /^[569]/.test(code) ? 'sh' : /^[48]/.test(code) ? 'bj' : 'sz';
  return { id: `${venue}:${code}`, ...(textOf(row['name']) === undefined ? {} : { name: textOf(row['name'])! }) };
}

function hkInstrument(row: Readonly<Record<string, unknown>>): { id: string; name?: string } | undefined {
  const code = textOf(row['code']);
  if (code === undefined || !/^\d{5}$/.test(code)) return undefined;
  return { id: `eastmoney.hk.stock:${code}`, ...(textOf(row['name']) === undefined ? {} : { name: textOf(row['name'])! }) };
}

function usInstrument(row: Readonly<Record<string, unknown>>): { id: string; name?: string } | undefined {
  const code = textOf(row['code']);
  if (code === undefined || !/^[A-Za-z][A-Za-z0-9.-]{0,9}$/.test(code)) return undefined;
  return { id: `eastmoney.us.stock:${code.toUpperCase()}`, ...(textOf(row['name']) === undefined ? {} : { name: textOf(row['name'])! }) };
}

const THS_HOT: RankingEntry = {
  id: 'dsh-invest-home:ths-hot',
  label: { zh: '人气', en: 'Popular' },
  order: 20,
  category: 'a-share',
  dataset: { id: 'ths:hot-list', params: { limit: 100, period: 'day' } },
  itemsPath: 'items',
  row: {
    idPath: 'ticker',
    namePath: 'name',
    codePath: 'ticker',
    subtitlePath: 'reason',
  },
  columns: [
    { key: 'rankChange', label: { zh: '名次变化', en: 'Rank change' }, path: 'rankChange', kind: 'delta', tier: 'secondary' },
    { key: 'changePct', label: { zh: '涨跌', en: 'Change' }, path: 'changePct', kind: 'percent', tone: 'change' },
  ],
};

const A_SHARE_GAINERS: RankingEntry = {
  id: 'eastmoney:a-share-gainers',
  label: { zh: '涨幅', en: 'Gainers' },
  order: 10,
  category: 'a-share',
  dataset: { id: 'eastmoney:hot-stocks', params: { limit: 100 } },
  itemsPath: 'rows',
  row: { idPath: 'ticker', namePath: 'name', codePath: 'ticker' },
  columns: [
    { key: 'price', label: { zh: '最新', en: 'Last' }, path: 'price', kind: 'price', decimals: 2 },
    { key: 'changePct', label: { zh: '涨跌', en: 'Change' }, path: 'changePct', kind: 'percent', tone: 'change' },
    { key: 'turnover', label: { zh: '成交额', en: 'Turnover' }, path: 'turnover', kind: 'money', tier: 'secondary' },
  ],
  instrumentOf: cnInstrument,
};

const A_SHARE_MAIN_INFLOW: RankingEntry = {
  id: 'eastmoney:a-share-main-inflow',
  label: { zh: '主力净流入', en: 'Main inflow' },
  order: 40,
  category: 'a-share',
  dataset: { id: 'eastmoney:capital-flow', params: { limit: 100 } },
  itemsPath: 'rows',
  row: { idPath: 'ticker', namePath: 'name', codePath: 'ticker' },
  columns: [
    { key: 'mainNet', label: { zh: '主力净额', en: 'Main net' }, path: 'mainNet', kind: 'money' },
    { key: 'mainPct', label: { zh: '净占比', en: 'Net %' }, path: 'mainPct', kind: 'percent', tone: 'change', tier: 'secondary' },
    { key: 'changePct', label: { zh: '涨跌', en: 'Change' }, path: 'changePct', kind: 'percent', tone: 'change', tier: 'secondary' },
  ],
  instrumentOf: cnInstrument,
};

const A_SHARE_LIMIT_UP: RankingEntry = {
  id: 'eastmoney:a-share-limit-up',
  label: { zh: '涨停', en: 'Limit up' },
  order: 60,
  category: 'a-share',
  dataset: { id: 'eastmoney:limit-up', params: { limit: 100 } },
  itemsPath: 'rows',
  row: { idPath: 'ticker', namePath: 'name', codePath: 'ticker', subtitlePath: 'reason' },
  columns: [
    { key: 'changePct', label: { zh: '涨跌', en: 'Change' }, path: 'changePct', kind: 'percent', tone: 'change' },
    { key: 'streak', label: { zh: '连板', en: 'Streak' }, path: 'streak', kind: 'integer', tier: 'secondary' },
    { key: 'time', label: { zh: '封板', en: 'Sealed' }, path: 'time', kind: 'text' },
  ],
  instrumentOf: cnInstrument,
};

const A_SHARE_LHB: RankingEntry = {
  id: 'eastmoney:a-share-lhb',
  label: { zh: '龙虎榜', en: 'Billboard' },
  order: 70,
  category: 'a-share',
  dataset: { id: 'eastmoney:lhb', params: { limit: 100 } },
  itemsPath: 'rows',
  row: { idPath: 'ticker', namePath: 'name', codePath: 'ticker', subtitlePath: 'reason' },
  columns: [
    { key: 'netBuy', label: { zh: '净买入', en: 'Net buy' }, path: 'netBuy', kind: 'money' },
    { key: 'changePct', label: { zh: '涨跌', en: 'Change' }, path: 'changePct', kind: 'percent', tone: 'change', tier: 'secondary' },
  ],
  instrumentOf: cnInstrument,
};

const SECTOR_GAINERS: RankingEntry = {
  id: 'eastmoney:sector-gainers',
  label: { zh: '涨幅', en: 'Gainers' },
  order: 10,
  category: 'sector',
  dataset: { id: 'eastmoney:hot-sectors', params: { limit: 100 } },
  itemsPath: 'rows',
  row: { idPath: 'code', namePath: 'name', codePath: 'code', subtitlePath: 'leader' },
  columns: [
    { key: 'changePct', label: { zh: '涨跌', en: 'Change' }, path: 'changePct', kind: 'percent', tone: 'change' },
    { key: 'inflow', label: { zh: '主力净流入', en: 'Main inflow' }, path: 'inflow', kind: 'money' },
  ],
};

const SECTOR_INDUSTRY: RankingEntry = {
  id: 'eastmoney:sector-industry',
  label: { zh: '行业热点', en: 'Industry' },
  order: 20,
  category: 'sector',
  dataset: { id: 'eastmoney:hotspots', params: { limit: 20 } },
  itemsPath: 'industry',
  row: { idPath: 'code', namePath: 'name', codePath: 'code' },
  columns: [
    { key: 'changePct', label: { zh: '涨跌', en: 'Change' }, path: 'changePct', kind: 'percent', tone: 'change' },
    { key: 'price', label: { zh: '最新', en: 'Last' }, path: 'price', kind: 'price', decimals: 2 },
  ],
  unavailablePath: 'unavailable',
  section: 'industry',
};

const SECTOR_CONCEPT: RankingEntry = {
  ...SECTOR_INDUSTRY,
  id: 'eastmoney:sector-concept',
  label: { zh: '概念热点', en: 'Concepts' },
  order: 30,
  itemsPath: 'concept',
  section: 'concept',
};

const A_SHARE_LOSERS: RankingEntry = {
  id: 'eastmoney:a-share-losers',
  label: { zh: '跌幅', en: 'Losers' },
  order: 30,
  category: 'a-share',
  dataset: { id: 'eastmoney:movers', params: { limit: 100 } },
  itemsPath: 'losers',
  row: { idPath: 'ticker', namePath: 'name', codePath: 'ticker' },
  columns: [
    { key: 'price', label: { zh: '最新', en: 'Last' }, path: 'price', kind: 'price', decimals: 2 },
    { key: 'changePct', label: { zh: '涨跌', en: 'Change' }, path: 'changePct', kind: 'percent', tone: 'change' },
    { key: 'netInflow', label: { zh: '主力净额', en: 'Main net' }, path: 'netInflow', kind: 'money', tier: 'secondary' },
  ],
  instrumentOf: cnInstrument,
};

const A_SHARE_NET_OUTFLOW: RankingEntry = {
  id: 'eastmoney:a-share-net-outflow',
  label: { zh: '主力净流出', en: 'Net outflow' },
  order: 50,
  category: 'a-share',
  dataset: { id: 'eastmoney:movers', params: { limit: 100 } },
  itemsPath: 'netOutflow',
  row: { idPath: 'ticker', namePath: 'name', codePath: 'ticker' },
  columns: [
    { key: 'netInflow', label: { zh: '主力净额', en: 'Main net' }, path: 'netInflow', kind: 'money' },
    { key: 'changePct', label: { zh: '涨跌', en: 'Change' }, path: 'changePct', kind: 'percent', tone: 'change', tier: 'secondary' },
  ],
  instrumentOf: cnInstrument,
};

const SECTOR_FLOW: RankingEntry = {
  id: 'eastmoney:sector-flow',
  label: { zh: '主力资金', en: 'Main funds' },
  order: 40,
  category: 'sector',
  dataset: { id: 'eastmoney:board-flow', params: { limit: 100, boardType: 'industry', period: 'today' } },
  itemsPath: 'rows',
  row: { idPath: 'code', namePath: 'name', codePath: 'code', subtitlePath: 'leader' },
  columns: [
    { key: 'mainNet', label: { zh: '主力净额', en: 'Main net' }, path: 'mainNet', kind: 'money' },
    { key: 'changePct', label: { zh: '涨跌', en: 'Change' }, path: 'changePct', kind: 'percent', tone: 'change', tier: 'secondary' },
  ],
};

const ETF_AMOUNT: RankingEntry = {
  id: 'eastmoney:etf-amount',
  label: { zh: '成交额', en: 'Turnover' },
  order: 10,
  category: 'etf',
  dataset: { id: 'eastmoney:etf-quotes', params: { limit: 100, sort: 'amount' } },
  itemsPath: 'rows',
  row: { idPath: 'code', namePath: 'name', codePath: 'code' },
  columns: [
    { key: 'price', label: { zh: '最新', en: 'Last' }, path: 'price', kind: 'price', decimals: 3 },
    { key: 'changePct', label: { zh: '涨跌', en: 'Change' }, path: 'changePct', kind: 'percent', tone: 'change' },
    { key: 'amount', label: { zh: '成交额', en: 'Turnover' }, path: 'amount', kind: 'money', tier: 'secondary' },
  ],
  instrumentOf: (row) => cnInstrument(row, 'code'),
};

const ETF_GAINERS: RankingEntry = {
  ...ETF_AMOUNT,
  id: 'eastmoney:etf-gainers',
  label: { zh: '涨幅', en: 'Gainers' },
  order: 20,
  dataset: { id: 'eastmoney:etf-quotes', params: { limit: 100, sort: 'gainers' } },
  instrumentOf: (row) => cnInstrument(row, 'code'),
};

const ETF_LOSERS: RankingEntry = {
  ...ETF_GAINERS,
  id: 'eastmoney:etf-losers',
  label: { zh: '跌幅', en: 'Losers' },
  order: 30,
  dataset: { id: 'eastmoney:etf-quotes', params: { limit: 100, sort: 'losers' } },
  instrumentOf: (row) => cnInstrument(row, 'code'),
};

function overseas(id: string, category: 'hk' | 'us', label: { zh: string; en: string }, order: number, dataset: string, section: 'gainers' | 'losers'): RankingEntry {
  return {
    id,
    category,
    label,
    order,
    dataset: { id: dataset, params: { limit: 50 } },
    itemsPath: section,
    row: { idPath: 'code', namePath: 'name', codePath: 'code' },
    columns: [
      { key: 'price', label: { zh: '最新', en: 'Last' }, path: 'price', kind: 'price', decimals: 2 },
      { key: 'changePct', label: { zh: '涨跌', en: 'Change' }, path: 'changePct', kind: 'percent', tone: 'change' },
    ],
    unavailablePath: 'unavailable',
    section,
    instrumentOf: category === 'hk' ? hkInstrument : usInstrument,
  };
}

const OVERSEAS: readonly RankingEntry[] = [
  overseas('eastmoney:hk-gainers', 'hk', { zh: '涨幅', en: 'Gainers' }, 10, 'eastmoney:hk-movers', 'gainers'),
  overseas('eastmoney:hk-losers', 'hk', { zh: '跌幅', en: 'Losers' }, 20, 'eastmoney:hk-movers', 'losers'),
  overseas('eastmoney:us-gainers', 'us', { zh: '涨幅', en: 'Gainers' }, 10, 'eastmoney:us-movers', 'gainers'),
  overseas('eastmoney:us-losers', 'us', { zh: '跌幅', en: 'Losers' }, 20, 'eastmoney:us-movers', 'losers'),
];

const FUTURES: readonly { id: string; label: { zh: string; en: string }; order: number; dataset: string }[] = [
  { id: 'dsh-invest-home:futures-cffex', label: { zh: '中金所', en: 'CFFEX' }, order: 10, dataset: 'cffex:futures-daily' },
  { id: 'dsh-invest-home:futures-shfe', label: { zh: '上期所', en: 'SHFE' }, order: 20, dataset: 'shfe:futures-daily' },
  { id: 'dsh-invest-home:futures-czce', label: { zh: '郑商所', en: 'CZCE' }, order: 30, dataset: 'czce:futures-daily' },
  { id: 'dsh-invest-home:futures-ine', label: { zh: '能源中心', en: 'INE' }, order: 40, dataset: 'ine:futures-daily' },
];

function futuresEntry(one: (typeof FUTURES)[number]): RankingEntry {
  return {
    id: one.id,
    label: one.label,
    order: one.order,
    category: 'futures',
    dataset: { id: one.dataset, params: { limit: 4000 } },
    itemsPath: 'rows',
    row: {
      idPath: 'symbol',
      namePath: 'symbol',
      codePath: 'product',
      subtitlePath: 'deliveryMonth',
    },
    columns: [
      { key: 'close', label: { zh: '收盘', en: 'Close' }, path: 'close', kind: 'price', decimals: 2 },
      { key: 'changePct', label: { zh: '涨跌', en: 'Change' }, path: 'changePct', kind: 'percent', tone: 'change' },
      { key: 'volume', label: { zh: '成交量', en: 'Volume' }, path: 'volume', kind: 'integer', tier: 'secondary' },
      { key: 'openInterest', label: { zh: '持仓', en: 'OI' }, path: 'openInterest', kind: 'integer', tier: 'tertiary' },
    ],
    sort: { by: 'changePct', dir: 'desc' },
    normalize: (row) => {
      const close = numberAt(row, 'close') ?? numberAt(row, 'settle');
      const previous = numberAt(row, 'prevSettle');
      const changePct = close !== undefined && previous !== undefined && previous !== 0
        ? (close / previous - 1) * 100
        : null;
      return {
        ...row,
        ...(close === undefined ? {} : { close }),
        changePct,
      };
    },
  };
}

const INDEX_NAMES: Readonly<Record<string, string>> = {
  sse: '上证指数',
  szse: '深证成指',
  chinext: '创业板指',
  star50: '科创50',
};

const METAL_NAMES: Readonly<Record<string, string>> = {
  xau: '伦敦金',
  xag: '伦敦银',
  gc: '纽约金',
  si: '纽约银',
  au: '沪金',
  ag: '沪银',
  '518880': '黄金ETF',
  '161226': '白银LOF',
};

const WORLD_NAMES: Readonly<Record<string, string>> = {
  hsi: '恒生指数',
  hscei: '国企指数',
  nikkei: '日经225',
  ftse: '富时100',
  dax: '德国DAX',
  cac: '法国CAC',
  dji: '道琼斯',
  nasdaq: '纳斯达克',
  sp500: '标普500',
};

const INDEX_QUOTES: RankingEntry = {
  id: 'dsh-invest-home:index-quotes',
  label: { zh: '指数', en: 'Indices' },
  order: 10,
  category: 'index',
  dataset: { id: 'eastmoney:index-quotes' },
  itemsPath: 'quotes',
  row: { idPath: 'id', namePath: 'name', codePath: 'ticker' },
  columns: [
    { key: 'price', label: { zh: '最新', en: 'Last' }, path: 'price', kind: 'price', decimals: 2 },
    { key: 'changePct', label: { zh: '涨跌', en: 'Change' }, path: 'changePct', kind: 'percent', tone: 'change' },
    { key: 'amount', label: { zh: '成交额', en: 'Turnover' }, path: 'amount', kind: 'money', tier: 'secondary' },
  ],
  normalize: (row) => {
    const id = typeof row['id'] === 'string' ? row['id'] : '';
    return { ...row, name: INDEX_NAMES[id] ?? id };
  },
};

const CRYPTO_MARKET_CAP: RankingEntry = {
  id: 'dsh-invest-home:crypto-market-cap',
  label: { zh: '市值', en: 'Market cap' },
  order: 10,
  category: 'crypto',
  dataset: { id: 'coingecko:top-coins', params: { limit: 50, sort: 'market_cap' } },
  itemsPath: 'rows',
  row: { idPath: 'id', namePath: 'name', codePath: 'symbol' },
  columns: [
    { key: 'price', label: { zh: '价格', en: 'Price' }, path: 'price', kind: 'price', decimals: 2 },
    { key: 'changePct24h', label: { zh: '24h', en: '24h' }, path: 'changePct24h', kind: 'percent', tone: 'change' },
    { key: 'marketCap', label: { zh: '市值', en: 'Market cap' }, path: 'marketCap', kind: 'money', tier: 'secondary' },
  ],
};

const CRYPTO_GAINERS: RankingEntry = {
  ...CRYPTO_MARKET_CAP,
  id: 'dsh-invest-home:crypto-gainers',
  label: { zh: '涨幅', en: 'Gainers' },
  order: 20,
  dataset: { id: 'coingecko:top-coins', params: { limit: 50, sort: 'gainers' } },
};

const CRYPTO_VOLUME: RankingEntry = {
  ...CRYPTO_MARKET_CAP,
  id: 'dsh-invest-home:crypto-volume',
  label: { zh: '成交额', en: 'Turnover' },
  order: 30,
  dataset: { id: 'coingecko:top-coins', params: { limit: 50, sort: 'volume' } },
  columns: [
    { key: 'price', label: { zh: '价格', en: 'Price' }, path: 'price', kind: 'price', decimals: 2 },
    { key: 'changePct24h', label: { zh: '24h', en: '24h' }, path: 'changePct24h', kind: 'percent', tone: 'change' },
    { key: 'volume24h', label: { zh: '成交额', en: 'Turnover' }, path: 'volume24h', kind: 'money', tier: 'secondary' },
  ],
};

const METALS: RankingEntry = {
  id: 'dsh-invest-home:metals',
  label: { zh: '黄金白银', en: 'Metals' },
  order: 10,
  category: 'commodity',
  dataset: { id: 'sina:metals' },
  itemsPath: 'quotes',
  row: { idPath: 'id', namePath: 'name', codePath: 'id' },
  columns: [
    { key: 'price', label: { zh: '最新', en: 'Last' }, path: 'price', kind: 'price', decimals: 2 },
    { key: 'changePct', label: { zh: '涨跌', en: 'Change' }, path: 'changePct', kind: 'percent', tone: 'change' },
  ],
  normalize: (row) => {
    const id = typeof row['id'] === 'string' ? row['id'] : '';
    return { ...row, name: METAL_NAMES[id] ?? id };
  },
};

const GLOBAL_INDICES: RankingEntry = {
  id: 'dsh-invest-home:global-indices',
  label: { zh: '全球指数', en: 'World indices' },
  order: 10,
  category: 'global',
  dataset: { id: 'sina:world-indices' },
  itemsPath: 'quotes',
  row: { idPath: 'id', namePath: 'name', codePath: 'id' },
  columns: [
    { key: 'price', label: { zh: '最新', en: 'Last' }, path: 'price', kind: 'price', decimals: 2 },
    { key: 'changePct', label: { zh: '涨跌', en: 'Change' }, path: 'changePct', kind: 'percent', tone: 'change' },
  ],
  normalize: (row) => {
    const id = typeof row['id'] === 'string' ? row['id'] : '';
    return { ...row, name: WORLD_NAMES[id] ?? id };
  },
};

const BUILTINS: readonly HomeRankingBuiltin[] = [
  { entry: THS_HOT, component: panelFor(THS_HOT) },
  ...([
    A_SHARE_GAINERS,
    A_SHARE_MAIN_INFLOW,
    A_SHARE_LOSERS,
    A_SHARE_NET_OUTFLOW,
    A_SHARE_LIMIT_UP,
    A_SHARE_LHB,
    SECTOR_GAINERS,
    SECTOR_INDUSTRY,
    SECTOR_CONCEPT,
    SECTOR_FLOW,
  ] as const)
    .map((entry) => ({ entry, component: panelFor(entry) })),
  ...([ETF_AMOUNT, ETF_GAINERS, ETF_LOSERS] as const)
    .map((entry) => ({ entry, component: panelFor(entry) })),
  ...OVERSEAS.map((entry) => ({ entry, component: panelFor(entry) })),
  ...FUTURES.map((one) => {
    const entry = futuresEntry(one);
    return { entry, component: panelFor(entry) };
  }),
  ...([
    INDEX_QUOTES,
    CRYPTO_MARKET_CAP,
    CRYPTO_GAINERS,
    CRYPTO_VOLUME,
    METALS,
    GLOBAL_INDICES,
  ] as const).map((entry) => ({ entry, component: panelFor(entry) })),
];

/**
 * 首页内置榜。
 * @returns 条目与面板组件。
 */
export function homeRankingBuiltins(): readonly HomeRankingBuiltin[] {
  return BUILTINS;
}
