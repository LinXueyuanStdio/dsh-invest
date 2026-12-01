/**
 * 资产页的纯模型:切片筛选、汇总、持仓行与对账残差。
 *
 * 这里**不重算组合**:账户/策略切片由核心派生,资产页只是换一种读法。唯一允许的
 * 派生是展示层需要的方向/权重百分比 —— 它们不改写金额,也不补缺失值。
 *
 * @module dsh-invest-asset/client/model
 */

import type { AssetPortfolio, AssetPosition, AssetReconciliationRow } from './types.ts';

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

/** 持仓排序:敞口(市值绝对值)或未实现盈亏。 */
export type PositionSort = 'exposure' | 'pnl';

/** 持仓方向筛选。 */
export type PositionSide = 'all' | 'long' | 'short';

/**
 * 持仓的可见行:先按方向筛,再按排序。
 *
 * 两个排序都按降序;并列时先看敞口再看标的,保证刷新之间顺序稳定。
 * @param view - 组合切片。
 * @param sort - 排序方式。
 * @param side - 方向筛选。
 * @returns 行。
 */
export function visiblePositionRows(
  view: AssetPortfolio,
  sort: PositionSort,
  side: PositionSide,
): readonly AssetPositionRow[] {
  const rows = positionRowsOf(view).filter((row) => side === 'all' || row.side === side);
  if (sort === 'exposure') return rows;
  return [...rows].sort((left, right) => {
    const byPnl = right.unrealizedPnl - left.unrealizedPnl;
    if (byPnl !== 0) return byPnl;
    const byNotional = Math.abs(right.notional) - Math.abs(left.notional);
    return byNotional !== 0
      ? byNotional
      : (left.instrumentId < right.instrumentId ? -1 : left.instrumentId > right.instrumentId ? 1 : 0);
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

/** 多空构成:分母是毛敞口,空头取绝对值。 */
export interface AssetComposition {
  readonly gross: number;
  readonly longPct: number;
  readonly shortPct: number;
}

/**
 * 多空构成。
 *
 * 刻意用 `notional` 而不是 `weight`:账户的 weight 以权益为分母、策略以 gross 为分母,
 * 两种切片放在同一条带子上不可比。
 * @param views - 当前切片的组合。
 * @returns 构成;没有持仓时 gross 为 0、两个比例为 0。
 */
export function compositionOf(views: readonly AssetPortfolio[]): AssetComposition {
  let long = 0;
  let short = 0;
  for (const view of views) {
    for (const position of view.positions) {
      if (position.notional > 0) long += position.notional;
      else if (position.notional < 0) short += -position.notional;
    }
  }
  const gross = long + short;
  return {
    gross,
    longPct: gross === 0 ? 0 : long / gross,
    shortPct: gross === 0 ? 0 : short / gross,
  };
}

/** 集中度:一个标的占分母的份额。 */
export interface AssetConcentration {
  readonly instrumentId: string;
  readonly share: number;
}

/**
 * 集中度:同一标的跨组合合并后,取绝对值最大的那一个。
 *
 * 分母随切片不同(账户是权益、策略是毛敞口),所以调用方给;分母缺失或为 0 时
 * 不编造比例。
 * @param views - 当前切片的组合。
 * @param denominator - 份额分母。
 * @returns 集中度;没有持仓或分母不可用时 undefined。
 */
export function concentrationOf(
  views: readonly AssetPortfolio[],
  denominator: number | undefined,
): AssetConcentration | undefined {
  if (denominator === undefined || !(denominator > 0)) return undefined;
  const byInstrument = new Map<string, number>();
  for (const view of views) {
    for (const position of view.positions) {
      byInstrument.set(
        position.instrumentId,
        (byInstrument.get(position.instrumentId) ?? 0) + position.notional,
      );
    }
  }
  let best: { readonly instrumentId: string; readonly absolute: number } | undefined;
  for (const [instrumentId, notional] of byInstrument) {
    const absolute = Math.abs(notional);
    if (best === undefined || absolute > best.absolute) best = { instrumentId, absolute };
  }
  if (best === undefined || best.absolute === 0) return undefined;
  return { instrumentId: best.instrumentId, share: best.absolute / denominator };
}

/**
 * 打开时该落在哪个切片:偏好那一侧没有组合时落到另一侧。
 * @param views - 全部组合。
 * @param preferred - 偏好切片。
 * @returns 有数据的那一侧;两侧都没有时仍按偏好。
 */
export function preferredSliceOf(
  views: readonly AssetPortfolio[],
  preferred: AssetSlice,
): AssetSlice {
  const has = (slice: AssetSlice): boolean => views.some((view) => view.scope.kind === slice);
  if (has(preferred)) return preferred;
  const other: AssetSlice = preferred === 'account' ? 'strategy' : 'account';
  return has(other) ? other : preferred;
}

/** 页级对账行:带上它属于哪个组合。 */
export interface AssetReconRow extends AssetReconciliationRow {
  readonly portfolioId: string;
  readonly portfolioLabel: string;
}

/**
 * 页级对账残差:所有账户切片的非零行,按差额绝对值降序。
 * @param views - 全部组合(策略没有对账)。
 * @returns 行。
 */
export function reconciliationRowsOf(views: readonly AssetPortfolio[]): readonly AssetReconRow[] {
  const rows: AssetReconRow[] = [];
  for (const view of views) {
    if (view.scope.kind !== 'account') continue;
    for (const row of reconciliationIssuesOf(view)) {
      rows.push({ ...row, portfolioId: view.id, portfolioLabel: view.label });
    }
  }
  return rows.sort((left, right) => {
    const byDiff = Math.abs(right.diffQty) - Math.abs(left.diffQty);
    if (byDiff !== 0) return byDiff;
    return left.portfolioLabel < right.portfolioLabel
      ? -1
      : left.portfolioLabel > right.portfolioLabel
        ? 1
        : left.instrumentId < right.instrumentId ? -1 : left.instrumentId > right.instrumentId ? 1 : 0;
  });
}
