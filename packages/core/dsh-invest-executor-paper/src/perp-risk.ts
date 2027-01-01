/** 永续模拟账：现金已含保证金。逐仓锁定的资金不参加全仓估值，也不能为其他仓位开仓。 */
import type { OrderInstrumentRef, TradingEffect } from 'dsh-invest';

export interface PerpPosition {
  qty: number;
  avgPrice: number;
  leverage: number;
  openedSeq: number;
  marginMode: 'cross' | 'isolated';
  /** 逐仓已收付的资金费也记入钱包。减仓时按剩余数量保留对应份额。 */
  isolatedFunding: number;
  maintenanceRate: number;
}

export interface PerpMarket {
  inverse: boolean;
  size: number;
  mark: number;
}

export function initialMargin(qty: number, price: number, leverage: number, market: Pick<PerpMarket, 'size' | 'inverse'>) {
  return Math.abs(qty) * market.size * (market.inverse ? 1 / price : price) / leverage;
}

function pnl(qty: number, avg: number, { mark, inverse, size }: PerpMarket) {
  return qty * size * (inverse ? 1 / avg - 1 / mark : mark - avg);
}

function threshold(position: PerpPosition, market: PerpMarket, collateral: number) {
  const { qty, avgPrice, maintenanceRate } = position;
  const units = qty * market.size;
  const maintenance = Math.abs(units) * maintenanceRate;
  const price = market.inverse
    ? (units + maintenance) / (collateral + units / avgPrice)
    : (units * avgPrice - collateral) / (units - maintenance);
  return Number.isFinite(price) && price > 0 ? price : undefined;
}

export function perpRisk(
  cash: number, positions: Record<string, PerpPosition>,
  marketOf: (symbol: string, position: PerpPosition) => PerpMarket,
  frozenCash = 0,
) {
  let margin = 0;
  let maintenanceMargin = 0;
  let crossMargin = 0;
  let crossCash = cash;
  let crossPnl = 0;
  let unrealized = 0;
  const rows = Object.entries(positions).map(([symbol, position]) => {
    const market = marketOf(symbol, position);
    const { qty, avgPrice, leverage, maintenanceRate, marginMode, isolatedFunding } = position;
    const { mark, size, inverse } = market;
    if (![mark, size, avgPrice, leverage].every(n => Number.isFinite(n) && n > 0)) throw new Error('invalid-perp-valuation');
    const notional = Math.abs(qty) * size * (inverse ? 1 : mark);
    const value = inverse ? notional / mark : notional;
    const maintenance = value * maintenanceRate;
    const profit = pnl(qty, avgPrice, market);
    const isolated = marginMode === 'isolated';
    const deposit = initialMargin(qty, avgPrice, leverage, market) - (isolated ? isolatedFunding : 0);
    margin += Math.max(0, deposit);
    maintenanceMargin += maintenance;
    unrealized += profit;
    if (isolated) crossCash -= deposit;
    else {
      crossMargin += deposit;
      crossPnl += profit;
    }
    return { symbol, position, market, notional, value, maintenance, profit, isolated, deposit,
      liquidationPrice: isolated ? threshold(position, market, deposit) : undefined };
  });
  const cross = rows.filter(row => !row.isolated);
  if (cross.length === 1) {
    const row = cross[0]!;
    row.liquidationPrice = threshold(row.position, row.market, crossCash);
  }
  const crossEquity = crossCash + crossPnl;
  const free = crossEquity - crossMargin - frozenCash;
  return {
    rows, cross, crossEquity, free,
    balance: { equity: cash + unrealized, maintenanceMargin, margin, frozenCash, availableCash: Math.max(0, free) },
  };
}

type Risk = ReturnType<typeof perpRisk>;

