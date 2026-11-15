/**
 * 浏览器半:把 curated 五个源的**周期表**登记进核心图表。
 *
 * 原先 Coinbase / Hyperliquid 的浏览器直连 provider 已经退役:数据一律走宿主
 * `/data/:venue/*`(代理、缓存、湖与计量都在宿主),这里只声明每个源支持的周期。
 *
 * @module dsh-invest-provider-ccxt/client
 */

import { SOURCES, timeframesOf } from '../shared/descriptor.ts';
import type { CtxLike, InjectedCtxLike } from '../shared/context.ts';

/** 插件名(宿主 loader 诊断用,必须与包名一致)。 */
export const name = 'dsh-invest-provider-ccxt';

/*
 * 周期表不再手写第二份：与宿主初始 caps 共用 `timeframesOf(SOURCES)`。发现完成
 * 后宿主 `/sources` 的 `meta.timeframes` 优先，这张表只在元数据还没到之前兜底。
 */

interface ChartRegistryLike {
  register(provider: {
    readonly id: string;
    readonly create?: () => unknown;
    readonly timeframes?: readonly string[];
  }): () => void;
}

interface InvestLike {
  readonly charts?: ChartRegistryLike;
}

/** 要登记的周期表:curated 五个源都只声明周期,不带浏览器直连实现。 */
export function chartRegistrations(): Parameters<ChartRegistryLike['register']>[0][] {
  /*
   * **只声明周期,不注册浏览器直连实现**。
   *
   * 原先 `coinbase` / `hyperliquid` 用的是 Vela 自带 provider,它们在浏览器里直接
   * 打交易所(Vela 建索引时逐个拉整份目录,页面开着就每分钟一次)。规矩改成「前端
   * 不取数」之后,这两个源的数据一律走宿主的 `/data/:venue/*`(宿主有代理、gzip、
   * 行情湖与计量);这里只留下周期表,让宿主的同一个源报同样的周期。
   */
  return SOURCES.map((source) => ({
    id: source.id,
    timeframes: timeframesOf(source),
  }));
}

/**
 * 浏览器半入口。
 * @param ctx - 客户端插件 context。
 */
export function apply(ctx: CtxLike): void {
  if (typeof ctx.inject !== 'function') {
    console.warn('[dsh-invest-provider-ccxt] ctx.inject 不可用,图表 provider 未注册');
    return;
  }
  ctx.inject(['invest'], (injected: InjectedCtxLike) => {
    const invest = injected.get('invest') as InvestLike | undefined;
    const charts = invest?.charts;
    if (charts === undefined || typeof charts.register !== 'function') {
      console.warn('[dsh-invest-provider-ccxt] ctx.invest.charts 不可用,图表 provider 未注册');
      return;
    }
    const effect = typeof injected.effect === 'function' ? injected.effect : ctx.effect;
    const register = (): (() => void) | undefined => {
      try {
        const disposers = chartRegistrations().map((entry) => charts.register(entry));
        return () => { for (const dispose of disposers) dispose(); };
      } catch (error) {
        console.warn(`[dsh-invest-provider-ccxt] 图表 provider 注册失败:${String(error)}`);
        return undefined;
      }
    };
    if (typeof effect !== 'function') {
      register();
      return;
    }
    try {
      effect(() => register(), 'charts:client');
    } catch (error) {
      console.warn(`[dsh-invest-provider-ccxt] 图表 provider 注册失败:${String(error)}`);
    }
  });
}
