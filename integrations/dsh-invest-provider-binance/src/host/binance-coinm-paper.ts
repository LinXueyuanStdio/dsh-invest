/**
 * Binance **COIN-M 反向永续**模拟盘执行器（`paper:binance:inverse-btc`）。
 *
 * 与 USDⓈ-M 的关键差别在**记账单位**，不是「又一份 perp」：
 *
 * - 数量是**张数**，每张 `contractSize` 美元（BTCUSD_PERP = 100 USD）；
 *   名义 = `|张数| × contractSize`（USD），占用的保证金与盈亏结算在**币**上。
 * - 现金是币（BTC），不是 USDT；手续费、资金费都按「USD 名义 / 价格」折成币。
 * - 盈亏是反向合约公式：`张数 × contractSize × (1/开仓价 − 1/平仓价)`；
 *   多头在价格下跌时亏、上涨时赚，和线性永续正好反过来。
 *
 * 价格/资金费仍只读本地湖；没有数据就报 `history-not-installed` 或不结算。
 *
 * @module dsh-invest-provider-binance/host/binance-coinm-paper
 */

import type {
  ExecutorScope,
  HoldingView,
  OrderFill,
  OrderIntent,
  PaperBar,
  PaperFundingRecord,
  PaperMarketData,
  TradingAccount,
  TradingExecutor,
} from 'dsh-invest';
import { INVERSE_MARKET, binanceCoinmInstrument, binanceCoinmSymbol } from '../shared/market.ts';
import { paperMatchBar, paperPriceOf, paperSizeOrder } from './binance-paper-shared.ts';
import { intentTickerOf, intentVenueOf } from './intent-instrument.ts';
import { executionError, paperExecutionError } from './execution-error.ts';

/** 一张反向合约缺省多少 USD；BTCUSD_PERP 就是 100。 */
const DEFAULT_CONTRACT_SIZE = 100;
const DEFAULT_FEES = { makerBps: 2, takerBps: 5 } as const;
const MARK_TTL_MS = 5_000;
const MAX_LEVERAGE = 125;

/** 一个反向持仓；`qty` 是带符号的**张数**（负=空）。 */
interface ContractPositionState {
  qty: number;
  avgPrice: number;
  leverage: number;
}

/** 一条 Executor Session 的反向模拟账；现金/费用/资金费都以币计。 */
interface CoinmExecutorSessionBook {
  cash: number;
  realizedPnl: number;
  fees: number;
  /** 正数=已支付，负数=已收取。 */
  funding: number;
  readonly positions: Record<string, ContractPositionState>;
  readonly fundingAt: Record<string, number>;
  readonly checkedAt: Record<string, number>;
  /** 这条 Executor Session 用到的每张 USD 面值；缺 instrument 时是 100。 */
  contractSize: number;
  seq: number;
  readonly startingEquity: number;
  readonly openedAt: number;
}

/** checkpoint 里的形状；核心不解释，只负责原样存回。 */
interface CoinmStateBlob {
  cash: number;
  positions: readonly (ContractPositionState & { instrumentId: string; markPrice: number; notional: number })[];
  positionsValue: number;
  equity: number;
  kind: 'coinm';
  realizedPnl: number;
  fees: number;
  funding: number;
  fundingAt: Record<string, number>;
  checkedAt: Record<string, number>;
  contractSize: number;
  seq: number;
  startingEquity: number;
  openedAt: number;
}

/** 构造参数。 */
export interface BinanceCoinmPaperOptions {
  readonly scope: ExecutorScope;
  readonly id: string;
  readonly venue: string;
  /** 行情湖里的 venue；日线变体用 `binance` 读，身份仍是 `binance-1d`。 */
  readonly dataVenue?: string;
  /** 只认这个周期的已安装 bar（日线执行器传 `1d`）。 */
  readonly timeframe?: string;
  readonly now?: () => number;
  /** 覆盖反向合约费率（基点）；缺省 VIP0 固定档 2/5。 */
  readonly fees?: { readonly makerBps?: number; readonly takerBps?: number };
  /** 资金费重查节流；缺省 60s。 */
  readonly fundingCheckMs?: number;
}

function finite(value: unknown): value is number {
  return typeof value === 'number' && Number.isFinite(value);
}

