/**
 * `/dsh-invest/lake/*` 控制面。
 *
 * 只做参数校验/归一/转发：三个业务入口（static / latest / follow）把 body 折成一条
 * **不可变** Intent；暂停 / 重试 / 延长 / 删除各自写独立事实，Intent 本身永不原地改。
 * `all` / `rank` 的标的解析是注入的（`resolveSeries`），路由不猜标的；序列行也是注入的
 * （`seriesForIntent`），所以读接口在 Task 13 接上真解析器前就能跑。
 *
 * 所有写接口先过只读门（`409 lake-read-only`），响应带统一信封
 * `{readOnly, writerPid, revision, generatedAt}`；错误仍走扁平 `{code, message}`，
 * 与既有 `/dsh-invest/*` 一致。
 *
 * @module dsh-invest/host/lake/routes
 */

import { sendError, sendJson, readBody, type HttpRequestLike, type HttpResponseLike } from './http.ts';
import { blockedWindows, type AttemptEvent } from './attempts.ts';
import { completionOf, type CompletionsFile } from './completions.ts';
import { INTENT_MAX_SERIES, INTENT_MAX_SYMBOLS, type Intent, type IntentsFile, type Selector, type Target } from './intents.ts';
import type { Market } from './market.ts';
import { projectIntent, type IntentView, type SeriesView } from './projections.ts';
import type { SuppressionScope, SuppressionsFile } from './suppressions.ts';
import { DATA_KINDS, TIMEFRAMES, type DataKind, type LakeCache, type SeriesKey, type SeriesSummary, type Timeframe } from './types.ts';
import type { ScopeFile } from './scope.ts';
import { lakeStats } from '../feed/lake-stats.ts';
import { ScopeConflictError } from './scope.ts';
import type { SyncStatus } from './sync.ts';
import type { VenueRegistry } from './venues/registry.ts';

const BODY_LIMIT = 256 * 1024;

/** Intent 存储（建/删是命令，暂停/完成/尝试各是独立事实）。 */
export interface IntentStore {
  read(): Promise<IntentsFile>;
  create(
    input: Omit<Intent, 'id' | 'createdAt'>,
    now: number,
  ): Promise<{ intent: Intent; revision: number }>;
  remove(intentId: string): Promise<{ removed: boolean; revision: number }>;
}

/** 暂停事实存储。 */
export interface SuppressionStore {
  read(): Promise<SuppressionsFile>;
  set(scope: SuppressionScope, paused: boolean, now: number): Promise<SuppressionsFile>;
  removeIntent(intentId: string): Promise<SuppressionsFile>;
}

/** 完成事实存储。 */
export interface CompletionStore {
  read(): Promise<CompletionsFile>;
  remove(intentId: string): Promise<CompletionsFile>;
}

/** 尝试日志：追加式，只读与 retry 两种入口。 */
export interface AttemptStore {
  read(): Promise<readonly AttemptEvent[]>;
  retry(intentId: string, at: number): Promise<void>;
}

