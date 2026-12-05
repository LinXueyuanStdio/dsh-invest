/**
 * ExecutorFactory id → 执行会话的 `kind`。
 *
 * provider 的 market 段是规范市场键或它自己的品种名：`spot`、`linear-usdt`、
 * `inverse-btc`、`linear-usdc`、`stock`、`etf`、`prediction`、`fx`、`us-stock`、
 * `stock:1d` 等。这里只做**显示/分组**归类，不改变 provider 的 id；无法识别的
 * market 保留原名，绝不丢注册。
 */

import { parseExecutorId } from '../../shared/trading/executor-id.ts';

const TIMEFRAME = /^\d+[mhdw]$/i;

/** 市场键里的周期段（`stock:1d`）不是市场，取第一个非周期段。 */
function marketOfMarketType(marketType: string): string | undefined {
  const parts = marketType.split(':');
  return parts.find((part) => part !== '' && !TIMEFRAME.test(part)) ?? parts.at(-1);
}

/** 执行器 id 的 market 段；只服务「工厂没声明 marketType」的旧插件。 */
export function marketSegmentOf(executorId: string): string | undefined {
  const rest = parseExecutorId(executorId).marketType;
  return rest === undefined ? undefined : marketOfMarketType(rest);
}

/** market 段 → 新执行会话 kind。 */
export function kindOfMarket(market: string | undefined, pluginId: string): string {
  switch (market) {
    case 'linear-usdt':
    case 'inverse-btc':
    case 'linear-usdc':
    case 'linear-pusd':
    case 'perp':
      return 'perp';
    case 'spot':
      return 'spot';
    case 'stock':
      if (pluginId === 'longbridge') return 'hk';
      if (pluginId === 'huatai') return 'ashare';
      return 'stock';
    case 'us-stock':
      return 'stock';
    case 'etf':
      return 'etf';
    case 'prediction':
      return 'prediction';
    case 'fx':
      return 'fx';
    default:
      return market === undefined || market === '' ? pluginId : market;
  }
}

/** 执行器 id → kind。plugin 段由规范解析器给，不按冒号切。 */
export function kindOfExecutorId(executorId: string): string {
  const parsed = parseExecutorId(executorId);
  // 没有模式段就没有 plugin 段：`parseExecutorId` 会把整串当 venue。
  const pluginId = parsed.mode === undefined ? '' : parsed.venue;
  return kindOfMarket(marketSegmentOf(executorId), pluginId);
}

/**
 * 从执行器的显式字段算 kind。
 *
 * 显式 `marketType` 是权威；`venue` 参与「同一个市场键在不同 provider 有不同语义」
 * 的分支（`stock` 在长桥是港股、在华泰是 A 股）。字段都没有时返回空串，由调用方决定
 * 是否回退到 id 推导。
 * @param executor - 带 `marketType` / `venue` 的执行器或工厂。
 * @returns 执行会话 kind。
 */
export function kindOfExecutor(executor: { readonly marketType?: string; readonly venue?: string }): string {
  const market = executor.marketType === undefined ? undefined : marketOfMarketType(executor.marketType);
  return kindOfMarket(market, executor.venue ?? '');
}
