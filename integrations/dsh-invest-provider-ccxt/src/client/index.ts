/**
 * 浏览器半:把 Coinbase / Hyperliquid 的**图表侧身份**注册进核心。
 *
 * 这两个交易所原本由核心自带(核心既提供宿主 venue,也 import Vela 的
 * `CoinbaseProvider` / `HyperliquidProvider` 给浏览器直连)。微内核之后两半都在这里:
 *
 * - 宿主 venue 走 `investSources`(ccxt 的 `fetchOHLCV`);
 * - 浏览器直连 provider 与周期表走 `ctx.invest.charts`。
 *
 * @module dsh-invest-provider-ccxt/client
 */

import type { CtxLike, InjectedCtxLike } from '../shared/register.ts';

/** 插件名(宿主 loader 诊断用,必须与包名一致)。 */
export const name = 'dsh-invest-provider-ccxt';

/** 周期表(与宿主源一致;Coinbase 只有六档)。 */
const TIMEFRAMES = {
  coinbase: ['1', '5', '15', '60', '360', 'D'] as const,
  hyperliquid: ['1', '5', '15', '30', '60', '240', 'D', 'W', 'M'] as const,
  default: ['1', '5', '15', '30', '60', '240', 'D', 'W', 'M'] as const,
};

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

/** 要注册的 provider:只有 Coinbase / Hyperliquid 有浏览器直连实现。 */
function registrations(): Parameters<ChartRegistryLike['register']>[0][] {
  /*
   * **只声明周期,不注册浏览器直连实现**。
   *
   * 原先 `coinbase` / `hyperliquid` 用的是 Vela 自带 provider,它们在浏览器里直接
   * 打交易所(Vela 建索引时逐个拉整份目录,页面开着就每分钟一次)。规矩改成「前端
   * 不取数」之后,这两个源的数据一律走宿主的 `/data/:venue/*`(宿主有代理、gzip、
   * 行情湖与计量);这里只留下周期表,让宿主的同一个源报同样的周期。
   */
  return [
    { id: 'coinbase', timeframes: TIMEFRAMES.coinbase },
    { id: 'hyperliquid', timeframes: TIMEFRAMES.hyperliquid },
    { id: 'okx', timeframes: TIMEFRAMES.default },
    { id: 'bybit', timeframes: TIMEFRAMES.default },
    { id: 'kraken', timeframes: TIMEFRAMES.default },
  ];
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
        const disposers = registrations().map((entry) => charts.register(entry));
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