/** 路由依赖。 */
export interface LakeRouteDeps {
  readonly root: string;
  readonly cache: LakeCache;
  readonly registry: VenueRegistry;
  readonly syncer: {
    status(venue?: string, marketType?: string): SyncStatus;
    pause(venue?: string): void;
    resume(venue?: string): void;
    enqueue(request: { seriesIds: readonly string[]; from: number; to: number }): number;
    cancel(id: number): boolean;
  };
  /** 写入口的只读判定：另一个实例持有写锁时必须回 409，而不是假装写下。 */
  readOnly(): boolean;
  /** 写锁持有者的 pid；只读实例没有（信封里写 null）。 */
  writerPid(): number | undefined;
  now(): number;
  /** `venue:marketType` → 市场；未注册返回 `undefined`（投影据此说 venue-unavailable）。 */
  market(venue: string, marketType: string): Market | undefined;
  /**
   * 服务端解析 `selector.all` / `rank`（`list` 由路由直接取清单）。
   *
   * 解析不了（市场没注册、目录取不到）就抛：路由把它折成 400，而不是替用户编一个空集。
   */
  resolveSeries(request: {
    readonly venue: string;
    readonly marketType: string;
    readonly selector: SelectorInput;
  }): Promise<readonly string[]>;
  /**
   * 一条 Intent 的目标序列行（覆盖/进度的事实来源）。
   *
   * Task 13 接真正的序列解析器；本任务（控制面）只要求它存在，测试可以给假实现。
   */
  seriesForIntent(intent: Intent): Promise<readonly SeriesView[]>;
  readonly intents: IntentStore;
  readonly suppressions: SuppressionStore;
  readonly completions: CompletionStore;
  readonly attempts: AttemptStore;
  readonly scheduler: { tick(): Promise<void> };
  /** 读即订阅:记一次「这条序列被读过」(见 auto-subscribe.ts)。 */
  touch(key: SeriesKey, sinceMs: number): Promise<void>;
  /** 淘汰十分钟没读的自动订阅(同步周期里跑)。 */
  sweep(): Promise<void>;
  /** 当前自动订阅的序列(诊断)。 */
  autoKeys(): readonly SeriesKey[];
  readScope(): Promise<ScopeFile>;
  writeScope(scope: ScopeFile, expectedRevision?: number): Promise<ScopeFile>;
  rebuildCache(): Promise<void>;
  listSeries(query: { venue?: string; symbol?: string }): Promise<SeriesSummary[]>;
}

/** 建 Intent 时 body 里 `selector` 的三种形态（解析后落盘成 `Selector`）。 */
export type SelectorInput =
  | { readonly kind: 'list'; readonly symbols: readonly string[] }
  | { readonly kind: 'all' }
  | { readonly kind: 'rank'; readonly rank: number };

function queryOf(url: string | undefined): URLSearchParams {
  const index = (url ?? '').indexOf('?');
  return new URLSearchParams(index < 0 ? '' : (url ?? '').slice(index + 1));
}

function jsonOf(raw: string): Record<string, unknown> | undefined {
  try {
    const value = JSON.parse(raw) as unknown;
    return typeof value === 'object' && value !== null ? value as Record<string, unknown> : undefined;
  } catch {
    return undefined;
  }
}

function messageOf(error: unknown): string {
  return error instanceof Error ? error.message : String(error);
}

/** 控制面统一信封：读接口与写接口都说清「谁在写、版本多少、什么时候生成」。 */
interface Envelope {
  readonly readOnly: boolean;
  readonly writerPid: number | null;
  readonly revision: number;
  readonly generatedAt: number;
}

function envelopeOf(deps: LakeRouteDeps, revision: number): Envelope {
  return {
    readOnly: deps.readOnly(),
    writerPid: deps.writerPid() ?? null,
    revision,
    generatedAt: deps.now(),
  };
}

/** 只读实例：任何写入口都回 409，且错误码固定（前端只认这一个码）。 */
function readOnlyGuard(deps: LakeRouteDeps, res: HttpResponseLike): boolean {
  if (!deps.readOnly()) return false;
  sendError(res, 409, 'lake-read-only', '行情湖以只读模式打开（另一个实例正在写），不能修改下载意图。');
  return true;
}

async function bodyOf(req: HttpRequestLike, res: HttpResponseLike): Promise<Record<string, unknown> | undefined> {
  const raw = await readBody(req, BODY_LIMIT);
  if (raw === undefined) {
    sendError(res, 413, 'payload-too-large', '请求体超过 256 KB。');
    return undefined;
  }
  const body = jsonOf(raw);
  if (body === undefined) {
    sendError(res, 400, 'bad-json', '请求体不是 JSON 对象。');
    return undefined;
  }
  return body;
}

function integerOf(raw: unknown): number | undefined {
  return typeof raw === 'number' && Number.isFinite(raw) && Number.isInteger(raw) ? raw : undefined;
}

/** 两个取值集合是否相同（`kinds` / `tfs` 的顺序不是语义）。 */
function sameSet<T>(left: readonly T[], right: readonly T[]): boolean {
  if (left.length !== right.length) return false;
  const values = new Set<T>(left);
  return right.every((value) => values.has(value));
}

