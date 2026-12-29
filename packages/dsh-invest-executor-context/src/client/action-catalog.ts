/**
 * 动作读面的浏览器客户端。
 *
 * 两件事：拼同源 URL、把 HTTP/形状错误折成可读结果。它不抛给渲染层 —— 页面要能
 * 把失败画成「可重试的说明」，而不是让整块 tab 崩掉。
 * @module dsh-invest-executor-context/client/action-catalog
 */

export type TraceRange = 'all' | '30m' | '5m';

export interface CallMetrics {
  readonly total: number;
  readonly ok: number;
  readonly rejected: number;
  readonly failed: number;
  readonly averageMs: number;
  readonly p95Ms: number;
}

export interface CallStatistics {
  readonly current: CallMetrics;
  readonly previous: CallMetrics;
  readonly actions: readonly {
    readonly action: string;
    readonly calls: number;
    readonly totalMs: number;
    readonly maxMs: number;
  }[];
  readonly buckets: readonly {
    readonly start: number;
    readonly end: number;
    readonly calls: number;
    readonly issues: number;
    readonly totalMs: number;
  }[];
}

/** 一次调用「事情做成了没有」。 */
export type ActionTraceOutcome = 'ok' | 'rejected' | 'failed';

/** 选中当前会话的全部来源或一位调用方。 */
export type TraceScope =
  | { readonly kind: 'all' }
  | { readonly kind: 'agent'; readonly agentSessionId: string }
  | { readonly kind: 'strategy'; readonly strategySessionId: string };

export interface ActionTrace {
  readonly seq?: number;
  readonly at: number;
  readonly action: string;
  readonly meta: boolean;
  readonly outcome: ActionTraceOutcome;
  readonly code?: string;
  readonly ms: number;
  readonly sessionId?: string;
  readonly strategySessionId?: string;
  readonly executorSessionId?: string;
  readonly argKeys: readonly string[];
  readonly payload?: string;
}

/** 当前页面（agent 会话）的 ready 状态。 */
export interface ActionCatalogClient {
  readonly connected: boolean;
  readonly paths: readonly string[];
  readonly path?: string;
  readonly sessionId?: string;
  readonly workspace?: string;
}

/** 目录里的一项：动作元数据 + 示例。 */
export interface ActionCatalogEntry {
  readonly name: string;
  readonly side: 'host' | 'client';
  readonly class?: 'render' | 'display' | 'headless';
  readonly title: string;
  readonly args: Readonly<Record<string, unknown>>;
  readonly autoOpen?: string;
  readonly displayAt?: string;
  readonly idempotency: 'pure' | 'mutable';
  readonly timeoutMs?: number;
  readonly example?: {
    readonly name: string;
    readonly args: Readonly<Record<string, unknown>>;
  };
}

/** 目录接口的数据部分。 */
export interface ActionCatalogData {
  readonly client: ActionCatalogClient;
  readonly actions: readonly ActionCatalogEntry[];
}

/** 痕迹接口的数据部分。 */
export interface TraceCursor {
  readonly beforeSeq?: number;
  readonly afterSeq?: number;
}

export interface TraceFilters {
  readonly search?: string;
  readonly action?: string | null;
  readonly outcome?: ActionTraceOutcome | 'all';
}

export type TraceCounts = Pick<CallMetrics, 'total' | 'ok' | 'rejected' | 'failed'>;

export interface ActionTraceData {
  readonly counts?: TraceCounts;
  readonly traces: readonly ActionTrace[];
  readonly nextBeforeSeq?: number;
  readonly nextAfterSeq?: number;
}

/** 注入用的 fetch 形状（测试不 mock 全局）。 */
export type FetchLike = (
  input: string,
  init?: { readonly signal?: AbortSignal },
) => Promise<{ readonly ok: boolean; readonly status: number; json(): Promise<unknown> }>;

/** 一次读取的结果；失败是值，不是异常。 */
export type ReadResult<T> = { readonly ok: true; readonly data: T } | { readonly ok: false; readonly message: string };

function messageOf(error: unknown): string {
  return error instanceof Error ? error.message : String(error);
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}

function urlOf(path: string, params: readonly (readonly [string, string | number | undefined])[]): string {
  const query = params
    .filter(([, value]) => value !== undefined && value !== '')
    .map(([key, value]) => `${key}=${encodeURIComponent(String(value))}`)
    .join('&');
  return `${path}${query === '' ? '' : `?${query}`}`;
}

async function readJson(fetchImpl: FetchLike, url: string, signal?: AbortSignal): Promise<ReadResult<Record<string, unknown>>> {
  try {
    const response = await fetchImpl(url, signal === undefined ? {} : { signal });
    if (!response.ok) return { ok: false, message: `HTTP ${response.status}` };
    const body = await response.json();
    return isRecord(body) ? { ok: true, data: body } : { ok: false, message: '响应不是 JSON 对象' };
  } catch (error) {
    return { ok: false, message: messageOf(error) };
  }
}

/**
 * 读动作目录。
 * @param fetchImpl - fetch（生产传全局 fetch，测试注入）。
 * @param sessionId - 执行会话绑定的 agent 会话；缺席 = host-only。
 * @param signal - 取消信号。
 * @returns 目录或可读失败。
 */
