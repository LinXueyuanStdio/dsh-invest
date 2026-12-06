/**
 * CCXT 的本地模拟盘执行器（`paper:ccxt.<exchange>:<market>`）。
 *
 * 行情只读本地湖：湖里的 symbol 是 `encodeURIComponent(unified)`（`BTC%2FUSDT`），
 * 而交易面用 unified symbol（`BTC/USDT`）——执行器在取证时自己编码，和湖驱动
 * 写盘时的 `encodeLakeSymbol` 是同一套映射。
 *
 * 两种市场分开记账：
 * - `spot`：计价币现金 + 多头持仓；买入付名义 + 手续费，卖出收名义 − 手续费；
 * - 永续（`linear-*` / `inverse-*`）：结算币钱包 + 有符号持仓 + 保证金；手续费按
 *   名义收，已实现盈亏按 `(price − avg) × qty`。资金费暂不结算（湖里没有回填），
 *   这一点写在执行器的注释里，不假装有。
 *
 * 费率按交易所的公开 taker 档位取一个快照（见 {@link PAPER_FEE_BPS}）；没有
 * 条目的长尾交易所用 10 bps 的保守默认，而不是零费。
 *
 * @module dsh-invest-provider-ccxt/host/paper
 */

import type {
  ExecutorScope,
  HoldingView,
  OrderFill,
  OrderIntent,
  PaperBar,
  PaperInstrument,
  PaperMarketData,
  TradingAccount,
  TradingExecutor,
} from 'dsh-invest';
import { unifiedSymbolOf } from '../shared/symbols.ts';

/** 公开 taker 费率（基点）的快照；长尾缺省 10 bps。 */
export const PAPER_FEE_BPS: Readonly<Record<string, number>> = {
  coinbase: 60,
  kraken: 26,
  okx: 10,
  bybit: 10,
  hyperliquid: 4.5,
  polymarket: 10,
};

/** 长尾交易所的保守默认费率。 */
export const DEFAULT_FEE_BPS = 10;

/** 一次构造。 */
export interface CcxtPaperOptions {
  readonly scope: ExecutorScope;
  readonly id: string;
  /** 执行器身份（`ccxt.<exchange>`）。 */
  readonly venue: string;
  /** 市场键（`spot` / `linear-usdt` / …）。 */
  readonly market: string;
  readonly now?: () => number;
}

interface SpotPosition {
  qty: number;
  avgPrice: number;
}

interface PerpPosition {
  qty: number;
  avgPrice: number;
  leverage: number;
}

interface ExecutorSessionBook {
  cash: number;
  realizedPnl: number;
  fees: number;
  readonly spot: Record<string, SpotPosition>;
  readonly perp: Record<string, PerpPosition>;
  readonly marks: Record<string, number>;
  seq: number;
  readonly startingEquity: number;
  readonly openedAt: number;
}

interface StateBlob {
  cash: number;
  positions: readonly { instrumentId: string; qty: number; avgPrice: number; leverage?: number; markPrice: number; notional: number }[];
  equity: number;
  realizedPnl: number;
  fees: number;
  seq: number;
  startingEquity: number;
  openedAt: number;
}

/** 一次快照。 */
export interface CcxtSnapshot {
  readonly cash: number;
  readonly positions: readonly HoldingView[];
  readonly equity: number;
  readonly realizedPnl: number;
  readonly fees: number;
}

function finite(value: unknown): value is number {
  return typeof value === 'number' && Number.isFinite(value);
}

/** 湖里的 symbol；与 `encodeLakeSymbol` 同一映射。 */
function lakeSymbolOf(symbol: string): string {
  return encodeURIComponent(symbol);
}

function sessionIdOf(intent: OrderIntent): string {
  const raw = intent as unknown as { executorSessionId?: unknown };
  if (typeof raw.executorSessionId === 'string' && raw.executorSessionId !== '') return raw.executorSessionId;
  return 'default';
}