function kindsOf(raw: unknown): readonly DataKind[] | undefined {
  if (!Array.isArray(raw) || raw.length === 0) return undefined;
  if (!raw.every((value) => typeof value === 'string' && (DATA_KINDS as readonly string[]).includes(value))) {
    return undefined;
  }
  return [...new Set(raw as DataKind[])];
}

function tfsOf(raw: unknown): readonly Timeframe[] | undefined {
  if (!Array.isArray(raw) || raw.length === 0) return undefined;
  if (!raw.every((value) => typeof value === 'string' && (TIMEFRAMES as readonly string[]).includes(value))) {
    return undefined;
  }
  return [...new Set(raw as Timeframe[])];
}

function selectorInputOf(raw: unknown): SelectorInput | undefined {
  if (typeof raw !== 'object' || raw === null || Array.isArray(raw)) return undefined;
  const record = raw as Record<string, unknown>;
  const kind = record['kind'];
  if (kind === 'list') {
    const symbols = record['symbols'];
    if (!Array.isArray(symbols) || symbols.length === 0) return undefined;
    if (symbols.some((symbol) => typeof symbol !== 'string' || symbol === '')) return undefined;
    return { kind: 'list', symbols: [...new Set(symbols as string[])] };
  }
  if (kind === 'all') return { kind: 'all' };
  if (kind === 'rank') {
    const rank = integerOf(record['rank']);
    if (rank === undefined || rank <= 0) return undefined;
    return { kind: 'rank', rank };
  }
  return undefined;
}

function safeDecode(segment: string): string {
  try {
    return decodeURIComponent(segment);
  } catch {
    return segment;
  }
}

/** 该 Intent 最近一次 retry 的时刻；与 `work.ts` / `scheduler.ts` 同口径。 */
function latestRetryOf(attempts: readonly AttemptEvent[], intentId: string): number {
  let latest = 0;
  for (const event of attempts) {
    if (event.type === 'retry' && event.intentId === intentId && event.at > latest) latest = event.at;
  }
  return latest;
}

/**
 * 给序列行填 `blockedBy`：这条序列在本 Intent **自己的**目标窗口上是否已被挡死。
 *
 * 粒度必须是 Intent（见 `projections.ts` 的说明）：同一条序列对别的 Intent 可用、
 * 对本 Intent 不可用是常态。开放终点（latest/follow）用 `MAX_SAFE_INTEGER` 当上界 ——
 * 下一 tick 的终点会往后走，把当前终点当上界会漏掉刚被 fatal 钉死的那一段。
 */
function withBlockedBy(
  intent: Intent,
  rows: readonly SeriesView[],
  attempts: readonly AttemptEvent[],
): readonly SeriesView[] {
  const sinceRetry = latestRetryOf(attempts, intent.id);
  const windowTo = intent.target.kind === 'range' ? intent.target.to : Number.MAX_SAFE_INTEGER;
  return rows.map((row) => {
    const blocked = blockedWindows(attempts, row.seriesId, sinceRetry)
      .some(([from, to]) => to >= intent.target.from && from <= windowTo);
    if (!blocked) return row;
    return { ...row, blockedBy: [...new Set([...(row.blockedBy ?? []), intent.id])] };
  });
}

/**
 * 只保留 Intent 仍在盘上的 intent 作用域暂停与完成事实。
 *
 * 删除 Intent 与并发写入之间有一条窄缝：清完事实之后，另一个请求仍可能给刚删掉的 id
 * 写一条暂停/完成。读侧不把这些孤儿当事实（否则 UI 会显示一个不存在的 Intent），
 * 写侧也不能因为「读不到 Intent」就拒绝暂停 —— 暂停的合法对象不止 Intent。
 */
function withoutOrphans(
  intents: readonly Intent[],
  suppressions: SuppressionsFile,
  completions: CompletionsFile,
): { suppressions: SuppressionsFile; completions: CompletionsFile } {
  const ids = new Set(intents.map((intent) => intent.id));
  return {
    suppressions: {
      version: 1,
      items: suppressions.items.filter(
        (item) => item.scope.kind !== 'intent' || ids.has(item.scope.intentId),
      ),
    },
    completions: {
      version: 1,
      items: Object.fromEntries(
        Object.entries(completions.items).filter(([id]) => ids.has(id)),
      ),
    },
  };
}

