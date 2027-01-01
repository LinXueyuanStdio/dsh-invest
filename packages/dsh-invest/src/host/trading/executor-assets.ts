/** 由同一帧会话数据派生账户指标。此处没有账户连接或读取交易所的端口。 */
import type { ExecutorSessionView } from 'dsh-invest-executor-api';
import { positionUnrealizedOf } from 'dsh-invest-executor';
import type { HoldingView, OrderInstrumentRef, PortfolioPosition, PortfolioView, TradingAccount } from '../../shared/trading/index.ts';
import { buildAccountPortfolio, portfolioViewId } from '../../shared/trading/index.ts';
import type { ExecutorProjection } from './runtime.ts';

type Account = ExecutorProjection['accounts'][number];
type Snapshot = Pick<ExecutorProjection, 'positions' | 'executors' | 'reconcile'>;

export function amount(value: string | null | undefined): number | undefined {
  if (typeof value !== 'string' || value.trim() === '') return undefined;
  const n = Number(value);
  return Number.isFinite(n) ? n : undefined;
}

export function accountAssets(view: Snapshot, account: Account) {
  const executor = view.executors?.find(item => item.accountId === account.accountId);
  const equity = amount(account.equity);
  function instrumentOf(instrument: OrderInstrumentRef) {
    const venue = instrument.venue || account.venue;
    const market = instrument.market || (venue === account.venue ? executor?.marketType : undefined);
    return { venue, ticker: instrument.ticker, ...(market && { market }) };
  }
  const positions = view.positions.filter(row => row.accountId === account.accountId).map(row => {
    const { instrument: ref, ...rest } = row;
    const instrument = instrumentOf(ref);
    const qty = amount(row.qty);
    const mark = amount(row.mark);
    const inverse = instrument.market?.startsWith('inverse-');
    const nominal = amount(row.notional) ?? (!inverse && qty !== undefined && mark !== undefined
      ? qty * mark : undefined);
    const signed = nominal === undefined || qty === undefined ? undefined : Math.sign(qty) * Math.abs(nominal);
    // 反向合约的名义面值是报价币，权重的分母则是结算币权益。
    const value = !inverse ? signed : signed !== undefined && mark && mark > 0 ? signed / mark : undefined;
    const weight = value === undefined || !equity ? null : value / equity;
    return { row: { ...rest, instrument, weight }, signed, value };
  });
  const complete = account.positionsComplete === true;
  const exposure = complete && positions.every(p => p.value !== undefined)
    ? {
      net: positions.reduce((sum, p) => sum + p.value!, 0),
      gross: positions.reduce((sum, p) => sum + Math.abs(p.value!), 0),
      currency: account.currency,
    }
    : { ok: false, code: complete ? 'missing-valuation' : 'incomplete-positions' };
  const reconciliation = (view.reconcile ?? []).filter(item => item.accountId === account.accountId)
    .map(({ instrument, ...item }) => ({ ...item, ...(instrument && { instrument: instrumentOf(instrument) }) }));
  return { executor, equity, positions, exposure, reconciliation };
}

/** 资产页一条执行会话一本账。即使是相同标的，也保留各账户原有的仓位行。 */
export function strategySessionAssetView(
  view: Omit<ExecutorProjection, 'fills'>, label: string,
): PortfolioView | undefined {
  if (view.failed || !view.strategyId || !view.accounts.length) return undefined;
  const scope = { kind: 'strategy', strategyId: view.strategyId, executorSessionId: view.executorSessionId } as const;
  const positions: PortfolioPosition[] = [];
  let net = 0, gross = 0, realizedPnl = 0, unrealizedPnl = 0;
  let realizedPnlIncomplete = false;
  let asOf = view.createdAt;
  let seen = 0;
  for (const account of view.accounts) {
    if (!account.positionsComplete) return undefined;
    asOf = Math.max(asOf, account.observedAt ?? view.createdAt);
    const realized = amount(account.realizedPnl);
    if (realized === undefined) realizedPnlIncomplete = true;
    else realizedPnl += realized;
    const { positions: rows } = accountAssets(view, account);
    seen += rows.length;
    for (const { row, signed } of rows) {
      const qty = amount(row.qty);
      if (qty === 0) continue;
      const avgPrice = amount(row.avg);
      const mark = amount(row.mark);
      if (!row.instrument.ticker || qty === undefined || avgPrice === undefined) return undefined;
      const hasMark = mark !== undefined && mark > 0;
      const markPrice = hasMark ? mark : avgPrice;
      const inverse = row.instrument.market?.startsWith('inverse-');
      if (inverse && signed === undefined) return undefined;
      const notional = !hasMark && !inverse ? qty * markPrice : signed ?? qty * markPrice;
      const pnl = amount(row.unrealizedPnl) ?? positionUnrealizedOf({
        instrument: row.instrument, qty, avg: avgPrice, mark: markPrice, notional,
      });
      if (pnl === undefined) return undefined;
      net += notional;
      gross += Math.abs(notional);
      unrealizedPnl += pnl;
      positions.push({
        instrument: row.instrument, qty, avgPrice, markPrice, notional, unrealizedPnl: pnl, weight: 0,
        markSource: hasMark ? 'snapshot' : 'cost',
        leverage: row.leverage ?? account.leverage, marginMode: row.marginMode ?? account.marginMode,
        margin: amount(row.margin), liquidationPrice: amount(row.liquidationPrice),
      });
    }
  }
  if (seen !== view.positions.length) return undefined;
  return {
    id: portfolioViewId(scope), scope, label, sessionTitle: view.title, asOf,
    positions: positions.map(p => ({ ...p, weight: gross ? p.notional / gross : 0 })),
    exposure: { net, gross }, realizedPnl, unrealizedPnl,
    ...(realizedPnlIncomplete && { realizedPnlIncomplete }),
  };
}

