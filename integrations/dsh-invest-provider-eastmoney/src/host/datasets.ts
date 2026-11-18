/**
 * 东财的 `dataset` 面：发现页三张卡的横截面榜单。
 *
 * 与 K 线/详情不同，这些数据**没有标的轴也没有周期**，是「某一刻的一张表」——
 * 正好是 `DatasetProvider` 的形状（`(id, params) → JSON`，宿主按 5s 地板轮询，
 * 经同一条 WS 推给页面）。卡片自己解释载荷，核心不认识下面这些字段。
 *
 * 四条约定：
 * 1. **空是空，不是故障**：上游 `data:null` / 空数组返回 `{ rows: [] }`（涨停池
 *    是 `{ count: 0, rows: [] }`），卡片的 `empty` 状态才有意义；
 * 2. **429 是限速，不是普通失败**：折成 `rate-limited`，核心据此把这次读取标成
 *    可重试的限速；混成 `upstream-error` 会让卡片每 5s 重试一次被封的接口；
 * 3. **字段缺了就丢这一行**：三个载荷里的数值字段都是必需的，用 0 顶替会把
 *    「没有这一格」画成「价格是 0」；
 * 4. **一条榜单一次请求**：榜单只取前 `limit` 名，不翻页（卡片读不完更多）。
 *
 * 测试只用 fixture，不碰网络：上游 JSON 由 `EgressPort.fetchJson` 的替身注入。
 *
 * @module dsh-invest-provider-eastmoney/host/datasets
 */

import type {
  DatasetProvider,
  DatasetReadContext,
  EgressPort,
  LocalizedText,
} from 'dsh-invest';
import type { HomeCardRegistration } from 'dsh-invest-home';
import {
  DATASET_CACHE_TTL_MS,
  DATASET_LIMIT_MAX,
  DATASET_LIMIT_MIN,
  DATASET_MIN_INTERVAL_MS,
  HOT_SECTORS_DATASET,
  HOT_STOCKS_DATASET,
  LIMIT_UP_DATASET,
  type HotSectorRow,
  type HotSectorsPayload,
  type HotStockRow,
  type HotStocksPayload,
  type LimitUpPayload,
  type LimitUpRow,
} from '../shared/datasets.ts';
import { CATALOG_HOSTS, CATALOG_UT } from '../shared/descriptor.ts';

/** 出站 UA。东财对无 UA 的请求会给风控，带上更稳。 */
const UA = 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 Chrome/124.0 Safari/537.36';

/** 榜单端点（与 K 线的 `push2his` 不是同一个主机）。 */
const CLIST_PATH = '/api/qt/clist/get';

/** 涨停池端点（`push2ex`，与 clist 又是不同主机）。 */
const ZT_BASE = 'https://push2ex.eastmoney.com';

/** 涨停池的公开令牌；缺它接口回 `data: null`。 */
const ZT_UT = '7eea3edcaed734bea9cbfc24409ed989';

/** 沪深京 A 股（不含 B 股、基金、指数）。 */
const FS_A_SHARES = 'm:0+t:6,m:0+t:80,m:1+t:2,m:1+t:23,m:0+t:81+s:2048';

/** 行业板块。 */
const FS_INDUSTRY = 'm:90+t:2';

/** 各 dataset 的缺省行数（与首页 seed 里写的参数一致）。 */
const DEFAULT_STOCKS_LIMIT = 20;
const DEFAULT_SECTORS_LIMIT = 12;
const DEFAULT_LIMIT_UP_LIMIT = 20;

/** 本包认识的失败码；与核心 `FeedError` 的码同名同义。 */
export type DatasetFailureCode = 'rate-limited' | 'upstream-error' | 'bad-args';

/**
 * 带分类的失败。
 *
 * 核心**不导出** `FeedError` 的值（子插件不能 value-import 核心），所以这里给一个
 * 结构相同的类：`name` / `code` 与核心一致，核心的 `datasetErrorOf` 按 `.code`
 * 认，`classifyError` 再把它显式交给宿主。
 */
export class FeedError extends Error {
  readonly code: DatasetFailureCode;

  /** 非 2xx 时的 HTTP 状态；网络层失败时没有。 */
  readonly status?: number;

  /** 网络层失败（连接/超时/代理）。只有这种失败值得换镜像主机重试。 */
  readonly transport: boolean;

  constructor(
    code: DatasetFailureCode,
    message: string,
    options: { readonly status?: number; readonly transport?: boolean } = {},
  ) {
    super(message);
    this.name = 'FeedError';
    this.code = code;
    this.transport = options.transport === true;
    if (options.status !== undefined) this.status = options.status;
  }
}

