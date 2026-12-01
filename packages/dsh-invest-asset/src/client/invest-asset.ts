/**
 * `ctx.investAsset` 的实现:把核心的组合订阅面折成给其它插件读的持仓快照。
 *
 * 组合订阅由宿主按身份合流、按变更推送，多个消费者只看一条上游；这里不持有
 * 轮询节奏，也不发 HTTP。
 *
 * @module dsh-invest-asset/client/invest-asset
 */

import type { InvestPortfoliosApi } from 'dsh-invest/client/service';
import type {
  InvestAssetHandlers,
  InvestAssetPortfolio,
  InvestAssetService,
  InvestAssetSubscribeOptions,
  InvestAssetSubscription,
} from './service.ts';

/** 造服务的依赖。 */
export interface InvestAssetServiceOptions {
  /** 核心的组合订阅面；服务构造时它可能还没到，所以做成 getter。 */
  readonly portfolios: () => InvestPortfoliosApi | undefined;
}

/**
 * 造 `ctx.investAsset`。
 * @param options - 组合订阅面的 getter。
 * @returns 只读服务面。
 */
export function createInvestAssetService(options: InvestAssetServiceOptions): InvestAssetService {
  return {
    subscribe(
      subOptions: InvestAssetSubscribeOptions,
      handlers: InvestAssetHandlers,
    ): InvestAssetSubscription | undefined {
      const api = options.portfolios();
      if (api === undefined) return undefined;
      return api.subscribe(subOptions, {
        onPortfolios(frame, meta) {
          const portfolios: InvestAssetPortfolio[] = frame.portfolios.map((portfolio) => ({
            id: portfolio.id,
            label: portfolio.label,
            scope: portfolio.scope,
            asOf: portfolio.asOf,
            positions: portfolio.positions.map((position) => ({
              instrumentId: position.instrumentId,
              ...(position.venue === undefined ? {} : { venue: position.venue }),
              qty: position.qty,
              avgPrice: position.avgPrice,
              markPrice: position.markPrice,
              notional: position.notional,
              unrealizedPnl: position.unrealizedPnl,
              weight: position.weight,
            })),
          }));
          handlers.onPortfolios({
            portfolios,
            failures: frame.failures.map((failure) => ({ id: failure.id, message: failure.message })),
          }, meta);
        },
        ...(handlers.onStatus === undefined ? {} : { onStatus: handlers.onStatus }),
        ...(handlers.onError === undefined ? {} : { onError: handlers.onError }),
      });
    },
  };
}
