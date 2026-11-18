/**
 * 东财的 `dataset` 面：发现页卡片要的横截面榜单。
 *
 * 与 K 线/详情不同，这些数据**没有标的轴也没有周期**，是「某一刻的一张表」——
 * 正好是 `DatasetProvider` 的形状（`(id, params) → JSON`，宿主按 5s 地板轮询、
 * 单飞、经同一条 WS 推给页面）。卡片自己解释载荷，核心不认识下面这些字段。
 *
 * 四条约定：
 * 1. **一次 `read()` 一次上游请求**，不翻页：榜单只取前 `limit` 名，多的不拉；
 * 2. **串行 + 间隔**：东财按 IP 风控（社区实测 >5 req/s 会临时封），而四个 dataset
 *    首屏是同时被读的 —— 限流必须在**本包内**做，`EgressPort` 只管单次出站；
 * 3. **空列表是空列表**：上游给空数组就返回空，不拿默认值/示例数据填；
 * 4. **结构变了要抛**：`diff`/`pool` 不是数组时抛 `upstream-error`，不返回空表
 *    假装「今天没有涨停」。
 *
 * @module dsh-invest-provider-eastmoney/host/datasets
 */

import type { DatasetProvider, DatasetReadContext, EgressPort } from 'dsh-invest';
import { CATALOG_HOSTS, CATALOG_UT } from '../shared/descriptor.ts';

/** 出站 UA。东财对无 UA 的请求会给风控，带上更稳。 */
const UA = 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 Chrome/124.0 Safari/537.36';

/** 榜单端点（与 K 线的 `push2his` 不是同一个主机）。 */
const CLIST_PATH = '/api/qt/clist/get';

/** 涨停池端点（`push2ex`，与 clist 又是不同主机）。 */
const ZT_BASE = 'https://push2ex.eastmoney.com';

/** 涨停池的公开令牌；缺它接口回 `data: null`，与「非交易日」长得一样。 */
const ZT_UT = '7eea3edcaed734bea9cbfc24409ed989';

/** 沪深京 A 股（不含 B 股、基金、指数）。 */
const FS_A_SHARES = 'm:0+t:6,m:0+t:80,m:1+t:2,m:1+t:23,m:0+t:81+s:2048';

/** 行业板块。 */
const FS_INDUSTRY = 'm:90+t:2';

/** 两次东财请求的最小间隔。比社区口径（1s）略保守。 */
export const EASTMONEY_MIN_INTERVAL_MS = 1_100;

/** `limit` 的上限：一条榜单超过 100 行在卡片里也读不完。 */
export const DATASET_LIMIT_MAX = 100;

/** dataset 的失败原因；`code` 会被 `datasetErrorOf` 折成客户端错误码。 */
export class DatasetError extends Error {
  readonly code: 'not-covered' | 'bad-args' | 'upstream-error';

  constructor(code: 'not-covered' | 'bad-args' | 'upstream-error', message: string) {
    super(message);
    this.name = 'DatasetError';
    this.code = code;
  }
}

