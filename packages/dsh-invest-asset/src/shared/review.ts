/** 账户快照只保留区间比较需要的数字，绝不把策略切片或整份会话发给笔记存储。 */
import type { PortfolioView } from 'dsh-invest/client/service';

export interface BalancePoint {
  readonly at: number;
  readonly equity: number;
  readonly realized: number;
  readonly open: number;
}

export interface BalanceSeries {
  readonly account: string;
  readonly label: string;
  readonly currency: string;
  readonly points: readonly BalancePoint[];
}

export type BalanceSample = Omit<BalanceSeries, 'points'> & BalancePoint;

export interface JournalNote {
  readonly id: string;
  readonly text: string;
  readonly tags: string[];
}

export const REVIEW_PATH = '/dsh-invest-asset/review';

export function samplesOf(views: readonly PortfolioView[]): BalanceSample[] {
  return views.flatMap((view) => {
    if (view.scope.kind !== 'account' || view.equity === undefined || view.executor?.currency === 'mixed'
      || ![view.asOf, view.equity, view.realizedPnl, view.unrealizedPnl].every(Number.isFinite)) return [];
    return [{
      account: view.scope.accountId, label: view.label, currency: view.executor?.currency?.trim() ?? '',
      at: view.asOf, equity: view.equity, realized: view.realizedPnl, open: view.unrealizedPnl,
    }];
  });
}

/** 收益只取账本盈亏的变化。权益差额可能含出入金、外部成交、估值口径变化等。 */
export function attributionOf(points: readonly BalancePoint[]) {
  if (points.length < 2) return undefined;
  const start = points[0]!;
  const end = points[points.length - 1]!;
  const realized = end.realized - start.realized;
  const open = end.open - start.open;
  const change = end.equity - start.equity;
  return { realized, open, change, pnl: realized + open, residual: change - (realized + open) };
}

export function tagsOf(raw: string): string[] {
  return [...new Set(raw.split(/[，,]/u).map((tag) => tag.trim()).filter(Boolean))];
}
