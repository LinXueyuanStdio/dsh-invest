/**
 * 图标签条/菜单里的头像：ticker 首字母 + 稳定色位。
 *
 * 不画交易所 logo：我们不知道用户接的是哪个 venue，也不该替它伪造品牌。首字母加
 * 稳定色位已经够区分，且同一个标的永远同一色（数组顺序变化不会让人认错图）。
 *
 * @module dsh-invest/client/components/chart-avatar
 */

import type { ChartSummary } from '../../shared/charts.ts';

/** 标的的 ticker 段（`BINANCE:BTCUSDT` → `BTCUSDT`；坏图没有 instrument 时的后备）。 */
export function tickerOf(symbol: string): string {
  const at = symbol.indexOf(':');
  return at < 0 ? symbol : symbol.slice(at + 1);
}

/** 摘要里的 ticker：优先结构化身份，没有再退回派生串。 */
export function tickerOfChart(chart: ChartSummary): string {
  return chart.instrument?.ticker ?? tickerOf(chart.symbol);
}

/** 头像里的那个字母：ticker 首字母；没有标的时退回名字首字母。 */
export function avatarInitialOf(chart: ChartSummary): string {
  const source = tickerOfChart(chart) || chart.name;
  return (source.trim()[0] ?? '?').toUpperCase();
}

/**
 * 稳定色位：同一个 symbol 永远同一个底色。
 *
 * 用简单累加而不是随机/索引：数组顺序一变，颜色跟着变会让人以为认错了图。
 * @param seed - 通常是 symbol。
 * @returns 0–5。
 */
export function avatarToneOf(seed: string): number {
  let sum = 0;
  for (const char of seed) sum = (sum + char.codePointAt(0)!) % 6;
  return sum;
}