/** 榜单的一行（上游给对象；`diff` 有时是「按下标为键的对象」）。 */
function rowsOf(value: unknown): Record<string, unknown>[] | undefined {
  if (Array.isArray(value)) {
    return value.filter((one): one is Record<string, unknown> =>
      typeof one === 'object' && one !== null && !Array.isArray(one));
  }
  if (typeof value === 'object' && value !== null) {
    // 上游偶尔把 `diff` 给成 `{ "0": {...}, "1": {...} }`；按键序就是排名序。
    return Object.values(value).filter((one): one is Record<string, unknown> =>
      typeof one === 'object' && one !== null && !Array.isArray(one));
  }
  return undefined;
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

/** 6 位数字代码。 */
function codeOf(value: unknown): string | undefined {
  const text = typeof value === 'number' ? String(value) : textOf(value);
  return text !== undefined && /^\d{6}$/.test(text) ? text : undefined;
}

/**
 * 读 `limit` 参数。
 * @param params - 调用方参数（已过 `canonicalParams`）。
 * @param fallback - 缺省值。
 * @returns 1..{@link DATASET_LIMIT_MAX} 的整数。
 */
function limitOf(params: DatasetReadContext['params'], fallback: number): number {
  const raw = params['limit'];
  if (raw === undefined) return fallback;
  if (typeof raw !== 'number' || !Number.isInteger(raw) || raw < 1 || raw > DATASET_LIMIT_MAX) {
    throw new DatasetError('bad-args', `limit 必须是 1–${DATASET_LIMIT_MAX} 的整数。`);
  }
  return raw;
}

/** 北京时间的今天（`YYYY-MM-DD`）；公告/榜单类接口按交易所时区算「今天」。 */
export function shanghaiToday(now: number = Date.now()): string {
  return new Date(now + 8 * 60 * 60 * 1000).toISOString().slice(0, 10);
}

/**
 * 读 `date` 参数（涨停池用）。
 * @param params - 调用方参数。
 * @param now - 当前时刻（测试注入）。
 * @returns `YYYY-MM-DD`。
 */
function dateOf(params: DatasetReadContext['params'], now: number): string {
  const raw = params['date'];
  if (raw === undefined) return shanghaiToday(now);
  if (typeof raw !== 'string' || !/^\d{4}-\d{2}-\d{2}$/.test(raw)) {
    throw new DatasetError('bad-args', 'date 必须是 YYYY-MM-DD。');
  }
  return raw;
}

/** 一份「串行 + 最小间隔」的闸；一个 provider 实例内共享（四个 dataset 共用一条队）。 */
export interface ReadGate {
  run<T>(task: () => Promise<T>): Promise<T>;
}

/**
 * 造一个串行闸。
 * @param now - 当前毫秒（测试注入）。
 * @param sleep - 等待（测试注入）。
 * @param minIntervalMs - 相邻两次开始的最小间隔。
 * @returns 闸。
 */
export function createReadGate(
  now: () => number,
  sleep: (ms: number) => Promise<void>,
  minIntervalMs: number = EASTMONEY_MIN_INTERVAL_MS,
): ReadGate {
  let tail: Promise<unknown> = Promise.resolve();
  let last = Number.NEGATIVE_INFINITY;
  return {
    run<T>(task: () => Promise<T>): Promise<T> {
      const started = tail.then(async () => {
        const wait = last + minIntervalMs - now();
        if (wait > 0) await sleep(wait);
        last = now();
        return task();
      });
      // 前一次的失败不能卡住后一次：队尾永远接住异常。
      tail = started.then(() => undefined, () => undefined);
      return started;
    },
  };
}

/** 读一份 JSON，把 HTTP/网络失败折成 `DatasetError`。 */
async function getJson(
  port: EgressPort,
  url: string,
  what: string,
): Promise<Record<string, unknown>> {
  let response: { readonly status: number; readonly body: unknown };
  try {
    response = await port.fetchJson(url, { headers: { 'user-agent': UA, referer: 'https://quote.eastmoney.com/' } });
  } catch (error) {
    throw new DatasetError('upstream-error', `${what}请求失败：${error instanceof Error ? error.message : String(error)}`);
  }
  if (response.status < 200 || response.status >= 300) {
    throw new DatasetError('upstream-error', `${what}返回 HTTP ${response.status}。`);
  }
  if (typeof response.body !== 'object' || response.body === null || Array.isArray(response.body)) {
    throw new DatasetError('upstream-error', `${what}返回的不是 JSON 对象。`);
  }
  return response.body as Record<string, unknown>;
}

/**
 * 按主机顺序试 `clist`：主站的连接在部分网络下会直接失败，镜像回同一份数据。
 *
 * 只有**网络层/HTTP 层**失败才换下一台；拿到 200 但结构不对立刻抛 —— 那说明
 * 接口变了，换主机也是同一份坏响应。
 */
async function getClist(
  port: EgressPort,
  query: string,
  what: string,
): Promise<{ diff: Record<string, unknown>[]; total?: number }> {
  let lastError: DatasetError | undefined;
  for (const host of CATALOG_HOSTS) {
    const body = await getJson(port, `${host}${CLIST_PATH}?${query}&ut=${CATALOG_UT}`, what)
      .catch((error: unknown) => {
        lastError = error instanceof DatasetError ? error : new DatasetError('upstream-error', String(error));
        return undefined;
      });
    if (body === undefined) continue;
    const data = body['data'];
    if (data === null || data === undefined) {
      // 200 + data:null：东财用它表示「这一组参数没有数据」。
      throw new DatasetError('not-covered', `${what}没有数据（接口返回 data:null）。`);
    }
    if (typeof data !== 'object' || Array.isArray(data)) {
      throw new DatasetError('upstream-error', `${what}的 data 不是对象，接口可能已变。`);
    }
    const record = data as Record<string, unknown>;
    const diff = rowsOf(record['diff']);
    if (diff === undefined) {
      throw new DatasetError('upstream-error', `${what}的 diff 不是数组，接口可能已变。`);
    }
    const total = numberOf(record['total']);
    return total === undefined ? { diff } : { diff, total };
  }
  throw lastError ?? new DatasetError('upstream-error', `${what}没有可用主机。`);
}

/** 一个榜单行 → 卡片字段；代码/名称缺一个就丢掉这一行。 */
interface RankRow {
  readonly ticker: string;
  readonly name: string;
  readonly price?: number;
  readonly changePct?: number;
  readonly turnoverRate?: number;
  readonly amount?: number;
}

/**
 * 解析 clist 的 `f2/f3/f6/f8/f12/f14`（行情榜）。
 * @param diff - `data.diff`。
 * @returns 卡片行（保持上游顺序）。
 */
export function parseQuoteRank(diff: readonly Record<string, unknown>[]): RankRow[] {
  const rows: RankRow[] = [];
  for (const row of diff) {
    const ticker = codeOf(row['f12']);
    const name = textOf(row['f14']);
    if (ticker === undefined || name === undefined) continue;
    const price = numberOf(row['f2']);
    const changePct = numberOf(row['f3']);
    const amount = numberOf(row['f6']);
    const turnoverRate = numberOf(row['f8']);
    rows.push({
      ticker,
      name,
      ...(price === undefined ? {} : { price }),
      ...(changePct === undefined ? {} : { changePct }),
      ...(turnoverRate === undefined ? {} : { turnoverRate }),
      ...(amount === undefined ? {} : { amount }),
    });
  }
  return rows;
}

/** 一个板块行。 */
interface SectorRow {
  readonly code: string;
  readonly name: string;
  readonly changePct?: number;
  readonly upCount?: number;
  readonly downCount?: number;
  readonly leader?: string;
  readonly leaderChangePct?: number;
  readonly amount?: number;
}

/**
 * 解析行业板块（`m:90`）。
 * @param diff - `data.diff`。
 * @returns 卡片行。
 */
export function parseSectorRank(diff: readonly Record<string, unknown>[]): SectorRow[] {
  const rows: SectorRow[] = [];
  for (const row of diff) {
    const code = textOf(row['f12']);
    const name = textOf(row['f14']);
    if (code === undefined || name === undefined) continue;
    const changePct = numberOf(row['f3']);
    const upCount = numberOf(row['f104']);
    const downCount = numberOf(row['f105']);
    const leader = textOf(row['f128']);
    const leaderChangePct = numberOf(row['f136']);
    const amount = numberOf(row['f6']);
    rows.push({
      code,
      name,
      ...(changePct === undefined ? {} : { changePct }),
      ...(upCount === undefined ? {} : { upCount }),
      ...(downCount === undefined ? {} : { downCount }),
      ...(leader === undefined ? {} : { leader }),
      ...(leaderChangePct === undefined ? {} : { leaderChangePct }),
      ...(amount === undefined ? {} : { amount }),
    });
  }
  return rows;
}

/** 涨停池的一行（上游的字段名是压缩过的，映射只在这个文件里）。 */
interface LimitUpRow {
  readonly ticker: string;
  readonly name: string;
  readonly price?: number;
  readonly changePct?: number;
  readonly limitDays?: number;
  readonly stat?: string;
  readonly firstSeal?: string;
  readonly lastSeal?: string;
  readonly sealFund?: number;
  readonly breakTimes?: number;
  readonly industry?: string;
  readonly amount?: number;
  readonly floatCap?: number;
  readonly turnoverRate?: number;
}

/** `92500` → `09:25:00`。上游给的是「时分的整数」，不是时间戳。 */
function sealTimeOf(value: unknown): string | undefined {
  const number = numberOf(value);
  if (number === undefined || !Number.isInteger(number) || number < 0) return undefined;
  const text = String(number).padStart(6, '0');
  return `${text.slice(0, 2)}:${text.slice(2, 4)}:${text.slice(4, 6)}`;
}

/**
 * 解析涨停池。
 *
 * 价格字段上游给的是「元 × 1000」（`p`），**必须除**；`zdp` 已经是百分数，
 * 不能再除 —— 两列单位不同是这里最容易看错的地方。
 * @param pool - `data.pool`。
 * @returns 卡片行。
 */
export function parseLimitUp(pool: readonly Record<string, unknown>[]): LimitUpRow[] {
  const rows: LimitUpRow[] = [];
  for (const row of pool) {
    const ticker = codeOf(row['c']);
    const name = textOf(row['n']);
    if (ticker === undefined || name === undefined) continue;
    const scaled = numberOf(row['p']);
    const price = scaled === undefined ? undefined : scaled / 1000;
    const changePct = numberOf(row['zdp']);
    const limitDays = numberOf(row['lbc']);
    const tally = row['zttj'];
    const days = typeof tally === 'object' && tally !== null ? numberOf((tally as Record<string, unknown>)['days']) : undefined;
    const boards = typeof tally === 'object' && tally !== null ? numberOf((tally as Record<string, unknown>)['ct']) : undefined;
    const stat = days === undefined || boards === undefined ? undefined : `${days}天${boards}板`;
    const firstSeal = sealTimeOf(row['fbt']);
    const lastSeal = sealTimeOf(row['lbt']);
    const sealFund = numberOf(row['fund']);
    const breakTimes = numberOf(row['zbc']);
    const industry = textOf(row['hybk']);
    const amount = numberOf(row['amount']);
    const floatCap = numberOf(row['ltsz']);
    const turnoverRate = numberOf(row['hs']);
    rows.push({
      ticker,
      name,
      ...(price === undefined ? {} : { price }),
      ...(changePct === undefined ? {} : { changePct }),
      ...(limitDays === undefined ? {} : { limitDays }),
      ...(stat === undefined ? {} : { stat }),
      ...(firstSeal === undefined ? {} : { firstSeal }),
      ...(lastSeal === undefined ? {} : { lastSeal }),
      ...(sealFund === undefined ? {} : { sealFund }),
      ...(breakTimes === undefined ? {} : { breakTimes }),
      ...(industry === undefined ? {} : { industry }),
      ...(amount === undefined ? {} : { amount }),
      ...(floatCap === undefined ? {} : { floatCap }),
      ...(turnoverRate === undefined ? {} : { turnoverRate }),
    });
  }
  return rows;
}

/** 单个股票的资金流行。 */
interface FlowRow {
  readonly ticker: string;
  readonly name: string;
  readonly price?: number;
  readonly changePct?: number;
  readonly mainNet?: number;
  readonly mainPct?: number;
}

/**
 * 解析主力净流入榜（`f62` 净额、`f184` 净占比）。
 * @param diff - `data.diff`。
 * @returns 卡片行。
 */
export function parseFlowRank(diff: readonly Record<string, unknown>[]): FlowRow[] {
  const rows: FlowRow[] = [];
  for (const row of diff) {
    const ticker = codeOf(row['f12']);
    const name = textOf(row['f14']);
    if (ticker === undefined || name === undefined) continue;
    const price = numberOf(row['f2']);
    const changePct = numberOf(row['f3']);
    const mainNet = numberOf(row['f62']);
    const mainPct = numberOf(row['f184']);
    rows.push({
      ticker,
      name,
      ...(price === undefined ? {} : { price }),
      ...(changePct === undefined ? {} : { changePct }),
      ...(mainNet === undefined ? {} : { mainNet }),
      ...(mainPct === undefined ? {} : { mainPct }),
    });
  }
  return rows;
}

/** 造 dataset 的可注入面（测试用；生产用缺省值）。 */
export interface DatasetOptions {
  /** 当前毫秒。 */
  readonly now?: () => number;
  /** 等待；限流用。 */
  readonly sleep?: (ms: number) => Promise<void>;
  /** 相邻两次请求的最小间隔。 */
  readonly minIntervalMs?: number;
}

/** 缺省等待。 */
function defaultSleep(ms: number): Promise<void> {
  return new Promise((resolve) => { setTimeout(resolve, ms); });
}

/**
 * 东财的四个榜单 dataset。
 *
 * 载荷形状（卡片自己解释，核心不认识）：
 * - `eastmoney:hot-stocks` → `{ items: [{ ticker, name, price?, changePct?, turnoverRate?, amount? }] }`
 * - `eastmoney:hot-sectors` → `{ items: [{ code, name, changePct?, upCount?, downCount?, leader?, leaderChangePct?, amount? }] }`
 * - `eastmoney:limit-up` → `{ date, items: [{ ticker, name, price?, changePct?, limitDays?, stat?, firstSeal?, lastSeal?, sealFund?, breakTimes?, industry?, amount?, floatCap?, turnoverRate? }] }`
 * - `eastmoney:capital-flow` → `{ items: [{ ticker, name, price?, changePct?, mainNet?, mainPct? }] }`
 *
 * 四个共用一个串行闸：首屏会同时读它们，东财按 IP 风控。
 * @param options - 时钟/等待/间隔（测试注入）。
 * @returns 四个 dataset（注册顺序即优先级，无含义）。
 */
export function eastmoneyDatasets(options: DatasetOptions = {}): readonly DatasetProvider[] {
  const now = options.now ?? Date.now;
  const gate = createReadGate(now, options.sleep ?? defaultSleep, options.minIntervalMs);

  const hotStocks: DatasetProvider = {
    id: 'eastmoney:hot-stocks',
    title: { zh: '热门股票', en: 'Hot stocks' },
    description: { zh: '沪深京涨幅榜', en: 'Top gainers across mainland A-shares' },
    params: { limit: { type: 'number', description: `1–${DATASET_LIMIT_MAX}，缺省 20` } },
    async read(ctx) {
      const limit = limitOf(ctx.params, 20);
      const query = `pn=1&pz=${limit}&po=1&np=1&fltt=2&invt=2&fid=f3&fs=${FS_A_SHARES}`
        + '&fields=f2,f3,f6,f8,f12,f14';
      const { diff } = await gate.run(() => getClist(ctx.port, query, '东财涨幅榜'));
      return { items: parseQuoteRank(diff) };
    },
  };

  const hotSectors: DatasetProvider = {
    id: 'eastmoney:hot-sectors',
    title: { zh: '热门板块', en: 'Hot sectors' },
    description: { zh: '行业板块涨跌与领涨股', en: 'Industry sectors with leaders' },
    params: { limit: { type: 'number', description: `1–${DATASET_LIMIT_MAX}，缺省 12` } },
    async read(ctx) {
      const limit = limitOf(ctx.params, 12);
      const query = `pn=1&pz=${limit}&po=1&np=1&fltt=2&invt=2&fid=f3&fs=${FS_INDUSTRY}`
        + '&fields=f3,f6,f12,f14,f104,f105,f128,f136';
      const { diff } = await gate.run(() => getClist(ctx.port, query, '东财行业板块'));
      return { items: parseSectorRank(diff) };
    },
  };

  const limitUp: DatasetProvider = {
    id: 'eastmoney:limit-up',
    title: { zh: '涨停聚焦', en: 'Limit-up focus' },
    description: { zh: '当日涨停池：连板数与封单', en: 'Limit-up pool with streak and sealed funds' },
    params: {
      limit: { type: 'number', description: `1–${DATASET_LIMIT_MAX}，缺省 20` },
      date: { type: 'string', description: '交易日 YYYY-MM-DD，缺省北京时间今天' },
    },
    async read(ctx) {
      const limit = limitOf(ctx.params, 20);
      const date = dateOf(ctx.params, now());
      const ymd = date.replaceAll('-', '');
      const url = `${ZT_BASE}/getTopicZTPool?ut=${ZT_UT}&dpt=wz.ztzt&Pageindex=0&pagesize=${limit}`
        + `&sort=fbt:asc&date=${ymd}`;
      const body = await gate.run(() => getJson(ctx.port, url, '东财涨停池'));
      const data = body['data'];
      if (data === null || data === undefined) {
        // 非交易日 / 参数错时东财回 data:null —— 这是「没有」，不是故障。
        throw new DatasetError('not-covered', `${date} 没有涨停池（非交易日或尚未发布）。`);
      }
      if (typeof data !== 'object' || Array.isArray(data)) {
        throw new DatasetError('upstream-error', '东财涨停池的 data 不是对象，接口可能已变。');
      }
      const pool = rowsOf((data as Record<string, unknown>)['pool']);
      if (pool === undefined) {
        throw new DatasetError('upstream-error', '东财涨停池的 pool 不是数组，接口可能已变。');
      }
      return { date, items: parseLimitUp(pool) };
    },
  };

  const capitalFlow: DatasetProvider = {
    id: 'eastmoney:capital-flow',
    title: { zh: '暗盘资金', en: 'Capital flow' },
    description: { zh: '主力净流入榜（当日）', en: 'Main-force net inflow ranking (today)' },
    params: { limit: { type: 'number', description: `1–${DATASET_LIMIT_MAX}，缺省 20` } },
    async read(ctx) {
      const limit = limitOf(ctx.params, 20);
      const query = `pn=1&pz=${limit}&po=1&np=1&fltt=2&invt=2&fid=f62&fs=${FS_A_SHARES}`
        + '&fields=f2,f3,f12,f14,f62,f184';
      const { diff } = await gate.run(() => getClist(ctx.port, query, '东财主力净流入榜'));
      return { items: parseFlowRank(diff) };
    },
  };

  return [hotStocks, hotSectors, limitUp, capitalFlow];
}
