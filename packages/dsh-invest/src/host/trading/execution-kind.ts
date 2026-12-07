/**
 * executor 的显式 marketType/venue → 执行会话的 `kind`。
 *
 * provider 的 market 段是规范市场键或它自己的品种名：`spot`、`linear-usdt`、
 * `inverse-btc`、`linear-usdc`、`stock`、`etf`、`prediction`、`fx`、`us-stock`、
 * `stock:1d` 等。这里只做**显示/分组**归类，不改变 provider 的 id；无法识别的
 * market 保留原名，绝不丢注册。
 */

const TIMEFRAME = /^\d+[mhdw]$/i;

/** 市场键里的周期段（`stock:1d`）不是市场，取第一个非周期段。 */
function marketOfMarketType(marketType: string): string | undefined {
  const parts = marketType.split(':');
  return parts.find((part) => part !== '' && !TIMEFRAME.test(part)) ?? parts.at(-1);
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


/**
 * 从执行器的显式字段算 kind。
 *
 * 显式 `marketType` 是权威；`venue` 参与「同一个市场键在不同 provider 有不同语义」
 * 的分支（`stock` 在长桥是港股、在华泰是 A 股）。字段都没有时返回空串，由调用方决定。
 * @param executor - 带 `marketType` / `venue` 的执行器或工厂。
 * @returns 执行会话 kind。
 */
export function kindOfExecutor(executor: { readonly marketType?: string; readonly venue?: string }): string {
  const market = executor.marketType === undefined ? undefined : marketOfMarketType(executor.marketType);
  return kindOfMarket(market, executor.venue ?? '');
}