/** classifyError 只交核心认识的三分类；`bad-args` 交给结构化分类。 */
function classifyFeedError(error: unknown): 'rate-limited' | 'upstream-error' | undefined {
  if (!(error instanceof FeedError)) return undefined;
  return error.code === 'bad-args' ? undefined : error.code;
}

/** 非空数字；`null` / `'-'` / 空串 → undefined（榜单里缺一格不该整表失败）。 */
function numberOf(value: unknown): number | undefined {
  if (typeof value === 'number') return Number.isFinite(value) ? value : undefined;
  if (typeof value === 'string' && value.trim() !== '' && value.trim() !== '-') {
    const parsed = Number(value);
    return Number.isFinite(parsed) ? parsed : undefined;
  }
  return undefined;
}

/** 非空字符串。 */
function textOf(value: unknown): string | undefined {
  if (typeof value !== 'string') return undefined;
  const trimmed = value.trim();
  return trimmed === '' ? undefined : trimmed;
}

/** 6 位股票代码（板块代码是 `BKxxxx`，不走这里）。 */
function tickerOf(value: unknown): string | undefined {
  const text = typeof value === 'number' ? String(value) : textOf(value);
  return text !== undefined && /^\d{6}$/.test(text) ? text : undefined;
}

/**
 * 榜单的行集合。
 *
 * 上游偶尔把 `diff` 给成 `{ "0": {...}, "1": {...} }`；按键序就是排名序。
 * @param value - `data.diff` / `data.pool`。
 * @returns 行对象数组；不是行集合时为 undefined。
 */
function rowsOf(value: unknown): Record<string, unknown>[] | undefined {
  if (Array.isArray(value)) {
    return value.filter((one): one is Record<string, unknown> =>
      typeof one === 'object' && one !== null && !Array.isArray(one));
  }
  if (typeof value === 'object' && value !== null) {
    return Object.values(value).filter((one): one is Record<string, unknown> =>
      typeof one === 'object' && one !== null && !Array.isArray(one));
  }
  return undefined;
}

/**
 * 读 `limit`：夹到 1–100；不是数就退回缺省。
 * @param params - 调用方参数。
 * @param fallback - 缺省行数。
 * @returns 1–100 的整数。
 */
function limitOf(params: DatasetReadContext['params'], fallback: number): number {
  const raw = params['limit'];
  if (typeof raw !== 'number' || !Number.isFinite(raw)) return fallback;
  return Math.min(DATASET_LIMIT_MAX, Math.max(DATASET_LIMIT_MIN, Math.floor(raw)));
}

/** 北京时间的今天（`YYYY-MM-DD`）；交易所按这个时区算「今天」。 */
export function shanghaiToday(now: number = Date.now()): string {
  return new Date(now + 8 * 60 * 60 * 1000).toISOString().slice(0, 10);
}

/**
 * 读涨停池的 `date`；缺省是北京时间今天。
 * @param params - 调用方参数。
 * @param now - 当前时刻（测试注入）。
 * @returns `YYYY-MM-DD`。
 */
function dateOf(params: DatasetReadContext['params'], now: number): string {
  const raw = params['date'];
  if (raw === undefined) return shanghaiToday(now);
  if (typeof raw !== 'string' || !/^\d{4}-\d{2}-\d{2}$/.test(raw)) {
    throw new FeedError('bad-args', 'date 必须是 YYYY-MM-DD。');
  }
  return raw;
}

/** 一份 JSON 对象；HTTP/结构失败折成 `FeedError`（消息里不带 URL/查询串）。 */
async function getJson(
  port: EgressPort,
  url: string,
  what: string,
): Promise<Record<string, unknown>> {
  let response: { readonly status: number; readonly body: unknown };
  try {
    response = await port.fetchJson(url, {
      headers: { 'user-agent': UA, referer: 'https://quote.eastmoney.com/' },
    });
  } catch (error) {
    throw new FeedError(
      'upstream-error',
      `${what}请求失败：${error instanceof Error ? error.message : String(error)}`,
      { transport: true },
    );
  }
  if (response.status === 429) {
    throw new FeedError('rate-limited', `${what}被上游限速（HTTP 429）。`, { status: response.status });
  }
  if (response.status < 200 || response.status >= 300) {
    throw new FeedError('upstream-error', `${what}返回 HTTP ${response.status}。`, { status: response.status });
  }
  if (typeof response.body !== 'object' || response.body === null || Array.isArray(response.body)) {
    throw new FeedError('upstream-error', `${what}返回的不是 JSON 对象。`);
  }
  return response.body as Record<string, unknown>;
}