/**
 * 把一组 Intent 投成 wire 视图（一次读齐三份事实，避免 N 条 Intent 读 N 遍盘）。
 *
 * `seriesForIntent` 是注入的：Task 12 的控制面不需要真的读 parquet，Task 13 才接
 * 序列解析器。市场查不到时投影自己会报 `blocked(venue-unavailable)`。
 */
async function viewsOf(
  deps: LakeRouteDeps,
  intents: readonly Intent[],
  now: number,
): Promise<IntentView[]> {
  const [suppressions, completions, attempts] = await Promise.all([
    deps.suppressions.read(),
    deps.completions.read(),
    deps.attempts.read(),
  ]);
  const active = withoutOrphans(intents, suppressions, completions);
  const views: IntentView[] = [];
  for (const intent of intents) {
    const rows = withBlockedBy(intent, await deps.seriesForIntent(intent), attempts);
    views.push(projectIntent({
      intent,
      series: rows,
      market: deps.market(intent.venue, intent.marketType),
      suppressions: active.suppressions,
      completion: completionOf(active.completions, intent.id),
      now,
    }));
  }
  return views;
}

/** 建完/改完回一条完整的视图，而不是只回 id —— 前端要拿它直接画状态。 */
async function replyIntent(
  res: HttpResponseLike,
  deps: LakeRouteDeps,
  revision: number,
  intent: Intent,
  now: number,
): Promise<void> {
  const views = await viewsOf(deps, [intent], now);
  sendJson(res, 202, { ...envelopeOf(deps, revision), intent: views[0] });
}

/**
 * 三个业务入口共用的建 Intent 流程。
 *
 * 路由只做校验/归一/转发：selector 的 `all` / `rank` 必须由调用点解析（`resolveSeries`），
 * 这里**不**猜标的。`to` 的语义由 action 决定：range 必须有、latest/follow 必须没有。
 */
