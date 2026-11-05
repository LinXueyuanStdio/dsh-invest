/**
 * host 半入口(最小):导出 `Config` 与 `apply`。
 *
 * 后续计划把 agent tools 接到 `ctx.investWatchlists`;本计划先保证包能装、能激活、
 * 卸载时可清理。所有宿主服务都是**动态注入**:缺了只少一个能力,不会让插件 pending。
 *
 * @module dsh-invest-watchlist
 */

import { resolvePrefs, type ConfigInput, type WatchlistPrefs } from './config.ts';
import {
  registerWatchlistTools,
  toolsServiceOf,
  watchlistServiceOf,
} from './host/tools.ts';
import {
  DYNAMIC_PREFIX,
  handleDynamicRoute,
  type DynamicRequestLike,
  type DynamicResponseLike,
  type LlmLike,
  type SessionsLike,
  type SourcesLike,
} from './host/dynamic.ts';

export { Config } from './config.ts';

/** 插件名(宿主 loader 诊断用)。 */
export const name = 'dsh-invest-watchlist';

/** host 半的 ctx 最小切面。 */
export interface HostCtx {
  effect(fn: () => (() => void) | void, label?: string): void;
  inject?(deps: readonly string[], fn: (injected: { get(name: string): unknown }) => (() => void) | void): { dispose?: () => void } | void;
}

/**
 * 插件入口。
 * @param ctx - 宿主上下文。
 * @param config - loader 行 `config:`。
 */
export function apply(ctx: HostCtx, config?: ConfigInput): void {
  const prefs: WatchlistPrefs = resolvePrefs(config);
  // 目前 host 半只持有偏好;tools 在后续计划接进来。effect 现在就在这里,
  // 因为「卸载时清干净」的形状要先立住,后面往里加东西不必改生命周期。
  ctx.effect(() => () => {
    void prefs;
  }, 'dsh-invest-watchlist: lifecycle');
  /*
   * agent tools:服务与 tools 都是动态注入。缺了只少工具 —— 自选的主表在客户端,
   * 不依赖这两个服务;而 tools 缺席时让插件 pending 会挡住整个启动链。
   */
  if (typeof ctx.inject !== 'function') {
    console.info('[dsh-invest-watchlist] ctx.inject 不可用,watchlist_* 工具未注册。');
    return;
  }
  ctx.inject(['webServer', 'investWatchlists', 'llm', 'sessions', 'investSources', 'agentDefaultModel'], (injected) => {
    const webServer = injected.get('webServer') as {
      register?: (route: {
        kind: 'prefix';
        path: string;
        handler: (req: DynamicRequestLike, res: DynamicResponseLike) => Promise<boolean>;
      }) => (() => void) | void;
    } | undefined;
    const service = watchlistServiceOf(injected.get('investWatchlists'));
    if (webServer === undefined || typeof webServer.register !== 'function' || service === undefined) {
      console.info('[dsh-invest-watchlist] webServer/investWatchlists 未就绪,动态分组路由未注册。');
      return;
    }
    const dispose = webServer.register({
      kind: 'prefix',
      path: DYNAMIC_PREFIX,
      handler: (req, res) => handleDynamicRoute(req, res, {
        service,
        llm: injected.get('llm') as LlmLike | undefined,
        sources: injected.get('investSources') as SourcesLike,
        sessions: injected.get('sessions') as SessionsLike | undefined,
        defaultModel: (() => {
          try {
            const selection = (injected.get('agentDefaultModel') as {
              currentSelection?: () => { provider?: unknown; model?: unknown };
            } | undefined)?.currentSelection?.();
            return typeof selection?.provider === 'string' && typeof selection.model === 'string'
              ? { provider: selection.provider, model: selection.model }
              : undefined;
          } catch { return undefined; }
        })(),
        warn: (message) => { console.warn(`[dsh-invest-watchlist] ${message}`); },
      }),
    });
    console.info(`[dsh-invest-watchlist] 已注册 ${DYNAMIC_PREFIX}/dynamic/*`);
    return typeof dispose === 'function' ? dispose : undefined;
  });

  ctx.inject(['investWatchlists', 'tools'], (injected) => {
    const service = watchlistServiceOf(injected.get('investWatchlists'));
    const tools = toolsServiceOf(injected.get('tools'));
    if (service === undefined || tools === undefined) {
      console.info('[dsh-invest-watchlist] investWatchlists/tools 未就绪,watchlist_* 工具未注册(其余功能不受影响)。');
      return;
    }
    const dispose = registerWatchlistTools(tools, service);
    console.info('[dsh-invest-watchlist] 已注册 watchlist_list/add/remove/move');
    return dispose;
  });
}