export const ACCOUNT_SECTIONS = ['summary', 'exposure', 'performance', 'reconciliation'] as const;

export function readAccountSections(
  view: ExecutorSessionView, account: ExecutorSessionView['accounts'][number], requested: readonly string[],
) {
  const sections: Record<string, unknown> = {};
  const { executor, exposure, reconciliation } = accountAssets(view, account);
  const market = executor?.marketType;
  if (requested.includes('summary')) {
    const { instruments, ...summary } = account;
    sections.summary = { ...summary, market, instruments };
  }
  if (requested.includes('exposure')) sections.exposure = exposure;
  if (requested.includes('reconciliation')) sections.reconciliation = reconciliation;
  if (requested.includes('performance')) {
    const realized = amount(account.realizedPnl);
    const unrealizedPnl = account.unrealizedPnl ?? view.portfolio?.byAccount.find(row => row.accountId === account.accountId)?.unrealizedPnl;
    const unrealized = amount(unrealizedPnl);
    const delta = account.initialCash !== undefined && amount(account.equity) !== undefined
      ? Number(account.equity) - account.initialCash : undefined;
    sections.performance = {
      equity: account.equity, currency: account.currency, dayPnl: account.dayPnl,
      realizedPnl: account.realizedPnl, unrealizedPnl,
      totalPnl: realized === undefined || unrealized === undefined ? null : realized + unrealized,
      initialCash: account.initialCash, equityChange: delta,
    };
  }
  return { availableSections: ACCOUNT_SECTIONS, sections };
}

/** 资产页和自选持仓只接受完整会话持仓。没有仓位快照时由调用方报告缺失。 */
export function accountAssetView(
  view: ExecutorProjection, account: Account, config: TradingAccount, asOf: number, recordedPnl: () => number,
): PortfolioView | undefined {
  if (!account.positionsComplete) return undefined;
  const { executor, equity, positions, reconciliation } = accountAssets(view, account);
  const holdings: HoldingView[] = [];
  for (const { row, signed } of positions) {
    const qty = amount(row.qty);
    const avgPrice = amount(row.avg);
    const markPrice = amount(row.mark);
    if (qty === 0) continue;
    if (!row.instrument.ticker || qty === undefined || avgPrice === undefined || markPrice === undefined || signed === undefined) {
      return undefined;
    }
    holdings.push({
      instrument: row.instrument, qty, avgPrice, markPrice, notional: Math.abs(signed),
      leverage: row.leverage ?? account.leverage, marginMode: row.marginMode ?? account.marginMode,
      margin: amount(row.margin), liquidationPrice: amount(row.liquidationPrice),
    });
  }
  const base = buildAccountPortfolio({
    accountId: account.accountId, label: config.label || account.label || config.id, asOf: account.observedAt ?? asOf,
    cash: amount(account.cash), availableCash: amount(account.availableCash), equity, positions: holdings,
    realizedPnl: amount(account.realizedPnl) ?? recordedPnl(),
    ...(executor && { executor: {
      executorId: account.executorId, pluginId: executor.pluginId, kind: executor.kind, venue: account.venue,
      mode: config.mode, marketType: executor.marketType, currency: account.currency ?? undefined,
    } }),
  });
  return {
    ...base,
    unrealizedPnl: amount(account.unrealizedPnl) ?? base.unrealizedPnl,
    reconciliation: reconciliation.flatMap(item => {
      if (!item.instrument || item.status !== 'drift' || item.outstanding === false) return [];
      const instrument = item.instrument;
      return item.diff.flatMap(diff => {
        if (!['qty', 'position', 'external-position'].includes(diff.field)) return [];
        const oursQty = amount(diff.local);
        const venueQty = amount(diff.external);
        return oursQty === undefined || venueQty === undefined ? []
          : [{ instrument, oursQty, venueQty, diffQty: venueQty - oursQty }];
      });
    }),
  };
}
