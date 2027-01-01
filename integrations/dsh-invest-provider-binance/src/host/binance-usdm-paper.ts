/**
 * Binance **USDⓈ-M 永续**模拟盘执行器（`paper:binance:linear-usdt`）。
 *
 * 与现货执行器是两个独立实现：永续是 wallet + 有符号持仓，开仓只占保证金、
 * 平仓才把已实现盈亏记进现金；有资金费结算（正费率多头付、空头收）。共享的
 * 只有 bar 穿越/精度取整/挂单撮合这些纯函数，账户与费用模型不共用。
 *
 * 价格与资金费只读本地湖：没有数据就报 `history-not-installed` 或不结算，
 * 不偷偷读实时行情。限价/条件单可以挂着等价格，由 `orderStatus` / 核心的恢复
 * 路径收敛；手续费按 maker/taker 分档（挂单成交用 maker 档）。
 *
 * @module dsh-invest-provider-binance/host/binance-usdm-paper
 */

import { readDepthState, restoreDepthState, initialMargin, perpTrade, settleLiquidations, type PerpPosition } from 'dsh-invest-executor-paper';
import type {
  ExecutorScope,
  HoldingView,
  OrderFill,
  OrderIntent,
  OrderStatusView,
  PaperAccountData,
  PaperAccountFees,
  PaperBar,
  PaperFundingRecord,
  PaperInstrument,
  PaperMarketData,
  RestingOrder,
  TradingAccount,
  TradingEffect,
  TradingExecutor,
} from 'dsh-invest';
import { canonicalSymbolOf, canonicalTradingTicker, LINEAR_MARKET, upstreamTickerOf } from '../shared/market.ts';
import {
  paperCanFillWithoutBar, binanceRisk, paperInstrumentOfFilters, paperPriceOf, paperRoundPrice, paperSizeOrder,
  type PaperMargin,
} from './binance-paper-shared.ts';
import { paperProtection } from './paper-protection.ts';
import { createPaperMarks } from './binance-paper-marks.ts';
import { paperBrackets } from './leverage.ts';
import type { BinancePaperPublic } from './binance-paper-public.ts';
import {
  accumulateFill,
  matchOnlineOrder,
  matchPaperOrder,
  paperCloseOrder,
  paperConditional,
  paperInstrumentRefOf,
  paperOpenOrderRow,
  paperOpenOrders,
  paperOrderOf,
  paperOrderStatus,
  paperOrdersBlob,
  paperRestingOrder,
  parsePaperOrders,
  type PaperInstrumentRef,
  type PaperOrderBook,
  type PaperOrderState,
} from './binance-paper-orders.ts';
import { intentTickerOf, intentVenueOf } from './intent-instrument.ts';
import { executionError, paperExecutionError } from './execution-error.ts';
import { binanceOrderFormOf } from './order-form.ts';

/** 一个永续持仓；`qty` 带符号（负=空）。 */
type PerpPositionState = PerpPosition;

/** 一条 Executor Session 的永续模拟账。 */
interface CashMovement {
  ledgerEntryId: string;
  type: string;
  time: number;
  amount: string;
  currency: string;
  instrument: PaperInstrumentRef;
}

interface PerpExecutorSessionBook extends PaperOrderBook {
  ledger: CashMovement[];
  cash: number;
  realizedPnl: number;
  fees: number;
  /** 正数=已支付，负数=已收取。 */
  funding: number;
  readonly positions: Record<string, PerpPositionState>;
  readonly fundingAt: Record<string, number>;
  readonly checkedAt: Record<string, number>;
  seq: number;
  readonly startingEquity: number;
  readonly openedAt: number;
  accountId: string;
  touchedAt: number;
  /** 这条会话已经强平过；之后不再开新仓。 */
  liquidated: boolean;
  /** 权益不够付强平费时记下的坏账（USDT）。 */
  badDebt: number;
  /** 还没被 journal 确认的 effect；重放时原样返回。 */
  pendingEffects: TradingEffect[];
}

/** checkpoint 里的形状；核心不解释，只负责原样存回。 */
interface PerpStateBlob {
  depthState?: ReturnType<typeof readDepthState>;
  cash: number;
  positions: readonly (PerpPositionState & { instrument: PaperInstrumentRef; markPrice: number; notional: number })[];
  positionsValue: number;
  equity: number;
  kind: 'usdm';
  liquidated: boolean;
  badDebt: number;
  pendingEffects: readonly TradingEffect[];
  realizedPnl: number;
  fees: number;
  funding: number;
  fundingAt: Record<string, number>;
  checkedAt: Record<string, number>;
  seq: number;
  startingEquity: number;
  openedAt: number;
  accountId: string;
  touchedAt: number;
  orders: ReturnType<typeof paperOrdersBlob>['orders'];
  history: ReturnType<typeof paperOrdersBlob>['history'];
}

