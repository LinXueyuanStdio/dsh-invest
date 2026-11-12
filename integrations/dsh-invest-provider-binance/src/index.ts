/**
 * 宿主半入口:把 Binance 的五个面注册进 dsh-invest 的微内核。
 *
 * 核心不认识 `klines` / `exchangeInfo` / `PERPETUAL`,也不知道 HMAC 签名怎么拼;
 * 它只提供五张空注册表。缺了这个包,图表里没有 `BINANCE.HOST`,交易账户页没有
 * Binance 适配器,行情湖也没有 `binance:usdm` 这一格,标的详情没有盘口。
 *
 * 本模块**不** value-import 核心,也不被核心 import —— 两侧只共享类型契约。
 *
 * @module dsh-invest-provider-binance
 */

import type {
  EgressFetch,
  ExecutionFacet,
  ExecutorFactory,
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
import { createBinanceExchange } from './host/binance-exchange.ts';
import { createBinanceCoinmDriver, createBinanceUsdmDriver } from './host/binance-usdm.ts';
import { binanceDetailProvider } from './host/detail.ts';
import { PLUGIN_NAME } from './shared/descriptor.ts';
import { binanceManifests } from './shared/manifest.ts';
import { registerAll, type CtxLike } from './shared/register.ts';

/** 插件名(宿主 loader 诊断用)。 */
export const name = PLUGIN_NAME;

/** 三条行情源走静态注册面；其余面仍各自动态注入、缺席只告警。 */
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

/**
 * 本地模拟盘支持的 Binance 市场。
 */
const PAPER_MARKETS = [
  { id: 'paper:binance:spot', venue: 'binance', marketType: 'spot' },
  { id: 'paper:binance:usdm', venue: 'binance', marketType: 'usdm' },
] as const;

/**
 * 执行器工厂：线上三档 + 本地模拟盘。
 *
 * paper 与 testnet/live 走同一个 `ExecutorFactory` 面 —— 核心不需要知道哪一个是
 * 模拟；费率、保证金、资金费的差异全部在两个实现内部。
 */
function executorFactories(): ExecutorFactory[] {
  // spot / usdm 已走 manifest execution 切面；这里只剩 coinm（无 manifest venue）。
  return (['testnet', 'live'] as const).map((mode) => ({
    id: `${mode}:binance:coinm`,
    venue: 'binancecoinm',
    mode,
    create: (scope: ExecutorScope) => ({
      ...createBinanceCoinmExecutor({ fetchOf: fetchOf(scope), now: scope.now }),
      id: `${mode}:binance:coinm`,
      venue: 'binancecoinm',
      mode,
      modes: [mode],
    }),
  }));
}

/** spot 的执行切面：paper/testnet/live 共用一个 id 语法。 */
function spotExecution(): ExecutionFacet {
  return {
    caps: { modes: ['paper', 'testnet', 'live'], markets: ['spot'], methods: ['createOrder', 'cancelOrder', 'fetchBalance'] },
    credential: [],
    executorId: (mode) => `${mode}:binance:spot`,
    create(mode, scope) {
      if (mode === 'paper') {
        return createBinanceSpotPaperExecutor({ scope, id: 'paper:binance:spot', venue: 'binance', now: scope.now });
      }
      return {
        ...createBinanceExecutor({ fetchOf: fetchOf(scope), now: scope.now }),
        id: `${mode}:binance:spot`,
        mode,
        modes: [mode],
      };
    },
  };
}

/** USDⓈ-M 的执行切面：旧 id 用 `usdm`，不是 marketKey。 */
function futuresExecution(): ExecutionFacet {
  return {
    caps: { modes: ['paper', 'testnet', 'live'], markets: ['linear-usdt'], methods: ['createOrder', 'cancelOrder', 'fetchPositions'] },
    credential: [],
    executorId: (mode) => `${mode}:binance:usdm`,
    create(mode, scope) {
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
        venue: 'binancefutures',
        mode,
        modes: [mode],
      };
    },
  };
}

/**
 * 插件入口。
 *
 * 四个面各自动态注入、各自告警:任何一个服务缺席都不该把宿主启动链拖下去。
 * @param ctx - 宿主插件 context。
 */
export function apply(ctx: InvestHostCtx & CtxLike): void {
  ctx.effect(() => ctx.invest.provideVenues(binanceManifests({ spot: spotExecution(), futures: futuresExecution() })), 'binance:venues');
  registerAll(ctx, {
    executorFactories: executorFactories(),
    exchange: createBinanceExchange(),
    lakeDrivers: [
      // usdm 已走 manifest lake 切面；coinm 仍直接注册。
      (http) => createBinanceCoinmDriver(http),
    ],
    details: [binanceDetailProvider()],
  });
}
