/**
 * 东财三个发现页 dataset 的身份、参数与载荷契约（纯常量与类型）。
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
 * 参数形状没有单独导出：三个 provider 在 `DatasetProvider.params` 里各写一次
 * （`limit`；涨停池另有 `date`），首个消费方（Task 20 的卡片）只读载荷。
 */
