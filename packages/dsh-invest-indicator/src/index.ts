/**
 * 指标库 host 半：来源索引、Pine 源码、SQLite 与 `/dsh-invest-indicator/*`。
 *
 * `webServer` 走动态注入；缺了只少 HTTP 接缝，包仍可被客户端加载。数据库懒建，
 * 不打开指标选择器就不落盘。
 *
 * @module dsh-invest-indicator
 */

import {
  createIndicatorHandler, INDICATOR_ROUTE_PREFIX,
  type IndicatorRequest, type IndicatorResponse,
} from './host/routes.ts';
import { createIndicatorStore, type IndicatorStore } from './host/store.ts';

/** Cordis 插件名。 */
export const name = 'dsh-invest-indicator';

/** host 侧最小上下文。 */
export interface HostCtx {
  inject?(
    deps: readonly string[],
    fn: (injected: { get(name: string): unknown }) => (() => void) | void,
  ): { dispose?: () => void } | void;
  logger?: unknown;
}

/** webServer 的最小切面。 */
interface WebServerLike {
  register(route: {
    kind: 'prefix' | 'exact';
    path: string;
    handler: (req: IndicatorRequest, res: IndicatorResponse) => void | Promise<void>;
  }): () => void;
}

/** 日志出口；宿主没有 logger 时退回 console。 */
function logOf(ctx: HostCtx): { info(message: string): void; warn(message: string): void } {
  let named: { info?(message: string): void; warn?(message: string): void } | undefined;
  if (typeof ctx.logger === 'function') {
    try {
      named = (ctx.logger as (name?: string) => { info?(message: string): void; warn?(message: string): void })('dsh-invest-indicator');
    } catch {
      named = undefined;
    }
  }
  return {
    info: (message) => { if (named?.info) named.info(message); else console.info(`[dsh-invest-indicator] ${message}`); },
    warn: (message) => { if (named?.warn) named.warn(message); else console.warn(`[dsh-invest-indicator] ${message}`); },
  };
}

/**
 * 插件入口。
 * @param ctx - 宿主上下文。
 */
export function apply(ctx: HostCtx): void {
  const log = logOf(ctx);
  if (typeof ctx.inject !== 'function') {
    log.info('ctx.inject 不可用,指标库路由未注册。');
    return;
  }
  ctx.inject(['webServer'], (injected) => {
    const webServer = injected.get('webServer') as WebServerLike | undefined;
    if (webServer === undefined || typeof webServer.register !== 'function') {
      log.info('webServer 不可用,/dsh-invest-indicator 路由未注册。');
      return;
    }
    let store: IndicatorStore | undefined;
    const dispose = webServer.register({
      kind: 'prefix',
      path: INDICATOR_ROUTE_PREFIX,
      handler: createIndicatorHandler({
        store: () => {
          store ??= createIndicatorStore({ warn: (message) => { log.warn(message); } });
          return store;
        },
        warn: (message) => { log.warn(message); },
      }),
    });
    log.info(`已注册 ${INDICATOR_ROUTE_PREFIX}/*`);
    return () => {
      if (typeof dispose === 'function') dispose();
      store?.close();
      store = undefined;
    };
  });
}
