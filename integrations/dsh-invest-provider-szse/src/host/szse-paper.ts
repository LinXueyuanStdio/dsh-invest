/**
 * 深交所 ETF 的本地模拟盘执行器（`paper:szse:etf`）。
 *
 * 交易所只提供 **日线**：市价按最后一根已安装日线的收盘价成交（EOD 假设）；
 * 限价要等这根 bar 的 low/high 穿过，成交价取限价。不假装有盘口。规则按境内 ETF 现货：
 *
 * - 100 份一手；T+1（当天买入当天不能卖）。
 * - 涨跌停 10%（ETF 跟随标的指数，主板按 10% 处理；跨境/债券 ETF 另有规则，此处不细分）。
 * - 佣金万三、最低 5 元；**ETF 免印花税、免过户费**（与股票不同）。
 * - 现金账户不能做空；卖出不能超过持仓（且受 T+1 限制）。
 *
 * 数据只读湖：没有已安装日线时回落到 `intent` 的参考价（限价单回落限价）。
 *
 * @module dsh-invest-provider-szse/host/szse-paper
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
import { parseInstrumentRef } from 'dsh-invest/identity';

/** 一个市场的交易规则与费用。 */
export interface SzseMarketRules {
  readonly lotSize: number;
  readonly t1: boolean;
  readonly priceLimitBps?: number;
  readonly commissionBps: number;
  readonly commissionMin: number;
  readonly stampDutyBps: number;
  readonly stampDutyOnSellOnly: boolean;
  readonly transferBps: number;
}

/** 构造参数。 */
export interface SzsePaperOptions {
  readonly scope: ExecutorScope;
  readonly id: string;
  readonly venue: string;
  readonly marketType: string;
  readonly rules: SzseMarketRules;
  /** 只认这个周期的已安装 bar（ETF 湖目前是日线）。 */
  readonly timeframe?: string;
  readonly now?: () => number;
}

interface PositionState {
  qty: number;
  avgPrice: number;
  boughtToday: number;
  boughtDay: string;
}

interface ExecutorSessionBook {
  cash: number;
  realizedPnl: number;
  fees: number;
  readonly positions: Record<string, PositionState>;
  readonly marks: Record<string, number>;
  seq: number;
  readonly startingEquity: number;
  readonly openedAt: number;
}

interface StateBlob {
  cash: number;
  positions: readonly (PositionState & { instrumentId: string; markPrice: number; notional: number })[];
  equity: number;
  realizedPnl: number;
  fees: number;
  seq: number;
  startingEquity: number;
  openedAt: number;
}

/** 一次快照。 */
export interface SzseSnapshot {
  readonly cash: number;
  readonly positions: readonly HoldingView[];
  readonly equity: number;
  readonly realizedPnl: number;
  readonly fees: number;
}

function finite(value: unknown): value is number {
  return typeof value === 'number' && Number.isFinite(value);
}

/** 交易所日期（UTC+8）：T+1 的「当天」不能跟着用户的本地时区走。 */
function shanghaiDay(at: number): string {
  return new Date(at + 8 * 3_600_000).toISOString().slice(0, 10);
}

function sessionIdOf(intent: OrderIntent): string {
  const raw = intent as unknown as { executorSessionId?: unknown };
  if (typeof raw.executorSessionId === 'string' && raw.executorSessionId !== '') return raw.executorSessionId;
  return 'default';
}

function parseState(raw: unknown): ExecutorSessionBook | undefined {
  if (typeof raw !== 'object' || raw === null) return undefined;
  const value = raw as Record<string, unknown>;
  const cash = value['cash'];
  if (!finite(cash) || !Array.isArray(value['positions'])) return undefined;
  const positions: Record<string, PositionState> = {};
  const marks: Record<string, number> = {};
  for (const row of value['positions']) {
    if (typeof row !== 'object' || row === null) return undefined;
    const position = row as Record<string, unknown>;
    const instrumentId = position['instrumentId'];
    const qty = position['qty'];
    const avgPrice = position['avgPrice'];
    if (typeof instrumentId !== 'string' || !finite(qty) || qty === 0 || !finite(avgPrice)) return undefined;
    positions[instrumentId] = {
      qty,
      avgPrice,
      boughtToday: finite(position['boughtToday']) ? position['boughtToday'] : 0,
      boughtDay: typeof position['boughtDay'] === 'string' ? position['boughtDay'] : '1970-01-01',
    };
    if (finite(position['markPrice']) && position['markPrice'] > 0) marks[instrumentId] = position['markPrice'];
  }
  return {
    cash,
    realizedPnl: finite(value['realizedPnl']) ? value['realizedPnl'] : 0,
    fees: finite(value['fees']) ? value['fees'] : 0,
    positions,
    marks,
    seq: finite(value['seq']) ? value['seq'] : 0,
    startingEquity: finite(value['startingEquity']) ? value['startingEquity'] : cash,
    openedAt: finite(value['openedAt']) ? value['openedAt'] : 0,
  };
}

