/**
 * Binance **现货**模拟盘执行器（`paper:binance:spot`）。
 *
 * 与永续执行器是两个独立实现：现货是 quote cash + 多头持仓，没有保证金、没有
 * 杠杆、没有资金费；手续费按现货档 10bps，费用从计价币现金扣。共享的只有
 * 「bar 穿越 / tick-step 取整」这些纯函数（见 `binance-paper-shared.ts`）。
 *
 * 账本按 Executor Session 记：`readState` 交给核心写进该 Executor Session 的 `checkpoint.json`，执行器
 * 自己不落文件、也不读线上行情（价格与 instrument 都来自湖）。
 *
 * @module dsh-invest-provider-binance/host/binance-spot-paper
 */

import type {
  ExecutorScope,
  HoldingView,
  OrderFill,
  OrderIntent,
  PaperBar,
  PaperMarketData,
  TradingAccount,
  TradingExecutor,
} from 'dsh-invest';
import { binanceSymbol } from './binance-rest.ts';
import { paperInstrumentIdOf, paperMatchBar, paperPriceOf, paperSizeOrder } from './binance-paper-shared.ts';
import { intentTickerOf, intentVenueOf } from './intent-instrument.ts';
import { executionError, paperExecutionError } from './execution-error.ts';

/** 一个现货持仓（只做多）。 */
interface SpotPositionState {
  qty: number;
  avgPrice: number;
}

/** 一条 Executor Session 的现货模拟账。 */
interface SpotExecutorSessionBook {
  cash: number;
  realizedPnl: number;
  fees: number;
  readonly positions: Record<string, SpotPositionState>;
  seq: number;
  readonly startingEquity: number;
}

/** checkpoint 里的形状；核心不解释，只负责原样存回。 */
interface SpotStateBlob {
  cash: number;
  positions: readonly (SpotPositionState & { instrumentId: string; markPrice: number; notional: number })[];
  positionsValue: number;
  equity: number;
  kind: 'spot';
  realizedPnl: number;
  fees: number;
  seq: number;
  startingEquity: number;
}

/** 构造参数。 */
export interface BinanceSpotPaperOptions {
  readonly scope: ExecutorScope;
  readonly id: string;
  readonly venue: string;
  /** 行情湖里的 venue；日线变体用 `binance` 读，身份仍是 `binance-1d`。 */
  readonly dataVenue?: string;
  /** 只认这个周期的已安装 bar（日线执行器传 `1d`）。 */
  readonly timeframe?: string;
  readonly now?: () => number;
  /** 覆盖现货费率（基点）；缺省 Binance VIP0 的 10/10。 */
  readonly fees?: { readonly makerBps?: number; readonly takerBps?: number };
}

const DEFAULT_FEES = { makerBps: 10, takerBps: 10 } as const;
const MARK_TTL_MS = 5_000;

function finite(value: unknown): value is number {
  return typeof value === 'number' && Number.isFinite(value);
}

function parseState(raw: unknown): { book: SpotExecutorSessionBook; marks: Map<string, number> } {
  const fail = (): never => { throw executionError('venue-error', 'binance-paper-state-corrupt'); };
  if (typeof raw !== 'object' || raw === null) return fail();
  const value = raw as Record<string, unknown>;
  const cash = value['cash'];
  if (!finite(cash)) return fail();
  const positions: Record<string, SpotPositionState> = {};
  const marks = new Map<string, number>();
  if (!Array.isArray(value['positions'])) return fail();
  for (const row of value['positions']) {
    if (typeof row !== 'object' || row === null) return fail();
    const position = row as Record<string, unknown>;
    const instrumentId = position['instrumentId'];
    const qty = position['qty'];
    const avgPrice = position['avgPrice'];
    // 现货不可能有负持仓：出现就是坏文件。
    if (typeof instrumentId !== 'string' || !finite(qty) || qty <= 0 || !finite(avgPrice)) return fail();
    const symbol = binanceSymbol(instrumentId);
    positions[symbol] = { qty, avgPrice };
    if (finite(position['markPrice']) && position['markPrice'] > 0) marks.set(symbol, position['markPrice']);
  }
  const startingEquity = value['startingEquity'];
  const realizedPnl = value['realizedPnl'];
  const fees = value['fees'];
  const seq = value['seq'];
  return {
    book: {
      cash,
      realizedPnl: finite(realizedPnl) ? realizedPnl : 0,
      fees: finite(fees) ? fees : 0,
      positions,
      seq: finite(seq) ? seq : 0,
      startingEquity: finite(startingEquity) ? startingEquity : cash,
    },
    marks,
  };
}

/** 现货模拟盘执行器：`TradingExecutor` + 账目明细。 */
export interface BinanceSpotPaperExecutor extends TradingExecutor {
  place(intent: OrderIntent, account: TradingAccount): Promise<OrderFill>;
  snapshot(account: TradingAccount): Promise<SpotSnapshot>;
  snapshotExecutorSession(account: TradingAccount, executorSessionId: string): Promise<SpotSnapshot>;
  readState(executorSessionId: string): unknown;
  restoreState(executorSessionId: string, state: unknown): void;
}