function parseState(raw: unknown, derivative: boolean): ExecutorSessionBook | undefined {
  if (typeof raw !== 'object' || raw === null) return undefined;
  const value = raw as Record<string, unknown>;
  const cash = value['cash'];
  if (!finite(cash) || !Array.isArray(value['positions'])) return undefined;
  const spot: Record<string, SpotPosition> = {};
  const perp: Record<string, PerpPosition> = {};
  const marks: Record<string, number> = {};
  for (const row of value['positions']) {
    if (typeof row !== 'object' || row === null) continue;
    const position = row as Record<string, unknown>;
    const instrumentId = position['instrumentId'];
    const qty = position['qty'];
    const avgPrice = position['avgPrice'];
    if (typeof instrumentId !== 'string' || !finite(qty) || qty === 0 || !finite(avgPrice)) return undefined;
    if (derivative) perp[instrumentId] = { qty, avgPrice, leverage: finite(position['leverage']) ? position['leverage'] : 1 };
    else spot[instrumentId] = { qty, avgPrice };
    if (finite(position['markPrice']) && position['markPrice'] > 0) marks[instrumentId] = position['markPrice'];
  }
  return {
    cash,
    realizedPnl: finite(value['realizedPnl']) ? value['realizedPnl'] : 0,
    fees: finite(value['fees']) ? value['fees'] : 0,
    spot,
    perp,
    marks,
    seq: finite(value['seq']) ? value['seq'] : 0,
    startingEquity: finite(value['startingEquity']) ? value['startingEquity'] : cash,
    openedAt: finite(value['openedAt']) ? value['openedAt'] : 0,
  };
}

/** CCXT 模拟盘执行器。 */
export interface CcxtPaperExecutor extends TradingExecutor {
  place(intent: OrderIntent, account: TradingAccount): Promise<OrderFill>;
  snapshot(account: TradingAccount): Promise<CcxtSnapshot>;
  snapshotExecutorSession(account: TradingAccount, executorSessionId: string): Promise<CcxtSnapshot>;
  snapshotExecutorSession(account: TradingAccount, executorSessionId: string): Promise<CcxtSnapshot>;
  readState(executorSessionId: string): unknown;
  restoreState(executorSessionId: string, state: unknown): void;
}

/**
 * 造一个 CCXT 模拟盘执行器。
 * @param options - 作用域、身份与市场。
 * @returns `TradingExecutor`。
 */