/** 构造参数。 */
export interface BinanceUsdmPaperOptions {
  readonly scope: ExecutorScope;
  readonly id: string;
  readonly venue: string;
  /** 行情湖里的 venue；日线变体用 `binance` 读，身份仍是 `binance-1d`。 */
  readonly dataVenue?: string;
  /** 只认这个周期的已安装 bar（日线执行器传 `1d`）。 */
  readonly timeframe?: string;
  readonly now?: () => number;
  /** 覆盖永续费率（基点）；缺省 VIP0 固定档 2/5。 */
  readonly fees?: { readonly makerBps?: number; readonly takerBps?: number };
  /** 资金费重查节流；缺省 60s。 */
  readonly fundingCheckMs?: number;
  /**
   * 线上资金费历史；缺省回落到宿主注入的 `scope.paper.funding`（湖）。
   *
   * 生产装配（`binanceExecutionFacet`）总是传线上读取器；只有直接构造的
   * 测试替身才走湖，避免测试依赖真实网络。
   */
  readonly onlineFunding?: (symbol: string, from: number, to: number) => Promise<readonly PaperFundingRecord[] | undefined>;
  /** 维持保证金率（基点）；缺省 50 = 0.5%。模拟盘近似值，不是交易所档位表。 */
  readonly maintenanceMarginBps?: number;
  /** 强平费（基点）；缺省 125 = 1.25%。模拟盘近似值，不是交易所档位表。 */
  readonly liquidationFeeBps?: number;
  /** 公开市场数据（exchangeInfo / premiumIndex）；生产装配注入，测试可省。 */
  readonly publicData?: BinancePaperPublic;
  /** 账户级只读数据（费率/杠杆/维持保证金）；没有时用 options 里的 preset。 */
  readonly accountData?: PaperAccountData;
}

const DEFAULT_FEES = { makerBps: 2, takerBps: 5 } as const;
const MAX_LEVERAGE = 125;
/** Binance 资金费结算点：00/08/16 UTC，按 8 小时对齐。 */
const FUNDING_INTERVAL_MS = 8 * 3_600_000;

function finite(value: unknown): value is number {
  return typeof value === 'number' && Number.isFinite(value);
}

