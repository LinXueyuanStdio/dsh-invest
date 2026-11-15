/**
 * 宿主半入口:把 Binance 的七个面注册进 dsh-invest 的微内核。
 *
 * 核心不认识 `klines` / `exchangeInfo` / `PERPETUAL`,也不知道 HMAC 签名怎么拼;
 * 它只提供注册面。缺了这个包,图表里没有 `BINANCE.HOST`,交易账户页没有
 * Binance 适配器,行情湖也没有 `binance:spot|usdm|coinm` 这几格,标的详情没有盘口。
 *
 * 本模块**不** value-import 核心,也不被核心 import —— 两侧只共享类型契约。
 *
 * @module dsh-invest-provider-binance
 */

import type {
  EgressFetch,
  ExecutionFacet,
  ExecutionMode,
  ExecutorScope,
  InvestHostCtx,
  TradingAccount,
} from 'dsh-invest';
import type { BinanceFetch } from './host/binance-rest.ts';
import { createBinanceExecutor } from './host/binance-spot.ts';
import { createBinanceFuturesExecutor } from './host/binance-futures.ts';
import { createBinanceCoinmExecutor } from './host/binance-coinm.ts';
import { createBinanceSpotPaperExecutor } from './host/binance-spot-paper.ts';
import { createBinanceUsdmPaperExecutor } from './host/binance-usdm-paper.ts';
import { BINANCE_CREDENTIAL_FIELDS, createBinanceExchange } from './host/binance-exchange.ts';
import { INVERSE_MARKET, LINEAR_MARKET, SPOT_MARKET } from './shared/market.ts';
import {
  EXECUTION_MARKETS,
  EXECUTION_MODES,
  PLUGIN_NAME,
  binanceExecutorId,
  binanceModesFor,
} from './shared/descriptor.ts';
import { binanceManifests } from './shared/manifest.ts';

/**
 * 在 `ctx.effect` 里注册；effect 在回调之后抛错时显式撤销，避免注册活过插件生命周期。
 * @param ctx - 宿主 context（只需要 effect）。
 * @param label - effect 的诊断名。
 * @param register - 真正的注册；返回值就是它的 disposer。
 */
function registerVenueEffect(
  ctx: { effect(callback: () => (() => void) | void, label: string): unknown },
  label: string,
  register: () => (() => void) | undefined,
): void {
  let dispose: (() => void) | undefined;
  try {
    ctx.effect(() => {
      dispose = register();
      return dispose;
    }, label);
  } catch (error) {
    if (typeof dispose === 'function') dispose();
    throw error;
  }
}

/** 插件名(宿主 loader 诊断用)。 */
export const name = PLUGIN_NAME;

/** 行情源走静态注册面；其余面随 manifest 一起注册。 */
export const inject = ['invest'];

/**
 * 把执行器的工作区出站面折成 Binance REST 的形状。
 *
 * 每次下单/probe 都重新取一次 `egress`:代理是用户随时会改的设置。
 * @param scope - 工作区作用域。
 * @returns `fetchOf`。
 */
function fetchOf(scope: ExecutorScope): (account: TradingAccount) => Promise<BinanceFetch> {
  return async (account) => {
    const egress: EgressFetch = await scope.egress(account.connectionId);
    return async (url, init) => {
      const response = await egress(url, init);
      return { ok: response.ok, status: response.status, json: () => response.json() };
    };
  };
}

/** 现货执行器（paper 走本地账本，testnet/live 共用一个实现）。 */
function spotExecutor(mode: ExecutionMode, scope: ExecutorScope) {
  if (mode === 'paper') {
    return createBinanceSpotPaperExecutor({ scope, id: 'paper:binance:spot', venue: 'binance', now: scope.now });
  }
  return {
    ...createBinanceExecutor({ fetchOf: fetchOf(scope), now: scope.now }),
    id: `${mode}:binance:spot`,
    venue: 'binance',
    mode,
    modes: [mode],
  };
}

/** USDⓈ-M 执行器；旧 id 段是 `usdm`，不是 marketKey。 */
function usdmExecutor(mode: ExecutionMode, scope: ExecutorScope) {
  if (mode === 'paper') {
    return createBinanceUsdmPaperExecutor({ scope, id: 'paper:binance:usdm', venue: 'binance', now: scope.now });
  }
  return {
    ...createBinanceFuturesExecutor({
      fetchOf: fetchOf(scope),
      now: scope.now,
      ...(scope.connect === undefined ? {} : { connectOf: scope.connect }),
    }),
    id: `${mode}:binance:usdm`,
    venue: 'binance',
    mode,
    modes: [mode],
  };
}

/** COIN-M 执行器：没有本地模拟盘，paper 由 `modesFor` 挡在投影之外。 */
function coinmExecutor(mode: ExecutionMode, scope: ExecutorScope) {
  if (mode === 'paper') throw new Error('binance: COIN-M 没有本地模拟盘（paper）执行器。');
  return {
    ...createBinanceCoinmExecutor({ fetchOf: fetchOf(scope), now: scope.now }),
    id: `${mode}:binance:coinm`,
    venue: 'binance',
    mode,
    modes: [mode],
  };
}

/**
 * 合并后的单份执行切面：一个身份、三个市场，模式按市场收窄。
 *
 * 导出给一致性测试：它需要与 `apply()` 注册的**同一份**参数，而不是为了跑
 * `describeVenue` 再手搓一份空 execution（空构造会放过投影缺陷）。
 * @returns 执行切面。
 */
export function binanceExecutionFacet(): ExecutionFacet {
  return {
    perMarket: true,
    caps: {
      modes: [...EXECUTION_MODES],
      markets: [...EXECUTION_MARKETS],
      methods: ['createOrder', 'cancelOrder', 'fetchBalance', 'fetchPositions'],
    },
    credential: BINANCE_CREDENTIAL_FIELDS,
    adapter: createBinanceExchange(),
    executorId: binanceExecutorId,
    // COIN-M 没有 paper；全局 caps.modes 表达不了，必须按市场收窄。
    modesFor: binanceModesFor,
    createIn(mode, market, scope) {
      if (market === SPOT_MARKET) return spotExecutor(mode, scope);
      if (market === LINEAR_MARKET) return usdmExecutor(mode, scope);
      if (market === INVERSE_MARKET) return coinmExecutor(mode, scope);
      throw new Error(`binance: 不认识的市场 ${market}`);
    },
  };
}

/**
 * 插件入口。
 *
 * 任一服务缺席都不该把宿主启动链拖下去：行情面随 manifest 注册，其余能力
 * 由 manifest 的切面声明。
 * @param ctx - 宿主插件 context。
 */
export function apply(ctx: InvestHostCtx): void {
  registerVenueEffect(
    ctx,
    'binance:venues',
    () => ctx.invest.provideVenues(binanceManifests(binanceExecutionFacet())),
  );
}