export function createCcxtPaperExecutor(options: CcxtPaperOptions): CcxtPaperExecutor {
  const now = options.now ?? (() => Date.now());
  const data: PaperMarketData | undefined = options.scope.paper;
  const books = new Map<string, ExecutorSessionBook>();
  const derivative = options.market !== 'spot';
  const exchangeId = options.venue.includes('.') ? options.venue.split('.').pop() ?? '' : options.venue;
  const feeBps = PAPER_FEE_BPS[exchangeId] ?? DEFAULT_FEE_BPS;
  const MAX_LEVERAGE = 125;

  /** 线上最后一口价；拿不到时 undefined（调用方决定能不能用参考价兜底）。 */
  async function barPriceOf(intent: OrderIntent): Promise<number | undefined> {
    if (data === undefined) return undefined;
    try {
      const bar: PaperBar | undefined = await data.bar({
        venue: options.venue,
        marketType: options.market,
        exchange: exchangeId,
        ticker: lakeSymbolOf(unifiedSymbolOf(intent.instrumentId)),
      });
      if (bar !== undefined && Number.isFinite(bar.close) && bar.close > 0) return bar.close;
    } catch {
      // 行情面暂时不可用：由调用方决定降级方式。
    }
    return undefined;
  }

  /** 估值用的价格：线上价优先，拿不到才用给定 fallback。 */
  async function priceOf(intent: OrderIntent, fallback: number): Promise<number> {
    return (await barPriceOf(intent)) ?? fallback;
  }

  function bookOf(account: TradingAccount, executorSessionId: string): ExecutorSessionBook {
    const existing = books.get(executorSessionId);
    if (existing !== undefined) return existing;
    const startingEquity = account.balance !== undefined && Number.isFinite(account.balance) && account.balance >= 0
      ? account.balance
      : 10_000;
    const created: ExecutorSessionBook = {
      cash: startingEquity,
      realizedPnl: 0,
      fees: 0,
      spot: {},
      perp: {},
      marks: {},
      seq: 0,
      startingEquity,
      openedAt: now(),
    };
    books.set(executorSessionId, created);
    return created;
  }

  function feeOf(notional: number): number {
    const fee = notional * (feeBps / 10_000);
    return Number.isFinite(fee) && fee > 0 ? fee : 0;
  }

  function sizeOf(instrument: PaperInstrument | undefined, qty: number): { qty: number } | { error: string } {
    const step = instrument?.stepSize !== undefined && instrument.stepSize > 0 ? instrument.stepSize : undefined;
    const sized = step === undefined ? qty : Number((Math.floor(qty / step + 1e-9) * step).toFixed(12));
    if (!Number.isFinite(sized) || sized <= 0) return { error: 'order-too-small' };
    if (instrument?.minQty !== undefined && sized < instrument.minQty) return { error: 'order-too-small' };
    return { qty: sized };
  }

  function applySpotFill(book: ExecutorSessionBook, intent: OrderIntent, price: number, at: number): OrderFill {
    const symbol = unifiedSymbolOf(intent.instrumentId);
    const current = book.spot[symbol];
    const held = current?.qty ?? 0;
    const notional = intent.qty * price;
    const fee = feeOf(notional);
    if (intent.side === 'sell' && intent.qty > held) throw Object.assign(new Error('insufficient-position'), { code: 'rejected' });
    if (intent.side === 'buy' && notional + fee > book.cash) throw Object.assign(new Error('insufficient-funds'), { code: 'rejected' });
    if (intent.side === 'buy') {
      const qty = held + intent.qty;
      book.spot[symbol] = {
        qty,
        avgPrice: held === 0 ? price : (held * (current?.avgPrice ?? price) + intent.qty * price) / qty,
      };
      book.cash -= notional + fee;
    } else {
      const qty = held - intent.qty;
      book.realizedPnl += (price - (current?.avgPrice ?? price)) * intent.qty;
      book.cash += notional - fee;
      if (qty === 0) delete book.spot[symbol];
      else book.spot[symbol] = { qty, avgPrice: current?.avgPrice ?? price };
    }
    book.marks[symbol] = price;
    book.fees += fee;
    book.seq += 1;
    return {
      clientOrderId: intent.clientOrderId,
      fillId: `${intent.clientOrderId}:${book.seq}`,
      accountId: intent.accountId,
      instrumentId: intent.instrumentId,
      side: intent.side,
      qty: intent.qty,
      price,
      notional,
      ...(fee > 0 ? { feeNotional: fee } : {}),
      at,
    };
  }

  function applyPerpFill(book: ExecutorSessionBook, intent: OrderIntent, price: number, at: number, fallbackLeverage?: number): OrderFill {
    const symbol = unifiedSymbolOf(intent.instrumentId);
    const current = book.perp[symbol];
    const held = current?.qty ?? 0;
    const signed = intent.side === 'buy' ? intent.qty : -intent.qty;
    const notional = Math.abs(signed) * price;
    const fee = feeOf(notional);
    const leverage = Math.min(MAX_LEVERAGE, Math.max(1, intent.leverage ?? current?.leverage ?? fallbackLeverage ?? 1));

    if (intent.reduceOnly === true) {
      if (held === 0) throw Object.assign(new Error('reduce-only-no-position'), { code: 'rejected' });
      if (Math.sign(held) === Math.sign(signed)) throw Object.assign(new Error('reduce-only-wrong-side'), { code: 'rejected' });
      if (intent.qty > Math.abs(held)) throw Object.assign(new Error('reduce-only-exceeds-position'), { code: 'rejected' });
    }

    const sameDirection = held === 0 || Math.sign(held) === Math.sign(signed);
    if (sameDirection) {
      const unrealized = held === 0 ? 0 : (price - (current?.avgPrice ?? price)) * held;
      const marginUsed = held === 0 ? 0 : (Math.abs(held) * (current?.avgPrice ?? price)) / (current?.leverage ?? leverage);
      const newMargin = notional / leverage;
      if (newMargin + fee > book.cash + unrealized - marginUsed) {
        throw Object.assign(new Error('insufficient-margin'), { code: 'rejected' });
      }
      book.cash -= fee;
      const qty = held + signed;
      const avgPrice = held === 0
        ? price
        : (Math.abs(held) * (current?.avgPrice ?? price) + Math.abs(signed) * price) / Math.abs(qty);
      book.perp[symbol] = { qty, avgPrice, leverage };
    } else {
      const closeQty = Math.min(Math.abs(signed), Math.abs(held));
      const realized = (price - (current?.avgPrice ?? price)) * closeQty * Math.sign(held);
      const qty = held + signed;
      const flipping = qty !== 0 && Math.sign(qty) !== Math.sign(held);
      if (flipping && (Math.abs(qty) * price) / leverage + fee > book.cash + realized) {
        throw Object.assign(new Error('insufficient-margin'), { code: 'rejected' });
      }
      book.realizedPnl += realized;
      book.cash += realized - fee;
      if (qty === 0) delete book.perp[symbol];
      else if (flipping) book.perp[symbol] = { qty, avgPrice: price, leverage };
      else book.perp[symbol] = { qty, avgPrice: current?.avgPrice ?? price, leverage: current?.leverage ?? leverage };
    }
    book.marks[symbol] = price;
    book.fees += fee;
    book.seq += 1;
    return {
      clientOrderId: intent.clientOrderId,
      fillId: `${intent.clientOrderId}:${book.seq}`,
      accountId: intent.accountId,
      instrumentId: intent.instrumentId,
      side: intent.side,
      qty: intent.qty,
      price,
      notional,
      ...(fee > 0 ? { feeNotional: fee } : {}),
      at,
    };
  }

  async function snapshotOf(account: TradingAccount, executorSessionId: string): Promise<CcxtSnapshot> {
    const book = bookOf(account, executorSessionId);
    let unrealized = 0;
    const positions: HoldingView[] = [];
    if (derivative) {
      for (const [symbol, position] of Object.entries(book.perp)) {
        const mark = await priceOf({ instrumentId: symbol } as OrderIntent, book.marks[symbol] ?? position.avgPrice);
        book.marks[symbol] = mark;
        unrealized += (mark - position.avgPrice) * position.qty;
        positions.push({
          instrumentId: symbol,
          qty: position.qty,
          avgPrice: position.avgPrice,
          markPrice: mark,
          notional: Math.abs(position.qty) * mark,
          leverage: position.leverage,
        });
      }
    } else {
      for (const [symbol, position] of Object.entries(book.spot)) {
        const mark = await priceOf({ instrumentId: symbol } as OrderIntent, book.marks[symbol] ?? position.avgPrice);
        book.marks[symbol] = mark;
        unrealized += (mark - position.avgPrice) * position.qty;
        positions.push({
          instrumentId: symbol,
          qty: position.qty,
          avgPrice: position.avgPrice,
          markPrice: mark,
          notional: Math.abs(position.qty) * mark,
          leverage: 1,
        });
      }
    }
    return { cash: book.cash, positions, equity: book.cash + unrealized, realizedPnl: book.realizedPnl, fees: book.fees };
  }

  return {
    id: options.id,
    venue: options.venue,
    marketType: options.market,
    market: derivative ? 'perp' : 'spot',
    accountKind: derivative ? 'derivative' : 'cash',
    supportsLeverage: derivative,
    supportsShort: derivative,
    fees: { takerBps: feeBps },
    ...(derivative ? { settleCurrency: options.market.split('-')[1]?.toUpperCase() } : {}),
    settlementDays: 0,
    description: {
      zh: `${exchangeId} 模拟盘：${derivative ? '永续、可做空' : '现货、只做多'}，按 taker 费率 ${feeBps} bps`,
      en: `${exchangeId} paper: ${derivative ? 'perpetual, can short' : 'spot, long-only'}, taker ${feeBps} bps`,
    },
    mode: 'paper',
    modes: ['paper'],
    orderTypes: ['limit', 'market'],
    selectable: true,

    async place(intent, account) {
      const book = bookOf(account, sessionIdOf(intent));
      const at = now();
      const reference = intent.type === 'limit' ? intent.limitPrice : intent.referencePrice;
      const barPrice = await barPriceOf(intent);
      if (barPrice === undefined && intent.type === 'limit' && intent.reduceOnly !== true) {
        // 没有线上价时不能拿限价单自己的价格当成交价（市价单/平仓单仍可兜底）。
        throw Object.assign(new Error('paper-price-unavailable'), { code: 'rejected' });
      }
      const price = barPrice ?? reference;
      if (!Number.isFinite(price) || price <= 0) throw Object.assign(new Error('price-required'), { code: 'rejected' });
      if (!Number.isFinite(intent.qty) || intent.qty <= 0) throw Object.assign(new Error('qty-invalid'), { code: 'rejected' });
      let instrument: PaperInstrument | undefined;
      try {
        instrument = await data?.instrument({
          venue: options.venue,
          marketType: options.market,
          exchange: exchangeId,
          ticker: lakeSymbolOf(unifiedSymbolOf(intent.instrumentId)),
        });
      } catch {
        instrument = undefined;
      }
      const sized = sizeOf(instrument, intent.qty);
      if ('error' in sized) throw Object.assign(new Error(sized.error), { code: 'rejected' });
      const adjusted = { ...intent, qty: sized.qty };
      return derivative ? applyPerpFill(book, adjusted, price, at, account.leverage) : applySpotFill(book, adjusted, price, at);
    },

    async cancel() {
      return false;
    },

    probe: async () => ({ state: 'connected' }),
    reconcile: async () => ({ ok: true }),

    async snapshot(account) {
      const cash = account.balance !== undefined && Number.isFinite(account.balance) && account.balance >= 0 ? account.balance : 10_000;
      return { cash, positions: [], equity: cash, realizedPnl: 0, fees: 0 };
    },

    async snapshotExecutorSession(account, executorSessionId) {
      return await snapshotOf(account, executorSessionId);
    },

    readState(executorSessionId) {
      const book = books.get(executorSessionId);
      if (book === undefined) return undefined;
      let unrealized = 0;
      const positions: { instrumentId: string; qty: number; avgPrice: number; leverage?: number; markPrice: number; notional: number }[] = [];
      if (derivative) {
        for (const [symbol, position] of Object.entries(book.perp)) {
          const markPrice = book.marks[symbol] ?? position.avgPrice;
          unrealized += (markPrice - position.avgPrice) * position.qty;
          positions.push({ instrumentId: symbol, qty: position.qty, avgPrice: position.avgPrice, leverage: position.leverage, markPrice, notional: Math.abs(position.qty) * markPrice });
        }
      } else {
        for (const [symbol, position] of Object.entries(book.spot)) {
          const markPrice = book.marks[symbol] ?? position.avgPrice;
          unrealized += (markPrice - position.avgPrice) * position.qty;
          positions.push({ instrumentId: symbol, qty: position.qty, avgPrice: position.avgPrice, markPrice, notional: Math.abs(position.qty) * markPrice });
        }
      }
      return {
        cash: book.cash,
        positions,
        equity: book.cash + unrealized,
        realizedPnl: book.realizedPnl,
        fees: book.fees,
        seq: book.seq,
        startingEquity: book.startingEquity,
        openedAt: book.openedAt,
      } satisfies StateBlob;
    },

    restoreState(executorSessionId, state) {
      const parsed = parseState(state, derivative);
      if (parsed !== undefined) books.set(executorSessionId, parsed);
    },
  };
}