function parseState(raw: unknown, defaultRate: number): { book: PerpExecutorSessionBook; marks: Map<string, number> } {
  const fail = (): never => { throw executionError('venue-error', 'binance-paper-state-corrupt'); };
  if (typeof raw !== 'object' || raw === null) return fail();
  const value = raw as Record<string, unknown>;
  const cash = value['cash'];
  if (!finite(cash)) return fail();
  const positions: Record<string, PerpPositionState> = {};
  const marks = new Map<string, number>();
  if (!Array.isArray(value['positions'])) return fail();
  for (const row of value['positions']) {
    if (typeof row !== 'object' || row === null) return fail();
    const position = row as Record<string, unknown>;
    const instrument = paperInstrumentRefOf(position['instrument']);
    const qty = position['qty'];
    const avgPrice = position['avgPrice'];
    // 旧 checkpoint 只有 `instrumentId`：没有结构化身份就当坏账丢弃。
    if (instrument === undefined || !finite(qty) || qty === 0 || !finite(avgPrice)) return fail();
    const symbol = position['symbol'];
    if (typeof symbol !== 'string' || symbol === '') return fail();
    positions[symbol] = {
      qty,
      avgPrice,
      leverage: finite(position['leverage']) && position['leverage'] > 0 ? position['leverage'] : 1,
      marginMode: position['marginMode'] === 'isolated' ? 'isolated' : 'cross',
      isolatedFunding: finite(position['isolatedFunding']) ? position['isolatedFunding'] : 0,
      maintenanceRate: finite(position['maintenanceRate']) && position['maintenanceRate'] >= 0 ? position['maintenanceRate'] : defaultRate,
      openedSeq: finite(position['openedSeq']) ? position['openedSeq'] : 0,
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
  let orders: PaperOrderBook;
  try {
    orders = parsePaperOrders(value['orders'], value['history']);
  } catch {
    return fail();
  }
  if (value['pendingEffects'] !== undefined && !Array.isArray(value['pendingEffects'])) return fail();
  const pendingEffects = (value['pendingEffects'] as readonly TradingEffect[] | undefined) ?? [];
  for (const effect of pendingEffects) {
    if (typeof effect !== 'object' || effect === null || effect.kind !== 'liquidation') return fail();
  }
  return {
    book: {
      cash,
      realizedPnl: finite(realizedPnl) ? realizedPnl : 0,
      fees: finite(fees) ? fees : 0,
      funding: finite(funding) ? funding : 0,
      positions,
      fundingAt,
      checkedAt,
      seq: finite(seq) ? seq : 0,
      startingEquity: finite(startingEquity) ? startingEquity : cash,
      openedAt: finite(openedAt) ? openedAt : 0,
      accountId: typeof value['accountId'] === 'string' ? value['accountId'] : '',
      touchedAt: finite(value['touchedAt']) ? value['touchedAt'] : 0,
      liquidated: value['liquidated'] === true,
      badDebt: finite(value['badDebt']) ? value['badDebt'] : 0,
      ledger: [],
      pendingEffects: [...pendingEffects],
      ...orders,
    },
    marks,
  };
}

/** 永续模拟盘执行器：`TradingExecutor` + 账目明细。 */
export interface BinanceUsdmPaperExecutor extends TradingExecutor {
  place(intent: OrderIntent, account: TradingAccount): Promise<OrderFill | RestingOrder>;
  orderStatus(account: TradingAccount, order: RestingOrder): Promise<OrderStatusView>;
  advance(
    account: TradingAccount,
    executorSessionId: string,
    input: { readonly acknowledged: readonly string[] },
  ): Promise<readonly TradingEffect[]>;
  openOrders(account: TradingAccount): Promise<readonly unknown[]>;
  cancel(account: TradingAccount, clientOrderId: string): Promise<boolean>;
  snapshot(account: TradingAccount): Promise<UsdmSnapshot>;
  snapshotExecutorSession(account: TradingAccount, executorSessionId: string): Promise<UsdmSnapshot>;
  pendingLedger(executorSessionId: string): { entries: readonly CashMovement[]; acknowledge(): void };
  readState(executorSessionId: string): unknown;
  restoreState(executorSessionId: string, state: unknown): void;
}

/** 一次账户快照。 */
export interface UsdmSnapshot extends PaperMargin {
  readonly maintenanceMargin: number;
  readonly effectivePositionMode: 'one-way';
  readonly cash: number;
  readonly positions: readonly HoldingView[];
  readonly equity: number;
  readonly realizedPnl: number;
  readonly fees: number;
  readonly funding: number;
}

/**
 * 造一个 Binance USDⓈ-M 永续模拟盘执行器。
 * @param options - 工作区作用域、费率与资金费节流。
 * @returns `TradingExecutor`。
 */
export function createBinanceUsdmPaperExecutor(options: BinanceUsdmPaperOptions): BinanceUsdmPaperExecutor {
  const now = options.now ?? (() => Date.now());
  const dataVenue = options.dataVenue ?? options.venue;
  const data: PaperMarketData | undefined = options.scope.paper;
  const fundingCheckMs = options.fundingCheckMs ?? 60_000;
  const maintenanceMarginBps = options.maintenanceMarginBps ?? 50;
  const liquidationFeeBps = options.liquidationFeeBps ?? 125;
  const fees = {
    makerBps: options.fees?.makerBps ?? DEFAULT_FEES.makerBps,
    takerBps: options.fees?.takerBps ?? DEFAULT_FEES.takerBps,
  };
  /** 账户级只读数据按 symbol 缓存；没有 accountData 时使用上面的 preset。 */
  const feeRates = new Map<string, PaperAccountFees>();
  const { cache: brackets, load: loadBracket } = paperBrackets(options);
  const maintenanceRate = (symbol: string) => (brackets.get(symbol)?.maintenanceMarginBps ?? maintenanceMarginBps) / 10_000;
  const books = new Map<string, PerpExecutorSessionBook>();
  const marks = createPaperMarks(now, options.publicData, lastBar);
  /** 每个标的只提醒一次：有持仓、跨过结算点，却拿不到任何资金费记录。 */
  const fundingWarned = new Set<string>();
  function warnFundingOnce(symbol: string, cursor: number, at: number, reason: string): void {
    if (Math.floor(cursor / FUNDING_INTERVAL_MS) >= Math.floor(at / FUNDING_INTERVAL_MS)) return;
    if (fundingWarned.has(symbol)) return;
    fundingWarned.add(symbol);
    options.scope.warn?.(`[binance-paper] ${symbol} 有持仓但${reason}，跳过这次资金费结算（检查资金费下载或线上数据源）`);
  }

  const { protectionIssue, triggerMark, attached, protectFill } = paperProtection(options.publicData);

  function matchOnline(book: PerpExecutorSessionBook, order: PaperOrderState, account: TradingAccount,
    bar: PaperBar | undefined, immediate: boolean, mark?: number) {
    if (options.timeframe) return undefined;
    return matchOnlineOrder(book, order, data,
      { venue: dataVenue, marketType: LINEAR_MARKET, exchange: 'binance', ticker: order.symbol },
      (pending, price, maker, qty) => applyFill(book, pending, price, now(), maker, account, qty),
      now, { bar, mark, immediate, prepare: () => settleFunding(book, now()) });
  }

  async function lastBar(ticker: string): Promise<PaperBar | undefined> {
    if (data === undefined) return undefined;
    try {
      return await data.bar({
        venue: dataVenue,
        marketType: LINEAR_MARKET,
        exchange: 'binance',
        ticker,
        ...(options.timeframe === undefined ? {} : { timeframe: options.timeframe }),
      });
    } catch {
      return undefined;
    }
  }

  async function instrumentOf(ticker: string): Promise<PaperInstrument | undefined> {
    const online = options.publicData === undefined
      ? undefined
      : paperInstrumentOfFilters(await options.publicData.filters(ticker));
    if (online !== undefined) return online;
    if (data === undefined) return undefined;
    try {
      return await data.instrument({ venue: dataVenue, marketType: LINEAR_MARKET, exchange: 'binance', ticker });
    } catch {
      return undefined;
    }
  }

  function bookOf(account: TradingAccount, executorSessionId: string): PerpExecutorSessionBook {
    const existing = books.get(executorSessionId);
    if (existing !== undefined) {
      existing.touchedAt = Math.max(existing.touchedAt, now());
      if (existing.accountId === '') existing.accountId = account.id;
      return existing;
    }
    const startingEquity = account.balance !== undefined && Number.isFinite(account.balance) && account.balance >= 0
      ? account.balance
      : 10_000;
    const created: PerpExecutorSessionBook = {
      cash: startingEquity,
      realizedPnl: 0,
      fees: 0,
      funding: 0,
      positions: {},
      fundingAt: {},
      checkedAt: {},
      seq: 0,
      startingEquity,
      openedAt: now(),
      accountId: account.id,
      touchedAt: now(),
      liquidated: false,
      badDebt: 0,
      ledger: [],
      pendingEffects: [],
      orders: {},
      history: {},
    };
    books.set(executorSessionId, created);
    return created;
  }

  function bookWithOrder(account: TradingAccount, clientOrderId: string): { book: PerpExecutorSessionBook; order: PaperOrderState } | undefined {
    for (const book of books.values()) {
      if (book.accountId !== '' && book.accountId !== account.id) continue;
      const order = book.orders[clientOrderId] ?? book.history[clientOrderId];
      if (order !== undefined) return { book, order };
    }
    return undefined;
  }

  /**
   * 把游标之后、`at` 之前的资金费入账。
   *
   * 必须在下单改变持仓**之前**调用：结算用的是当时那个数量。读不到本地资金费
   * 时不推进游标，下次仍会补。
   */
  async function settleFunding(book: PerpExecutorSessionBook, at: number): Promise<void> {
    const onlineFunding = options.onlineFunding;
    if (data === undefined && onlineFunding === undefined) return;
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
        records = onlineFunding !== undefined
          ? await onlineFunding(symbol, cursor, at)
          : await data!.funding({ venue: dataVenue, marketType: LINEAR_MARKET, exchange: 'binance', ticker: symbol, from: cursor, to: at });
      } catch {
        warnFundingOnce(symbol, cursor, at, '资金费读取失败');
        book.checkedAt[symbol] = at;
        continue;
      }
      if (records === undefined) {
        // 线上读取器自己已经告警过一次（带 HTTP/解析细节）；只有走湖的
        // 回落路径才需要这里补一句，避免同一次失败报两遍。
        if (onlineFunding === undefined) warnFundingOnce(symbol, cursor, at, '资金费数据面不可用');
        book.checkedAt[symbol] = at;
        continue;
      }
      if (records.length === 0) {
        /*
         * 跨过结算点却没有任何记录：不要把游标推过去，否则这笔资金费就永久丢了。
         * 先提醒一次，下一次检查（60s 后）仍会带着同一个区间重试。
         */
        if (Math.floor(cursor / FUNDING_INTERVAL_MS) < Math.floor(at / FUNDING_INTERVAL_MS)) {
          warnFundingOnce(symbol, cursor, at, '资金费记录为空');
          book.checkedAt[symbol] = at;
          continue;
        }
        book.fundingAt[symbol] = at;
        book.checkedAt[symbol] = at;
        continue;
      }
      const fallbackMark = await marks.priceOf(symbol, position.avgPrice);
      let lastSettled = cursor;
      // 湖按 eventTime 排序；这里再排一次，坏驱动/坏文件也不会让游标倒退。
      for (const record of [...records].sort((left, right) => left.at - right.at)) {
        if (record.at <= lastSettled || record.at > at || !Number.isFinite(record.rate)) continue;
        const mark = record.markPrice !== undefined && record.markPrice > 0 ? record.markPrice : fallbackMark;
        const amount = position.qty * mark * record.rate;
        if (Number.isFinite(amount) && amount !== 0) {
          // 正费率多头付、空头收：qty 的符号已经包含方向。
          book.cash -= amount;
          if (position.marginMode === 'isolated') position.isolatedFunding += amount;
          book.funding += amount;
          book.ledger.push({ ledgerEntryId: 'funding:' + symbol + ':' + record.at, type: 'funding', time: record.at,
            amount: String(-amount), currency: 'USDT', instrument: { venue: options.venue,
              ticker: canonicalSymbolOf(LINEAR_MARKET, symbol) ?? symbol, market: LINEAR_MARKET } });
        }
        lastSettled = record.at;
      }
      book.fundingAt[symbol] = lastSettled;
      book.checkedAt[symbol] = at;
    }
  }

  /** 永续手续费：成交名义 × 基点；挂单成交用 maker 档。 */
  function feeOf(symbol: string, notional: number, maker: boolean): number {
    const rates = feeRates.get(symbol) ?? fees;
    const bps = maker ? rates.makerBps : rates.takerBps;
    return Number.isFinite(bps) && bps > 0 ? notional * (bps / 10_000) : 0;
  }

  function fillOf(book: PerpExecutorSessionBook, order: PaperOrderState): OrderFill {
    return {
      clientOrderId: order.clientOrderId,
      fillId: `${order.clientOrderId}:${book.seq}`,
      accountId: order.accountId,
      instrument: order.instrument,
      side: order.side,
      qty: order.filledQty,
      price: order.fillPrice ?? (order.filledQty > 0 ? order.filledNotional / order.filledQty : order.price),
      notional: order.filledNotional,
      ...(order.feeNotional > 0 ? { feeNotional: order.feeNotional } : {}),
      at: order.filledAt ?? now(),
    };
  }

  function riskOf(book: PerpExecutorSessionBook, account: TradingAccount, fill?: { id: string; symbol: string; qty: number; price: number }) {
    return binanceRisk(book, account.leverage, symbol => brackets.get(symbol)?.maxLeverage ?? MAX_LEVERAGE,
      symbol => fill?.symbol === symbol ? fill.price : marks.peek(symbol), fill);
  }

  function instrumentFor(symbol: string): PaperInstrumentRef {
    return { venue: options.venue, ticker: canonicalSymbolOf(LINEAR_MARKET, symbol) ?? symbol, market: LINEAR_MARKET };
  }

  async function markedRisk(book: PerpExecutorSessionBook, account: TradingAccount) {
    for (const [symbol, position] of Object.entries(book.positions)) await marks.priceOf(symbol, position.avgPrice);
    return riskOf(book, account);
  }

  function applyFill(
    book: PerpExecutorSessionBook,
    order: PaperOrderState,
    price: number,
    at: number,
    maker: boolean,
    account: TradingAccount,
    qty = order.qty,
  ): OrderFill {
    const notional = qty * price;
    const symbol = order.symbol;
    const current = book.positions[symbol];
    const held = current?.qty ?? 0;
    const signed = order.side === 'buy' ? qty : -qty;
    const maxLeverage = brackets.get(symbol)?.maxLeverage ?? MAX_LEVERAGE;
    const leverage = Math.min(maxLeverage, Math.max(1, order.leverage ?? current?.leverage ?? account.leverage ?? 1));
    const fee = feeOf(symbol, notional, maker);
    if (order.reduceOnly) {
      if (held === 0) throw paperExecutionError('reduce-only-no-position');
      if (Math.sign(held) === Math.sign(signed)) throw paperExecutionError('reduce-only-wrong-side');
      if (qty > Math.abs(held)) throw paperExecutionError('reduce-only-exceeds-position');
    }
    const sameDirection = held === 0 || Math.sign(held) === Math.sign(signed);
    if (!sameDirection && (order.protection?.takeProfit || order.protection?.stopLoss)) {
      throw executionError('rejected', 'protection-requires-open');
    }
    const trade = perpTrade({
      risk: riskOf(book, account, { id: order.clientOrderId, symbol, qty, price }), symbol, signed,
      market: { inverse: false, size: 1, mark: price }, leverage, fee, seq: book.seq + 1,
      marginMode: account.marginMode ?? 'cross', maintenanceRate: maintenanceRate(symbol),
    });
    if (!trade) throw paperExecutionError('insufficient-margin');
    const { next, realized, debt } = trade;
    book.cash += realized - fee + debt;
    book.realizedPnl += realized;
    book.badDebt += debt;
    if (next) {
      book.positions[symbol] = next;
      if (trade.fresh) {
        book.fundingAt[symbol] = at;
        delete book.checkedAt[symbol];
      }
    } else {
      delete book.positions[symbol];
      delete book.fundingAt[symbol];
      delete book.checkedAt[symbol];
    }
    if (!sameDirection) book.ledger.push({ ledgerEntryId: 'realized:' + (book.seq + 1), type: 'realized-pnl', time: at,
      amount: String(realized), currency: 'USDT', instrument: order.instrument });
    if (debt) book.ledger.push({ ledgerEntryId: 'debt:' + (book.seq + 1), type: 'bad-debt', time: at,
      amount: String(debt), currency: 'USDT', instrument: order.instrument });
    book.fees += fee;
    book.seq += 1;
    if (fee) book.ledger.push({ ledgerEntryId: 'commission:' + book.seq, type: 'commission', time: at,
      amount: String(-fee), currency: 'USDT', instrument: order.instrument });
    book.touchedAt = at;
    marks.recordFill(symbol, at, price);
    accumulateFill(book, order, qty, price, notional, fee, at, false);
    return { ...fillOf(book, order), ...protectFill(book, order, qty, price, at, held, book.positions[symbol]?.qty ?? 0) };
  }

  async function snapshotOfBook(book: PerpExecutorSessionBook, account: TradingAccount): Promise<UsdmSnapshot> {
    await settleFunding(book, now());
    const risk = await markedRisk(book, account);
    return {
      effectivePositionMode: 'one-way', cash: book.cash, ...risk.balance,
      positions: risk.rows.map(({ symbol, position, market, notional, deposit, liquidationPrice }) => ({
        instrument: instrumentFor(symbol), qty: position.qty, avgPrice: position.avgPrice,
        markPrice: market.mark, notional, leverage: position.leverage, marginMode: position.marginMode,
        margin: Math.max(0, deposit), ...(liquidationPrice === undefined ? {} : { liquidationPrice }),
      })),
      realizedPnl: book.realizedPnl, fees: book.fees, funding: book.funding,
    };
  }

  function latestBookOf(account: TradingAccount): PerpExecutorSessionBook | undefined {
    let best: PerpExecutorSessionBook | undefined;
    for (const book of books.values()) {
      if (book.accountId !== '' && book.accountId !== account.id) continue;
      if (best === undefined || book.touchedAt >= best.touchedAt) best = book;
    }
    return best;
  }

  return {
    id: options.id,
    venue: options.venue,
    marketType: LINEAR_MARKET,
    market: 'perp',
    canonicalTicker: (ticker: string) => canonicalTradingTicker(LINEAR_MARKET, ticker),
    settleCurrency: 'USDT',
    accountKind: 'derivative',
    supportsLeverage: true,
    maxLeverage: MAX_LEVERAGE,
    supportsShort: true,
    fees: { makerBps: fees.makerBps, takerBps: fees.takerBps },
    ...(options.timeframe === undefined ? {} : { timeframe: options.timeframe }),
    settlementDays: 0,
    description: {
      zh: `Binance USDⓈ-M 永续模拟盘：保证金、可做空、可挂条件单与追踪单${options.timeframe === undefined ? '' : `、只吃 ${options.timeframe}`}`,
      en: `Binance USDⓈ-M perpetual paper: margin, shorts, resting/conditional/trailing orders${options.timeframe === undefined ? '' : `, ${options.timeframe} only`}`,
    },
    mode: 'paper',
    modes: ['paper'],
    orderTypes: ['limit', 'market'],
    orderEntryTypes: ['limit', 'market', 'stop-limit', 'stop-market', 'take-profit-limit', 'take-profit-market', 'trailing-stop'],
    timeInForces: ['GTC', 'IOC', 'FOK'],
    supportsTpSl: true,
    supportsOrderProtection: true,
    postOnly: true,
    selectable: true,

    async configureAccount(_account, settings) {
      // 适配器把新模式传给以后的开仓，现有仓位及其抵押金保持原样。
      if (settings.positionMode === 'hedge') throw paperExecutionError('unsupported-position-mode');
    },

    async orderForm(input) {
      const symbol = upstreamTickerOf({ ticker: input.ticker, market: LINEAR_MARKET });
      // 与预演和撮合共用规格来源。交易所过滤器缺席时，离线拆单也能按本地步长分配。
      const instrument = await instrumentOf(symbol).catch(() => undefined);
      const cap = await loadBracket(symbol);
      const leverageMax = cap ?? MAX_LEVERAGE;
      const form = binanceOrderFormOf({
        marketType: LINEAR_MARKET,
        settleCurrency: 'USDT',
        filters: {
          ...(instrument?.tickSize === undefined ? {} : { tickSize: String(instrument.tickSize) }),
          ...(instrument?.stepSize === undefined ? {} : { stepSize: String(instrument.stepSize) }),
          minQty: instrument?.minQty,
          minNotional: instrument?.minNotional,
        },
        entryTypes: ['limit', 'market', 'stop-limit', 'stop-market', 'take-profit-limit', 'take-profit-market', 'trailing-stop'],
        timeInForces: ['GTC', 'IOC', 'FOK'],
        postOnly: true,
        reduceOnly: true,
        leverageMax,
        hasBracket: cap !== undefined,
      });
      const position = latestBookOf(input.account)?.positions[symbol];
      return { ...form, effectiveLeverage: position?.leverage ?? Math.min(input.account.leverage ?? 1, leverageMax),
        leverageSource: position ? 'position' as const : 'order-default' as const };
    },

    /**
     * 只算不下：按交易所步长/最小名义把这单规整一遍，回答「会不会被拒」。
     */
    async previewOrder(intent) {
      const ticker = upstreamTickerOf({ ticker: intentTickerOf(intent), market: LINEAR_MARKET });
      const instrument = await instrumentOf(ticker);
      const reference = intent.type === 'limit' ? intent.limitPrice : intent.referencePrice;
      const sized = paperSizeOrder(instrument, intent.qty, reference);
      const price = paperRoundPrice(reference, instrument);
      const qty = 'error' in sized ? intent.qty : sized.qty;
      const notional = qty * price;
      const issues: string[] = [];
      const issue = await protectionIssue(intent, instrument, ticker);
      if (issue) issues.push(issue);
      if ('error' in sized) issues.push(sized.error);
      if (instrument?.minNotional !== undefined && notional < instrument.minNotional) issues.push('order-too-small');
      if (instrument?.minQty !== undefined && qty < instrument.minQty) issues.push('order-too-small');
      if (instrument?.stepSize !== undefined && Math.abs(qty / instrument.stepSize - Math.round(qty / instrument.stepSize)) > 1e-9) {
        issues.push('qty-not-on-step');
      }
      return {
        qty,
        price,
        notional,
        fee: notional * Math.max(0, fees.takerBps) / 10_000,
        ...(instrument?.minNotional === undefined ? {} : { minNotional: instrument.minNotional }),
        ...(instrument?.minQty === undefined ? {} : { minQty: instrument.minQty }),
        ...(instrument?.stepSize === undefined ? {} : { stepSize: instrument.stepSize }),
        ...(issues.length === 0 ? {} : { issues }),
      };
    },

    async place(intent, account) {
      const prefix = intentVenueOf(intent);
      if (prefix !== undefined && prefix !== dataVenue) {
        throw executionError('not-covered', `history-venue-mismatch: ${intent.instrument.venue}:${intent.instrument.ticker} 不属于 ${dataVenue}`);
      }
      const book = bookOf(account, intent.executorSessionId);
      if (book.liquidated) throw paperExecutionError('liquidated');
      const existing = book.orders[intent.clientOrderId] ?? book.history[intent.clientOrderId];
      if (existing !== undefined) {
        if (existing.status === 'open') return paperRestingOrder(existing);
        if (existing.status === 'filled') return fillOf(book, existing);
        throw paperExecutionError('paper-order-closed');
      }

      if (intent.type === 'limit' && (!Number.isFinite(intent.limitPrice) || intent.limitPrice <= 0)) {
        throw paperExecutionError('paper-limit-price-required');
      }
      const ticker = upstreamTickerOf({ ticker: intentTickerOf(intent), market: 'linear-usdt' });
      const accountData = options.accountData;
      if (accountData !== undefined && !feeRates.has(ticker)) {
        const online = await accountData.fees(ticker);
        if (online !== undefined) feeRates.set(ticker, online);
      }
      if (!brackets.has(ticker)) await loadBracket(ticker);
      const bar = await lastBar(ticker);
      if (bar !== undefined && (!Number.isFinite(bar.close) || bar.close <= 0)) {
        throw executionError('not-covered', 'history-not-installed');
      }
      const instrument = await instrumentOf(ticker);
      const issue = await protectionIssue(intent, instrument, ticker);
      if (issue) throw executionError('rejected', issue);
      const conditional = paperConditional(intent);
      const reference = intent.type === 'limit' ? intent.limitPrice : paperPriceOf(intent);
      const sizingPrice = intent.type === 'limit'
        ? intent.limitPrice
        : (intent.stopPrice ?? intent.trailingStop?.activationPrice ?? bar?.close ?? reference);
      if (!Number.isFinite(reference) || reference <= 0 || !Number.isFinite(sizingPrice) || sizingPrice <= 0) {
        throw executionError('rejected', 'binance-paper-price-required');
      }
      if (!Number.isFinite(intent.qty) || intent.qty <= 0) {
        throw executionError('rejected', 'binance-paper-qty-invalid');
      }
      const sized = paperSizeOrder(instrument, intent.qty, sizingPrice);
      if ('error' in sized) throw paperExecutionError(sized.error);
      const orderPrice = intent.type === 'limit'
        ? paperRoundPrice(intent.limitPrice, instrument)
        : paperRoundPrice(sizingPrice, instrument);
      const triggerPrice = conditional
        ? paperRoundPrice(intent.stopPrice ?? intent.trailingStop?.activationPrice ?? sizingPrice, instrument)
        : undefined;
      const at = now();
      const order = paperOrderOf(intent, {
        qty: sized.qty,
        price: orderPrice,
        ...(triggerPrice === undefined ? {} : { triggerPrice }),
        at,
        barAt: bar?.at ?? 0,
        market: LINEAR_MARKET,
      });

      // 未成交的开仓单也须有足额保证金。减仓不因可用额不足被拦。
      const position = book.positions[order.symbol];
      if ((conditional || order.type === 'limit') && !order.reduceOnly
        && (!position || (position.qty > 0) === (order.side === 'buy'))) {
        const leverage = Math.min(brackets.get(order.symbol)?.maxLeverage ?? MAX_LEVERAGE,
          Math.max(1, order.leverage ?? position?.leverage ?? account.leverage ?? 1));
        const needed = initialMargin(order.qty, order.price, leverage, { inverse: false, size: 1 });
        if (needed > riskOf(book, account).balance.availableCash + 1e-12) throw paperExecutionError('insufficient-margin');
      }
      const mark = await triggerMark(order);
      const online = await matchOnline(book, order, account, bar, true, mark);
      if (online) return { ...online, ...attached(book, order) };
      if (bar !== undefined) {
        const match = matchPaperOrder(order, bar, true, mark);
        if (match.kind === 'reject') throw paperExecutionError(match.reason);
        if (match.kind === 'fill') {
          await settleFunding(book, at);
          return applyFill(book, order, match.price, at, match.maker, account);
        }
        book.orders[order.clientOrderId] = order;
        book.touchedAt = at;
        return paperRestingOrder(order);
      }

      if (conditional) {
        book.orders[order.clientOrderId] = order;
        book.touchedAt = at;
        return paperRestingOrder(order);
      }
      if (intent.postOnly === true && intent.type === 'limit') {
        if (intent.timeInForce === 'IOC') throw paperExecutionError('paper-ioc-not-filled');
        if (intent.timeInForce === 'FOK') throw paperExecutionError('paper-fok-not-filled');
        book.orders[order.clientOrderId] = order;
        book.touchedAt = at;
        return paperRestingOrder(order);
      }
      // 没有线上 bar：限价单不能拿自己的限价当成交价；市价单/平仓单仍可兜底。
      if (intent.protection?.slippage || !paperCanFillWithoutBar(intent)) throw paperExecutionError('paper-price-unavailable');
      await settleFunding(book, at);
      return applyFill(book, order, orderPrice, at, false, account);
    },

    async orderStatus(account, resting) {
      const found = bookWithOrder(account, resting.clientOrderId);
      if (found === undefined) return { status: 'unknown', filledQty: 0, filledNotional: 0 };
      const { book, order } = found;
      const status = () => ({ ...paperOrderStatus(order), ...attached(book, order) });
      if (order.status !== 'open') return status();
      const bar = order.queue ? undefined : await lastBar(order.symbol);
      const mark = await triggerMark(order);
      if (order.status !== 'open') return status();
      try {
        const online = await matchOnline(book, order, account, bar, false, mark);
        if (online || order.queue || !bar) return status();
      } catch (error) {
        if ((error as { code?: string })?.code !== 'rejected') throw error;
        paperCloseOrder(book, order, 'rejected');
        return status();
      }
      const match = matchPaperOrder(order, bar, false, mark);
      if (match.kind === 'reject') {
        paperCloseOrder(book, order, 'rejected');
        return status();
      }
      if (match.kind === 'fill') {
        const at = now();
        await settleFunding(book, at);
        try {
          applyFill(book, order, match.price, at, match.maker, account);
        } catch {
          paperCloseOrder(book, order, 'rejected');
        }
      }
      return status();
    },

    async openOrders(account) {
      const rows: unknown[] = [];
      for (const book of books.values()) {
        if (book.accountId !== '' && book.accountId !== account.id) continue;
        for (const order of paperOpenOrders(book)) rows.push(paperOpenOrderRow(order));
      }
      return rows;
    },

    async cancel(account, clientOrderId) {
      const found = bookWithOrder(account, clientOrderId);
      if (found === undefined || found.order.status !== 'open') return false;
      if (found.order.queue) {
        await matchOnline(found.book, found.order, account, undefined, false);
        if (found.order.status !== 'open') return false;
      }
      paperCloseOrder(found.book, found.order, 'canceled');
      return true;
    },


    async advance(account, executorSessionId, input) {
      const book = bookOf(account, executorSessionId);
      const at = now();
      await settleFunding(book, at);
      const risk = await markedRisk(book, account);
      const effects = settleLiquidations({
        book, positions: book.positions, risk, at, executorId: options.id, sessionId: executorSessionId,
        accountId: account.id, currency: 'USDT', feeRate: liquidationFeeBps / 10_000,
        acknowledged: input.acknowledged, instrument: instrumentFor,
        cancel(matches) {
          const canceled = paperOpenOrders(book).filter(order => matches(order.symbol));
          for (const order of canceled) paperCloseOrder(book, order, 'canceled');
          return canceled.map(order => order.clientOrderId);
        },
        ledger(effect, realized) {
          const common = { time: at, currency: effect.currency, instrument: effect.instrument };
          book.ledger.push(
            { ...common, ledgerEntryId: effect.effectId + ':pnl', type: 'realized-pnl', amount: String(realized) },
            { ...common, ledgerEntryId: effect.effectId + ':fee', type: 'commission', amount: String(-effect.feeNotional!) },
          );
          if (effect.detail.badDebt) book.ledger.push({ ...common, ledgerEntryId: effect.effectId + ':debt',
            type: 'bad-debt', amount: String(effect.detail.badDebt) });
        },
      });
      if (effects.length) book.touchedAt = at;
      return effects;
    },

    probe: async () => ({ state: 'connected' }),
    reconcile: async () => ({ ok: true }),

    async snapshot(account) {
      const book = latestBookOf(account);
      if (book !== undefined) return await snapshotOfBook(book, account);
      const cash = account.balance !== undefined && Number.isFinite(account.balance) && account.balance >= 0
        ? account.balance
        : 10_000;
      return { effectivePositionMode: 'one-way', cash, positions: [], equity: cash, availableCash: cash, margin: 0, maintenanceMargin: 0, frozenCash: 0, realizedPnl: 0, fees: 0, funding: 0 };
    },

    async snapshotExecutorSession(account, executorSessionId) {
      return await snapshotOfBook(bookOf(account, executorSessionId), account);
    },

    pendingLedger(executorSessionId) {
      const book = books.get(executorSessionId);
      const entries = book?.ledger.slice() ?? [];
      return { entries, acknowledge() {
        if (book && entries.length && book.ledger[0] === entries[0]) book.ledger.splice(0, entries.length);
      } };
    },

    readState(executorSessionId) {
      const book = books.get(executorSessionId);
      if (book === undefined) return undefined;
      const positions: PerpStateBlob['positions'] = Object.entries(book.positions).map(([symbol, position]) => {
        const markPrice = marks.peek(symbol) ?? position.avgPrice;
        return {
          symbol,
          instrument: {
            venue: options.venue,
            ticker: canonicalSymbolOf(LINEAR_MARKET, symbol) ?? symbol,
            market: LINEAR_MARKET,
          },
          qty: position.qty,
          avgPrice: position.avgPrice,
          leverage: position.leverage,
          openedSeq: position.openedSeq,
          marginMode: position.marginMode,
          isolatedFunding: position.isolatedFunding,
          maintenanceRate: position.maintenanceRate,
          markPrice,
          notional: Math.abs(position.qty) * markPrice,
        };
      });
      const positionsValue = positions.reduce((sum, position) => sum + position.notional, 0);
      const unrealized = positions.reduce((sum, position) => sum + position.qty * (position.markPrice - position.avgPrice), 0);
      const orders = paperOrdersBlob(book);
      const state: PerpStateBlob = {
        cash: book.cash,
        positions,
        positionsValue,
        equity: book.cash + unrealized,
        kind: 'usdm',
        liquidated: book.liquidated,
        badDebt: book.badDebt,
        pendingEffects: [...book.pendingEffects],
        realizedPnl: book.realizedPnl,
        fees: book.fees,
        funding: book.funding,
        fundingAt: { ...book.fundingAt },
        checkedAt: { ...book.checkedAt },
        seq: book.seq,
        startingEquity: book.startingEquity,
        openedAt: book.openedAt,
        accountId: book.accountId,
        touchedAt: book.touchedAt,
        depthState: readDepthState(book),
        orders: orders.orders,
        history: orders.history,
      };
      return state;
    },

    restoreState(executorSessionId, state) {
      const parsed = parseState(state, maintenanceMarginBps / 10_000);
      restoreDepthState(parsed.book, (state as PerpStateBlob).depthState);
      books.set(executorSessionId, parsed.book);
      marks.restore(parsed.marks);
    },
  };
}