async function handleCreate(
  req: HttpRequestLike,
  res: HttpResponseLike,
  action: 'static' | 'latest' | 'follow',
  deps: LakeRouteDeps,
): Promise<void> {
  if (readOnlyGuard(deps, res)) return;
  const body = await bodyOf(req, res);
  if (body === undefined) return;
  const now = deps.now();

  /*
   * 幂等重放必须在 selector 解析与上限之前：客户端重试时带上的 body 可能已经过期
   * （目录不可用、上限收紧），这时该返回原来那条 Intent，而不是一个 400。
   * 与 `createIntent` 的口径一致（它也是在输入校验之前命中的）。
   */
  const requestId = body['requestId'];
  if (requestId !== undefined && (typeof requestId !== 'string' || requestId === '')) {
    sendError(res, 400, 'bad-request', 'requestId 必须是非空字符串。');
    return;
  }
  if (typeof requestId === 'string') {
    const file = await deps.intents.read();
    const existing = file.intents.find((intent) => intent.requestId === requestId);
    if (existing !== undefined) {
      await replyIntent(res, deps, file.revision, existing, now);
      return;
    }
  }

  const venue = body['venue'];
  if (typeof venue !== 'string' || venue === '') {
    sendError(res, 400, 'bad-request', 'venue 必须是非空字符串。');
    return;
  }
  const marketType = body['marketType'];
  if (typeof marketType !== 'string' || marketType === '') {
    sendError(res, 400, 'bad-request', 'marketType 必须是非空字符串。');
    return;
  }
  const from = integerOf(body['from']);
  if (from === undefined) {
    sendError(res, 400, 'bad-request', 'from 必须是整数毫秒。');
    return;
  }
  if (from > now) {
    sendError(res, 400, 'bad-request', 'from 不能晚于现在。');
    return;
  }
  const rawTo = body['to'];
  let target: Target;
  if (action === 'static') {
    const to = integerOf(rawTo);
    if (to === undefined) {
      sendError(res, 400, 'bad-target', 'static 下载必须带整数毫秒 to。');
      return;
    }
    if (to < from) {
      sendError(res, 400, 'bad-target', 'to 必须不早于 from。');
      return;
    }
    if (to > now) {
      sendError(res, 400, 'bad-target', 'static 下载的 to 不能晚于现在（要追最新请用 latest/subscriptions）。');
      return;
    }
    target = { kind: 'range', from, to };
  } else {
    if (rawTo !== undefined) {
      sendError(res, 400, 'bad-target', `${action} 不接受 to（latest/follow 的终点由调度器算）。`);
      return;
    }
    target = { kind: action === 'latest' ? 'latest' : 'follow', from };
  }

  const kinds = kindsOf(body['kinds']);
  if (kinds === undefined) {
    sendError(res, 400, 'bad-request', 'kinds 必须是非空的已知行情族数组。');
    return;
  }
  const tfs = tfsOf(body['tfs']);
  if (tfs === undefined) {
    sendError(res, 400, 'bad-request', 'tfs 必须是非空的已知周期数组。');
    return;
  }
  const requested = selectorInputOf(body['selector']);
  if (requested === undefined) {
    sendError(res, 400, 'bad-selector', 'selector 必须是 {kind:"list",symbols} / {kind:"all"} / {kind:"rank",rank}。');
    return;
  }
  let symbols: readonly string[];
  if (requested.kind === 'list') {
    symbols = requested.symbols;
  } else {
    try {
      symbols = await deps.resolveSeries({ venue, marketType, selector: requested });
    } catch (error) {
      sendError(res, 400, 'bad-selector', `标的解析失败：${messageOf(error)}`);
      return;
    }
  }
  const unique = [...new Set(symbols)];
  if (unique.length === 0) {
    sendError(res, 400, 'empty-selection', 'selector 解析后没有任何标的。');
    return;
  }
  if (unique.length > INTENT_MAX_SYMBOLS) {
    sendError(res, 400, 'too-many-symbols', `一个 Intent 最多 ${INTENT_MAX_SYMBOLS} 个标的（收到 ${unique.length}）。`);
    return;
  }
  if (unique.length * kinds.length * tfs.length > INTENT_MAX_SERIES) {
    sendError(res, 400, 'too-many-series', `一个 Intent 最多 ${INTENT_MAX_SERIES} 条序列（收到 ${unique.length * kinds.length * tfs.length}）。`);
    return;
  }

  const frozen = action !== 'follow' || requested.kind === 'list';
  const selector: Selector = {
    kind: requested.kind,
    symbols: unique,
    ...(requested.kind === 'rank' ? { rank: requested.rank } : {}),
    frozen,
    resolvedAt: now,
  };
  let created: { intent: Intent; revision: number };
  try {
    created = await deps.intents.create({
      ...(typeof requestId === 'string' ? { requestId } : {}),
      venue,
      marketType,
      target,
      selector,
      kinds,
      tfs,
    }, now);
  } catch (error) {
    sendError(res, 400, 'bad-intent', messageOf(error));
    return;
  }
  await replyIntent(res, deps, created.revision, created.intent, now);
}

/**
 * 处理一个 `/lake/*` 请求。
 * @returns 是否已处理；未匹配返回 `false`（上层 404）。
 */