/**
 * 只有网络层失败与 5xx 值得换镜像主机重试。
 *
 * 429 必须原样保留 `rate-limited`（换一台主机也还是被限速）；4xx 与结构错误是
 * 参数/接口问题，换主机拿到的还是同一份坏结果。
 * @param error - `getJson` 抛出的错误。
 * @returns 该不该试下一台主机。
 */
function isMirrorRetryable(error: unknown): boolean {
  return error instanceof FeedError
    && error.code === 'upstream-error'
    && (error.transport || (error.status !== undefined && error.status >= 500));
}

/**
 * 按主机顺序试 `clist`：主站在部分网络下会连接失败，编号镜像回的是同一份数据。
 *
 * 每次读仍然只发一次成功请求；重试只发生在网络层/5xx，且 429 不重试。
 * @param port - 出站面。
 * @param query - 不含 `ut` 的查询串。
 * @param what - 诊断用的动作名。
 * @returns 第一份可用的响应体。
 */
async function getClist(
  port: EgressPort,
  query: string,
  what: string,
): Promise<Record<string, unknown>> {
  let lastError: FeedError | undefined;
  for (const host of CATALOG_HOSTS) {
    try {
      return await getJson(port, `${host}${CLIST_PATH}?${query}&ut=${CATALOG_UT}`, what);
    } catch (error) {
      if (!isMirrorRetryable(error)) throw error;
      lastError = error instanceof FeedError ? error : new FeedError('upstream-error', `${what}请求失败。`, { transport: true });
    }
  }
  throw lastError ?? new FeedError('upstream-error', `${what}没有可用主机。`);
}

/**
 * `data` 字段：缺席/null 是「上游没有这份数据」，不是故障。
 * @param body - 响应根对象。
 * @param what - 诊断用的动作名（不含 URL）。
 * @returns 数据对象；null 表示没有。
 */
function dataOf(body: Record<string, unknown>, what: string): Record<string, unknown> | undefined {
  const data = body['data'];
  if (data === undefined || data === null) return undefined;
  if (typeof data !== 'object' || Array.isArray(data)) {
    throw new FeedError('upstream-error', `${what}的 data 不是对象，接口可能已变。`);
  }
  return data as Record<string, unknown>;
}

/**
 * 榜单行：缺席/null 是空表；不是行集合时抛（结构变了不能假装「今天没有」）。
 * @param data - `data` 对象。
 * @param key - `diff` / `pool`。
 * @param what - 诊断用的动作名。
 * @returns 行对象数组。
 */
function rankRowsOf(
  data: Record<string, unknown> | undefined,
  key: 'diff' | 'pool',
  what: string,
): Record<string, unknown>[] {
  const raw = data?.[key];
  if (raw === undefined || raw === null) {
    /*
     * 上游自报还有行（`tc` / `total` > 0）却找不到行集合：这是结构变了，不是
     * 「今天没有」。返回空表会让卡片永远停在 empty，比报错更难诊断。
     */
    const claimed = countOf(data, 0);
    if (claimed > 0) {
      throw new FeedError('upstream-error', `${what}声称有 ${claimed} 行，但没有 ${key}，接口可能已变。`);
    }
    return [];
  }
  const rows = rowsOf(raw);
  if (rows === undefined) {
    throw new FeedError('upstream-error', `${what}的 ${key} 不是行集合，接口可能已变。`);
  }
  return rows;
}

/** 把 clist 的行映射成热门股票载荷；缺任一必需字段的行丢掉。 */
function parseHotStocks(body: Record<string, unknown>): HotStocksPayload {
  const rows: HotStockRow[] = [];
  for (const row of rankRowsOf(dataOf(body, '东财涨幅榜'), 'diff', '东财涨幅榜')) {
    const ticker = tickerOf(row['f12']);
    const name = textOf(row['f14']);
    const price = numberOf(row['f2']);
    const changePct = numberOf(row['f3']);
    const turnover = numberOf(row['f6']);
    if (ticker === undefined || name === undefined) continue;
    if (price === undefined || changePct === undefined || turnover === undefined) continue;
    rows.push({ ticker, name, price, changePct, turnover });
  }
  return { rows };
}

