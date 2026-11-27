/**
 * 东财五个发现页 dataset 的身份、参数与载荷契约（纯常量与类型）。
 *
 * id 就是首页 seed 里的卡片 id：`<plugin>:<local>`。卡片按这个 id 订阅，宿主按这个
 * id 注册 —— 两边写错一个字的表现是「卡片一直在等数据」，而不是报错，所以字面量
 * 只留在这里一份。
 *
 * 载荷形状是**卡片与 provider 之间的稳定契约**，不直接透传上游的压缩字段名：
 * 上游改 `f6` 的含义时只该坏这一层，不该让每张卡各改一遍。
 *
 * @module dsh-invest-provider-eastmoney/shared/datasets
 */

import type { IndexQuote, IndexQuotesPayload } from 'dsh-invest-market/scenes';

/** 今天炒什么：要闻头条（卡片 id 与 dataset 不同名）。 */
export const TODAY_CARD = 'eastmoney:today';

/** 热门股票（沪深京 A 股涨幅榜）。 */
export const HOT_STOCKS_DATASET = 'eastmoney:hot-stocks';

/** 热门板块（东财行业板块涨幅榜）。 */
export const HOT_SECTORS_DATASET = 'eastmoney:hot-sectors';

/** 涨停聚焦（当日涨停池）。 */
export const LIMIT_UP_DATASET = 'eastmoney:limit-up';

/** 榜单最少要一行；更小的 `limit` 夹到这里。 */
export const DATASET_LIMIT_MIN = 1;

/** 榜单最多 100 行：再多的榜单在卡片里也读不完，且更容易触发东财风控。 */
export const DATASET_LIMIT_MAX = 100;

/** 榜单的轮询下限；与核心的 5s 地板一致（不声明它也会被核心抬到地板）。 */
export const DATASET_MIN_INTERVAL_MS = 5000;

/** 读缓存 TTL；与轮询下限一致，同一秒内的多张卡只打一次上游。 */
export const DATASET_CACHE_TTL_MS = 5000;

/** 热门股票的一行。 */
export interface HotStockRow {
  /** 6 位 A 股代码。 */
  readonly ticker: string;
  readonly name: string;
  /** 最新价（元）。 */
  readonly price: number;
  /** 涨跌幅（百分数，`1.2` 即 +1.2%）。 */
  readonly changePct: number;
  /** 成交额（元）。 */
  readonly turnover: number;
}

/** `eastmoney:hot-stocks` 的载荷。 */
export interface HotStocksPayload {
  readonly rows: readonly HotStockRow[];
}

/** 热门板块的一行。 */
export interface HotSectorRow {
  /** 东财板块代码（`BK0475`），不是 6 位股票代码。 */
  readonly code: string;
  readonly name: string;
  /** 涨跌幅（百分数）。 */
  readonly changePct: number;
  /** 领涨股名称；板块没有领涨股时不出现。 */
  readonly leader?: string;
  /** 主力净流入（元，上游 `f62`）；上游没有这一格时不出现。 */
  readonly inflow?: number;
}

/** `eastmoney:hot-sectors` 的载荷。 */
export interface HotSectorsPayload {
  readonly rows: readonly HotSectorRow[];
}

/** 港股涨跌榜的 dataset id。 */
export const HK_MOVERS_DATASET = 'eastmoney:hk-movers';

/** 美股涨跌榜的 dataset id。 */
export const US_MOVERS_DATASET = 'eastmoney:us-movers';

/** 海外个股榜单的一行（港股 5 位代码 / 美股 ticker）。 */
export interface OverseasMoverRow {
  /** 港股 5 位代码或美股 ticker。 */
  readonly code: string;
  readonly name: string;
  readonly price: number;
  /** 涨跌幅（百分数）。 */
  readonly changePct: number;
  /** 东财 `f13` 的市场号；不合法时不出现。 */
  readonly market?: number;
}

/** `eastmoney:hk-movers` / `eastmoney:us-movers` 的载荷。 */
export interface OverseasMoversPayload {
  readonly gainers: readonly OverseasMoverRow[];
  readonly losers: readonly OverseasMoverRow[];
  /** 这次没取到的榜单（另一张照常返回）。 */
  readonly unavailable: readonly ('gainers' | 'losers')[];
}

