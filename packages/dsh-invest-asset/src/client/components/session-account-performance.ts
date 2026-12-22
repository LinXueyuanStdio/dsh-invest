/**
 * 账户总收益：盈亏取账户的已实现 + 未实现（与资产页同一份组合数据），
 * 收益率以净投入资本（权益 - 总盈亏）为分母；paper 账户按初始资金。
 * 数据尚未就绪时返回 undefined，权益历史只负责 24 小时与曲线。
 */
import type { ExecutorSessionView } from 'dsh-invest-executor-api';
import type { WatchlistQuote } from 'dsh-invest/client/service';
import type { AssetPortfolio } from '../types.ts';
import { viewsWithMarks } from '../model.ts';

export interface AccountPerformance {
  readonly pnl: number;
  readonly equity: number;
  readonly totalReturn: number | undefined;
}

function amountOf(raw: string | null | undefined): number | undefined {
  if (raw === undefined || raw === null || raw.trim() === '') return undefined;
  const value = Number(raw);
  return Number.isFinite(value) ? value : undefined;
}

/** 账户总盈亏与总收益率；没有完整账户数据时不拿权益历史顶替。 */
export function accountPerformanceOf(
  view: ExecutorSessionView,
  portfolios: readonly AssetPortfolio[] | undefined,
  quotes: ReadonlyMap<string, WatchlistQuote>,
): AccountPerformance | undefined {
  if (view.accounts.length === 0) return undefined;
  if (portfolios !== undefined) {
    const accountIds = new Set(view.accounts.map((account) => account.accountId));
    const liveAccounts = view.accounts.filter((account) => account.mode === 'live' || account.mode === 'testnet');
    const slices = portfolios.filter((slice) => slice.scope.kind === 'account' && accountIds.has(slice.scope.accountId));
    const covered = liveAccounts.length > 0 && liveAccounts.every((account) =>
      slices.some((slice) => slice.scope.kind === 'account' && slice.scope.accountId === account.accountId));
    const currency = view.portfolio.currency;
    const currencyOk = currency !== '' && currency !== 'mixed'
      && slices.every((slice) => slice.executor?.currency === undefined || slice.executor.currency === currency);
    if (covered && currencyOk) {
      const marks = new Map<string, number>();
      for (const [key, quote] of quotes) {
        if (quote.price !== undefined && Number.isFinite(quote.price) && quote.price > 0) marks.set(key, quote.price);
      }
      const marked = viewsWithMarks(portfolios, marks).filter((slice) =>
        slice.scope.kind === 'account' && accountIds.has(slice.scope.accountId));
      let pnl = 0;
      let equity = 0;
      let capital = 0;
      let usable = true;
      for (const slice of marked) {
        if (slice.equity === undefined || !Number.isFinite(slice.equity)) {
          usable = false;
          break;
        }
        pnl += slice.realizedPnl + slice.unrealizedPnl;
        equity += slice.equity;
        capital += slice.equity - slice.realizedPnl - slice.unrealizedPnl;
      }
      if (usable) {
        return { pnl, equity, totalReturn: capital > 0 ? (pnl / capital) * 100 : undefined };
      }
    }
  }
  if (view.accounts.every((account) => account.initialCash !== undefined && Number.isFinite(account.initialCash))) {
    const initial = view.accounts.reduce((sum, account) => sum + (account.initialCash ?? 0), 0);
    const equity = amountOf(view.portfolio.equity) ?? view.accounts.reduce((sum, account) => sum + (amountOf(account.equity) ?? 0), 0);
    if (initial > 0) {
      const pnl = equity - initial;
      return { pnl, equity, totalReturn: (pnl / initial) * 100 };
    }
  }
  return undefined;
}
