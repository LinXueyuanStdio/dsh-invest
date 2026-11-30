/**
 * `ctx.investAsset` 的实现:把核心 `/trading/portfolios` 的客户端封装收窄成
 * 给其它插件读的持仓快照。
 *
 * 这里只做「读一次、折成契约」。轮询、选中、错误横幅仍归读它的那一侧
 * （资产页自己一套，自选页的持仓页签自己一套）—— 服务不持有全局状态，
 * 否则两个消费者会互相改彼此的刷新节奏。
 *
 * @module dsh-invest-asset/client/invest-asset
 */

import { createAssetApi, type FetchLike } from './api.ts';
import type {
  InvestAssetPortfolio,
  InvestAssetReadOptions,
  InvestAssetReadResult,
  InvestAssetService,
} from './service.ts';

/** 造服务的依赖（测试注入 fetch / 路由）。 */
export interface InvestAssetServiceOptions {
  readonly fetcher?: FetchLike;
  readonly basePath?: string;
}

/**
 * 造 `ctx.investAsset`。
 * @param options - fetch 与路由覆盖。
 * @returns 只读服务面。
 */
export function createInvestAssetService(options: InvestAssetServiceOptions = {}): InvestAssetService {
  return {
    async read(readOptions: InvestAssetReadOptions = {}): Promise<InvestAssetReadResult> {
      const api = createAssetApi({
        ...(options.fetcher === undefined ? {} : { fetcher: options.fetcher }),
        ...(options.basePath === undefined ? {} : { basePath: options.basePath }),
        sessionId: () => readOptions.sessionId,
        workspace: () => readOptions.workspace,
      });
      const result = await api.read();
      if (!result.ok) {
        return { ok: false, code: result.code, message: result.message, retryable: result.retryable };
      }
      const portfolios: InvestAssetPortfolio[] = result.portfolios.map((portfolio) => ({
        id: portfolio.id,
        label: portfolio.label,
        scope: portfolio.scope,
        asOf: portfolio.asOf,
        positions: portfolio.positions.map((position) => ({
          instrumentId: position.instrumentId,
          qty: position.qty,
          avgPrice: position.avgPrice,
          markPrice: position.markPrice,
          notional: position.notional,
          unrealizedPnl: position.unrealizedPnl,
          weight: position.weight,
        })),
      }));
      return {
        ok: true,
        portfolios,
        failures: result.failures.map((failure) => ({ id: failure.id, message: failure.message })),
      };
    },
  };
}
