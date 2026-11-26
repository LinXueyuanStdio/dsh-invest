import type { ActionCall, ExecutorBacktestCreateInput, ExecutorHistoryPage, ExecutorHistoryRequest, ExecutorJournalFrame, ExecutorSessionCreateInput, ExecutorSessionSummaryView, ExecutorSessionView } from 'dsh-invest-executor-api';
import { muxExecutorPort } from './mux/port.ts';
import { withSessionHeader } from './session.ts';

const BASE = '/dsh-invest/executor-sessions';

/**
 * 单次 JSON 读取的时限。
 *
 * 流（view/journal SSE）不在这里：它们是长连接，不能按一次请求计时。
 * 页面在 `view` 回来之前只有骨架；没有时限时骨架可以无限转（实测桌面端
 * 曾出现 10s+ 的「正在读取交易状态…」）。读取类接口 5s，创建/提交类留 15s。
 */
const READ_TIMEOUT_MS = 5_000;
const WRITE_TIMEOUT_MS = 30_000;

async function call<T>(path: string, init: RequestInit = {}, timeoutMs = WRITE_TIMEOUT_MS): Promise<T> {
  const response = await fetch(`${BASE}${path}`, {
    ...init,
    headers: withSessionHeader({ ...(init.body === undefined ? {} : { 'content-type': 'application/json' }), ...(init.headers as Record<string, string> | undefined) }),
    signal: init.signal ?? AbortSignal.timeout(timeoutMs),
  });
  if (!response.ok) throw new Error(`executor-session-http-${String(response.status)}`);
  return await response.json() as T;
}

export function listExecutorSessions(): Promise<readonly ExecutorSessionSummaryView[]> {
  return call('');
}

export function createExecutorSession(input: ExecutorSessionCreateInput): Promise<ExecutorSessionView> {
  return call('', { method: 'POST', body: JSON.stringify(input) });
}

export function createBacktestExecutorSession(input: ExecutorBacktestCreateInput): Promise<ExecutorSessionView> {
  return call('/backtest', { method: 'POST', body: JSON.stringify(input) });
}

export interface ExecutorSessionStreamHandlers {
  onView(view: ExecutorSessionView): void;
  onPatch?(patch: Partial<ExecutorSessionView>): void;
  onOpen?(): void;
  onError?(error: Error): void;
  /** 这条流不再自愈（mux 连接层放弃）。旧 fetch 路径永不给这个回调。 */
  onDown?(): void;
}

/**
 * 订阅执行会话的主视图。
 *
 * 只走页面级 mux 端口：没有 mux 就没有实时流，调用方降到轮询，不在客户端回退 HTTP SSE。
 */
export function subscribeExecutorSessionView(
  executorSessionId: string,
  fromSeq: number,
  handlers: ExecutorSessionStreamHandlers,
): () => void {
  const port = muxExecutorPort();
  if (port === undefined) {
    handlers.onDown?.();
    return () => { /* 没有端口可停 */ };
  }
  return port.subscribeView(executorSessionId, fromSeq, handlers);
}

/** 权益曲线的读取过滤；`agent`/`account` 省略 = 全部。 */
export interface ExecutorEquityQuery {
  readonly agent?: string;
  readonly account?: string;
  readonly limit?: number;
}

/** 一条权益采样；`EquityPoint` 的 wire 形状。 */
export interface ExecutorEquityPointView {
  readonly at: number;
  readonly equity: number;
  readonly cash: number;
  readonly positionsValue: number;
}