/** 涨停池的一行。 */
export interface LimitUpRow {
  /** 6 位 A 股代码。 */
  readonly ticker: string;
  readonly name: string;
  /** 最新价（元）—— 上游是「元×1000」，映射时已除。 */
  readonly price: number;
  /** 涨跌幅（百分数，上游已是百分数）。 */
  readonly changePct: number;
  /** 连板数；上游缺这个字段时不出现。 */
  readonly streak?: number;
  /** 首次封板时间 `HH:MM:SS`（上游 `fbt`，缺失时用 `lbt`）；上游给不出时不出现。 */
  readonly time?: string;
  /** 涨停原因（上游 `hybk`，东财把行业板块名当原因）；上游缺这个字段时不出现。 */
  readonly reason?: string;
  /** 所属行业（同样来自 `hybk`）；上游缺这个字段时不出现。 */
  readonly industry?: string;
}

/** `eastmoney:limit-up` 的载荷。 */
export interface LimitUpPayload {
  /** 当日涨停池的总只数（可能大于本次返回的 `rows.length`）。 */
  readonly count: number;
  readonly rows: readonly LimitUpRow[];
}

/*
 * 参数形状没有单独导出：这些 provider 在 `DatasetProvider.params` 里各写一次
 * （`limit`；涨停池另有 `date`），首个消费方（Task 20 的卡片）只读载荷。
 */

/*
 * ── 行情侧栏 / 9 工具用的横截面数据 ─────────────────────────────────────────
 *
 * 下面这些 id 里 `capital-flow` / `calendar` / `ma` 在首页 seed（第四、第五、第六张卡）；
 * 其余不在 seed 里，但和六张卡是同一个 `dataset` 面：一张表、一个轮询节奏、一个稳定的
 * 载荷形状。
 * 参考插件的侧栏用 9 个私有 RPC 资源表达同一批数据
 * （见 docs/architecture/23-stock-market-migration.md）。
 */

/** 涨跌家数（沪深两市）。 */
export const BREADTH_DATASET = 'eastmoney:breadth';

/** 个股排行（涨幅/跌幅/净流入/净流出）。 */
export const MOVERS_DATASET = 'eastmoney:movers';

/** 板块热点（行业/概念）。 */
export const HOTSPOTS_DATASET = 'eastmoney:hotspots';

/** 主力资金净流入榜（首页 `capital-flow` 卡）。 */
export const CAPITAL_FLOW_DATASET = 'eastmoney:capital-flow';

/** 财经日历（首页 `calendar` 卡）。 */
export const CALENDAR_DATASET = 'eastmoney:calendar';

/** 并购重组（首页 `ma` 卡）。 */
export const MA_DATASET = 'eastmoney:ma';

/**
 * 数据中心（首页第 7 张卡）。
 *
 * 它是**静态入口**卡：没有 dataset，卡片 body 只画公告/研报/数据/资讯四个入口，
 * 整卡与入口都切到 {@link DATA_CENTER_PAGE_ID}。id 仍与首页 seed 对齐。
 */
export const DATA_CENTER_CARD = 'eastmoney:data-center';

/**
 * 数据中心卡打开的一级页。
 *
 * 目前注册的一级页里没有独立的数据中心页，行情页是唯一承载市场数据的页面：
 * 它由 `dsh-invest-market` 注册（nav id `market`）。以后有了专用页只改这里 ——
 * host 的 `target` 与客户端入口的 `openPage` 都读同一个常量。
 */
export const DATA_CENTER_PAGE_ID = 'market';

/** 要闻头条。 */
export const HEADLINES_DATASET = 'eastmoney:headlines';

/** 7×24 快讯。 */
export const FLASH_DATASET = 'eastmoney:flash';

/** 涨跌家数。 */
export interface MarketBreadth {
  readonly rising: number;
  readonly falling: number;
  readonly flat: number;
}

/** A 股指数快照（与腾讯 `tencent:index-quotes` 同义，供场景换源）。 */
export const INDEX_QUOTES_DATASET = 'eastmoney:index-quotes';

