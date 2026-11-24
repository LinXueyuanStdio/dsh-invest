import type { ActionCall, ExecutorBacktestCreateInput, ExecutorHistoryPage, ExecutorHistoryRequest, ExecutorJournalFrame, ExecutorSessionSummaryView, ExecutorSessionView } from 'dsh-invest-executor-api';
import type { ExecutorSessionHeader } from 'dsh-invest-executor-session-format';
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

export function createExecutorSession(header: ExecutorSessionHeader, agentSessionId?: string, strategyId?: string): Promise<ExecutorSessionView> {
  return call('', {
    method: 'POST',
    body: JSON.stringify({
      header,
      ...(agentSessionId === undefined ? {} : { agentSessionId }),
      ...(strategyId === undefined ? {} : { strategyId }),
    }),
  });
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
 * 读 `view/replace` / `view/patch` 的 SSE 流。
 *
 * 用 `fetch` 而不是 `EventSource`：宿主的访问门在 `x-dsh-invest-token` 头里，
 * EventSource 不能带自定义头。返回停止函数；调用方负责在组件卸载时调用。
 *
 * 有 mux 时走订阅面（同一个视图、同一条语义，重连归连接层）；没有 mux 的旧宿主
 * 或 `mux: 'off'` 的部署仍走这里的 fetch-SSE——两条路对调用方完全同形。
 */
export function subscribeExecutorSessionView(
  executorSessionId: string,
  fromSeq: number,
  handlers: ExecutorSessionStreamHandlers,
): () => void {
  const port = muxExecutorPort();
  if (port !== undefined) {
    return port.subscribeView(executorSessionId, fromSeq, handlers);
  }
  const controller = new AbortController();
  let stopped = false;
  void (async () => {
    try {
      const response = await fetch(`${BASE}/${encodeURIComponent(executorSessionId)}/stream?fromSeq=${String(fromSeq)}`, {
        headers: withSessionHeader(),
        signal: controller.signal,
      });
      if (!response.ok || response.body === null) throw new Error(`executor-session-stream-http-${String(response.status)}`);
      handlers.onOpen?.();
      const reader = response.body.getReader();
      const decoder = new TextDecoder();
      let buffer = '';
      for (;;) {
        const { value, done } = await reader.read();
        if (done) break;
        buffer += decoder.decode(value, { stream: true });
        for (;;) {
          const boundary = buffer.indexOf('\n\n');
          if (boundary < 0) break;
          const frame = buffer.slice(0, boundary);
          buffer = buffer.slice(boundary + 2);
          const data = frame.split('\n').find((line) => line.startsWith('data: '));
          if (data === undefined) continue;
          const event = JSON.parse(data.slice('data: '.length)) as
            | { readonly type: 'view/replace'; readonly view: ExecutorSessionView }
            | { readonly type: 'view/patch'; readonly patch: Partial<ExecutorSessionView> };
          if (event.type === 'view/replace') handlers.onView(event.view);
          else handlers.onPatch?.(event.patch);
        }
      }
      if (!stopped) throw new Error('executor-session-stream-closed');
    } catch (error) {
      if (stopped || controller.signal.aborted) return;
      handlers.onError?.(error instanceof Error ? error : new Error(String(error)));
    }
  })();
  return () => {
    stopped = true;
    controller.abort();
  };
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

/** Follow the opened/entry journal; reconnects are the caller's policy. */
export function subscribeExecutorJournal(
  executorSessionId: string,
  fromSeq: number,
  handlers: ExecutorJournalHandlers,
): () => void {
  const port = muxExecutorPort();
  if (port !== undefined) {
    return port.subscribeJournal(executorSessionId, fromSeq, handlers);
  }
  const controller = new AbortController();
  let stopped = false;
  void (async () => {
    try {
      const response = await fetch(`${BASE}/${encodeURIComponent(executorSessionId)}/journal?fromSeq=${String(fromSeq)}`, {
        headers: withSessionHeader(),
        signal: controller.signal,
      });
      if (!response.ok || response.body === null) throw new Error(`executor-journal-http-${String(response.status)}`);
      const reader = response.body.getReader();
      const decoder = new TextDecoder();
      let buffer = '';
      for (;;) {
        const { value, done } = await reader.read();
        if (done) break;
        buffer += decoder.decode(value, { stream: true });
        for (;;) {
          const boundary = buffer.indexOf('\n\n');
          if (boundary < 0) break;
          const frame = buffer.slice(0, boundary);
          buffer = buffer.slice(boundary + 2);
          const data = frame.split('\n').find((line) => line.startsWith('data: '));
          if (data === undefined) continue;
          handlers.onFrame(JSON.parse(data.slice('data: '.length)) as ExecutorJournalFrame);
        }
      }
      if (!stopped) throw new Error('executor-journal-closed');
    } catch (error) {
      if (stopped || controller.signal.aborted) return;
      handlers.onError?.(error instanceof Error ? error : new Error(String(error)));
    }
  })();
  return () => {
    stopped = true;
    controller.abort();
  };
}