/** 先试算成交后的全账可用额。反手按平旧仓、开新仓一次校验，拒绝时不改原账。 */
export function perpTrade(input: {
  risk: Risk; symbol: string; signed: number; market: PerpMarket; leverage: number;
  marginMode: PerpPosition['marginMode']; maintenanceRate: number; seq: number; fee: number;
}) {
  const { risk, symbol, signed, market, leverage, seq, fee } = input;
  const price = market.mark;
  const row = risk.rows.find(item => item.symbol === symbol);
  const current = row?.position;
  const held = current?.qty ?? 0;
  const qty = held + signed;
  const increasing = held === 0 || Math.sign(held) === Math.sign(signed);
  const flip = !increasing && qty !== 0 && Math.sign(qty) !== Math.sign(held);
  const closed = increasing ? 0 : Math.min(Math.abs(held), Math.abs(signed));
  const realized = current && closed ? pnl(Math.sign(held) * closed, current.avgPrice, market) : 0;
  const fresh = !current || flip;
  const avgPrice = fresh ? price : !increasing ? current.avgPrice : market.inverse
    ? Math.abs(qty) / (Math.abs(held) / current.avgPrice + Math.abs(signed) / price)
    : (Math.abs(held) * current.avgPrice + Math.abs(signed) * price) / Math.abs(qty);
  const next: PerpPosition | undefined = qty === 0 ? undefined : {
    qty, avgPrice, leverage: increasing || flip ? leverage : current!.leverage,
    openedSeq: fresh ? seq : current.openedSeq,
    marginMode: fresh ? input.marginMode : current.marginMode,
    maintenanceRate: fresh ? input.maintenanceRate : current.maintenanceRate,
    isolatedFunding: fresh ? 0 : current.isolatedFunding * (increasing ? 1 : Math.abs(qty / held)),
  };
  if (next && (increasing || flip)) {
    if (!Number.isFinite(leverage) || leverage < 1 || !Number.isFinite(next.maintenanceRate)
      || next.maintenanceRate < 0 || next.maintenanceRate >= 1) return undefined;
    const deposit = initialMargin(qty, avgPrice, next.leverage, market) - next.isolatedFunding;
    const available = risk.free + (row?.deposit ?? 0) + (flip && row?.isolated ? realized : 0);
    if (!Number.isFinite(deposit) || deposit + fee > available + 1e-12) return undefined;
  }
  // 跳空穿仓时不能由同账户其他仓位补足损失。
  const debt = row?.isolated && closed ? Math.max(0, fee - realized - row.deposit * closed / Math.abs(held)) : 0;
  return { next, realized, debt, fresh };
}

export interface PerpSettlement {
  cash: number;
  realizedPnl: number;
  fees: number;
  badDebt: number;
  liquidated: boolean;
  pendingEffects: TradingEffect[];
  fundingAt: Record<string, number>;
  checkedAt: Record<string, number>;
}

/** 一个逐仓一个清算单元。全仓共同触发、坏账只记一次。所有效果随 checkpoint 保留至确认。 */
export function settleLiquidations(input: {
  book: PerpSettlement; positions: Record<string, PerpPosition>; risk: Risk;
  accountId: string; executorId: string; sessionId: string; currency: string;
  at: number; feeRate: number; acknowledged: readonly string[];
  instrument: (symbol: string) => OrderInstrumentRef;
  cancel: (matches: (symbol: string) => boolean) => string[];
  ledger?: (effect: TradingEffect, realized: number) => void;
}) {
  const { book, positions, risk, accountId, executorId, sessionId, currency, at, feeRate } = input;
  const ack = new Set(input.acknowledged);
  book.pendingEffects = book.pendingEffects.filter(effect => !ack.has(effect.effectId));
  const isolated = new Set(risk.rows.filter(row => row.isolated).map(row => row.symbol));
  function settle(rows: Risk['rows'], equity: number, cross: boolean) {
    const maintenanceMargin = rows.reduce((sum, row) => sum + row.maintenance, 0);
    // 用与标记价同量级的舍入容差，避免恰到展示的强平价却多撑一拍。
    const tolerance = rows.reduce((sum, row) => sum + row.value, 0) * Number.EPSILON * 8;
    if (!rows.length || equity - maintenanceMargin > tolerance) return;
    const fees = rows.reduce((sum, row) => sum + row.value * feeRate, 0);
    const badDebt = Math.max(0, fees - equity);
    const canceled = input.cancel(symbol => cross ? !isolated.has(symbol) : symbol === rows[0]!.symbol);
    let realized = 0;
    for (const [index, row] of rows.entries()) {
      const { symbol, position, market, notional, profit, liquidationPrice } = row;
      const instrument = input.instrument(symbol);
      const effect: TradingEffect = {
        kind: 'liquidation',
        effectId: 'liq:' + executorId + ':' + sessionId + ':' + instrument.ticker + ':' + position.openedSeq,
        accountId, instrument, side: position.qty > 0 ? 'sell' : 'buy', qty: Math.abs(position.qty),
        price: market.mark, notional, currency, feeNotional: row.value * feeRate, at, reason: 'maintenance-margin',
        ...(index === 0 && canceled.length ? { canceledOrderIds: canceled } : {}),
        detail: {
          markPrice: market.mark, equity, maintenanceMargin,
          ...(liquidationPrice !== undefined && { liquidationPrice }),
          ...(index === 0 && { badDebt }),
        },
      };
      input.ledger?.(effect, profit);
      book.pendingEffects.push(effect);
      realized += profit;
      delete positions[symbol];
      delete book.fundingAt[symbol];
      delete book.checkedAt[symbol];
    }
    book.realizedPnl += realized;
    book.fees += fees;
    book.cash += realized - fees + badDebt;
    book.badDebt += badDebt;
    if (cross && !isolated.size) {
      book.liquidated = true;
      book.cash = Math.max(0, equity - fees);
    }
  }
  for (const row of risk.rows) {
    if (row.isolated) settle([row], row.deposit + row.profit, false);
  }
  settle(risk.cross, risk.crossEquity, true);
  return [...book.pendingEffects];
}
