/**
 * 自选文档的变更推送（SSE）。
 *
 * `EventSource` 不能带自定义请求头，所以作用域线索走查询参数：全局用 `?scope=global`，
 * 工作区带 `session` / `workspace`。连接断开就关闭，由 store 走轮询兜底并延迟重连；
 * 不把 EventSource 的内建重试叠在 store 的退避上。
 *
 * @module dsh-invest-watchlist/client/changes
 */

/** 推送状态。 */
export type WatchlistChangesStatus = 'live' | 'down';

/** 变更推送面。 */
export interface WatchlistChangesStream {
  subscribe(onChange: () => void, onStatus?: (status: WatchlistChangesStatus) => void): () => void;
}

/** 构造参数。 */
export interface WatchlistChangesOptions {
  readonly scope: 'global' | 'workspace';
  readonly sessionId?: string;
  readonly workspace?: string;
  readonly basePath?: string;
}

/**
 * 造一个自选变更推送源。
 * @param options - 作用域与路由。
 * @returns 推送面；这个部署没有 `EventSource` 时 undefined（调用方继续轮询）。
 */
export function createWatchlistChanges(
  options: WatchlistChangesOptions,
): WatchlistChangesStream | undefined {
  if (typeof EventSource === 'undefined') return undefined;
  const base = options.basePath ?? '/dsh-invest/watchlist';
  const params = new URLSearchParams();
  if (options.scope === 'global') {
    params.set('scope', 'global');
  } else {
    if (options.sessionId !== undefined && options.sessionId !== '') params.set('session', options.sessionId);
    if (options.workspace !== undefined && options.workspace !== '') params.set('workspace', options.workspace);
  }
  const query = params.toString();
  const url = `${base}/events${query === '' ? '' : `?${query}`}`;

  return {
    subscribe(onChange, onStatus) {
      let source: EventSource | undefined;
      let stopped = false;
      const close = (): void => {
        if (source === undefined) return;
        source.close();
        source = undefined;
      };
      try {
        source = new EventSource(url);
      } catch {
        onStatus?.('down');
        return () => undefined;
      }
      source.addEventListener('open', () => {
        if (!stopped) onStatus?.('live');
      });
      source.addEventListener('changed', () => {
        if (!stopped) onChange();
      });
      source.addEventListener('error', () => {
        if (stopped) return;
        stopped = true;
        close();
        onStatus?.('down');
      });
      return () => {
        stopped = true;
        close();
      };
    },
  };
}
