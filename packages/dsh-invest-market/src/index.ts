/**
 * host 半入口：行情快照缓存的落盘与 HTTP 面。
 *
 * 页面数据仍然全部来自 `ctx.invest.data` 的 dataset 推送（新浪 / 腾讯 / 东财
 * provider）；host 半**不取数、不调度**，只做两件事：
 *
 * 1. **记住上次看到的那一帧**：`$DSH_HOME/invest/market/datasets.sqlite`。
 *    页面重开时先读它，把九个分区直接画出来，再等 WS 的新帧就地刷新。
 * 2. **让清理有归属**：卸载时关库、撤销路由；两半都幂等。
 *
 * 接缝全部可缺席：`webServer` 不在就不注册路由（页面只是没有跨会话缓存，
 * 仍然能用 WS 出数）；`invest` 不在就回落 `$DSH_HOME` 规则。缺任何一条都只 warn，
 * 绝不让插件 pending —— 行情页的主体在浏览器半。
 *
 * @module dsh-invest-market
 */

import { homedir } from 'node:os';
import { join } from 'node:path';
import type { SceneDeclaration } from 'dsh-invest';
import { createMarketCacheDb } from './host/dataset-cache.ts';
import { MARKET_SCENES } from './shared/scenes.ts';
import {
  handleMarketRoute,
  MARKET_ROUTE_PREFIX,
  writeMarketNotFound,
  type MarketRouteRequest,
  type MarketRouteResponse,
} from './host/routes.ts';

/** 插件名（宿主 loader 诊断用；路由前缀与缓存目录都以它为准）。 */
export const name = 'dsh-invest-market';

/** host 半的 ctx 最小切面（三条服务接缝都可缺席）。 */
export interface HostCtx {
  effect(fn: () => (() => void) | void, label?: string): void;
  /** cordis 内建日志服务；缺席时退回 console。 */
  logger?: unknown;
  /** 动态注入：依赖到位才执行回调，依赖缺席不会让插件 pending。 */
  inject?(
    deps: readonly string[],
    fn: (injected: { get(name: string): unknown }) => (() => void) | void,
  ): { dispose?: () => void } | void;
  /** 同步采样一个已就绪的服务（只用来提前拿 `invest.homeDir`）。 */
  get?(name: string): unknown;
}

/** `ctx.invest` 里本插件用到的结构切面（不 import 核心的运行期）。 */
interface InvestSeamLike {
  readonly homeDir?: string;
  readonly features?: readonly string[];
  provideScene?(declaration: SceneDeclaration): (() => void) | void;
}

/** 宿主 webServer 的最小面（`kind: 'prefix'` 一条就够）。 */
interface WebServerLike {
  register(route: {
    kind: 'prefix';
    path: string;
    handler: (req: MarketRouteRequest, res: MarketRouteResponse) => Promise<boolean>;
  }): (() => void) | void;
}

/** 日志端口：宿主给什么用什么，拿不到就退回 console。 */
interface MarketLogger {
  warn(message: string): void;
  error(message: string): void;
  info(message: string): void;
}

/** 把异常折成一句可读文本（不 value-import 核心的 describeError）。 */
function describeError(error: unknown): string {
  return error instanceof Error ? error.message : String(error);
}

/** 探测宿主 logger 的形状；结构探测，不假定它是函数还是对象。 */
function loggerOf(ctx: HostCtx): MarketLogger {
  let named: { warn?(message: string): void; error?(message: string): void; info?(message: string): void } | undefined;
  if (typeof ctx.logger === 'function') {
    try {
      named = (ctx.logger as (name?: string) => { warn?(message: string): void; error?(message: string): void; info?(message: string): void })(
        name,
      );
    } catch {
      named = undefined;
    }
  } else if (typeof ctx.logger === 'object' && ctx.logger !== null) {
    named = ctx.logger as { warn?(message: string): void; error?(message: string): void; info?(message: string): void };
  }
  return {
    warn: (message) => {
      if (typeof named?.warn === 'function') named.warn(message);
      else console.warn(`[${name}] ${message}`);
    },
    error: (message) => {
      if (typeof named?.error === 'function') named.error(message);
      else console.error(`[${name}] ${message}`);
    },
    info: (message) => {
      if (typeof named?.info === 'function') named.info(message);
      else console.info(`[${name}] ${message}`);
    },
  };
}

