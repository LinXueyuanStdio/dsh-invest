/**
 * 浏览器半:把 Binance 的**图表侧身份**注册进核心。
 *
 * 浏览器直连 provider(`BINANCE:BTCUSDT` 里的 `BINANCE`):Vela 自带的
 * `BinanceProvider`,现在由本包提供 —— 核心不再 import 它。
 *
 * 走 `ctx.invest.charts` 而不是 value-import 核心:后者会把核心浏览器半打进本包,
 * 宿主里出现第二份注册表。`ctx.invest` 是核心提供的服务面,与窗口/自选的接法是同一条。
 *
 * @module dsh-invest-provider-binance/client
 */

import { BinanceProvider } from '@luxalgo/vela/providers/binance';
import type { CtxLike, InjectedCtxLike } from '../shared/register.ts';

/** 插件名(宿主 loader 诊断用,必须与包名一致)。 */
export const name = 'dsh-invest-provider-binance';

/** 现货 / 永续 / 测试网共用 Binance 的 interval 字母表。 */
const TIMEFRAMES = ['1', '5', '15', '30', '60', '240', 'D', 'W', 'M'] as const;

/** `ctx.invest.charts` 的最小切面(核心服务面)。 */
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

/**
 * 要注册的三条身份。
 *
 * 只有现货有浏览器直连 provider;永续与测试网只登记周期 —— 它们的数
 * 一律经宿主的 `.HOST` 路由取,不直连交易所。
 */
function registrations(): Parameters<ChartRegistryLike['register']>[0][] {
  return [
    {
      id: 'binance',
      create: () => new BinanceProvider(),
      timeframes: TIMEFRAMES,
    },
    { id: 'binancefutures', timeframes: TIMEFRAMES },
    { id: 'binance-testnet', timeframes: TIMEFRAMES },
  ];
}

/**
 * 浏览器半入口。
 * @param ctx - 客户端插件 context。
 */
export function apply(ctx: CtxLike): void {
  if (typeof ctx.inject !== 'function') {
    console.warn('[dsh-invest-provider-binance] ctx.inject 不可用,图表 provider 未注册');
    return;
  }
  ctx.inject(['invest'], (injected: InjectedCtxLike) => {
    const invest = injected.get('invest') as InvestLike | undefined;
    const charts = invest?.charts;
    if (charts === undefined || typeof charts.register !== 'function') {
      console.warn('[dsh-invest-provider-binance] ctx.invest.charts 不可用,图表 provider 未注册');
      return;
    }
    const effect = typeof injected.effect === 'function' ? injected.effect : ctx.effect;
    const register = (): (() => void) | undefined => {
      try {
        const disposers = registrations().map((entry) => charts.register(entry));
        return () => { for (const dispose of disposers) dispose(); };
      } catch (error) {
        console.warn(`[dsh-invest-provider-binance] 图表 provider 注册失败:${String(error)}`);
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
      console.warn(`[dsh-invest-provider-binance] 图表 provider 注册失败:${String(error)}`);
    }
  });
}
