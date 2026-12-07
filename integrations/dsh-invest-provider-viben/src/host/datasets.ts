/**
 * Viben 的 `dataset` 面:首页「今天炒什么」卡片的社区动态流。
 *
 * 与 K 线/详情不同,这里没有标的轴也没有周期,是「某一刻的一页动态」—— 正好是
 * `DatasetProvider` 的形状(`(id, params) → JSON`,宿主按 5s 地板轮询,经同一条
 * WS 推给页面)。卡片自己解释载荷,核心不认识下面这些字段。
 *
 * 四条约定:
 * 1. **复用现有的 feed 客户端**:上游仍是 `/api/moments/feed?feed_type=latest`
 *    (`host/viben.ts`),这里只把它接到 `EgressPort` 上,不新开第二个网络源;
 * 2. **空是空,不是故障**:没有动态返回 `{ rows: [] }`,卡片的 `empty` 状态才有意义;
 * 3. **429 是限速,不是普通失败**:折成 `rate-limited`,核心据此退避;混成
 *    `upstream-error` 会让卡片每 5s 重试一次被封的接口;
 * 4. **没有就不画**:标题取正文首行(没有正文退到附件标题),点赞 0 不出现热度,
 *    没有 6 位代码就没有 chip —— 不用 0 或占位符顶替。
 *
 * 测试只用 fixture,不碰网络:上游 JSON 由 `EgressPort.fetchJson` 的替身注入。
 *
 * @module dsh-invest-provider-viben/host/datasets
 */

import type {
  DatasetProvider,
  DatasetReadContext,
  EgressPort,
  LocalizedText,
} from 'dsh-invest';
import type { HomeCardRegistration } from 'dsh-invest-home';
import {
  TODAY_CACHE_TTL_MS,
  TODAY_DATASET,
  TODAY_DEFAULT_LIMIT,
  TODAY_FEED_PAGE_MAX,
  TODAY_LIMIT_MAX,
  TODAY_LIMIT_MIN,
  TODAY_MIN_INTERVAL_MS,
  type TodayPayload,
  type TodayRow,
} from '../shared/datasets.ts';
import { PLUGIN_NAME } from '../shared/descriptor.ts';
import type { VibenFeedPayload } from '../shared/wire.ts';
import { createVibenClient, type FetchLike } from './viben.ts';

/** 本包认识的失败码;与核心 `FeedError` 的码同名同义。 */
export type DatasetFailureCode = 'rate-limited' | 'upstream-error' | 'bad-args';

/**
 * 带分类的失败。
 *
 * 核心**不导出** `FeedError` 的值(子插件不能 value-import 核心),所以这里给一个
 * 结构相同的类:`name` / `code` 与核心一致,核心的 `datasetErrorOf` 按 `.code` 认,
 * `classifyError` 再把它显式交给宿主。
 */
export class FeedError extends Error {
  readonly code: DatasetFailureCode;

  /** 非 2xx 时的 HTTP 状态;网络层失败时是 0。 */
  readonly status?: number;

