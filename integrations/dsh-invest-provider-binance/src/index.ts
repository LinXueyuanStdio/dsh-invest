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
  MarketKey,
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
import { PLUGIN_NAME } from './shared/descriptor.ts';
import { binanceManifests } from './shared/manifest.ts';

/** 插件名(宿主 loader 诊断用)。 */
export const name = PLUGIN_NAME;

/** 行情源走静态注册面；其余面随 manifest 一起注册。 */
export const inject = ['invest'];

/** 执行切面覆盖的市场；顺序与 manifest 的 markets 一致。 */
const EXECUTION_MARKETS = [SPOT_MARKET, LINEAR_MARKET, INVERSE_MARKET] as const;

/** 所有市场都支持的模式；COIN-M 单独收窄。 */
const ALL_MODES: readonly ExecutionMode[] = ['paper', 'testnet', 'live'];

/**
 * 执行器 id 的市场段。
 *
 * 保留旧 id 语法（`<mode>:binance:usdm` / `coinm`）：交易账户与 paper 账本都按
 * executor id 索引，合并行情身份不能改它们。
 */
const EXECUTOR_SEGMENT: Readonly<Record<MarketKey, string>> = {
  [SPOT_MARKET]: 'spot',
  [LINEAR_MARKET]: 'usdm',
  [INVERSE_MARKET]: 'coinm',
};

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

/** 合并后的单份执行切面：一个身份、三个市场，模式按市场收窄。 */
function binanceExecution(): ExecutionFacet {
  return {
    perMarket: true,
    caps: {
      modes: [...ALL_MODES],
      markets: [...EXECUTION_MARKETS],
      methods: ['createOrder', 'cancelOrder', 'fetchBalance', 'fetchPositions'],
    },
    credential: BINANCE_CREDENTIAL_FIELDS,
    adapter: createBinanceExchange(),
    executorId: (mode, market) => `${mode}:binance:${EXECUTOR_SEGMENT[market] ?? market}`,
    // COIN-M 没有 paper；全局 caps.modes 表达不了，必须按市场收窄。
    modesFor: (market) => (market === INVERSE_MARKET ? (['testnet', 'live'] as const) : ALL_MODES),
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
  ctx.effect(
    () => ctx.invest.provideVenues(binanceManifests(binanceExecution())),
    'binance:venues',
  );
}