/** 四个 A 股指数的稳定 id。 */
export type IndexQuoteId = 'sse' | 'szse' | 'chinext' | 'star50';

/** 交易状态；与腾讯快照的取值一致。 */
export type IndexMarketStatus = 'preopen' | 'auction' | 'trading' | 'break' | 'closed';

/*
 * 指数快照的载荷类型由**应用**（行情页的场景契约）拥有：
 * `import type { IndexQuotesPayload } from 'dsh-invest-market/scenes'`。
 * 这里只保留东财自己的 `secid` 表；类型不再复制一份，避免两边漂移。
 */
export type { IndexQuote, IndexQuotesPayload } from 'dsh-invest-market/scenes';

/** 四个指数在 `ulist` 里的 `secid` 与代码。 */
export const INDEX_QUOTE_SPECS: readonly {
  readonly id: IndexQuoteId;
  readonly secid: string;
  readonly ticker: string;
}[] = [
  { id: 'sse', secid: '1.000001', ticker: '000001' },
  { id: 'szse', secid: '0.399001', ticker: '399001' },
  { id: 'chinext', secid: '0.399006', ticker: '399006' },
  { id: 'star50', secid: '1.000680', ticker: '000680' },
];

/** 个股排行/资金榜的一行。 */
export interface MoverRow {
  /** 6 位 A 股代码。 */
  readonly ticker: string;
  readonly name: string;
  /** 最新价（元）。 */
  readonly price: number;
  /** 涨跌幅（百分数）。 */
  readonly changePct: number;
  /** 主力净流入（元）；净流入/净流出榜必有，涨跌幅榜可能没有。 */
  readonly netInflow?: number;
}

/** 个股排行的四个榜单。 */
export const MOVER_SECTIONS = ['gainers', 'losers', 'netInflow', 'netOutflow'] as const;

/** 一个个股榜单。 */
export type MoverSection = typeof MOVER_SECTIONS[number];

/** `eastmoney:movers` 的载荷。 */
export interface MoversPayload {
  readonly gainers: readonly MoverRow[];
  readonly losers: readonly MoverRow[];
  readonly netInflow: readonly MoverRow[];
  readonly netOutflow: readonly MoverRow[];
  /** 这次没取到的榜单（其余照常返回）。 */
  readonly unavailable: readonly MoverSection[];
}

/** 一个板块热点。 */
export interface HotspotRow {
  /** 板块代码（`BK0475`）。 */
  readonly code: string;
  readonly name: string;
  readonly changePct: number;
  /** 板块指数点位；行情卡不画，但详情页 header 需要。 */
  readonly price?: number;
}

/** 板块热点的两组。 */
export const HOTSPOT_GROUPS = ['industry', 'concept'] as const;

/** 一组板块热点。 */
export type HotspotGroup = typeof HOTSPOT_GROUPS[number];

/** `eastmoney:hotspots` 的载荷。 */
export interface HotspotsPayload {
  readonly industry: readonly HotspotRow[];
  readonly concept: readonly HotspotRow[];
  readonly unavailable: readonly HotspotGroup[];
}

/** 主力资金榜的一行。 */
export interface CapitalFlowRow {
  /** 6 位 A 股代码。 */
  readonly ticker: string;
  readonly name: string;
  /** 最新价（元）。 */
  readonly price: number;
  /** 涨跌幅（百分数，`1.2` 即 +1.2%）。 */
  readonly changePct: number;
  /** 主力净流入（元，上游 `f62`；净流出为负）。 */
  readonly mainNet: number;
  /** 主力净流入净占比（百分数，上游 `f184`；净流出为负）。 */
  readonly mainPct: number;
}

/** `eastmoney:capital-flow` 的载荷。 */
export interface CapitalFlowPayload {
  readonly rows: readonly CapitalFlowRow[];
}

/**
 * 财经日历的一行（一个尚未发布的事件）。
 *
 * 时间统一成北京时间：`date` 是 `YYYY-MM-DD`，`time` 是 `HH:MM`。全天事件（上游
 * 用当天 00:00 表示）不出现 `time`，否则卡片会把「开会」画成一个 00:00 的数据发布。
 * `importance` 是上游的 1–4（越大越重要；上游偶发字符串，映射时已收成数字），
 * 不是本包自己的分级；缺失就不出现。
 *
 * `actual` / `forecast` / `previous` 已经把上游的 `unit` 拼在后面（`3.1` + `%` →
 * `3.1%`），所以卡片与详情直接画就是用户看到的数；缺失（空串）时不出现。
 */
