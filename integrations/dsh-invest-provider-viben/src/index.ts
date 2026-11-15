/**
 * host 半入口:登录协议与只读浏览的 **HTTP 代理**。
 *
 * 浏览器半不直接跨域打 Viben 的接口 —— 那会把 session cookie、CORS 与超时策略
 * 都摊到页面里,而且不同部署的域名不同。这里由 host 半:
 *
 *  · `POST /dsh-invest-viben/login`  转发一次邮箱登录,把会话 cookie 收在本进程内存;
 *  · `GET  /dsh-invest-viben/session` 用 cookie 问上游「我是谁」;
 *  · `POST /dsh-invest-viben/logout`  尽力通知上游,然后清本地;
 *  · `GET  /dsh-invest-viben/feed`    关注 / 发现 / 推荐三条动态流;
 *  · `GET  /dsh-invest-viben/hot`     排名快照(没有快照时退回热门搜索)。
 *
 * 边界:只允许本机访问、只读、不落盘、不打印凭据。缺 `webServer` 时插件照常装,
 * 只是浏览器半拿到 404 —— 那时首页仍然完整,只是这几个 tab 读不到数据。
 *
 * @module dsh-invest-provider-viben
 */

import { readConfig, type ConfigInput } from './config.ts';
import { handleVibenRoute } from './host/routes.ts';
import { createSessionStore } from './host/session.ts';
import { createVibenClient, type FetchLike } from './host/viben.ts';
import { LOG_PREFIX, PLUGIN_NAME, ROUTE_PREFIX } from './shared/descriptor.ts';

export { Config, normalizeBaseUrl, readConfig } from './config.ts';
export type { ConfigInput, VibenConfig } from './config.ts';

/** 插件名(宿主 loader 诊断用)。 */
export const name = PLUGIN_NAME;

/** host 半的 ctx 最小切面(所有服务都动态注入)。 */
export interface HostCtx {
  effect(fn: () => (() => void) | void, label?: string): void;
  inject?(
    deps: readonly string[],
    fn: (injected: { get(name: string): unknown }) => (() => void) | void,
  ): { dispose?: () => void } | void;
}

/** `webServer.register` 的最小形状。 */
interface WebServerLike {
  register?(route: {
    kind: 'prefix';
    path: string;
    handler: (req: unknown, res: unknown) => Promise<boolean>;
  }): (() => void) | void;
}

/** 测试用的额外入口(正式调用走 `apply`)。 */
export interface ApplyOptions {
  /** 出站 fetch(默认全局 fetch)。 */
  readonly fetcher?: FetchLike;
}

/**
 * 插件入口。
 * @param ctx - 宿主 context。
 * @param config - loader 行 `config:`(volatile,每次请求现读)。
 * @param options - 测试注入。
 */
export function apply(ctx: HostCtx, config?: ConfigInput, options: ApplyOptions = {}): void {
  const session = createSessionStore();
  const baseUrl = (): string => readConfig(config).baseUrl;
  const client = createVibenClient({
    baseUrl,
    ...(options.fetcher === undefined ? {} : { fetcher: options.fetcher }),
  });

  if (typeof ctx.inject !== 'function') {
    console.warn(`${LOG_PREFIX} ctx.inject 不可用,登录/浏览路由未注册(首页不受影响)。`);
    return;
  }

  ctx.inject(['webServer'], (injected) => {
    const webServer = injected.get('webServer') as WebServerLike | undefined;
    if (webServer === undefined || typeof webServer.register !== 'function') {
      console.info(`${LOG_PREFIX} webServer 未就绪,/dsh-invest-viben 路由未注册(首页照常)。`);
      return;
    }
    let dispose: (() => void) | void;
    try {
      dispose = webServer.register({
        kind: 'prefix',
        path: ROUTE_PREFIX,
        handler: (req, res) => handleVibenRoute(req as never, res as never, {
          config: () => ({ baseUrl: baseUrl() }),
          session,
          client,
          warn: (message) => { console.warn(`${LOG_PREFIX} ${message}`); },
        }),
      });
    } catch (error) {
      console.warn(`${LOG_PREFIX} 路由注册被拒:${error instanceof Error ? error.message : String(error)}`);
      return;
    }
    console.info(`${LOG_PREFIX} 已注册 ${ROUTE_PREFIX}/*(登录 + 动态/热榜,只读,仅本机)`);
    return typeof dispose === 'function' ? dispose : undefined;
  });
}