export async function fetchActionCatalog(
  fetchImpl: FetchLike,
  sessionId: string | undefined,
  signal?: AbortSignal,
): Promise<ReadResult<ActionCatalogData>> {
  const body = await readJson(fetchImpl, urlOf('/dsh-invest/action-catalog', [['sessionId', sessionId]]), signal);
  if (!body.ok) return body;
  const { client, actions } = body.data;
  if (!isRecord(client) || !Array.isArray(actions)) return { ok: false, message: '目录响应形状不对' };
  return { ok: true, data: { client: client as unknown as ActionCatalogClient, actions: actions as unknown as ActionCatalogEntry[] } };
}

/**
 * 读调用痕迹。
 * @param fetchImpl - fetch。
 * @param executorSessionId - 只查此执行会话的关联成员。
 * @param scope - 全部成员或精确调用方。
 * @param signal - 取消信号。
 * @param limit - 单页最多条数。
 * @param cursor - 排他的会话调用序号。
 * @param range - 在分页前限定时间范围。
 * @param filters - 仅限定动作事件的搜索、动作和调用结果。
 * @returns 痕迹或可读失败。
 */
export async function fetchActionTraces(
  fetchImpl: FetchLike,
  executorSessionId: string,
  scope: TraceScope,
  signal?: AbortSignal,
  limit = 100,
  cursor?: TraceCursor,
  range: TraceRange = 'all',
  filters: TraceFilters = {},
): Promise<ReadResult<ActionTraceData>> {
  if (!executorSessionId.trim()) return { ok: false, message: '缺少执行会话' };
  const body = await readJson(fetchImpl, urlOf('/dsh-invest/action-traces', [
    ['sessionId', scope.kind === 'agent' ? scope.agentSessionId : undefined],
    ['strategySessionId', scope.kind === 'strategy' ? scope.strategySessionId : undefined],
    ['executorSessionId', executorSessionId],
    ['limit', limit],
    ['beforeSeq', cursor?.beforeSeq],
    ['afterSeq', cursor?.afterSeq],
    ['range', range === 'all' ? undefined : range],
    ['search', filters.search?.trim()],
    ['action', filters.action ?? undefined],
    ['outcome', filters.outcome === 'all' ? undefined : filters.outcome],
  ]), signal);
  if (!body.ok) return body;
  // Never display a page from another execution session.
  if (body.data.executorSessionId !== executorSessionId) return { ok: false, message: '调用记录范围不匹配' };
  const { traces, counts, nextBeforeSeq, nextAfterSeq } = body.data;
  const valid = (value: unknown): value is number | undefined =>
    value === undefined || (typeof value === 'number' && Number.isSafeInteger(value) && value > 0);
  const filtered = filters.action || filters.search?.trim() || (filters.outcome && filters.outcome !== 'all');
  if ((filtered && !isTraceCounts(counts)) || !Array.isArray(traces) || !valid(nextBeforeSeq) || !valid(nextAfterSeq)) {
    return { ok: false, message: '痕迹响应形状不对' };
  }
  return { ok: true, data: { traces: traces as ActionTrace[], counts: isTraceCounts(counts) ? counts : undefined, nextBeforeSeq, nextAfterSeq } };
}

function isTraceCounts(value: unknown): value is TraceCounts {
  return isRecord(value) && ['total', 'ok', 'failed', 'rejected'].every(key => Number.isSafeInteger(value[key]));
}

function isCallMetrics(value: unknown): value is CallMetrics {
  return isRecord(value) && ['total', 'ok', 'failed', 'rejected', 'averageMs', 'p95Ms'].every(key => Number.isFinite(value[key]));
}

function isStatistics(value: unknown): value is CallStatistics {
  return isRecord(value) && isCallMetrics(value.current) && isCallMetrics(value.previous)
    && Array.isArray(value.actions) && value.actions.every(row => isRecord(row) && typeof row.action === 'string'
      && Number.isFinite(row.calls) && Number.isFinite(row.totalMs) && Number.isFinite(row.maxMs))
    && Array.isArray(value.buckets) && value.buckets.length <= 48
    && (value.current.total === 0 || value.buckets.length > 0)
    && value.buckets.every(row => isRecord(row) && Number.isFinite(row.start) && Number.isFinite(row.end)
      && Number.isFinite(row.calls) && Number.isFinite(row.issues) && Number.isFinite(row.totalMs));
}

/** Statistics are scoped by caller and time only, never by the event cursor. */
export async function fetchCallStatistics(
  fetchImpl: FetchLike,
  executorSessionId: string,
  scope: TraceScope,
  range: TraceRange,
  signal?: AbortSignal,
): Promise<ReadResult<CallStatistics>> {
  const body = await readJson(fetchImpl, urlOf('/dsh-invest/action-traces', [
    ['sessionId', scope.kind === 'agent' ? scope.agentSessionId : undefined],
    ['strategySessionId', scope.kind === 'strategy' ? scope.strategySessionId : undefined],
    ['executorSessionId', executorSessionId],
    ['view', 'stats'],
    ['range', range],
  ]), signal);
  if (!body.ok) return body;
  const data = body.data.statistics;
  if (body.data.executorSessionId !== executorSessionId || !isStatistics(data)) {
    return { ok: false, message: '调用统计响应形状不对' };
  }
  return { ok: true, data };
}