export interface CalendarRow {
  /** 北京时间 `YYYY-MM-DD`。 */
  readonly date: string;
  /** 北京时间 `HH:MM`；全天事件不出现（见上）。 */
  readonly time?: string;
  readonly event: string;
  /** 1–4，越大越重要。 */
  readonly importance?: number;
  readonly country?: string;
  /** 展示文本，已含上游单位（如 `3.15%`、`0.1万人`）。 */
  readonly previous?: string;
  /** 展示文本，已含上游单位。 */
  readonly forecast?: string;
  /** 展示文本，已含上游单位。 */
  readonly actual?: string;
  /** 华尔街见闻的日历条目页；没有原文页的事件不出现。只允许 http(s)。 */
  readonly url?: string;
  /** 上游的前瞻正文（已去空白）；卡片只画首行，详情全画。 */
  readonly foresight?: string;
}

/**
 * `eastmoney:calendar` 的载荷。
 *
 * 只含**未发布**的事件：上游窗口从北京时间今天 00:00 取 7 天（全天事件只有当天
 * 00:00 的戳），映射后按当前时刻过滤掉已发布的条目，再升序、按 `limit` 截断。
 */
export interface CalendarPayload {
  readonly rows: readonly CalendarRow[];
}

/**
 * 并购重组事件的一行。
 *
 * `name` 是**交易标的**（东财 `H_COMNAME`），不是上市公司名；`code`/`listedName` 是
 * 事件所属的上市公司（`SCODE`/`SNAME`），可能缺席（标的不是上市公司时东财也不给代码）。
 * 界面把这两个字段标成「上市公司」，不与标的混读。`acquirer` 是东财列的买方
 * （`S_COMNAME`），卖方不在载荷里 —— 卡片只需要「谁在买什么」。
 *
 * `amount` 是**人民币元**：上游 `JYJE` 是万元，host 已乘 10^4 换算。只有币种是人民币 /
 * CNY 时才输出，外币交易直接不输出 —— 载荷没有币种字段，把港元数字标成元就是假数。
 * 上游给 0 也按缺失处理（0 元不是一桩交易）。`industry` 来自上游的行业列，但这份报表
 * （`RPTA_WEB_BGCZMX`）没有该列，所以它目前从不出现；不用标的类型（`OBJTYPE`）顶替。
 */
export interface MaRow {
  /** 披露日期 `YYYY-MM-DD`（`SCGGRQ`，缺失时退到最新公告日 `ANNOUNDATE`）。 */
  readonly date: string;
  /** 6 位上市公司代码；上游没有或不合法时不出现。 */
  readonly code?: string;
  /** 上市公司名（`SNAME`）；代码与名字都缺时只画标的，不编造。 */
  readonly listedName?: string;
  /** 交易标的（`H_COMNAME`）。 */
  readonly name: string;
  /** 买方（`S_COMNAME`）；卖方的关联方常为空。 */
  readonly acquirer?: string;
  /** 最新进展（`JD`）。 */
  readonly progress: string;
  /** 交易金额（人民币元，已把上游 `JYJE` 的万元换算成元）；外币或缺失时不出现。 */
  readonly amount?: number;
  /** 上游的行业列；这份报表没有，当前从不出现。 */
  readonly industry?: string;
}

/** `eastmoney:ma` 的载荷。 */
export interface MaPayload {
  readonly rows: readonly MaRow[];
}

/** 一条财经资讯。 */
export interface NewsItem {
  readonly id: string;
  readonly title: string;
  /** 上游的发布时间原文（`YYYY-MM-DD HH:MM:SS`）。 */
  readonly time: string;
  readonly summary: string;
  /** 只允许 http(s)；没有时为 undefined。 */
  readonly url?: string;
}

/** `eastmoney:headlines` / `eastmoney:flash` 的载荷。 */
export interface NewsPayload {
  readonly items: readonly NewsItem[];
}

