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
import { createBinanceUsdmFunding } from './host/binance-usdm-funding.ts';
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
  return [
    ...PAPER_MARKETS.map((paper) => ({
      id: paper.id,
      venue: paper.venue,
      mode: 'paper' as const,
      create: (scope: ExecutorScope) => paper.marketType === 'spot'
        ? createBinanceSpotPaperExecutor({
          scope,
          id: paper.id,
          venue: paper.venue,
          now: scope.now,
        })
        : createBinanceUsdmPaperExecutor({
          scope,
          id: paper.id,
          venue: paper.venue,
          now: scope.now,
        }),
    })),
    ...(['testnet', 'live'] as const).flatMap((mode) => [
      {
        id: `${mode}:binance:spot`,
        venue: 'binance',
        mode,
        create: (scope: ExecutorScope) => ({
          ...createBinanceExecutor({ fetchOf: fetchOf(scope), now: scope.now }),
          id: `${mode}:binance:spot`,
          mode,
          modes: [mode],
        }),
      },
      {
        id: `${mode}:binance:usdm`,
        venue: 'binancefutures',
        mode,
        create: (scope: ExecutorScope) => ({
          ...createBinanceFuturesExecutor({
            fetchOf: fetchOf(scope),
            now: scope.now,
            // 用户数据流要自己开 WS；代理规则由宿主注入（与行情推送同一套）。
            ...(scope.connect === undefined ? {} : { connectOf: scope.connect }),
          }),
          id: `${mode}:binance:usdm`,
          venue: 'binancefutures',
          mode,
          modes: [mode],
        }),
      },
      {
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
      },
    ]),
  ];
}

/**
 * 插件入口。
 *
 * 四个面各自动态注入、各自告警:任何一个服务缺席都不该把宿主启动链拖下去。
 * @param ctx - 宿主插件 context。
 */
export function apply(ctx: InvestHostCtx & CtxLike): void {
  ctx.effect(() => ctx.invest.provideVenues(binanceManifests()), 'binance:venues');
  registerAll(ctx, {
    executorFactories: executorFactories(),
    exchange: createBinanceExchange(),
    lakeDrivers: [
      // 永续驱动同时提供 bar 与 funding：paper 的资金费只读本地 funding 序列。
      (http) => ({
        id: 'binance',
        marketTypes: ['usdm'],
        kinds: ['trade'],
        bars: createBinanceUsdmDriver(http),
        funding: createBinanceUsdmFunding(http),
      }),
      (http) => createBinanceCoinmDriver(http),
    ],
    details: [binanceDetailProvider()],
  });
}