/** 把 clist 的板块行映射成热门板块载荷；`leader` 可缺。 */
function parseHotSectors(body: Record<string, unknown>): HotSectorsPayload {
  const rows: HotSectorRow[] = [];
  for (const row of rankRowsOf(dataOf(body, '东财行业板块'), 'diff', '东财行业板块')) {
    const code = textOf(row['f12']);
    const name = textOf(row['f14']);
    const changePct = numberOf(row['f3']);
    if (code === undefined || name === undefined || changePct === undefined) continue;
    const leader = textOf(row['f128']);
    const inflow = numberOf(row['f62']);
    rows.push({
      code,
      name,
      changePct,
      ...(leader === undefined ? {} : { leader }),
      ...(inflow === undefined ? {} : { inflow }),
    });
  }
  return { rows };
}

/**
 * 涨停池的封板时间：上游给的是「时分的整数」（`92500`），不是时间戳。
 * @param value - `fbt` / `lbt`。
 * @returns `HH:MM:SS`；给不出时 undefined。
 */
function sealTimeOf(value: unknown): string | undefined {
  const number = numberOf(value);
  if (number === undefined || !Number.isInteger(number) || number < 0) return undefined;
  const text = String(number).padStart(6, '0');
  return `${text.slice(0, 2)}:${text.slice(2, 4)}:${text.slice(4, 6)}`;
}

/** 把涨停池的行映射成载荷；价格上游是「元×1000」，涨跌幅已是百分数。 */
function parseLimitUp(body: Record<string, unknown>): LimitUpPayload {
  const data = dataOf(body, '东财涨停池');
  const rows: LimitUpRow[] = [];
  for (const row of rankRowsOf(data, 'pool', '东财涨停池')) {
    const ticker = tickerOf(row['c']);
    const name = textOf(row['n']);
    const scaled = numberOf(row['p']);
    const changePct = numberOf(row['zdp']);
    if (ticker === undefined || name === undefined) continue;
    if (scaled === undefined || changePct === undefined) continue;
    // 连板数：`lbc` 是「连续几板」；只有 `zttj` 时退到它的 `ct`（N 天 M 板里的 M）。
    const tally = row['zttj'];
    const tallyBoards = typeof tally === 'object' && tally !== null
      ? numberOf((tally as Record<string, unknown>)['ct'])
      : undefined;
    const streak = numberOf(row['lbc']) ?? tallyBoards;
    // 首次封板时间；老数据里偶尔只有最后封板时间，那就退到 lbt。
    const time = sealTimeOf(row['fbt']) ?? sealTimeOf(row['lbt']);
    // 东财把行业板块名同时当作「涨停原因」；两个字段的值因此相同，语义不同。
    const industry = textOf(row['hybk']);
    rows.push({
      ticker,
      name,
      price: scaled / 1000,
      changePct,
      ...(streak === undefined ? {} : { streak }),
      ...(time === undefined ? {} : { time }),
      ...(industry === undefined ? {} : { reason: industry, industry }),
    });
  }
  return { count: countOf(data, rows.length), rows };
}

/**
 * 涨停池总数。
 *
 * `data.tc` 是东财自己的「池里一共多少只」（`pool` 只是本次 `pagesize` 那一段）；
 * 缺它时才退回 `data.total`（clist 口径），再不行才是返回行数。
 * @param data - `data` 对象。
 * @param fallback - 返回行数。
 * @returns 非负整数。
 */
function countOf(data: Record<string, unknown> | undefined, fallback: number): number {
  if (data === undefined) return fallback;
  for (const key of ['tc', 'total'] as const) {
    const total = numberOf(data[key]);
    if (total !== undefined && Number.isInteger(total) && total >= 0) return total;
  }
  return fallback;
}

/** 三个 provider 的共同声明。 */
function baseOf(
  id: string,
  title: LocalizedText,
  description: LocalizedText,
): Pick<DatasetProvider, 'id' | 'title' | 'description' | 'minIntervalMs' | 'cacheTtlMs' | 'classifyError'> {
  return {
    id,
    title,
    description,
    minIntervalMs: DATASET_MIN_INTERVAL_MS,
    cacheTtlMs: DATASET_CACHE_TTL_MS,
    classifyError: classifyFeedError,
  };
}

/** 造 dataset 的可注入面（测试用；生产用缺省值）。 */
export interface DatasetOptions {
  /** 当前毫秒；涨停池的缺省 `date` 用它算北京时间今天。 */
  readonly now?: () => number;
}

/**
 * 东财的三个榜单 dataset。
 *
 * 载荷形状见 `shared/datasets.ts`：卡片只认那三种形状，核心不认识字段。
 * @param options - 时钟（测试注入）。
 * @returns 三个 read-only provider（注册顺序无含义）。
 */