/** 深交所 ETF 模拟盘执行器。 */
export interface SzsePaperExecutor extends TradingExecutor {
  place(intent: OrderIntent, account: TradingAccount): Promise<OrderFill>;
  snapshot(account: TradingAccount): Promise<SzseSnapshot>;
  snapshotExecutorSession(account: TradingAccount, executorSessionId: string): Promise<SzseSnapshot>;
  readState(executorSessionId: string): unknown;
  restoreState(executorSessionId: string, state: unknown): void;
}

/**
 * 造一个深交所 ETF 模拟盘执行器。
 * @param options - 作用域、身份与规则。
 * @returns `TradingExecutor`。
 */
export function createSzsePaperExecutor(options: SzsePaperOptions): SzsePaperExecutor {
  const now = options.now ?? (() => Date.now());
  const data: PaperMarketData | undefined = options.scope.paper;
  const exchange = 'sz';
  const books = new Map<string, ExecutorSessionBook>();
  const rules = options.rules;

  /** 订单里的 6 位代码；带别的 venue 前缀一律拒。 */
  /** 意图里的源侧 ticker：结构化身份优先（旧事件才回退到拆 instrumentId）。 */
  function tickerOfIntent(intent: OrderIntent): string {
    const ref = intent.instrument;
    return ref !== undefined && ref.venue === options.venue.toLowerCase() ? ref.ticker : intent.instrumentId;
  }

  function codeOf(instrumentId: string): string | undefined {
    /*
     * 交易面的 id 可能是 `szse:etf:159915`、`szse:159915` 或裸 `159915`。市场段
     * 只在它是市场键时才占一段（`etf` 是，`159915` 不是），所以解析交给核心的
     * `parseInstrumentRef`，这里不再按冒号切 —— 切法会随 id 语法变化。
     */
    const parts = parseInstrumentRef(instrumentId);
    if (parts !== undefined && parts.venue !== 'szse') return undefined;
    const code = parts?.ticker ?? instrumentId.trim();
    return /^1[5-8]\d{4}$/.test(code) ? code : undefined;
  }

  async function barOf(instrumentId: string): Promise<PaperBar | undefined> {
    /*
     * `PaperMarketRef.ticker` 是**不含 venue 段**的源侧写法；直接把订单 id 传下去
     * 会让湖按 `sz` + `szse:159915` 拼候选，永远命中不了。
     */
    const code = codeOf(instrumentId);
    if (data === undefined || code === undefined) return undefined;
    try {
      const bar: PaperBar | undefined = await data.bar({
        venue: options.venue,
        marketType: options.marketType,
        exchange,
        ticker: code,
        ...(options.timeframe === undefined ? {} : { timeframe: options.timeframe }),
      });
      if (bar !== undefined && Number.isFinite(bar.close) && bar.close > 0) return bar;
    } catch {
      // 湖没起来/没安装：回落参考价。
    }
    return undefined;
  }

  async function priceOf(instrumentId: string, fallback: number): Promise<number> {
    const bar = await barOf(instrumentId);
    return bar?.close ?? fallback;
  }

  /** 按 bar 撮合：市价取收盘价；限价要等振幅穿过，成交价就是限价。 */
  function matchOf(intent: OrderIntent, bar: PaperBar | undefined): { readonly price: number } | { readonly error: string } {
    if (intent.type === 'market') {
      if (bar !== undefined) return { price: bar.close };
      return Number.isFinite(intent.referencePrice) && intent.referencePrice > 0
        ? { price: intent.referencePrice }
        : { error: 'price-required' };
    }
    if (!Number.isFinite(intent.limitPrice) || intent.limitPrice <= 0) return { error: 'paper-limit-price-required' };
    if (bar === undefined) return { price: intent.limitPrice };
    const crossed = intent.side === 'buy' ? bar.low <= intent.limitPrice : bar.high >= intent.limitPrice;
    return crossed ? { price: intent.limitPrice } : { error: 'paper-limit-not-crossed' };
  }

  function bookOf(account: TradingAccount, executorSessionId: string): ExecutorSessionBook {
    const existing = books.get(executorSessionId);
    if (existing !== undefined) return existing;
    const startingEquity = account.balance !== undefined && Number.isFinite(account.balance) && account.balance >= 0
      ? account.balance
      : 100_000;
    const created: ExecutorSessionBook = { cash: startingEquity, realizedPnl: 0, fees: 0, positions: {}, marks: {}, seq: 0, startingEquity, openedAt: now() };
    books.set(executorSessionId, created);
    return created;
  }

  /** 佣金 + 印花税 + 过户费；ETF 的税率是 0。 */
  function feeOf(notional: number, side: 'buy' | 'sell'): number {
    const commission = Math.max(rules.commissionMin, notional * (rules.commissionBps / 10_000));
    const stamp = rules.stampDutyOnSellOnly && side === 'buy' ? 0 : notional * (rules.stampDutyBps / 10_000);
    const transfer = notional * (rules.transferBps / 10_000);
    const total = commission + stamp + transfer;
    return Number.isFinite(total) && total > 0 ? total : 0;
  }

  function checkPriceLimit(price: number, reference: number): void {
    if (rules.priceLimitBps === undefined || !(reference > 0)) return;
    const limit = Math.abs(price / reference - 1) * 10_000;
    if (limit > rules.priceLimitBps + 1e-6) throw Object.assign(new Error('price-limit-exceeded'), { code: 'rejected' });
  }

  function sizeOf(instrument: PaperInstrument | undefined, qty: number, price: number): { qty: number; price: number } | { error: string } {
    const step = instrument?.stepSize ?? rules.lotSize;
    const tick = instrument?.tickSize;
    const roundedPrice = tick !== undefined && tick > 0 ? Number((Math.round(price / tick) * tick).toFixed(12)) : price;
    const roundedQty = step > 0 ? Number((Math.floor(qty / step + 1e-9) * step).toFixed(12)) : qty;
    if (!Number.isFinite(roundedQty) || roundedQty <= 0) return { error: 'order-too-small' };
    if (instrument?.minQty !== undefined && roundedQty < instrument.minQty) return { error: 'order-too-small' };
    if (instrument?.minNotional !== undefined && roundedQty * roundedPrice < instrument.minNotional) return { error: 'order-too-small' };
    return { qty: roundedQty, price: roundedPrice };
  }

  function applyFill(book: ExecutorSessionBook, intent: OrderIntent, price: number, at: number): OrderFill {
    const day = shanghaiDay(at);
    const current = book.positions[intent.instrumentId];
    const held = current?.qty ?? 0;
    const signed = intent.side === 'buy' ? intent.qty : -intent.qty;
    const notional = intent.qty * price;
    if (intent.side === 'sell') {
      if (intent.qty > Math.max(0, held)) throw Object.assign(new Error('insufficient-position'), { code: 'rejected' });
      const sameDayBought = rules.t1 && current !== undefined && current.boughtDay === day ? current.boughtToday : 0;
      if (intent.qty > Math.max(0, held - sameDayBought)) throw Object.assign(new Error('t1-not-sellable'), { code: 'rejected' });
    }
    const fee = feeOf(notional, intent.side);
    if (intent.side === 'buy' && notional + fee > book.cash) throw Object.assign(new Error('insufficient-funds'), { code: 'rejected' });
    if (current === undefined) {
      book.positions[intent.instrumentId] = { qty: signed, avgPrice: price, boughtToday: intent.side === 'buy' ? intent.qty : 0, boughtDay: day };
    } else {
      const qty = held + signed;
      if (qty === 0) delete book.positions[intent.instrumentId];
      else {
        book.positions[intent.instrumentId] = {
          qty,
          avgPrice: Math.sign(held) === Math.sign(signed)
            ? (Math.abs(held) * current.avgPrice + Math.abs(signed) * price) / Math.abs(qty)
            : price,
          boughtToday: current.boughtDay === day ? (intent.side === 'buy' ? current.boughtToday + intent.qty : current.boughtToday) : (intent.side === 'buy' ? intent.qty : 0),
          boughtDay: day,
        };
      }
    }
    if (intent.side === 'buy') {
      book.cash -= notional + fee;
    } else {
      book.cash += notional - fee;
      const closeQty = Math.min(intent.qty, Math.abs(held));
      book.realizedPnl += (price - (current?.avgPrice ?? price)) * closeQty;
    }
    book.marks[intent.instrumentId] = price;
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

  async function snapshotOf(account: TradingAccount, executorSessionId: string): Promise<SzseSnapshot> {
    const book = bookOf(account, executorSessionId);
    let unrealized = 0;
    const positions: HoldingView[] = [];
    for (const [instrumentId, position] of Object.entries(book.positions)) {
      const mark = await priceOf(instrumentId, book.marks[instrumentId] ?? position.avgPrice);
      book.marks[instrumentId] = mark;
      unrealized += (mark - position.avgPrice) * position.qty;
      positions.push({ instrumentId, qty: position.qty, avgPrice: position.avgPrice, markPrice: mark, notional: Math.abs(position.qty) * mark, leverage: 1 });
    }
    return { cash: book.cash, positions, equity: book.cash + unrealized, realizedPnl: book.realizedPnl, fees: book.fees };
  }

  return {
    id: options.id,
    venue: options.venue,
    marketType: options.marketType,
    market: 'spot',
    settleCurrency: 'CNY',
    accountKind: 'cash',
    supportsLeverage: false,
    supportsShort: false,
    fees: { takerBps: rules.commissionBps },
    lotSize: rules.lotSize,
    ...(options.timeframe === undefined ? {} : { timeframe: options.timeframe }),
    settlementDays: 1,
    description: {
      zh: '深市 ETF模拟盘：T+1、100 份一手、免印花税',
      en: 'SZSE ETFs paper: T+1, 100-unit lots, no stamp duty',
    },
    mode: 'paper',
    modes: ['paper'],
    orderTypes: ['limit', 'market'],
    selectable: true,

    async place(intent, account) {
      const book = bookOf(account, sessionIdOf(intent));
      const at = now();
      const code = codeOf(tickerOfIntent(intent));
      if (code === undefined) throw Object.assign(new Error('szse-paper-instrument-invalid'), { code: 'not-covered' });
      const matched = matchOf(intent, await barOf(code));
      if ('error' in matched) throw Object.assign(new Error(matched.error), { code: 'rejected' });
      const price = matched.price;
      if (!Number.isFinite(price) || price <= 0) throw Object.assign(new Error('price-required'), { code: 'rejected' });
      if (!Number.isFinite(intent.qty) || intent.qty <= 0) throw Object.assign(new Error('qty-invalid'), { code: 'rejected' });
      let instrument: PaperInstrument | undefined;
      try {
        instrument = await data?.instrument({ venue: options.venue, marketType: options.marketType, exchange, ticker: code });
      } catch {
        instrument = undefined;
      }
      const sized = sizeOf(instrument, intent.qty, price);
      if ('error' in sized) throw Object.assign(new Error(sized.error), { code: 'rejected' });
      const reference = intent.type === 'limit' ? intent.limitPrice : intent.referencePrice;
      checkPriceLimit(sized.price, reference);
      return applyFill(book, { ...intent, qty: sized.qty }, sized.price, at);
    },

    async cancel() {
      return false;
    },

    probe: async () => ({ state: 'connected' }),
    reconcile: async () => ({ ok: true }),

    async snapshot(account) {
      const cash = account.balance !== undefined && Number.isFinite(account.balance) && account.balance >= 0 ? account.balance : 100_000;
      return { cash, positions: [], equity: cash, realizedPnl: 0, fees: 0 };
    },

    async snapshotExecutorSession(account, executorSessionId) {
      return await snapshotOf(account, executorSessionId);
    },

    readState(executorSessionId) {
      const book = books.get(executorSessionId);
      if (book === undefined) return undefined;
      let unrealized = 0;
      const positions = Object.entries(book.positions).map(([instrumentId, position]) => {
        const markPrice = book.marks[instrumentId] ?? position.avgPrice;
        unrealized += (markPrice - position.avgPrice) * position.qty;
        return { instrumentId, ...position, markPrice, notional: Math.abs(position.qty) * markPrice };
      });
      const state: StateBlob = {
        cash: book.cash,
        positions,
        equity: book.cash + unrealized,
        realizedPnl: book.realizedPnl,
        fees: book.fees,
        seq: book.seq,
        startingEquity: book.startingEquity,
        openedAt: book.openedAt,
      };
      return state;
    },

    restoreState(executorSessionId, state) {
      const parsed = parseState(state);
      if (parsed === undefined) throw Object.assign(new Error('state-corrupt'), { code: 'venue-error' });
      books.set(executorSessionId, parsed);
    },
  };
}
