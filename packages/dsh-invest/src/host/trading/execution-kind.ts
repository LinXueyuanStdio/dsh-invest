/**
 * ExecutorFactory id → 执行会话的 `kind`。
 *
 * provider 的 market 段是规范市场键或它自己的品种名：`spot`、`linear-usdt`、
 * `inverse-btc`、`linear-usdc`、`stock`、`etf`、`prediction`、`fx`、`us-stock`、
 * `stock:1d` 等。这里只做**显示/分组**归类，不改变 provider 的 id；无法识别的
 * market 保留原名，绝不丢注册。
 */

const TIMEFRAME = /^\d+[mhdw]$/i;

/** id 的 market 段：跳过年份周期后缀（stock:1d）。 */
export function marketSegmentOf(executorId: string): string | undefined {
  const parts = executorId.split(':').slice(2);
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

/** 执行器 id → kind。plugin 从 id 的第二段取。 */
export function kindOfExecutorId(executorId: string): string {
  const parts = executorId.split(':');
  const pluginId = parts[1] ?? '';
  return kindOfMarket(marketSegmentOf(executorId), pluginId);
}
