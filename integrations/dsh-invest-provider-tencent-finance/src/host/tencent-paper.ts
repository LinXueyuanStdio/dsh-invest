/**
 * 腾讯 A 股 / ETF / 港股的本地模拟盘执行器。
 *
 * 与 Binance 不同，这里的关键约束是**交易所规则**，不是合约：
 *
 * - A 股：100 股一手、T+1（当天买入当天不能卖）、涨跌停（主板 10%、创业板/科创板 20%）、
 *   佣金（万三、最低 5 元）、卖出印花税（万五）、过户费（十万分之一）。
 * - ETF 与 A 股同规则，但免印花税与过户费。
 * - 港股：一手是**每只票自己的**（100/500/1000 不等，缺省 100）、T+0、双边印花税（千一）、
 *   佣金（万三、最低 5 港币）、交易费 + 征费。
 *
 * 价格只读本地湖：`dataVenue/dataMarketType` 允许「tencent.sh」这类执行器去
 * `tencent/stock` 取同一份行情。市价按收盘价；限价要等 bar 的 low/high 穿过，
 * 成交价取限价；拿不到 bar 时才退到委托价，不偷偷读实时行情。
 *
 * @module dsh-invest-provider-tencent-finance/host/tencent-paper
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
import { tencentAshareSymbolOf, tencentHkSymbolOf } from './symbol.ts';

/** 币种：A 股/ETF 用人民币，港股用港币。 */
export type TencentPaperCurrency = 'CNY' | 'HKD';

/** 一个市场的交易规则与费用。 */
export interface TencentMarketRules {
  /** 一手多少股。港股 defaultLot 只是缺省，真实一手由 instrument 的 stepSize 覆盖。 */
  readonly lotSize: number;
  /** 当天买入当天不能卖（A 股/ETF）；港股为 false。 */
  readonly t1: boolean;
  /** 涨跌停幅度（基点，1000 = 10%）；没有涨跌停时 undefined。 */
  readonly priceLimitBps?: number;
  /** 佣金率（万分比，3 = 万三）。 */
  readonly commissionBps: number;
  /** 佣金最低收取额。 */
  readonly commissionMin: number;
  /** 印花税率（万分比，10 = 千一）；A 股只卖出收，港股双边收。 */
  readonly stampDutyBps: number;
  /** 卖出才收印花税（A 股/ETF）；港股为 false。 */
  readonly stampDutyOnSellOnly: boolean;
  /** 过户费率（万分比，0.1 = 十万分之一）。 */
  readonly transferBps: number;
}

/** 构造参数。 */
export interface TencentPaperOptions {
  readonly scope: ExecutorScope;
  readonly id: string;
  /** 执行器所属 venue（`tencent` / `tencent.sh` / `tencent.hk` …）。 */
  readonly venue: string;
  readonly marketType: string;
  /** 行情湖里的 venue；`tencent.sh` 这类子交易所仍读 `tencent`。 */
  readonly dataVenue: string;
  /** 行情湖里的市场键；ETF 读 `etf`，其余读 `stock`。 */
  readonly dataMarketType: string;
  readonly currency: TencentPaperCurrency;
  readonly rules: TencentMarketRules;
  /** 只认这个周期的已安装 bar（日线变体传 `1d`）。 */
  readonly timeframe?: string;
  readonly now?: () => number;
}

/** 一个持仓；A 股要记今天买入的数量来执行 T+1。 */
interface PositionState {
  qty: number;
  avgPrice: number;
  /** 今天买入、今天不能卖的数量（跨日后清零）。 */
  boughtToday: number;
  /** boughtToday 所属的本地日（YYYY-MM-DD），用来判断是否跨日。 */
  boughtDay: string;
}

/** 一条 Executor Session 的模拟账。 */
interface ExecutorSessionBook {
  cash: number;
  realizedPnl: number;
  fees: number;
  readonly positions: Record<string, PositionState>;
  /** 每个标的最新 mark（成交价/湖的收盘价）；checkpoint 的 equity 用它。 */
  readonly marks: Record<string, number>;
  seq: number;
  readonly startingEquity: number;
  readonly openedAt: number;
}

