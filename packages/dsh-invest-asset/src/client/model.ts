/**
 * 资产页的纯模型:切片筛选、汇总、持仓行与对账残差。
 *
 * 这里**不重算组合**:账户/策略切片由核心派生,资产页只是换一种读法。唯一允许的
 * 派生是展示层需要的方向/权重百分比 —— 它们不改写金额,也不补缺失值。
 *
 * @module dsh-invest-asset/client/model
 */

import type { AssetPortfolio, AssetPosition, AssetReconciliationRow } from './api.ts';

/** 切片维度。 */
export type AssetSlice = 'account' | 'strategy';

/** 一次汇总。 */
export interface AssetTotals {
  readonly count: number;
  readonly positions: number;
  /** 只有账户切片有;一个切片都没给权益时缺席(不是 0)。 */
  readonly equity?: number;
  /** 只有账户切片有;一个切片都没给现金时缺席(不是 0)。 */
  readonly cash?: number;
  readonly net: number;
  readonly gross: number;
  readonly realizedPnl: number;
  readonly unrealizedPnl: number;
}

/**
 * 按切片维度过滤。
 * @param views - 全部组合切片。
 * @param slice - 维度。
 * @returns 该维度的切片(保持核心给的顺序)。
 */
export function sliceViews(
  views: readonly AssetPortfolio[],
  slice: AssetSlice,
): readonly AssetPortfolio[] {
  return views.filter((view) => view.scope.kind === slice);
}

/**
 * 汇总某个切片的组合。
 *
 * 权益与现金**只来自账户切片**;策略不拥有资金,所以不给 0,而是缺席 —— 界面上
 * 画 `—`,不画一个看起来像真的 0。
 * @param views - 全部组合切片。
 * @param slice - 维度。
 * @returns 汇总。
 */
export function totalsOf(views: readonly AssetPortfolio[], slice: AssetSlice): AssetTotals {
  const selected = sliceViews(views, slice);
  let equity: number | undefined;
  let cash: number | undefined;
  let net = 0;
  let gross = 0;
  let realizedPnl = 0;
  let unrealizedPnl = 0;
  let positions = 0;
  for (const view of selected) {
    if (view.equity !== undefined && Number.isFinite(view.equity)) {
      equity = (equity ?? 0) + view.equity;
    }
    if (view.cash !== undefined && Number.isFinite(view.cash)) {
      cash = (cash ?? 0) + view.cash;
    }
    net += view.exposure.net;
    gross += view.exposure.gross;
    realizedPnl += view.realizedPnl;
    unrealizedPnl += view.unrealizedPnl;
    positions += view.positions.length;
  }
  return {
    count: selected.length,
    positions,
    ...(equity === undefined ? {} : { equity }),
    ...(cash === undefined ? {} : { cash }),
    net,
    gross,
    realizedPnl,
    unrealizedPnl,
  };
}

/** 持仓表的一行。 */
export interface AssetPositionRow extends AssetPosition {
  readonly side: 'long' | 'short' | 'flat';
  /** 未实现盈亏率;成本为 0 时缺席(不编造百分比)。 */
  readonly pnlPct?: number;
}

/**
 * 持仓行:按市值绝对值降序。
 * @param view - 组合切片。
 * @returns 行。
 */
export function positionRowsOf(view: AssetPortfolio): readonly AssetPositionRow[] {
  return [...view.positions]
    .sort((left, right) => {
      const byNotional = Math.abs(right.notional) - Math.abs(left.notional);
      return byNotional !== 0 ? byNotional : (left.instrumentId < right.instrumentId ? -1 : left.instrumentId > right.instrumentId ? 1 : 0);
    })
    .map((position) => {
      const basis = Math.abs(position.avgPrice * position.qty);
      return {
        ...position,
        side: position.qty > 0 ? 'long' : position.qty < 0 ? 'short' : 'flat',
        ...(basis > 0 ? { pnlPct: (position.unrealizedPnl / basis) * 100 } : {}),
      } satisfies AssetPositionRow;
    });
}

/**
 * 对账残差:只保留差额非零的行。
 * @param view - 组合切片(只有账户切片有对账)。
 * @returns 有差额的行,按差额绝对值降序。
 */
export function reconciliationIssuesOf(view: AssetPortfolio): readonly AssetReconciliationRow[] {
  return [...(view.reconciliation ?? [])]
    .filter((row) => Math.abs(row.diffQty) > 1e-9)
    .sort((left, right) => {
      const byDiff = Math.abs(right.diffQty) - Math.abs(left.diffQty);
      return byDiff !== 0 ? byDiff : (left.instrumentId < right.instrumentId ? -1 : left.instrumentId > right.instrumentId ? 1 : 0);
    });
}