function parseState(raw: unknown): { book: CoinmExecutorSessionBook; marks: Map<string, number> } {
  const fail = (): never => { throw executionError('venue-error', 'binance-paper-state-corrupt'); };
  if (typeof raw !== 'object' || raw === null) return fail();
  const value = raw as Record<string, unknown>;
  const cash = value['cash'];
  if (!finite(cash)) return fail();
  const contractSize = finite(value['contractSize']) && value['contractSize'] > 0
    ? value['contractSize']
    : DEFAULT_CONTRACT_SIZE;
  const positions: Record<string, ContractPositionState> = {};
  const marks = new Map<string, number>();
  if (!Array.isArray(value['positions'])) return fail();
  for (const row of value['positions']) {
    if (typeof row !== 'object' || row === null) return fail();
    const position = row as Record<string, unknown>;
    const instrumentId = position['instrumentId'];
    const qty = position['qty'];
    const avgPrice = position['avgPrice'];
    if (typeof instrumentId !== 'string' || !finite(qty) || qty === 0 || !finite(avgPrice)) return fail();
    const symbol = binanceCoinmSymbol(instrumentId);
    positions[symbol] = {
      qty,
      avgPrice,
      leverage: finite(position['leverage']) && position['leverage'] > 0 ? position['leverage'] : 1,
    };
    if (finite(position['markPrice']) && position['markPrice'] > 0) marks.set(symbol, position['markPrice']);
  }
  const fundingAt: Record<string, number> = {};
  for (const [symbol, at] of Object.entries(typeof value['fundingAt'] === 'object' && value['fundingAt'] !== null ? value['fundingAt'] as Record<string, unknown> : {})) {
    if (finite(at)) fundingAt[symbol] = at;
  }
  const checkedAt: Record<string, number> = {};
  for (const [symbol, at] of Object.entries(typeof value['checkedAt'] === 'object' && value['checkedAt'] !== null ? value['checkedAt'] as Record<string, unknown> : {})) {
    if (finite(at)) checkedAt[symbol] = at;
  }
  const startingEquity = value['startingEquity'];
  const openedAt = value['openedAt'];
  const realizedPnl = value['realizedPnl'];
  const fees = value['fees'];
  const funding = value['funding'];
  const seq = value['seq'];
  return {
    book: {
      cash,
      realizedPnl: finite(realizedPnl) ? realizedPnl : 0,
      fees: finite(fees) ? fees : 0,
      funding: finite(funding) ? funding : 0,
      positions,
      fundingAt,
      checkedAt,
      contractSize,
      seq: finite(seq) ? seq : 0,
      startingEquity: finite(startingEquity) ? startingEquity : cash,
      openedAt: finite(openedAt) ? openedAt : 0,
    },
    marks,
  };
}

/** 反向合约模拟盘执行器：`TradingExecutor` + 账目明细。 */
export interface BinanceCoinmPaperExecutor extends TradingExecutor {
  place(intent: OrderIntent, account: TradingAccount): Promise<OrderFill>;
  snapshot(account: TradingAccount): Promise<CoinmSnapshot>;
  snapshotExecutorSession(account: TradingAccount, executorSessionId: string): Promise<CoinmSnapshot>;
  readState(executorSessionId: string): unknown;
  restoreState(executorSessionId: string, state: unknown): void;
}

/** 一次账户快照；金额单位是**币**。 */
export interface CoinmSnapshot {
  readonly cash: number;
  readonly positions: readonly HoldingView[];
  readonly equity: number;
  readonly realizedPnl: number;
  readonly fees: number;
  readonly funding: number;
}

/**
 * 造一个 Binance COIN-M 反向永续模拟盘执行器。
 * @param options - 工作区作用域、费率与资金费节流。
 * @returns `TradingExecutor`。
 */