export async function handleLakeRoute(
  req: HttpRequestLike,
  res: HttpResponseLike,
  route: string,
  deps: LakeRouteDeps,
): Promise<boolean> {
  const method = (req.method ?? 'GET').toUpperCase();

  if (route === '/lake/status' && (method === 'GET' || method === 'HEAD')) {
    const global = deps.syncer.status();
    const venues = deps.registry.list().flatMap((driver) => driver.marketTypes.map((marketType) => {
      const status = deps.syncer.status(driver.id, marketType);
      return {
        venue: driver.id,
        marketType,
        state: status.state,
        lastClosedBar: status.lastClosedBar,
        lagMs: status.lagMs,
        pendingJobs: status.pendingJobs,
        rateLimitedUntil: status.rateLimitedUntil,
        lastError: status.lastError,
      };
    }));
    sendJson(res, 200, {
      root: deps.root,
      readOnly: global.readOnly,
      venues,
      cache: { bytes: deps.cache.dbBytes(), series: deps.cache.seriesCount() },
      /*
       * 读侧的命中率:与 `/health` 同一个快照函数,口径只能有一份。湖如果空转,
       * 这里 `hits.lake` 会一直是 0 —— 排查时先看这个数,再看 `venues` 的 pendingJobs。
       */
      stats: lakeStats().snapshot(),
    });
    return true;
  }

  if (route === '/lake/venues' && (method === 'GET' || method === 'HEAD')) {
    sendJson(res, 200, {
      drivers: deps.registry.list().map((driver) => ({
        id: driver.id,
        marketTypes: driver.marketTypes,
        kinds: driver.kinds,
        weightPerMinute: driver.bars.limits.weightPerMinute,
      })),
    });
    return true;
  }

  if (route === '/lake/series' && (method === 'GET' || method === 'HEAD')) {
    const query = queryOf(req.url);
    const series = await deps.listSeries({
      ...(query.get('venue') === null ? {} : { venue: query.get('venue')! }),
      ...(query.get('symbol') === null ? {} : { symbol: query.get('symbol')! }),
    });
    sendJson(res, 200, { series });
    return true;
  }

  if (route === '/lake/subscriptions' && (method === 'GET' || method === 'HEAD')) {
    sendJson(res, 200, await deps.readScope());
    return true;
  }

  if (route === '/lake/subscriptions' && method === 'PUT') {
    const raw = await readBody(req, BODY_LIMIT);
    if (raw === undefined) { sendError(res, 413, 'payload-too-large', '请求体超过 256 KB。'); return true; }
    const body = jsonOf(raw);
    if (body === undefined) { sendError(res, 400, 'bad-json', '请求体不是 JSON 对象。'); return true; }
    const { validateScope } = await import('./scope.ts');
    const scope = validateScope(body);
    if (scope === undefined) { sendError(res, 400, 'bad-scope', '订阅结构不合法。'); return true; }
    try {
      sendJson(res, 200, await deps.writeScope(scope, scope.revision));
    } catch (error) {
      if (error instanceof ScopeConflictError) {
        sendError(res, 409, 'revision-conflict', error.message);
        return true;
      }
      throw error;
    }
    return true;
  }

  if (route === '/lake/backfill' && method === 'POST') {
    const raw = await readBody(req, BODY_LIMIT);
    if (raw === undefined) { sendError(res, 413, 'payload-too-large', '请求体超过 256 KB。'); return true; }
    const body = jsonOf(raw);
    const seriesIds = body?.['seriesIds'];
    const from = body?.['from'];
    const to = body?.['to'];
    if (!Array.isArray(seriesIds) || typeof from !== 'number' || typeof to !== 'number') {
      sendError(res, 400, 'bad-request', '需要 {seriesIds, from, to}。'); return true;
    }
    if (from >= to) { sendError(res, 400, 'bad-request', 'from 必须早于 to。'); return true; }
    if (seriesIds.length === 0 || seriesIds.length > 100) {
      sendError(res, 400, 'bad-request', 'seriesIds 需要 1 到 100 条。'); return true;
    }
    const id = deps.syncer.enqueue({ seriesIds: seriesIds.filter((s): s is string => typeof s === 'string'), from, to });
    sendJson(res, 202, { queued: 1, id });
    return true;
  }

  if (route === '/lake/backfill/cancel' && method === 'POST') {
    const raw = await readBody(req, BODY_LIMIT);
    const body = raw === undefined ? undefined : jsonOf(raw);
    const id = body?.['id'];
    if (typeof id !== 'number') { sendError(res, 400, 'bad-request', '需要 {id}。'); return true; }
    sendJson(res, 200, { cancelled: deps.syncer.cancel(id) });
    return true;
  }

  if ((route === '/lake/pause' || route === '/lake/resume') && method === 'POST') {
    const raw = await readBody(req, BODY_LIMIT);
    const body = raw === undefined ? undefined : jsonOf(raw);
    const venue = typeof body?.['venue'] === 'string' ? body['venue'] : undefined;
    if (route === '/lake/pause') deps.syncer.pause(venue); else deps.syncer.resume(venue);
    sendJson(res, 200, { ok: true });
    return true;
  }

  if (route === '/lake/rebuild-cache' && method === 'POST') {
    await deps.rebuildCache();
    sendJson(res, 202, { ok: true });
    return true;
  }

  // ── 三个业务入口：静态下载 / 追最新 / 订阅 ────────────────────────────────
  if (route === '/lake/downloads/static' && method === 'POST') {
    await handleCreate(req, res, 'static', deps);
    return true;
  }
  if (route === '/lake/downloads/latest' && method === 'POST') {
    await handleCreate(req, res, 'latest', deps);
    return true;
  }
  // follow 走 POST /subscriptions；GET/PUT 仍是旧的订阅文件（Task 15 才迁移）。
  if (route === '/lake/subscriptions' && method === 'POST') {
    await handleCreate(req, res, 'follow', deps);
    return true;
  }

  // ── Intent 读接口 ──────────────────────────────────────────────────────
  if (route === '/lake/intents' && (method === 'GET' || method === 'HEAD')) {
    const file = await deps.intents.read();
    const now = deps.now();
    const intents = await viewsOf(deps, file.intents, now);
    sendJson(res, 200, { ...envelopeOf(deps, file.revision), intents });
    return true;
  }
  const intentRead = /^\/lake\/intents\/([^/]+)$/.exec(route);
  if (intentRead !== null && (method === 'GET' || method === 'HEAD')) {
    const id = safeDecode(intentRead[1]!);
    const file = await deps.intents.read();
    const intent = file.intents.find((candidate) => candidate.id === id);
    if (intent === undefined) {
      sendError(res, 404, 'not-found', `Intent 不存在：${id}`);
      return true;
    }
    const now = deps.now();
    const views = await viewsOf(deps, [intent], now);
    sendJson(res, 200, { ...envelopeOf(deps, file.revision), intent: views[0] });
    return true;
  }
  if (route === '/lake/suppressions' && (method === 'GET' || method === 'HEAD')) {
    const [file, suppressions] = await Promise.all([deps.intents.read(), deps.suppressions.read()]);
    const active = withoutOrphans(file.intents, suppressions, { version: 1, items: {} });
    sendJson(res, 200, { ...envelopeOf(deps, file.revision), suppressions: active.suppressions.items });
    return true;
  }

  // ── Intent 控制：暂停 / 恢复 / 重试 / 延长 / 删除 ────────────────────────
  const intentAction = /^\/lake\/intents\/([^/]+)\/(pause|resume|retry|extend)$/.exec(route);
  if (intentAction !== null && method === 'POST') {
    if (readOnlyGuard(deps, res)) return true;
    const id = safeDecode(intentAction[1]!);
    const action = intentAction[2]!;
    // 先把请求体读完再碰盘：流是按到达顺序投递的，越过 await 再挂监听会丢字节。
    let body: Record<string, unknown> = {};
    if (action === 'extend') {
      const raw = await readBody(req, BODY_LIMIT);
      if (raw === undefined) { sendError(res, 413, 'payload-too-large', '请求体超过 256 KB。'); return true; }
      const parsed = raw.trim() === '' ? {} : jsonOf(raw);
      if (parsed === undefined) { sendError(res, 400, 'bad-json', '请求体不是 JSON 对象。'); return true; }
      body = parsed;
    }
    const file = await deps.intents.read();
    const intent = file.intents.find((candidate) => candidate.id === id);
    if (intent === undefined) {
      sendError(res, 404, 'not-found', `Intent 不存在：${id}`);
      return true;
    }
    const now = deps.now();

    if (action === 'pause' || action === 'resume') {
      await deps.suppressions.set({ kind: 'intent', intentId: id }, action === 'pause', now);
      const after = await deps.intents.read();
      const views = await viewsOf(deps, [intent], now);
      sendJson(res, 200, { ...envelopeOf(deps, after.revision), intent: views[0] });
      return true;
    }
    if (action === 'retry') {
      await deps.attempts.retry(id, now);
      const after = await deps.intents.read();
      const views = await viewsOf(deps, [intent], now);
      sendJson(res, 200, { ...envelopeOf(deps, after.revision), intent: views[0] });
      return true;
    }

    // extend：同一 venue/marketType/selector，换一个更远的目标；旧 Intent 暂停。

    const target = intent.target;
    let nextTarget: Target;
    if (target.kind === 'range') {
      const to = integerOf(body['to']);
      if (to === undefined) {
        sendError(res, 400, 'bad-target', 'extend 静态 Intent 必须带新的整数毫秒 to。');
        return true;
      }
      if (to <= target.to) {
        sendError(res, 400, 'bad-target', 'extend 的新 to 必须晚于原 Intent 的 to。');
        return true;
      }
      if (to > now) {
        sendError(res, 400, 'bad-target', 'static 下载的 to 不能晚于现在（要追最新请新建 latest/subscriptions）。');
        return true;
      }
      nextTarget = { kind: 'range', from: target.from, to };
    } else {
      if (body['to'] !== undefined) {
        sendError(res, 400, 'bad-target', `${target.kind} 没有可延长的 to（终点由调度器算）。`);
        return true;
      }
      nextTarget = target.kind === 'latest'
        ? { kind: 'latest', from: target.from }
        : { kind: 'follow', from: target.from };
    }
    const kinds = body['kinds'] === undefined ? intent.kinds : kindsOf(body['kinds']);
    if (kinds === undefined) {
      sendError(res, 400, 'bad-request', 'kinds 必须是非空的已知行情族数组。');
      return true;
    }
    const tfs = body['tfs'] === undefined ? intent.tfs : tfsOf(body['tfs']);
    if (tfs === undefined) {
      sendError(res, 400, 'bad-request', 'tfs 必须是非空的已知周期数组。');
      return true;
    }
    if (target.kind !== 'range'
      && sameSet(kinds, intent.kinds)
      && sameSet(tfs, intent.tfs)) {
      sendError(res, 400, 'bad-target', `${target.kind} 的 extend 必须改 kinds 或 tfs；终点由调度器算，不能延长。`);
      return true;
    }
    if (intent.selector.symbols.length * kinds.length * tfs.length > INTENT_MAX_SERIES) {
      sendError(res, 400, 'too-many-series', `一个 Intent 最多 ${INTENT_MAX_SERIES} 条序列。`);
      return true;
    }
    let created: { intent: Intent; revision: number };
    try {
      created = await deps.intents.create({
        venue: intent.venue,
        marketType: intent.marketType,
        target: nextTarget,
        // selector 原样继承：extend 不重新解析 follow 的 all/rank，快照仍归调度器刷新。
        selector: { ...intent.selector, symbols: [...intent.selector.symbols] },
        kinds,
        tfs,
      }, now);
    } catch (error) {
      sendError(res, 400, 'bad-intent', messageOf(error));
      return true;
    }
    await deps.suppressions.set({ kind: 'intent', intentId: id }, true, now);
    await replyIntent(res, deps, created.revision, created.intent, now);
    return true;
  }

  if (intentRead !== null && method === 'DELETE') {
    if (readOnlyGuard(deps, res)) return true;
    const id = safeDecode(intentRead[1]!);
    const removed = await deps.intents.remove(id);
    if (!removed.removed) {
      sendError(res, 404, 'not-found', `Intent 不存在：${id}`);
      return true;
    }
    // 先删命令再清事实：中途失败最坏是留下两条孤儿事实，不会让一条已删的 Intent 复活。
    await deps.suppressions.removeIntent(id);
    await deps.completions.remove(id);
    sendJson(res, 200, { ...envelopeOf(deps, removed.revision), removed: true });
    return true;
  }

  // ── 标的级暂停 / 恢复（跨 Intent） ─────────────────────────────────────
  const symbolAction = /^\/lake\/symbols\/([^/]+)\/([^/]+)\/([^/]+)\/(pause|resume)$/.exec(route);
  if (symbolAction !== null && method === 'POST') {
    if (readOnlyGuard(deps, res)) return true;
    const venue = safeDecode(symbolAction[1]!);
    const marketType = safeDecode(symbolAction[2]!);
    const symbol = safeDecode(symbolAction[3]!);
    const paused = symbolAction[4] === 'pause';
    const now = deps.now();
    await deps.suppressions.set({ kind: 'symbol', venue, marketType, symbol }, paused, now);
    const file = await deps.intents.read();
    sendJson(res, 200, { ...envelopeOf(deps, file.revision), paused });
    return true;
  }

  return false;
}