export function eastmoneyDatasetProviders(options: DatasetOptions = {}): readonly DatasetProvider[] {
  const now = options.now ?? Date.now;

  const hotStocks: DatasetProvider = {
    ...baseOf(
      HOT_STOCKS_DATASET,
      { zh: '热门股票', en: 'Hot stocks' },
      { zh: '沪深京 A 股涨幅榜', en: 'Top gainers across mainland A-shares' },
    ),
    params: { limit: { type: 'number', description: `1–${DATASET_LIMIT_MAX}，缺省 ${DEFAULT_STOCKS_LIMIT}` } },
    async read(ctx) {
      const limit = limitOf(ctx.params, DEFAULT_STOCKS_LIMIT);
      const query = `pn=1&pz=${limit}&po=1&np=1&fltt=2&invt=2&fid=f3`
        + `&fs=${FS_A_SHARES}&fields=f2,f3,f6,f12,f14`;
      const body = await getClist(ctx.port, query, '东财涨幅榜');
      return parseHotStocks(body);
    },
  };

  const hotSectors: DatasetProvider = {
    ...baseOf(
      HOT_SECTORS_DATASET,
      { zh: '热门板块', en: 'Hot sectors' },
      { zh: '行业板块涨跌与领涨股', en: 'Industry sector moves and their leaders' },
    ),
    params: { limit: { type: 'number', description: `1–${DATASET_LIMIT_MAX}，缺省 ${DEFAULT_SECTORS_LIMIT}` } },
    async read(ctx) {
      const limit = limitOf(ctx.params, DEFAULT_SECTORS_LIMIT);
      const query = `pn=1&pz=${limit}&po=1&np=1&fltt=2&invt=2&fid=f3`
        + `&fs=${FS_INDUSTRY}&fields=f3,f12,f14,f62,f128`;
      const body = await getClist(ctx.port, query, '东财行业板块');
      return parseHotSectors(body);
    },
  };

  const limitUp: DatasetProvider = {
    ...baseOf(
      LIMIT_UP_DATASET,
      { zh: '涨停聚焦', en: 'Limit-up focus' },
      { zh: '当日涨停池与连板数', en: 'Limit-up pool with streaks' },
    ),
    params: {
      limit: { type: 'number', description: `1–${DATASET_LIMIT_MAX}，缺省 ${DEFAULT_LIMIT_UP_LIMIT}` },
      date: { type: 'string', description: '交易日 YYYY-MM-DD，缺省北京时间今天' },
    },
    async read(ctx) {
      const limit = limitOf(ctx.params, DEFAULT_LIMIT_UP_LIMIT);
      const date = dateOf(ctx.params, now());
      const url = `${ZT_BASE}/getTopicZTPool?ut=${ZT_UT}&dpt=wz.ztzt&Pageindex=0`
        + `&pagesize=${limit}&sort=fbt:asc&date=${date.replaceAll('-', '')}`;
      const body = await getJson(ctx.port, url, '东财涨停池');
      return parseLimitUp(body);
    },
  };

  return [hotStocks, hotSectors, limitUp];
}

/**
 * 三张卡片的宿主元数据。
 *
 * 名字/说明/跨度与首页 seed（`dsh-invest-home` 的期望目录）一致：注册只补 seed 没有
 * 的东西（`target`），不一致会让默认布局里的卡与注册后的卡看起来是两张。
 * @returns 三个 `HomeCardRegistration`。
 */
export function eastmoneyCardRegistrations(): readonly HomeCardRegistration[] {
  return [
    {
      id: HOT_STOCKS_DATASET,
      name: { zh: '热门股票', en: 'Hot stocks' },
      description: { zh: '按涨跌幅排序的 A 股列表（附成交额）', en: 'A-shares ranked by change, with turnover' },
      defaultSpan: 2,
      dataset: { id: HOT_STOCKS_DATASET },
      target: { kind: 'detail' },
    },
    {
      id: HOT_SECTORS_DATASET,
      name: { zh: '热门板块', en: 'Hot sectors' },
      description: { zh: '板块涨幅与领涨股', en: 'Sector moves and their leaders' },
      defaultSpan: 1,
      dataset: { id: HOT_SECTORS_DATASET },
      target: { kind: 'detail' },
    },
    {
      id: LIMIT_UP_DATASET,
      name: { zh: '涨停聚焦', en: 'Limit-up focus' },
      description: { zh: '涨停池与连板梯队', en: 'Limit-up pool and streak ladder' },
      defaultSpan: 1,
      dataset: { id: LIMIT_UP_DATASET },
      target: { kind: 'detail' },
    },
  ];
}
