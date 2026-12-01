/**
 * 自选文档的变更推送（走 mux 的 `watchlist` kind）。
 *
 * 核心的 `ctx.invest.watchlistDocument` 把 mux 端口收成窄门面；没有这个能力面
 * （老核心 / 没有 socket 载体）时返回 undefined，store 继续按 `refreshSec` 轮询。
 * 订阅断开只报 down，由 store 决定回退与重连节奏。
 *
 * @module dsh-invest-watchlist/client/changes
 */

import type { InvestWatchlistDocumentApi } from 'dsh-invest/client/service';

/** 推送状态。 */
export type WatchlistChangesStatus = 'live' | 'down';

/** 变更推送面。 */
export interface WatchlistChangesStream {
  subscribe(onChange: () => void, onStatus?: (status: WatchlistChangesStatus) => void): () => void;
}

/** 构造参数。 */
export interface WatchlistChangesOptions {
  /** 核心的自选文档订阅面；缺席时调用方继续轮询。 */
  readonly document?: InvestWatchlistDocumentApi;
  readonly scope: 'global' | 'workspace';
  /** 页面声明的工作区路径；缺省由 mux 会话解析。 */
  readonly workspace?: string;
}

/**
 * 造一个自选变更推送源。
 * @param options - 订阅面与作用域。
 * @returns 推送面；没有 mux 文档能力时 undefined。
 */
export function createWatchlistChanges(
  options: WatchlistChangesOptions,
): WatchlistChangesStream | undefined {
  const api = options.document;
  if (api === undefined) return undefined;
  return {
    subscribe(onChange, onStatus) {
      let sub: ReturnType<InvestWatchlistDocumentApi['subscribe']>;
      try {
        sub = api.subscribe({
          ...(options.scope === 'global' ? { scope: 'global' as const } : {}),
          ...(options.workspace === undefined || options.workspace === ''
            ? {}
            : { workspace: options.workspace }),
        }, {
          onDocument() { onChange(); },
          onStatus(status) { onStatus?.(status === 'down' ? 'down' : 'live'); },
          onError() { onStatus?.('down'); },
        });
      } catch {
        onStatus?.('down');
        return () => undefined;
      }
      if (sub === undefined) {
        onStatus?.('down');
        return () => undefined;
      }
      return () => { sub.stop(); };
    },
  };
}