/** checkpoint 形状；核心只原样存回。 */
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
export interface TencentSnapshot {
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

/** 腾讯模拟盘执行器：`TradingExecutor` + 账目明细。 */
export interface TencentPaperExecutor extends TradingExecutor {
  place(intent: OrderIntent, account: TradingAccount): Promise<OrderFill>;
  snapshot(account: TradingAccount): Promise<TencentSnapshot>;
  snapshotExecutorSession(account: TradingAccount, executorSessionId: string): Promise<TencentSnapshot>;
  readState(executorSessionId: string): unknown;
  restoreState(executorSessionId: string, state: unknown): void;
}

/**
 * 造一个腾讯模拟盘执行器（A 股 / ETF / 港股共用一套账本，规则由 {@link TencentMarketRules} 给出）。
 * @param options - venue/市场、行情来源、币种与交易规则。
 * @returns `TradingExecutor`。
 */
export function createTencentPaperExecutor(options: TencentPaperOptions): TencentPaperExecutor {
  const now = options.now ?? (() => Date.now());
  const data: PaperMarketData | undefined = options.scope.paper;
  const books = new Map<string, ExecutorSessionBook>();
  const rules = options.rules;

  /** 订单里的 ticker：去掉可选的 venue/市场段（`tencent:stock:600519` → `600519`）。 */
  function tickerOf(instrumentId: string): string {
    const text = instrumentId.trim();
    return parseInstrumentRef(text)?.ticker ?? text;
  }

  /** 意图里的源侧 ticker：结构化身份优先（旧事件才回退到拆 instrumentId）。 */
  function tickerOfIntent(intent: OrderIntent): string {
    const ref = intent.instrument;
    return ref !== undefined && ref.venue === options.venue.toLowerCase()
      ? ref.ticker
      : tickerOf(intent.instrumentId);
  }

  /** 子 venue 只接本交易所的票；主 venue 接全部 A 股/ETF，港股另有 venue。 */
  function symbolOf(ticker: string): string {
    if (options.venue === 'tencent.hk') {
      const hk = tencentHkSymbolOf(ticker);
      if (hk === undefined) throw Object.assign(new Error('instrument-venue-mismatch'), { code: 'not-covered' });
      return hk;
    }
    const symbol = tencentAshareSymbolOf(ticker);
    const sub = options.venue.startsWith('tencent.') ? options.venue.slice('tencent.'.length) : undefined;
    if (symbol === undefined || (sub !== undefined && !symbol.startsWith(sub))) {
      throw Object.assign(new Error('instrument-venue-mismatch'), { code: 'not-covered' });
    }
    return symbol;
  }

  /** 交易面 ticker（`sh600519`）→ 结构化的湖查询。 */
  function refOf(symbol: string): { venue: string; marketType: string; exchange: string; ticker: string } {
    const exchange = symbol.slice(0, 2).toLowerCase();
    const ticker = symbol.slice(2);
    return { venue: options.dataVenue, marketType: options.dataMarketType, exchange, ticker };
  }

  async function barOf(symbol: string): Promise<PaperBar | undefined> {
    if (data === undefined) return undefined;
    try {
      const bar: PaperBar | undefined = await data.bar({
        ...refOf(symbol),
        ...(options.timeframe === undefined ? {} : { timeframe: options.timeframe }),
      });
      if (bar !== undefined && Number.isFinite(bar.close) && bar.close > 0) return bar;
    } catch {
      // 读不到就用参考价；paper 不因为湖缺数据而拒单。
    }
    return undefined;
  }

  async function instrumentOf(symbol: string): Promise<PaperInstrument | undefined> {
    if (data === undefined) return undefined;
    try {
      return await data.instrument(refOf(symbol));
    } catch {
      // 没有 instrument.json 就不做取整。
      return undefined;
    }
  }

  async function priceOf(instrumentId: string, fallback: number): Promise<number> {
    const bar = await barOf(tickerOf(instrumentId));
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

  /** 佣金 + 印花税 + 过户费；卖出才收印花税（A 股）。 */
  function feeOf(notional: number, side: 'buy' | 'sell'): number {
    const commission = Math.max(rules.commissionMin, notional * (rules.commissionBps / 10_000));
    const stamp = rules.stampDutyOnSellOnly && side === 'buy' ? 0 : notional * (rules.stampDutyBps / 10_000);
    const transfer = notional * (rules.transferBps / 10_000);
    const total = commission + stamp + transfer;
    return Number.isFinite(total) && total > 0 ? total : 0;
  }

  /**
   * 涨跌停幅度按板块取：主板 10%、创业板（sz30）/科创板（sh68）20%、北交所 30%、ST 5%。
   *
   * ST 只能从标的名称判（ticker 里没有），所以没有 name 时按板块给。
   */
  function limitBpsOf(symbol: string, name: string | undefined): number | undefined {
    if (rules.priceLimitBps === undefined) return undefined;
    // 创业板/科创板与北交所的 ST 仍走各自板块的幅度；ST 5% 只落在主板。
    if (symbol.startsWith('bj')) return 3_000;
    if (symbol.startsWith('sh68') || symbol.startsWith('sz30')) return 2_000;
    if (name !== undefined && /^\*?ST/i.test(name.replace(/\s/g, ''))) return 500;
    return rules.priceLimitBps;
  }

  /** 涨跌停检查：以参考价/成交价与「昨收」比较；没有昨收就不拦。 */
  function checkPriceLimit(price: number, reference: number, limitBps: number | undefined): void {
    if (limitBps === undefined || !(reference > 0)) return;
    const limit = Math.abs(price / reference - 1) * 10_000;
    if (limit > limitBps + 1e-6) {
      throw Object.assign(new Error('price-limit-exceeded'), { code: 'rejected' });
    }
  }

  /** 数量/价格收敛到湖里 instrument 的约束；小于最小下单量时报 `order-too-small`。 */
  function sizeOf(
    instrument: PaperInstrument | undefined,
    qty: number,
    price: number,
  ): { readonly qty: number; readonly price: number } | { readonly error: string } {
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
      if (intent.qty > Math.max(0, held)) {
        throw Object.assign(new Error('insufficient-position'), { code: 'rejected' });
      }
      // T+1：当天买入的部分不能卖（A 股/ETF）；跨日先清 boughtToday。
      const sameDayBought = rules.t1 && current !== undefined && current.boughtDay === day ? current.boughtToday : 0;
      if (intent.qty > Math.max(0, held - sameDayBought)) {
        throw Object.assign(new Error('t1-not-sellable'), { code: 'rejected' });
      }
    }
    const fee = feeOf(notional, intent.side);
    if (intent.side === 'buy' && notional + fee > book.cash) {
      throw Object.assign(new Error('insufficient-funds'), { code: 'rejected' });
    }
    if (current === undefined) {
      book.positions[intent.instrumentId] = {
        qty: signed,
        avgPrice: price,
        boughtToday: intent.side === 'buy' ? intent.qty : 0,
        boughtDay: day,
      };
    } else {
      const qty = held + signed;
      if (qty === 0) {
        delete book.positions[intent.instrumentId];
      } else {
        const sameDirection = Math.sign(held) === Math.sign(signed);
        book.positions[intent.instrumentId] = {
          qty,
          avgPrice: sameDirection
            ? (Math.abs(held) * current.avgPrice + Math.abs(signed) * price) / Math.abs(qty)
            : price,
          boughtToday: current.boughtDay === day ? (intent.side === 'buy' ? current.boughtToday + intent.qty : current.boughtToday) : (intent.side === 'buy' ? intent.qty : 0),
          boughtDay: day,
        };
      }
    }
    // 现货账本：买入付名义 + 费用，卖出收名义 − 费用；已实现盈亏只进报告，不进现金。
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

  async function snapshotOf(account: TradingAccount, executorSessionId: string): Promise<TencentSnapshot> {
    const book = bookOf(account, executorSessionId);
    let unrealized = 0;
    const positions: HoldingView[] = [];
    for (const [instrumentId, position] of Object.entries(book.positions)) {
      const mark = await priceOf(instrumentId, book.marks[instrumentId] ?? position.avgPrice);
      book.marks[instrumentId] = mark;
      unrealized += (mark - position.avgPrice) * position.qty;
      positions.push({
        instrumentId,
        qty: position.qty,
        avgPrice: position.avgPrice,
        markPrice: mark,
        notional: Math.abs(position.qty) * mark,
        leverage: 1,
      });
    }
    return { cash: book.cash, positions, equity: book.cash + unrealized, realizedPnl: book.realizedPnl, fees: book.fees };
  }

  return {
    id: options.id,
    venue: options.venue,
    marketType: options.marketType,
    market: 'spot',
    settleCurrency: options.currency,
    accountKind: 'cash',
    supportsLeverage: false,
    supportsShort: false,
    fees: { takerBps: rules.commissionBps },
    lotSize: rules.lotSize,
    ...(options.timeframe === undefined ? {} : { timeframe: options.timeframe }),
    settlementDays: rules.t1 ? 1 : 0,
    description: {
      zh: `${options.currency === 'HKD' ? '港股' : options.marketType === 'etf' ? '场内基金' : 'A 股'}模拟盘：${rules.t1 ? 'T+1' : 'T+0'}、${rules.lotSize} 股一手${options.timeframe === undefined ? '' : `、只吃 ${options.timeframe}`}`,
      en: `${options.currency === 'HKD' ? 'Hong Kong stocks' : options.marketType === 'etf' ? 'ETFs' : 'A-shares'} paper: ${rules.t1 ? 'T+1' : 'T+0'}, ${rules.lotSize}-share lots${options.timeframe === undefined ? '' : `, ${options.timeframe} only`}`,
    },
    mode: 'paper',
    modes: ['paper'],
    orderTypes: ['limit', 'market'],
    selectable: true,

    async place(intent, account) {
      const book = bookOf(account, intent.executorSessionId);
      const at = now();
      const symbol = symbolOf(tickerOfIntent(intent));
      const matched = matchOf(intent, await barOf(symbol));
      if ('error' in matched) {
        throw Object.assign(new Error(matched.error), { code: 'rejected' });
      }
      const price = matched.price;
      if (!Number.isFinite(price) || price <= 0) {
        throw Object.assign(new Error('price-required'), { code: 'rejected' });
      }
      if (!Number.isFinite(intent.qty) || intent.qty <= 0) {
        throw Object.assign(new Error('qty-invalid'), { code: 'rejected' });
      }
      const instrument = await instrumentOf(symbol);
      const sized = sizeOf(instrument, intent.qty, price);
      if ('error' in sized) {
        throw Object.assign(new Error(sized.error), { code: 'rejected' });
      }
      const reference = intent.type === 'limit' ? intent.limitPrice : intent.referencePrice;
      checkPriceLimit(sized.price, reference, limitBpsOf(symbol, instrument?.name));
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
        return {
          instrumentId,
          ...position,
          markPrice,
          notional: Math.abs(position.qty) * markPrice,
        };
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