/** `$DSH_HOME`；不直接读 `process` 全局，免得 `types: []` 下拿不到那份全局声明。 */
function envHome(): string | undefined {
  const env = (globalThis as {
    process?: { env?: Record<string, string | undefined> };
  }).process?.env;
  const value = env?.['DSH_HOME'];
  return typeof value === 'string' && value.trim() !== '' ? value : undefined;
}

/**
 * 解析本机 home。
 *
 * 优先用宿主已经解析好的 `invest.homeDir` —— 插件各自再读一遍环境变量的结果，就是设了
 * `DSH_HOME` 之后各看各的。拿不到才按同一条规则回落。
 * @param ctx - 宿主上下文。
 * @returns 绝对路径。
 */
function homeDirOf(ctx: HostCtx): string {
  try {
    const seam = ctx.get?.('invest') as InvestSeamLike | undefined;
    const homeDir = seam?.homeDir;
    if (typeof homeDir === 'string' && homeDir.trim() !== '') return homeDir;
  } catch {
    // `get` 在构造期抛错（极旧宿主）按「拿不到」处理，回落环境变量。
  }
  return envHome() ?? join(homedir(), '.dsh');
}

/**
 * 插件入口。
 * @param ctx - 宿主上下文。
 */
export function apply(ctx: HostCtx): void {
  const log = loggerOf(ctx);
  const cacheFile = join(homeDirOf(ctx), 'invest', 'market', 'datasets.sqlite');
  const cache = createMarketCacheDb({ file: cacheFile, warn: (message) => log.warn(message) });

  ctx.effect(() => () => {
    cache.dispose();
  }, 'dsh-invest-market: lifecycle');

  if (typeof ctx.inject !== 'function') {
    log.warn('ctx.inject 不可用:行情快照缓存路由未注册(页面仍可用,只是重开要等首帧)。');
    return;
  }

  /*
   * 场景声明：与 webServer 分开注入。核心没有场景面时只 warn，旧 dataset id 的
   * 页面仍然可以工作（本版本客户端已改发场景 id，所以这条 warn 意味着版本不匹配，
   * 而不是“可以继续用”）。
   */
  ctx.inject(['invest'], (injected) => {
    const seam = injected.get('invest') as InvestSeamLike | undefined;
    if (seam === undefined || typeof seam.provideScene !== 'function') {
      log.error('invest 没有 provideScene：行情场景未注册（核心版本不匹配）。');
      return;
    }
    if (seam.features !== undefined && !seam.features.includes('scenes')) {
      log.error('invest.features 不含 scenes：行情场景未注册（核心版本不匹配）。');
      return;
    }
    const disposers: Array<() => void> = [];
    for (const scene of MARKET_SCENES) {
      try {
        const dispose = seam.provideScene(scene);
        if (typeof dispose === 'function') disposers.push(dispose);
      } catch (error) {
        log.warn(`场景 ${scene.id} 注册失败：${describeError(error)}`);
      }
    }
    return () => {
      for (const dispose of disposers) dispose();
    };
  });

  ctx.inject(['webServer'], (injected) => {
    const webServer = injected.get('webServer') as WebServerLike | undefined;
    if (webServer === undefined || typeof webServer.register !== 'function') {
      log.warn('webServer 未就绪,行情快照缓存路由未注册(页面仍可用,只是重开要等首帧)。');
      return;
    }
    try {
      const dispose = webServer.register({
        kind: 'prefix',
        path: MARKET_ROUTE_PREFIX,
        /*
         * 前缀路由**必须答满**：webServer 不看返回值，谁都不写响应就是挂住连接。
         * `handleMarketRoute` 已经认领整段前缀；这里再兜一次，覆盖「载体把前缀剥掉、
         * 交给我们一条相对路径」的形态（那种路径在它眼里是前缀之外的）。
         */
        handler: async (req, res) => {
          const handled = await handleMarketRoute(req, res, {
            cache,
            cacheFile,
            warn: (message) => log.warn(message),
          });
          if (!handled) writeMarketNotFound(req, res);
          return handled;
        },
      });
      log.info(`已注册 ${MARKET_ROUTE_PREFIX}/*`);
      return typeof dispose === 'function' ? dispose : undefined;
    } catch (error) {
      log.warn(`行情快照缓存路由未注册(可能已被注册):${describeError(error)}`);
      return;
    }
  });
}