/** 指数分时（4 个 A 股指数）。 */
export const TRENDS_DATASET = 'eastmoney:trends';

/** 分时的一个点。 */
export interface IndexTrendPoint {
  /** 上游的 `YYYY-MM-DD HH:MM`。 */
  readonly time: string;
  readonly price: number;
  /** 均价（上游 `f58`；不是用成交量额自己算的）。 */
  readonly averagePrice: number;
}

/** 一个指数的分时。 */
export interface IndexTrend {
  readonly id: string;
  readonly previousClose: number;
  readonly points: readonly IndexTrendPoint[];
}

/** `eastmoney:trends` 的载荷。 */
export interface TrendsPayload {
  readonly series: readonly IndexTrend[];
  readonly unavailable: readonly string[];
}

/** 指数成分股（按 6 位指数代码查）。 */
export const INDEX_CONSTITUENTS_DATASET = 'eastmoney:index-constituents';

/** 一只成分股。 */
export interface IndexConstituent {
  /** 6 位证券代码。 */
  readonly code: string;
  readonly name: string;
  /** 东财的 `f13`：1 = 沪，0 = 深/北；不合法时不出现。 */
  readonly market?: number;
}

/** `eastmoney:index-constituents` 的载荷。 */
export interface IndexConstituentsPayload {
  /** 6 位指数代码。 */
  readonly index: string;
  readonly rows: readonly IndexConstituent[];
}

/** 板块成员（按 `BK` 开头的板块代码查）。 */
export const BOARD_MEMBERS_DATASET = 'eastmoney:board-members';

/** `eastmoney:board-members` 的载荷。 */
export interface BoardMembersPayload {
  /** `BK` 开头的板块代码。 */
  readonly board: string;
  readonly rows: readonly IndexConstituent[];
}

/** 个股所属板块/概念。 */
export const STOCK_SECTORS_DATASET = 'eastmoney:stock-sectors';

/** 一条所属板块。 */
export interface StockSector {
  /** `BK` 开头的板块代码。 */
  readonly code: string;
  readonly name: string;
  /** 最新价（板块指数）。 */
  readonly price?: number;
  /** 涨跌幅（%）。 */
  readonly changePct?: number;
}

/** `eastmoney:stock-sectors` 的载荷。 */
export interface StockSectorsPayload {
  readonly venue: string;
  readonly ticker: string;
  readonly sectors: readonly StockSector[];
}

/** 个股资金流（日频）。 */
export const STOCK_FUND_FLOW_DATASET = 'eastmoney:stock-fund-flow';

/** 一天的资金流。金额单位：元。 */
export interface FundFlowPoint {
  readonly date: string;
  readonly mainNet: number;
  readonly mainPct: number;
  readonly smallNet?: number;
  readonly mediumNet?: number;
  readonly largeNet?: number;
  readonly superLargeNet?: number;
}

/** `eastmoney:stock-fund-flow` 的载荷。 */
export interface StockFundFlowPayload {
  readonly venue: string;
  readonly ticker: string;
  readonly summary?: FundFlowPoint;
  readonly points: readonly FundFlowPoint[];
}

/** 个股研报。 */
export const STOCK_RESEARCH_DATASET = 'eastmoney:stock-research';

/** 一条研报。 */
export interface ResearchItem {
  readonly id: string;
  readonly title: string;
  readonly org: string;
  readonly publishedAt: string;
  readonly rating?: string;
  readonly url?: string;
}

/** `eastmoney:stock-research` 的载荷。 */
export interface StockResearchPayload {
  readonly venue: string;
  readonly ticker: string;
  readonly hits: number;
  readonly items: readonly ResearchItem[];
}

/** 个股资金与股东（龙虎榜/两融/股东户数/分红/大宗）。 */
export const STOCK_OWNERSHIP_DATASET = 'eastmoney:stock-ownership';

/** 一段数据的状态；单段失败不影响其它段。 */
export interface OwnershipSection<T> {
  readonly status: 'ready' | 'empty' | 'error';
  readonly rows: readonly T[];
  readonly message?: string;
}