  /** 网络层失败(连接/超时/代理)。只有这种失败值得换基址重试。 */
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

/** classifyError 只交核心认识的两分类;`bad-args` 交给结构化分类。 */
function classifyFeedError(error: unknown): 'rate-limited' | 'upstream-error' | undefined {
  if (!(error instanceof FeedError)) return undefined;
  return error.code === 'bad-args' ? undefined : error.code;
}

/**
 * 把 `limit` 读成 1–100 的整数;读不懂用缺省值。
 *
 * 夹在这里而不是让上游决定:上游对越界的 `limit` 会回 400,而「卡片参数写错」
 * 不该表现成「数据源坏了」。
 * @param params - dataset 参数。
 * @returns 合法行数。
 */
export function limitOf(params: Readonly<Record<string, unknown>>): number {
  const raw = params['limit'];
  if (typeof raw !== 'number' || !Number.isFinite(raw)) return TODAY_DEFAULT_LIMIT;
  return Math.min(Math.max(Math.round(raw), TODAY_LIMIT_MIN), TODAY_LIMIT_MAX);
}

/**
 * 把一页动态投影成卡片的行。
 *
 * 纯函数,便于单测:不进这里的字段(附件、评论/转发数、普通话题)卡片一律看不到。
 * @param payload - `host/viben.ts` 规范化后的动态页。
 * @param limit - 最多收几行(缺省不截)。
 * @returns 卡片行。
 */
export function todayRowsOf(payload: VibenFeedPayload, limit = Number.POSITIVE_INFINITY): TodayRow[] {
  const rows: TodayRow[] = [];
  for (const item of payload.items) {
    const lines = item.body.split(/\r?\n/).map((line) => line.trim()).filter((line) => line !== '');
    // 纯附件/纯转发的动态没有正文:退到附件标题,两者都没有就丢掉这一行。
    const title = lines[0] ?? item.attachments[0]?.title;
    if (title === undefined) continue;
    const summary = lines.length > 1 ? lines.slice(1).join('\n') : undefined;
    const tickers = item.topics.filter((topic) => /^\d{6}$/.test(topic));
    rows.push({
      id: item.id,
      title,
      ...(summary === undefined ? {} : { summary }),
      ...(tickers.length === 0 ? {} : { tickers }),
      ...(item.author.name.trim() === '' ? {} : { author: item.author.name }),
      ...(item.likeCount > 0 ? { heat: item.likeCount } : {}),
      ...(item.createdAt === '' ? {} : { createdAt: item.createdAt }),
      ...(item.href === '' ? {} : { href: item.href }),
    });
    if (rows.length >= limit) break;
  }
  return rows;
}

/**
 * 把核心的 `EgressPort` 接成 `host/viben.ts` 需要的 `fetch` 形状。
 *
 * 只填 `requestJson` 真正会读的三格:`ok` / `status` / `json()`(以及一个空的
 * `headers`,`getSetCookie` 缺席时它会自己退回 `get('set-cookie')`)。
 * `EgressPort` 没有 signal 参数,所以取消只能靠核心在返回后丢弃结果 —— 与东财的
 * dataset 同一条现状,不在这里假装支持。
 * @param port - 核心的出站口。
 * @returns 够 feed 客户端用的 fetch。
 */
function fetcherOf(port: EgressPort): FetchLike {
  return async (input, init) => {
    const result = await port.fetchJson(input, {
      ...(init?.method === undefined ? {} : { method: init.method }),
      ...(init?.headers === undefined ? {} : { headers: init.headers as Record<string, string> }),
    });
    return {
      ok: result.status >= 200 && result.status < 300,
      status: result.status,
      headers: new Headers(),
      json: async () => result.body,
    } as unknown as Response;
  };
}

/**
 * 把 feed 客户端的失败折成核心认识的分类。
 *
 * 401 不单列:卡片读的是匿名 `latest` 流,上游要 401 就是部署/路由坏了,按上游
 * 失败处理;429 单独成 `rate-limited`,让核心退避而不是每 5s 撞一次。
 * @param result - `client.fetchFeed` 的失败结果。
 * @returns 带码的失败。
 */
function feedErrorOf(result: {
  readonly code: string;
  readonly status: number;
  readonly message?: string;
}): FeedError {
  if (result.status === 429) {
    return new FeedError('rate-limited', 'Viben 动态流限速(HTTP 429)。', { status: 429 });
  }
  if (result.code === 'network') {
    return new FeedError(
      'upstream-error',
      `Viben 动态流不可达:${result.message ?? '网络错误'}`,
      { status: 0, transport: true },
    );
  }
  return new FeedError(
    'upstream-error',
    `Viben 动态流读取失败(${result.code},HTTP ${result.status})。`,
    { status: result.status },
  );
}

/** 造 dataset 的依赖。 */
export interface VibenDatasetOptions {
  /** 每次现读(配置是 volatile 的)。 */
  readonly baseUrl: () => string;
}

/**
 * 造本包的 dataset providers。
 * @param options - 基址读取器。
 * @returns 一张榜单(`viben:today`)。
 */
export function createVibenDatasetProviders(options: VibenDatasetOptions): readonly DatasetProvider[] {
  const today: DatasetProvider = {
    id: TODAY_DATASET,
    plugin: PLUGIN_NAME,
    title: { zh: '今天炒什么', en: "What's hot today" },
    description: {
      zh: '社区热议与今日话题(Viben 动态流)',
      en: "Community buzz and today's talking points (Viben feed)",
    },
    minIntervalMs: TODAY_MIN_INTERVAL_MS,
    cacheTtlMs: TODAY_CACHE_TTL_MS,
    classifyError: classifyFeedError,
    params: { limit: { type: 'number', description: `1–${TODAY_LIMIT_MAX},缺省 ${TODAY_DEFAULT_LIMIT}` } },
    async read(ctx: DatasetReadContext) {
      const limit = limitOf(ctx.params);
      const client = createVibenClient({ baseUrl: options.baseUrl, fetcher: fetcherOf(ctx.port) });
      const result = await client.fetchFeed({
        kind: 'latest',
        limit: Math.min(limit, TODAY_FEED_PAGE_MAX),
      });
      if (!result.ok) throw feedErrorOf(result);
      return { rows: todayRowsOf(result.value, limit) } satisfies TodayPayload;
    },
  };
  return [today];
}

/**
 * 首页卡片的宿主元数据。
 *
 * 名字/说明/跨度与首页 seed(`dsh-invest-home` 的期望目录)逐字一致:注册只补 seed
 * 没有的东西(`target`),不一致会让默认布局里的卡与注册后的卡看起来是两张。
 * @returns `viben:today` 的 `HomeCardRegistration`。
 */
export function vibenCardRegistrations(): readonly HomeCardRegistration[] {
  const name: LocalizedText = { zh: '今天炒什么', en: "What's hot today" };
  const description: LocalizedText = {
    zh: '社区热议与今日话题',
    en: "Community buzz and today's talking points",
  };
  return [
    {
      local: 'today',
      name,
      description,
      defaultSpan: 2,
      dataset: { id: TODAY_DATASET, params: { limit: TODAY_DEFAULT_LIMIT } },
      target: { kind: 'detail' },
    },
  ];
}