export function createBinanceCoinmPaperExecutor(options: BinanceCoinmPaperOptions): BinanceCoinmPaperExecutor {
  const now = options.now ?? (() => Date.now());
  const dataVenue = options.dataVenue ?? options.venue;
  const data: PaperMarketData | undefined = options.scope.paper;
  const fundingCheckMs = options.fundingCheckMs ?? 60_000;
  const fees = {
    makerBps: options.fees?.makerBps ?? DEFAULT_FEES.makerBps,
    takerBps: options.fees?.takerBps ?? DEFAULT_FEES.takerBps,
  };
  const books = new Map<string, CoinmExecutorSessionBook>();
  const marks = new Map<string, { readonly at: number; readonly price: number }>();

  async function markOf(symbol: string, fallback: number): Promise<number> {
    const cached = marks.get(symbol);
    const at = now();
    if (cached !== undefined && at - cached.at < MARK_TTL_MS) return cached.price;
    if (data === undefined) return cached?.price ?? fallback;
    try {
      const bar = await data.bar({ venue: dataVenue, marketType: INVERSE_MARKET, exchange: 'binance', ticker: symbol, ...(options.timeframe === undefined ? {} : { timeframe: options.timeframe }) });
      if (bar === undefined || !Number.isFinite(bar.close) || bar.close <= 0) return cached?.price ?? fallback;
      marks.set(symbol, { at, price: bar.close });
      return bar.close;
    } catch {
      return cached?.price ?? fallback;
    }
  }

  function bookOf(account: TradingAccount, executorSessionId: string): CoinmExecutorSessionBook {
    const existing = books.get(executorSessionId);
    if (existing !== undefined) return existing;
    const startingEquity = account.balance !== undefined && Number.isFinite(account.balance) && account.balance >= 0
      ? account.balance
      : 1;
    const created: CoinmExecutorSessionBook = {
      cash: startingEquity,
      realizedPnl: 0,
      fees: 0,
      funding: 0,
      positions: {},
      fundingAt: {},
      checkedAt: {},
      contractSize: DEFAULT_CONTRACT_SIZE,
      seq: 0,
      startingEquity,
      openedAt: now(),
    };
    books.set(executorSessionId, created);
    return created;
  }

  /**
   * 把游标之后、`at` 之前的资金费入账（以币计）。
   *
   * 资金费按「USD 名义 × 费率 / 标记价」折成币；必须在改仓之前结算。
   */
  async function settleFunding(book: CoinmExecutorSessionBook, at: number): Promise<void> {
    if (data === undefined) return;
    for (const [symbol, position] of Object.entries(book.positions)) {
      if (position.qty === 0) continue;
      const checkedAt = book.checkedAt[symbol] ?? 0;
      if (at - checkedAt < fundingCheckMs) continue;
      const cursor = book.fundingAt[symbol];
      if (cursor === undefined) {
        book.fundingAt[symbol] = at;
        book.checkedAt[symbol] = at;
        continue;
      }
      if (at <= cursor) {
        book.checkedAt[symbol] = at;
        continue;
      }
      let records: readonly PaperFundingRecord[] | undefined;
      try {
        records = await data.funding({ venue: dataVenue, marketType: INVERSE_MARKET, exchange: 'binance', ticker: symbol, from: cursor, to: at });
      } catch {
        continue;
      }
      if (records === undefined) continue;
      const fallbackMark = await markOf(symbol, position.avgPrice);
      let lastSettled = cursor;
      for (const record of [...records].sort((left, right) => left.at - right.at)) {
        if (record.at <= lastSettled || record.at > at || !Number.isFinite(record.rate)) continue;
        const mark = record.markPrice !== undefined && record.markPrice > 0 ? record.markPrice : fallbackMark;
        // 名义（USD）× 费率 = USD 金额；再除以价格折成币。
        const amountInCoin = (position.qty * book.contractSize * record.rate) / mark;
        if (Number.isFinite(amountInCoin) && amountInCoin !== 0) {
          book.cash -= amountInCoin;
          book.funding += amountInCoin;
        }
        lastSettled = record.at;
      }
      book.fundingAt[symbol] = lastSettled;
      book.checkedAt[symbol] = at;
    }
  }

  /** 反向手续费：USD 名义 × taker 基点，再折成币。 */
  function feeOf(notional: number, price: number): number {
    const bps = fees.takerBps;
    if (!(Number.isFinite(bps) && bps > 0) || !(price > 0)) return 0;
    return (notional * (bps / 10_000)) / price;
  }

  /** 反向合约的未实现盈亏（币）：`张数 × contractSize × (1/开仓 − 1/标记)`。 */
  function pnlOf(qty: number, entry: number, mark: number, size: number): number {
    if (!(entry > 0) || !(mark > 0)) return 0;
    return qty * size * (1 / entry - 1 / mark);
  }

  function applyFill(book: CoinmExecutorSessionBook, intent: OrderIntent, price: number, at: number, fallbackLeverage?: number): OrderFill {
    const size = book.contractSize;
    const symbol = binanceCoinmSymbol(intent.instrumentId);
    const current = book.positions[symbol];
    const held = current?.qty ?? 0;
    const signed = intent.side === 'buy' ? intent.qty : -intent.qty;
    const leverage = Math.min(MAX_LEVERAGE, Math.max(1, intent.leverage ?? fallbackLeverage ?? 1));
    const notional = Math.abs(signed) * size;
    const fee = feeOf(notional, price);
    if (intent.reduceOnly === true) {
      if (held === 0) throw paperExecutionError('reduce-only-no-position');
      if (Math.sign(held) === Math.sign(signed)) throw paperExecutionError('reduce-only-wrong-side');
      if (intent.qty > Math.abs(held)) throw paperExecutionError('reduce-only-exceeds-position');
    }
    const sameDirection = held === 0 || Math.sign(held) === Math.sign(signed);
    if (sameDirection) {
      // 开仓/加仓：只占保证金（以币计），名义本金不进现金。
      const unrealized = held === 0 ? 0 : pnlOf(held, current?.avgPrice ?? price, price, size);
      const marginUsed = (Math.abs(held) * size) / (current?.avgPrice ?? price) / (current?.leverage ?? leverage);
      const newMargin = notional / price / leverage;
      if (newMargin + fee > book.cash + unrealized - marginUsed) throw paperExecutionError('insufficient-margin');
      book.cash -= fee;
      const qty = held + signed;
      const avgPrice = held === 0
        ? price
        : (Math.abs(held) * (current?.avgPrice ?? price) + Math.abs(signed) * price) / Math.abs(qty);
      book.positions[symbol] = { qty, avgPrice, leverage };
      book.fundingAt[symbol] ??= at;
    } else {
      /*
       * 减仓/平仓/反手：反手剩下的那一半是新仓，保证金不足时必须整张单被拒 ——
       * 先判再落账。
       */
      const closeQty = Math.min(Math.abs(signed), Math.abs(held));
      // 反向：平仓盈亏 = 张数 × contractSize × (1/开仓 − 1/平仓)，方向由 held 的符号带。
      const realized = closeQty * size * (1 / (current?.avgPrice ?? price) - 1 / price) * Math.sign(held);
      const qty = held + signed;
      const flipping = qty !== 0 && Math.sign(qty) !== Math.sign(held);
      if (flipping && (Math.abs(qty) * size) / price / leverage > book.cash + realized - fee) {
        throw paperExecutionError('insufficient-margin');
      }
      book.realizedPnl += realized;
      book.cash += realized - fee;
      if (qty === 0) {
        delete book.positions[symbol];
        delete book.fundingAt[symbol];
        delete book.checkedAt[symbol];
      } else if (flipping) {
        book.positions[symbol] = { qty, avgPrice: price, leverage };
        book.fundingAt[symbol] = at;
        book.checkedAt[symbol] = at;
      } else {
        book.positions[symbol] = { qty, avgPrice: current?.avgPrice ?? price, leverage: current?.leverage ?? leverage };
      }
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

  async function snapshotOf(account: TradingAccount, executorSessionId: string): Promise<CoinmSnapshot> {
    const book = bookOf(account, executorSessionId);
    await settleFunding(book, now());
    let unrealized = 0;
    const positions: HoldingView[] = [];
    for (const [symbol, position] of Object.entries(book.positions)) {
      if (position.qty === 0) continue;
      const mark = await markOf(symbol, position.avgPrice);
      unrealized += pnlOf(position.qty, position.avgPrice, mark, book.contractSize);
      positions.push({
        instrumentId: binanceCoinmInstrument(symbol),
        qty: position.qty,
        avgPrice: position.avgPrice,
        markPrice: mark,
        // 反向合约的名义是 USD：张数 × 每张 USD 面值。
        notional: Math.abs(position.qty) * book.contractSize,
        leverage: position.leverage,
      });
    }
    return {
      cash: book.cash,
      positions,
      equity: book.cash + unrealized,
      realizedPnl: book.realizedPnl,
      fees: book.fees,
      funding: book.funding,
    };
  }

  return {
    id: options.id,
    venue: options.venue,
    marketType: INVERSE_MARKET,
    market: 'perp',
    settleCurrency: 'BTC',
    accountKind: 'derivative',
    supportsLeverage: true,
    maxLeverage: MAX_LEVERAGE,
    supportsShort: true,
    fees: { makerBps: fees.makerBps, takerBps: fees.takerBps },
    ...(options.timeframe === undefined ? {} : { timeframe: options.timeframe }),
    settlementDays: 0,
    description: {
      zh: `Binance COIN-M 反向永续模拟盘：币本位记账${options.timeframe === undefined ? '' : `、只吃 ${options.timeframe}`}`,
      en: `Binance COIN-M inverse perpetual paper: coin-denominated${options.timeframe === undefined ? '' : `, ${options.timeframe} only`}`,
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
      const book = bookOf(account, intent.executorSessionId);
      const at = now();
      let price: number;
      let adjusted: OrderIntent = intent;
      if (data !== undefined) {
        const bar: PaperBar | undefined = await data.bar({ venue: dataVenue, marketType: INVERSE_MARKET, exchange: 'binance', ticker: binanceCoinmSymbol(intent.instrumentId), ...(options.timeframe === undefined ? {} : { timeframe: options.timeframe }) });
        if (bar === undefined) {
          const reference = paperPriceOf(intent);
          if (!Number.isFinite(reference) || reference <= 0) throw executionError('rejected', 'binance-paper-price-required');
          return applyFill(book, intent, reference, now());
        }
        const matched = paperMatchBar(intent, bar);
        if ('error' in matched) throw paperExecutionError(matched.error);
        price = matched.price;
        const instrument = await data.instrument({ venue: dataVenue, marketType: INVERSE_MARKET, exchange: 'binance', ticker: binanceCoinmSymbol(intent.instrumentId) });
        if (instrument?.contractSize !== undefined && instrument.contractSize > 0) {
          book.contractSize = instrument.contractSize;
        }
        const sized = paperSizeOrder(instrument, intent.qty, price);
        if ('error' in sized) throw paperExecutionError(sized.error);
        if (sized.qty !== intent.qty || sized.price !== price) {
          adjusted = {
            ...intent,
            qty: sized.qty,
            ...(intent.type === 'limit' ? { limitPrice: sized.price } : { referencePrice: sized.price }),
          };
        }
        price = sized.price;
      } else {
        price = intent.type === 'limit' ? intent.limitPrice : intent.referencePrice;
        if (!Number.isFinite(price) || price <= 0) throw executionError('rejected', 'binance-paper-price-required');
        if (!Number.isFinite(intent.qty) || intent.qty <= 0) throw executionError('rejected', 'binance-paper-qty-invalid');
      }
      await settleFunding(book, at);
      return applyFill(book, adjusted, price, at, account.leverage);
    },

    async cancel() {
      return false;
    },

    probe: async () => ({ state: 'connected' }),
    reconcile: async () => ({ ok: true }),

    async snapshot(account) {
      const cash = account.balance !== undefined && Number.isFinite(account.balance) && account.balance >= 0
        ? account.balance
        : 1;
      return { cash, positions: [], equity: cash, realizedPnl: 0, fees: 0, funding: 0 };
    },

    async snapshotExecutorSession(account, executorSessionId) {
      return await snapshotOf(account, executorSessionId);
    },

    readState(executorSessionId) {
      const book = books.get(executorSessionId);
      if (book === undefined) return undefined;
      const positions: CoinmStateBlob['positions'] = Object.entries(book.positions).map(([symbol, position]) => {
        const markPrice = marks.get(symbol)?.price ?? position.avgPrice;
        return {
          instrumentId: binanceCoinmInstrument(symbol),
          qty: position.qty,
          avgPrice: position.avgPrice,
          leverage: position.leverage,
          markPrice,
          notional: Math.abs(position.qty) * book.contractSize,
        };
      });
      const positionsValue = positions.reduce((sum, position) => sum + position.notional, 0);
      const unrealized = positions.reduce(
        (sum, position) => sum + position.qty * book.contractSize * (1 / position.avgPrice - 1 / position.markPrice),
        0,
      );
      const state: CoinmStateBlob = {
        cash: book.cash,
        positions,
        positionsValue,
        equity: book.cash + unrealized,
        kind: 'coinm',
        realizedPnl: book.realizedPnl,
        fees: book.fees,
        funding: book.funding,
        fundingAt: { ...book.fundingAt },
        checkedAt: { ...book.checkedAt },
        contractSize: book.contractSize,
        seq: book.seq,
        startingEquity: book.startingEquity,
        openedAt: book.openedAt,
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