export interface DragonTigerRow {
  readonly date: string;
  readonly reason: string;
  readonly netBuy: number;
  readonly turnover?: number;
}

export interface MarginRow {
  readonly date: string;
  readonly financingBalance?: number;
  readonly securitiesBalance?: number;
  readonly totalBalance?: number;
}

export interface HolderRow {
  readonly date: string;
  readonly holderNum: number;
  readonly changeRatio?: number;
  readonly avgShares?: number;
}

export interface DividendRow {
  readonly date: string;
  readonly bonusRmb?: number;
  readonly transferRatio?: number;
  readonly bonusRatio?: number;
  readonly plan?: string;
}

export interface BlockTradeRow {
  readonly date: string;
  readonly price?: number;
  readonly premiumPct?: number;
  readonly volume?: number;
  readonly amount?: number;
  readonly buyer?: string;
  readonly seller?: string;
}

export interface StockOwnershipPayload {
  readonly venue: string;
  readonly ticker: string;
  readonly sections: {
    readonly dragonTiger: OwnershipSection<DragonTigerRow>;
    readonly margin: OwnershipSection<MarginRow>;
    readonly holders: OwnershipSection<HolderRow>;
    readonly dividends: OwnershipSection<DividendRow>;
    readonly blockTrades: OwnershipSection<BlockTradeRow>;
  };
}

/** ETF 持仓（天天基金 F10，覆盖 A 股 ETF）。 */
export const ETF_HOLDINGS_DATASET = 'eastmoney:etf-holdings';

/** `eastmoney:etf-holdings` 的载荷。 */
export interface EtfHoldingsPayload {
  readonly venue: string;
  readonly ticker: string;
  readonly asOf?: string;
  readonly rows: readonly IndexConstituent[];
}

/** 场内 ETF 行情榜（按成交额降序；行情页「ETF」分类的榜单）。 */
export const ETF_QUOTES_DATASET = 'eastmoney:etf-quotes';

/**
 * ETF 榜单口径：成交额（默认）、涨幅、跌幅。
 *
 * 同一张 `clist` 换 `fid`/`po`：成交额用 `f6`、涨跌用 `f3`，跌幅把 `po` 反过来。
 */
export type EtfSort = 'amount' | 'gainers' | 'losers';

/** 三种口径的取值（参数校验共用）。 */
export const ETF_SORTS: readonly EtfSort[] = ['amount', 'gainers', 'losers'];

/**
 * 场内 ETF 的一行。
 *
 * `change` 是**可选的**：它的两个来源都会缺席 —— 昨收（`f18`）缺失时退到涨跌额
 * （`f4`），两者都没有就不输出。用 0 顶替会把「不知道」画成「没涨没跌」，比缺一格
 * 更糟；客户端这一行的次要值用成交额，不依赖它。
 *
 * `changePct` 是上游 `f3` 的快照，不是由 `change` 算出来的，两者精度可以不同。
 */
export interface EtfQuoteRow {
  /** 6 位场内 ETF 代码。 */
  readonly code: string;
  readonly name: string;
  /** 最新价（元）。 */
  readonly price: number;
  /** 涨跌额（元）；`f18` 或 `f4` 都给不出时不出现（见上）。 */
  readonly change?: number;
  /** 涨跌幅（百分数，`1.2` 即 +1.2%）。 */
  readonly changePct: number;
  /** 成交额（元，上游 `f6`）；上游没有这一格时不出现。 */
  readonly amount?: number;
  /** 成交量（手，上游 `f5`）；上游没有这一格时不出现。 */
  readonly volume?: number;
  /** 东财的 `f13`：1 = 沪，0 = 深；不合法时不出现。 */
  readonly market?: number;
  /** 今开（元，上游 `f17`）；上游没有这一格时不出现。 */
  readonly open?: number;
  /** 最高价（元，上游 `f15`）；上游没有这一格时不出现。 */
  readonly high?: number;
  /** 最低价（元，上游 `f16`）；上游没有这一格时不出现。 */
  readonly low?: number;
}

/** `eastmoney:etf-quotes` 的载荷。 */
export interface EtfQuotesPayload {
  readonly rows: readonly EtfQuoteRow[];
}