export function readExecutorSessionEquity(
  executorSessionId: string,
  query: ExecutorEquityQuery = {},
): Promise<{ readonly points: readonly ExecutorEquityPointView[] }> {
  const params = new URLSearchParams();
  if (query.agent !== undefined && query.agent !== '') params.set('agent', query.agent);
  if (query.account !== undefined && query.account !== '') params.set('account', query.account);
  if (query.limit !== undefined) params.set('limit', String(query.limit));
  const suffix = params.toString() === '' ? '' : `?${params.toString()}`;
  return call<{ points?: readonly ExecutorEquityPointView[] }>(`/${encodeURIComponent(executorSessionId)}/equity${suffix}`, {}, READ_TIMEOUT_MS)
    .then((body) => ({ points: Array.isArray(body.points) ? body.points : [] }));
}

export function readExecutorSessionView(executorSessionId: string): Promise<ExecutorSessionView> {
  return call(`/${encodeURIComponent(executorSessionId)}`, {}, READ_TIMEOUT_MS);
}

export function readExecutorSessionHistory(executorSessionId: string, request: ExecutorHistoryRequest): Promise<ExecutorHistoryPage> {
  const query = new URLSearchParams({
    beforeSeq: String(request.beforeSeq),
    throughSeq: String(request.throughSeq ?? Math.max(0, request.beforeSeq - 1)),
  });
  if (request.minEvents !== undefined) query.set('minEvents', String(request.minEvents));
  if (request.minTurns !== undefined) query.set('minTurns', String(request.minTurns));
  if (request.maxEvents !== undefined) query.set('maxEvents', String(request.maxEvents));
  return call(`/${encodeURIComponent(executorSessionId)}/history?${query.toString()}`, {}, READ_TIMEOUT_MS);
}

export function decideExecutorSessionApproval(executorSessionId: string, actionId: string, outcome: 'approved' | 'rejected'): Promise<unknown> {
  return call(`/${encodeURIComponent(executorSessionId)}/approvals/${encodeURIComponent(actionId)}`, {
    method: 'POST',
    body: JSON.stringify({ outcome }),
  });
}

export function setExecutorSessionApprovalPolicy(executorSessionId: string, actionId: string, policy: 'auto-reject' | 'auto-accept' | 'agent'): Promise<unknown> {
  return call(`/${encodeURIComponent(executorSessionId)}/approvals/${encodeURIComponent(actionId)}/policy`, {
    method: 'POST', body: JSON.stringify({ policy }),
  });
}

export function linkExecutorSession(executorSessionId: string, agentSessionId: string): Promise<unknown> {
  return call(`/${encodeURIComponent(executorSessionId)}/link`, {
    method: 'POST', body: JSON.stringify({ agentSessionId }),
  });
}

export function unlinkExecutorSession(executorSessionId: string): Promise<unknown> {
  return call(`/${encodeURIComponent(executorSessionId)}/unlink`, { method: 'POST' });
}

export function controlExecutorSession(executorSessionId: string, action: 'pause' | 'resume' | 'stop'): Promise<unknown> {
  return call(`/${encodeURIComponent(executorSessionId)}/${action}`, { method: 'POST' });
}

export function submitExecutorSessionAction(executorSessionId: string, action: ActionCall): Promise<unknown> {
  return call(`/${encodeURIComponent(executorSessionId)}/actions`, {
    method: 'POST',
    body: JSON.stringify({
      actionId: action.actionId,
      name: action.name, target: action.target, args: action.args,
      actor: action.actor, admission: action.admission,
      ...(action.rationale === undefined ? {} : { rationale: action.rationale }),
    }),
  });
}


export interface ExecutorJournalHandlers {
  onFrame(frame: ExecutorJournalFrame): void;
  onError?(error: Error): void;
}

/** 订阅执行会话的 journal；同样只走 mux，没有端口就没有增量。 */
export function subscribeExecutorJournal(
  executorSessionId: string,
  fromSeq: number,
  handlers: ExecutorJournalHandlers,
): () => void {
  const port = muxExecutorPort();
  if (port === undefined) {
    handlers.onError?.(new Error('executor-journal-mux-unavailable'));
    return () => { /* 没有端口可停 */ };
  }
  return port.subscribeJournal(executorSessionId, fromSeq, handlers);
}
