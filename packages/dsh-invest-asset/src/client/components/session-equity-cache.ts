/**
 * 会话面板权益页的短期共享缓存。
 *
 * `readExecutorSessionEquity` 的一页由宿主按会话日志合成；会话面板每次重建都会
 * 从最新页翻到最早一页，权益 hover 与持仓标记又各读一次。页读取带 30s TTL 与
 * 在途去重，面板隐藏/切换会话期间重挂不再重新合成；失败不缓存，重试仍会重读。
 *
 * @module dsh-invest-asset/client/components/session-equity-cache
 */

import { readExecutorSessionEquity, type ExecutorEquityQuery, type ExecutorEquityPointView, type ExecutorPositionMarkSeriesView } from 'dsh-invest/client';

/** 请求身份与分页过滤条件分开，agent 是曲线过滤参数。 */
export type EquityIdentity = Pick<ExecutorEquityQuery, 'sessionId' | 'workspace'>;

/** 一页权益点的形状（与 `readExecutorSessionEquity` 的返回一致）。 */
export interface SessionEquityPage {
  readonly points: readonly ExecutorEquityPointView[];
  readonly hasOlder: boolean;
  readonly marks: readonly ExecutorPositionMarkSeriesView[];
}

const TTL_MS = 30_000;
const MAX_ENTRIES = 128;

interface Entry {
  readonly at: number;
  readonly promise: Promise<SessionEquityPage>;
}

const entries = new Map<string, Entry>();

function keyOf(sessionId: string, query: ExecutorEquityQuery): string {
  return [
    sessionId,
    query.sessionId ?? '',
    query.workspace ?? '',
    query.agent ?? '',
    query.account ?? '',
    query.before === undefined ? '' : String(query.before),
    query.limit === undefined ? '' : String(query.limit),
  ].join('\u0000');
}

function evict(now: number): void {
  for (const [key, entry] of entries) {
    if (now - entry.at >= TTL_MS) entries.delete(key);
  }
  while (entries.size > MAX_ENTRIES) {
    const oldest = entries.keys().next().value as string | undefined;
    if (oldest === undefined) break;
    entries.delete(oldest);
  }
}

/**
 * 读一页权益点；同一身份 30s 内共用一次读取。
 * @param sessionId - 执行会话。
 * @param query - 与 `readExecutorSessionEquity` 相同的分页/账户参数。
 * @returns 这一页与后续翻页信息。
 */
export function readExecutorEquityPage(sessionId: string, query: ExecutorEquityQuery = {}): Promise<SessionEquityPage> {
  const now = Date.now();
  const key = keyOf(sessionId, query);
  const hit = entries.get(key);
  if (hit !== undefined && now - hit.at < TTL_MS) return hit.promise;
  evict(now);
  const entry: Entry = { at: now, promise: readExecutorSessionEquity(sessionId, query) };
  entries.set(key, entry);
  void entry.promise.catch(() => {
    if (entries.get(key) === entry) entries.delete(key);
  });
  return entry.promise;
}

/** 清空缓存（测试收尾与插件卸载用）。 */
export function disposeSessionEquityCache(): void {
  entries.clear();
}
