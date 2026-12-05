/**
 * 工作区实盘执行会话的客户端封装。
 *
 * `GET` 只回答「有没有在跑的实盘会话」；`POST` 幂等：已经在跑就打开同一条，
 * 没有就按已连接的 live 交易所开一代新的。
 *
 * @module dsh-invest-asset/client/live-session-api
 */

import type { FetchLike, FetchResponseLike } from './fetch.ts';

/** 读到的实盘状态。 */
export interface LiveSessionState {
  readonly running: boolean;
  readonly executorSessionId?: string;
}

/** 打开/复用的结果。 */
export type LiveSessionOpenResult =
  /** `tookOver`：锁原本在另一个 DSH 实例手里，这次把它接管了过来。 */
  | { readonly ok: true; readonly reused: boolean; readonly tookOver?: boolean }
  | { readonly ok: false; readonly code: string; readonly message: string; readonly retryable: boolean };

/** 面。 */
export interface LiveSessionApi {
  read(): Promise<LiveSessionState | { readonly error: string }>;
  /**
   * 打开/复用实盘执行会话。
   * @param agentSessionId - 当前 agent session（写进 header.agents 的关联）。
   * @param options.force - 锁被另一个本机 DSH 实例持有时，请它先释放再接管。
   *   只有用户显式点「强制接管」时才传；普通打开不抢锁。
   */
  open(agentSessionId?: string, options?: { readonly force?: boolean }): Promise<LiveSessionOpenResult>;
}

/** 造面。 */
export function createLiveSessionApi(options: {
  readonly fetcher?: FetchLike;
  readonly basePath?: string;
  readonly sessionId?: () => string | undefined;
  readonly workspace?: () => string | undefined;
  readonly timeoutMs?: number;
} = {}): LiveSessionApi {
  const basePath = options.basePath ?? '/dsh-invest/trading/live-session';
  const timeoutMs = options.timeoutMs ?? 10_000;
  const doFetch: FetchLike = options.fetcher
    ?? ((input, init) => fetch(input, init as RequestInit | undefined) as unknown as Promise<FetchResponseLike>);
  const headers = (): Record<string, string> => {
    const sessionId = options.sessionId?.();
    const workspace = options.workspace?.();
    return {
      accept: 'application/json',
      ...(sessionId === undefined || sessionId === '' ? {} : { 'x-dsh-invest-session': sessionId }),
      ...(workspace === undefined || workspace === '' ? {} : {
        'x-dsh-invest-workspace': /^[\x20-\x7E]*$/.test(workspace) ? workspace : `enc:${encodeURIComponent(workspace)}`,
      }),
    };
  };
  const signal = (): AbortSignal | undefined =>
    typeof AbortSignal !== 'undefined' && typeof AbortSignal.timeout === 'function'
      ? AbortSignal.timeout(timeoutMs)
      : undefined;

  return {
    async read() {
      try {
        const timeout = signal();
        const response = await doFetch(basePath, {
          method: 'GET',
          headers: headers(),
          ...(timeout === undefined ? {} : { signal: timeout }),
        });
        if (!response.ok) return { error: `http-${response.status}` };
        const payload = await response.json() as Record<string, unknown>;
        return {
          running: payload['running'] === true,
          ...(typeof payload['executorSessionId'] === 'string' ? { executorSessionId: payload['executorSessionId'] } : {}),
        };
      } catch (error) {
        return { error: error instanceof Error ? error.message : String(error) };
      }
    },
    async open(agentSessionId, options) {
      try {
        const timeout = signal();
        const response = await doFetch(basePath, {
          method: 'POST',
          headers: { ...headers(), 'content-type': 'application/json' },
          body: JSON.stringify({
            ...(agentSessionId === undefined ? {} : { agentSessionId }),
            ...(options?.force === true ? { force: true } : {}),
          }),
          ...(timeout === undefined ? {} : { signal: timeout }),
        });
        const payload = await response.json().catch(() => undefined) as Record<string, unknown> | undefined;
        if (!response.ok) {
          return {
            ok: false,
            code: typeof payload?.['code'] === 'string' ? payload['code'] : `http-${response.status}`,
            message: typeof payload?.['message'] === 'string' ? payload['message'] : `HTTP ${response.status}`,
            retryable: response.status === 0 || response.status >= 500,
          };
        }
        return {
          ok: true,
          reused: payload?.['reused'] === true,
          ...(payload?.['tookOver'] === true ? { tookOver: true } : {}),
        };
      } catch (error) {
        return {
          ok: false,
          code: 'network',
          message: error instanceof Error ? error.message : String(error),
          retryable: true,
        };
      }
    },
  };
}
