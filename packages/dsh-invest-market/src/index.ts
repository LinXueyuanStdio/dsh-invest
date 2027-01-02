/**
 * host 半入口：场景声明与数据面接线。
 *
 * 页面数据全部来自 `ctx.invest.data` 的 dataset 推送（新浪 / 腾讯 / 东财 provider）；
 * ETF 由 host 通过 investReads 后台更新，页面通过核心订阅已计算的截面。
 *
 * `invest` 不在时只 warn，绝不让插件 pending —— 行情页的主体在浏览器半。
 *
 * @module dsh-invest-market
 */

import type { InvestReadsService, InvestScheduleService, InvestSeam, SceneDeclaration } from 'dsh-invest';
import { dailyDataset } from './host/derivatives.ts';
import { DAILY } from './shared/derivatives.ts';
import { returnsDataset } from './host/world-returns.ts';
import { crossBorderDataset } from './host/cross-border.ts';
import { registerGlobal } from './host/global.ts';
import { flowDataset } from './host/etf-dataset.ts';
import { FLOW_SCENE, FLOW_SOURCE } from './shared/etf-flow.ts';
import { MARKET_SCENES } from './shared/scenes.ts';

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
}

/** `ctx.invest` 里本插件用到的结构切面（不 import 核心的运行期）。 */
interface InvestSeamLike {
  readonly features?: readonly string[];
  provideScene?(declaration: SceneDeclaration): (() => void) | void;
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

/**
 * 插件入口。
 * @param ctx - 宿主上下文。
 */
export function apply(ctx: HostCtx): void {
  const log = loggerOf(ctx);
  if (typeof ctx.inject !== 'function') {
    log.warn('ctx.inject 不可用:行情场景未注册(页面仍可用,只是没有跨源选源)。');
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
    try {
      registerGlobal(seam as InvestSeam, name, disposers);
    } catch (error) {
      log.warn(`全球行情注册失败：${describeError(error)}`);
    }
    return () => {
      for (const dispose of disposers) dispose();
    };
  });

  let registry: { list(): readonly { path: string }[] } | undefined;
  ctx.inject(['workspaceRegistry'], (injected) => {
    const current = injected.get('workspaceRegistry') as typeof registry;
    if (typeof current?.list === 'function') registry = current;
    return () => { if (registry === current) registry = undefined; };
  });
  // 两个动态服务可先后到达。旧核心缺调度服务时仍可按需读 dataset。
  let active: ReturnType<typeof flowDataset> | undefined;
  let holidays: () => readonly string[] = () => [];
  let scheduler: InvestScheduleService | undefined;
  let stop: (() => void) | undefined;
  const bindSchedule = () => {
    if (!active || !scheduler?.define) return;
    stop?.();
    try {
      stop = active.start(scheduler, () => registry?.list().map((item) => item.path).filter(Boolean) ?? [], holidays);
    } catch (error) {
      log.warn(`ETF 自动更新注册失败：${describeError(error)}`);
    }
  };
  ctx.inject(['investSchedule'], (injected) => {
    const current = injected.get('investSchedule') as InvestScheduleService | undefined;
    scheduler = current;
    bindSchedule();
    return () => {
      if (scheduler !== current) return;
      stop?.();
      scheduler = undefined;
    };
  });
  ctx.inject(['invest', 'investReads'], (injected) => {
    const invest = injected.get('invest') as InvestSeam | undefined;
    const reads = injected.get('investReads') as InvestReadsService | undefined;
    if (!invest?.provideDataset || !invest.provideSceneBinding || !reads?.dataset || !reads.hasDataset) return;
    const cleanup: (() => void)[] = [];
    for (const dataset of [crossBorderDataset(reads, name), returnsDataset(reads, name)]) {
      let remove: (() => void) | undefined;
      try {
        remove = invest.provideDataset(dataset);
        const unbind = invest.provideSceneBinding({ scene: dataset.id, source: dataset.id, sceneVersion: 1, plugin: name });
        cleanup.push(() => { unbind(); remove?.(); });
      } catch (error) {
        remove?.();
        log.warn(`全球行情注册失败：${describeError(error)}`);
      }
    }
    return () => cleanup.forEach(dispose => dispose());
  });
  ctx.inject(['invest', 'investReads'], (injected) => {
    const invest = injected.get('invest') as InvestSeam | undefined;
    const reads = injected.get('investReads') as InvestReadsService | undefined;
    if (!invest?.provideDataset || !invest.provideSceneBinding || !reads?.dataset || !reads.hasDataset) return;
    let removeDaily: (() => void) | undefined;
    try {
      removeDaily = invest.provideDataset(dailyDataset(reads, name));
      const unbind = invest.provideSceneBinding({ scene: DAILY, source: DAILY, sceneVersion: 1, plugin: name });
      return () => { unbind(); removeDaily?.(); };
    } catch (error) {
      removeDaily?.();
      log.warn(`期货期权排行注册失败：${describeError(error)}`);
    }
  });
  ctx.inject(['invest', 'investReads'], (injected) => {
    const invest = injected.get('invest') as InvestSeam | undefined;
    const reads = injected.get('investReads') as InvestReadsService | undefined;
    if (!invest?.provideDataset || !invest.provideSceneBinding || !reads?.dataset || !reads.hasDataset) return;
    const flow = flowDataset(reads, invest.homeDir, log.warn);
    let remove: (() => void) | undefined;
    try {
      remove = invest.provideDataset(flow.provider);
      const unbind = invest.provideSceneBinding({ scene: FLOW_SCENE, source: FLOW_SOURCE, sceneVersion: 1, plugin: name });
      holidays = () => {
        const venues = invest.venues?.() ?? [];
        for (const id of ['tencent', 'baostock.sh.stock', 'baostock.sz.stock']) {
          const dates = venues.find(venue => venue.id === id)?.markets
            .find(market => market.clock?.timezone === 'Asia/Shanghai')?.clock?.holidays;
          if (dates?.length) return dates;
        }
        return [];
      };
      active = flow;
      bindSchedule();
      return () => {
        if (active === flow) active = undefined;
        flow.close();
        unbind();
        remove?.();
      };
    } catch (error) {
      remove?.();
      flow.close();
      log.warn(`ETF 资金流注册失败：${describeError(error)}`);
    }
  });
}