/** 一次账户快照。 */
export interface SpotSnapshot {
  readonly cash: number;
  readonly positions: readonly HoldingView[];
  readonly equity: number;
  readonly realizedPnl: number;
  readonly fees: number;
}

/**
 * 造一个 Binance 现货模拟盘执行器。
 * @param options - 工作区作用域与费率。
 * @returns `TradingExecutor`。
 */
export function createBinanceSpotPaperExecutor(options: BinanceSpotPaperOptions): BinanceSpotPaperExecutor {
  const now = options.now ?? (() => Date.now());
  const dataVenue = options.dataVenue ?? options.venue;
  const data: PaperMarketData | undefined = options.scope.paper;
  const fees = {
    makerBps: options.fees?.makerBps ?? DEFAULT_FEES.makerBps,
    takerBps: options.fees?.takerBps ?? DEFAULT_FEES.takerBps,
  };
  const books = new Map<string, SpotExecutorSessionBook>();
  const marks = new Map<string, { readonly at: number; readonly price: number }>();

  async function markOf(symbol: string, fallback: number): Promise<number> {
    const cached = marks.get(symbol);
    const at = now();
    if (cached !== undefined && at - cached.at < MARK_TTL_MS) return cached.price;
    if (data === undefined) return cached?.price ?? fallback;
    try {
      const bar = await data.bar({ venue: dataVenue, marketType: 'spot', exchange: 'binance', ticker: symbol, ...(options.timeframe === undefined ? {} : { timeframe: options.timeframe }) });
      if (bar === undefined || !Number.isFinite(bar.close) || bar.close <= 0) return cached?.price ?? fallback;
      marks.set(symbol, { at, price: bar.close });
      return bar.close;
    } catch {
      return cached?.price ?? fallback;
    }
  }

  function bookOf(account: TradingAccount, executorSessionId: string): SpotExecutorSessionBook {
    const existing = books.get(executorSessionId);
    if (existing !== undefined) return existing;
    const startingEquity = account.balance !== undefined && Number.isFinite(account.balance) && account.balance >= 0
      ? account.balance
      : 10_000;
    const created: SpotExecutorSessionBook = { cash: startingEquity, realizedPnl: 0, fees: 0, positions: {}, seq: 0, startingEquity };
    books.set(executorSessionId, created);
    return created;
  }

  /** 现货手续费：成交名义 × taker 基点；只算不记，被拒的单不留累计。 */
  function feeOf(notional: number): number {
    const bps = fees.takerBps;
    return Number.isFinite(bps) && bps > 0 ? notional * (bps / 10_000) : 0;
  }

  function applyFill(book: SpotExecutorSessionBook, intent: OrderIntent, price: number, at: number): OrderFill {
    const notional = intent.qty * price;
    const fee = feeOf(notional);
    const symbol = binanceSymbol(intentTickerOf(intent));
    const current = book.positions[symbol];
    if (intent.side === 'buy' && notional + fee > book.cash) throw paperExecutionError('insufficient-funds');
    if (intent.reduceOnly === true && intent.side === 'buy') throw paperExecutionError('reduce-only-no-short');
    if (intent.side === 'sell' && (current === undefined || current.qty < intent.qty)) {
      throw paperExecutionError('insufficient-position');
    }
    book.cash = intent.side === 'buy' ? book.cash - notional - fee : book.cash + notional - fee;
    if (intent.side === 'buy') {
      const qty = (current?.qty ?? 0) + intent.qty;
      const avgPrice = current === undefined ? price : (current.qty * current.avgPrice + notional) / qty;
      book.positions[symbol] = { qty, avgPrice };
    } else if (current !== undefined) {
      book.realizedPnl += (price - current.avgPrice) * intent.qty;
      const qty = current.qty - intent.qty;
      if (qty === 0) delete book.positions[symbol];
      else book.positions[symbol] = { qty, avgPrice: current.avgPrice };
    }
    book.fees += fee;
    book.seq += 1;
    marks.set(symbol, { at, price });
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

  async function snapshotOf(account: TradingAccount, executorSessionId: string): Promise<SpotSnapshot> {
    const book = bookOf(account, executorSessionId);
    let positionsValue = 0;
    const positions: HoldingView[] = [];
    for (const [symbol, position] of Object.entries(book.positions)) {
      if (position.qty === 0) continue;
      const mark = await markOf(symbol, position.avgPrice);
      const notional = position.qty * mark;
      positionsValue += notional;
      positions.push({
        instrumentId: paperInstrumentIdOf(symbol),
        qty: position.qty,
        avgPrice: position.avgPrice,
        markPrice: mark,
        notional,
      });
    }
    return {
      cash: book.cash,
      positions,
      equity: book.cash + positionsValue,
      realizedPnl: book.realizedPnl,
      fees: book.fees,
    };
  }

  return {
    id: options.id,
    venue: options.venue,
    marketType: 'spot',
    market: 'spot',
    settleCurrency: 'USDT',
    accountKind: 'cash',
    supportsLeverage: false,
    supportsShort: false,
    fees: { makerBps: fees.makerBps, takerBps: fees.takerBps },
    ...(options.timeframe === undefined ? {} : { timeframe: options.timeframe }),
    settlementDays: 0,
    description: {
      zh: `Binance 现货模拟盘：T+0、只做多${options.timeframe === undefined ? '' : `、只吃 ${options.timeframe}`}`,
      en: `Binance spot paper: T+0, long-only${options.timeframe === undefined ? '' : `, ${options.timeframe} only`}`,
    },
    mode: 'paper',
    modes: ['paper'],
    orderTypes: ['limit', 'market'],
    selectable: true,

    async place(intent, account) {
      const prefix = intentVenueOf(intent);
      if (prefix !== undefined && prefix !== dataVenue) {
        throw executionError('not-covered', `history-venue-mismatch: ${intent.instrumentId} 不属于 ${dataVenue}`);
      }
      let price: number;
      if (data !== undefined) {
        const ticker = binanceSymbol(intentTickerOf(intent));
        const bar: PaperBar | undefined = await data.bar({ venue: dataVenue, marketType: 'spot', exchange: 'binance', ticker, ...(options.timeframe === undefined ? {} : { timeframe: options.timeframe }) });
        if (bar === undefined) {
          // 本地没有这个标的的 bar 时，限价/参考价仍然足以成交；不因为没有湖数据拒单。
          const reference = paperPriceOf(intent);
          if (!Number.isFinite(reference) || reference <= 0) throw executionError('rejected', 'binance-paper-price-required');
          return applyFill(bookOf(account, intent.executorSessionId), intent, reference, now());
        }
        const matched = paperMatchBar(intent, bar);
        if ('error' in matched) throw paperExecutionError(matched.error);
        price = matched.price;
        const instrument = await data.instrument({ venue: dataVenue, marketType: 'spot', exchange: 'binance', ticker });
        const sized = paperSizeOrder(instrument, intent.qty, price);
        if ('error' in sized) throw paperExecutionError(sized.error);
        const adjusted: OrderIntent = sized.qty === intent.qty && sized.price === price
          ? intent
          : { ...intent, qty: sized.qty, ...(intent.type === 'limit' ? { limitPrice: sized.price } : { referencePrice: sized.price }) };
        return applyFill(bookOf(account, adjusted.executorSessionId), adjusted, sized.price, now());
      }
      if (!Number.isFinite(paperPriceOf(intent)) || paperPriceOf(intent) <= 0) {
        throw executionError('rejected', 'binance-paper-price-required');
      }
      price = paperPriceOf(intent);
      const book = bookOf(account, intent.executorSessionId);
      if (!Number.isFinite(intent.qty) || intent.qty <= 0) throw executionError('rejected', 'binance-paper-qty-invalid');
      return applyFill(book, intent, price, now());
    },

    async cancel() {
      return false;
    },

    probe: async () => ({ state: 'connected' }),
    reconcile: async () => ({ ok: true }),

    async snapshot(account) {
      const cash = account.balance !== undefined && Number.isFinite(account.balance) && account.balance >= 0
        ? account.balance
        : 10_000;
      return { cash, positions: [], equity: cash, realizedPnl: 0, fees: 0 };
    },

    async snapshotExecutorSession(account, executorSessionId) {
      return await snapshotOf(account, executorSessionId);
    },

    readState(executorSessionId) {
      const book = books.get(executorSessionId);
      if (book === undefined) return undefined;
      const positions: SpotStateBlob['positions'] = Object.entries(book.positions).map(([symbol, position]) => {
        const markPrice = marks.get(symbol)?.price ?? position.avgPrice;
        return {
          instrumentId: paperInstrumentIdOf(symbol),
          qty: position.qty,
          avgPrice: position.avgPrice,
          markPrice,
          notional: position.qty * markPrice,
        };
      });
      const positionsValue = positions.reduce((sum, position) => sum + position.notional, 0);
      const state: SpotStateBlob = {
        cash: book.cash,
        positions,
        positionsValue,
        equity: book.cash + positionsValue,
        kind: 'spot',
        realizedPnl: book.realizedPnl,
        fees: book.fees,
        seq: book.seq,
        startingEquity: book.startingEquity,
      };
      return state;
    },

    restoreState(executorSessionId, state) {
      const parsed = parseState(state);
      books.set(executorSessionId, parsed.book);
      for (const [symbol, price] of parsed.marks) marks.set(symbol, { at: now(), price });
    },
  };
}
