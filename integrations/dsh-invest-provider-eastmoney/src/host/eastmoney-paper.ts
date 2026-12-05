/**
 * 东方财富 A 股/场内基金模拟盘执行器（`paper:<venue>:<etf|stock>`）。
 *
 * 接缝与 Binance 现货模拟盘同形：价格与 instrument 只来自宿主注入的本地湖
 * （`ExecutorScope.paper`，只读、不出网），账本按 Executor Session 记，`readState` /
 * `restoreState` 交给核心写进该 Executor Session 的 `checkpoint.json`，执行器自己不落文件。
 *
 * 与币圈模拟盘的差别全部来自 A 股规则：
 *  · **一手 100 股**：买入数量必须是 100 的整数倍；卖出只在「整笔清仓」时允许
 *    零股（东财的标的都是整手成交，零股来自 T+1 锁定的历史持仓）。
 *  · **费用**：佣金 2.5bp（单边最低 5 元）、过户费 0.1bp（双边）、印花税 5bp（仅
 *    卖出）；ETF 免过户费与印花税。费用从现金扣，`realizedPnl` 与 Binance 一样
 *    记**不含费用**的毛利，费用单独累计在 `fees`。
 *  · **T+1**：当天买入的股数当天不能卖。按上海日期滚动，跨日第一次操作时把
 *    「当日买入」并入可卖数量。
 *  · **涨跌停**：主板/ETF 10%、创业板/科创板 20%、北交所 30%、ST 5%。
 *  · **成交价**：市价取湖里最后一根 bar 的收盘价；限价单要 bar 的 low/high 穿越
 *    限价才算成交，成交价取限价。没有 bar 一律 `history-not-installed`，绝不编价格。
 *
 * 标的写法：`<venue>:<code>`（本包的 `instrumentIdOf`）、`<venue>:<etf|stock>:<code>`
 * （湖的 instrumentId）与裸 `<code>` 都接受，内部按裸 6 位代码记账。成交记录原样
 * 回显订单的标的写法；持仓视图统一用 `<venue>:<code>`（与图表/自选的 instrument id
 * 同一写法），核心的保护单按这个 id 对持仓。
 *
 * @module dsh-invest-provider-eastmoney/host/eastmoney-paper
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
import { parseInstrumentRef } from 'dsh-invest/identity';
import { venueDeclOf, venueOfCode } from '../shared/descriptor.ts';

/** 执行面封闭错误码（与核心 `order-gate` 的集合一致，不新增取值）。 */
type ExecutionErrorCode = 'not-covered' | 'rejected' | 'venue-error';

/** 带封闭 `code` 的执行错误；私有诊断串留在 `message` 里。 */
function executionError(code: ExecutionErrorCode, message: string): Error {
  return Object.assign(new Error(message), { code });
}

/**
 * A 股模拟盘的费率口径。
 *
 * 佣金按成交额 2.5bp、单边最低 5 元；过户费 0.1bp 双边；印花税只在卖出时按 0.05%。
 * 费率集中在这里，改档只改这四处。
 */
export const EASTMONEY_PAPER_FEES = {
  /** 佣金，基点（2.5bp = 0.025%）。 */
  commissionBps: 2.5,
  /** 单边佣金下限，元。 */
  commissionMin: 5,
  /** 过户费，基点（0.1bp = 0.001%），双边。 */
  transferBps: 0.1,
  /** 印花税，基点（5bp = 0.05%），仅卖出。 */
  stampBps: 5,
} as const;

/** 一手 = 100 股。 */
export const LOT_SIZE = 100;

/** 上海日期（`YYYY-MM-DD`）：T+1 的「当天」按交易所所在时区判。 */
function shanghaiDay(at: number): string {
  return new Date(at + 8 * 3600 * 1000).toISOString().slice(0, 10);
}

/** 一个持仓：现金买入、只做多。 */
interface PositionState {
  /** 规范化后的标的 id（`<venue>:<code>`）；展示与落盘都用它。 */
  instrumentId: string;
  qty: number;
  avgPrice: number;
  /** 已过 T+1、可以卖出的数量。 */
  sellable: number;
  /** 当天买入、当天不可卖的数量；`boughtOn` 是那天的上海日期。 */
  boughtToday: number;
  boughtOn: string;
}

/** 一条 Executor Session 的模拟账。 */
interface RunBook {
  cash: number;
  realizedPnl: number;
  fees: number;
  /** 按裸代码索引。 */
  readonly positions: Record<string, PositionState>;
  seq: number;
  readonly startingEquity: number;
}

/** checkpoint 里的形状；核心不解释，只原样存回。 */
interface PositionBlob {
  instrumentId: string;
  qty: number;
  avgPrice: number;
  sellable: number;
  boughtToday: number;
  boughtOn: string;
  markPrice: number;
  notional: number;
}

interface StateBlob {
  kind: 'eastmoney-paper';
  cash: number;
  positions: readonly PositionBlob[];
  positionsValue: number;
  equity: number;
  realizedPnl: number;
  fees: number;
  seq: number;
  startingEquity: number;
}

/** 一次账户快照。 */
export interface EastmoneyPaperSnapshot {
  readonly cash: number;
  readonly positions: readonly HoldingView[];
  readonly equity: number;
  readonly realizedPnl: number;
  readonly fees: number;
}

/** 构造参数。 */
export interface EastmoneyPaperOptions {
  /** 执行器 id：`paper:<venue>:<market>`。 */
  readonly id: string;
  /** 行情 venue（`eastmoney.sh.etf` 这类）。 */
  readonly venue: string;
  /** 湖的市场键（`etf` / `stock`），与 `lakeMarketTypeOf(venue)` 同一取值。 */
  readonly market: string;
  /** 只认这个周期的已安装 bar（东财湖目前是日线）。 */
  readonly timeframe?: string;
  readonly scope: ExecutorScope;
  /** 时钟（测试注入）。 */
  readonly now?: () => number;
}

/** 模拟盘执行器：`TradingExecutor` + 账目明细。 */
export interface EastmoneyPaperExecutor extends TradingExecutor {
  place(intent: OrderIntent, account: TradingAccount): Promise<OrderFill>;
  snapshot(account: TradingAccount): Promise<EastmoneyPaperSnapshot>;
  snapshotExecutorSession(account: TradingAccount, executorSessionId: string): Promise<EastmoneyPaperSnapshot>;
  readState(executorSessionId: string): unknown;
  restoreState(executorSessionId: string, state: unknown): void;
}

/** 报价缓存时间：一个 bar 的收盘价在一次快照里不该被重复读多次。 */
const MARK_TTL_MS = 5_000;

function finite(value: unknown): value is number {
  return typeof value === 'number' && Number.isFinite(value);
}

/** 标的写法里的裸代码；venue/市场段由规范解析器剥掉。 */
function bareCodeOf(instrumentId: string): string | undefined {
  const text = instrumentId.trim();
  const code = parseInstrumentRef(text)?.ticker ?? text;
  return /^\d{6}$/.test(code) ? code : undefined;
}

/**
 * 从标的写法里拆出 venue 与裸代码。
 *
 * 只认最后一段是 6 位数字的写法（`510050` / `eastmoney.sh.etf:510050` /
 * `eastmoney.sh.etf:etf:510050`）。带 `eastmoney.*` 前缀但不是本执行器 venue
 * 的委托直接判 `not-covered` —— 把沪深两市混进一本账比拒单更难查。
 * @param venue - 本执行器的 venue。
 * @param instrumentId - 订单里的标的。
 * @returns 裸代码；写法不认识时 undefined。
 */
export function paperCodeOf(venue: string, instrumentId: string): string | undefined {
  const code = bareCodeOf(instrumentId);
  if (code === undefined) return undefined;
  const declaredVenue = parseInstrumentRef(instrumentId.trim())?.venue;
  if (declaredVenue !== undefined) {
    const decl = venueDeclOf(declaredVenue);
    if (decl !== undefined && decl.id !== venue) return undefined;
  }
  // 代码段本身就属于另一个交易所/板块时不要放行：否则 `sh.etf` 能买深市 ETF，
  // 湖里查不到就会退到委托价成交。
  if (venueOfCode(code) !== venue) return undefined;
  return code;
}

function parseState(raw: unknown): { book: RunBook; marks: Map<string, number> } {
  const fail = (): never => { throw executionError('venue-error', 'eastmoney-paper-state-corrupt'); };
  if (typeof raw !== 'object' || raw === null) return fail();
  const value = raw as Record<string, unknown>;
  const cash = value['cash'];
  if (!finite(cash)) return fail();
  if (!Array.isArray(value['positions'])) return fail();
  const positions: Record<string, PositionState> = {};
  const marks = new Map<string, number>();
  for (const row of value['positions']) {
    if (typeof row !== 'object' || row === null) return fail();
    const position = row as Record<string, unknown>;
    const instrumentId = position['instrumentId'];
    const code = typeof instrumentId === 'string' ? bareCodeOf(instrumentId) : undefined;
    const qty = position['qty'];
    const avgPrice = position['avgPrice'];
    // A 股模拟盘只做多：零/负持仓就是坏文件。
    if (typeof instrumentId !== 'string' || code === undefined || !finite(qty) || qty <= 0 || !finite(avgPrice) || avgPrice <= 0) {
      return fail();
    }
    const sellable = finite(position['sellable']) ? Math.min(qty, Math.max(0, position['sellable'])) : qty;
    const boughtToday = finite(position['boughtToday']) ? Math.min(qty, Math.max(0, position['boughtToday'])) : 0;
    const boughtOn = typeof position['boughtOn'] === 'string' ? position['boughtOn'] : '';
    positions[code] = { instrumentId, qty, avgPrice, sellable, boughtToday, boughtOn };
    if (finite(position['markPrice']) && position['markPrice'] > 0) marks.set(code, position['markPrice']);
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

/**
 * 造一个东方财富模拟盘执行器。
 * @param options - venue、湖市场键、工作区作用域与时钟。
 * @returns `TradingExecutor`。
 */
export function createEastmoneyPaperExecutor(options: EastmoneyPaperOptions): EastmoneyPaperExecutor {
  const now = options.now ?? (() => Date.now());
  const data: PaperMarketData | undefined = options.scope.paper;
  const exchange = venueDeclOf(options.venue)?.exchange ?? '';
  const books = new Map<string, RunBook>();
  const marks = new Map<string, { readonly at: number; readonly price: number }>();

  /** 跨日结算 T+1：昨天及更早买入的股数今天可以卖。 */
  function settle(book: RunBook, at: number): void {
    const day = shanghaiDay(at);
    for (const position of Object.values(book.positions)) {
      if (position.boughtOn === '' || position.boughtOn === day) continue;
      position.sellable = Math.min(position.qty, position.sellable + position.boughtToday);
      position.boughtToday = 0;
      position.boughtOn = '';
    }
  }

  /** 意图里的源侧 ticker：结构化身份优先（旧事件才回退到拆 instrumentId）。 */
  function tickerOfIntent(intent: OrderIntent): string {
    const ref = intent.instrument;
    return ref !== undefined && ref.venue === options.venue.toLowerCase() ? ref.ticker : intent.instrumentId;
  }

  async function barOf(code: string): Promise<PaperBar | undefined> {
    if (data === undefined) return undefined;
    try {
      return await data.bar({
        venue: options.venue,
        marketType: options.market,
        exchange,
        ticker: code,
        ...(options.timeframe === undefined ? {} : { timeframe: options.timeframe }),
      });
    } catch {
      // 湖没起来/读失败：对模拟盘就是「没有已安装数据」，不回退实时行情。
      return undefined;
    }
  }

  async function markOf(code: string, fallback: number): Promise<number> {
    const cached = marks.get(code);
    const at = now();
    if (cached !== undefined && at - cached.at < MARK_TTL_MS) return cached.price;
    const bar = await barOf(code);
    if (bar === undefined || !finite(bar.close) || bar.close <= 0) return cached?.price ?? fallback;
    marks.set(code, { at, price: bar.close });
    return bar.close;
  }

  function bookOf(account: TradingAccount, executorSessionId: string): RunBook {
    const existing = books.get(executorSessionId);
    if (existing !== undefined) return existing;
    const startingEquity = finite(account.balance) && account.balance >= 0 ? account.balance : 10_000;
    const created: RunBook = { cash: startingEquity, realizedPnl: 0, fees: 0, positions: {}, seq: 0, startingEquity };
    books.set(executorSessionId, created);
    return created;
  }

  /** 佣金：2.5bp，单边最低 5 元。 */
  function commissionOf(notional: number): number {
    return Math.max(EASTMONEY_PAPER_FEES.commissionMin, notional * (EASTMONEY_PAPER_FEES.commissionBps / 10_000));
  }

  /** 一次成交的全部费用：佣金 + 过户费（+ 卖出印花税）；ETF 免过户费与印花税。 */
  function feeOf(notional: number, side: 'buy' | 'sell'): number {
    const commission = commissionOf(notional);
    if (options.market === 'etf') return commission;
    const transfer = notional * (EASTMONEY_PAPER_FEES.transferBps / 10_000);
    const stamp = side === 'sell' ? notional * (EASTMONEY_PAPER_FEES.stampBps / 10_000) : 0;
    return commission + transfer + stamp;
  }

  /** 涨跌停幅度（基点）：ST 5%、北交所 30%、创业板/科创板 20%、其余 10%。 */
  function priceLimitBpsOf(code: string, name: string | undefined): number {
    // 创业板/科创板与北交所的 ST 仍走各自板块的幅度；ST 5% 只落在主板。
    if (/^(?:4|8|92)/.test(code)) return 3_000;
    if (/^(?:300|301|688|689)/.test(code)) return 2_000;
    if (name !== undefined && /^\*?ST/i.test(name.replace(/\s/g, ''))) return 500;
    return 1_000;
  }

  function checkPriceLimit(price: number, reference: number, limitBps: number): void {
    if (!(reference > 0)) return;
    const change = Math.abs(price / reference - 1) * 10_000;
    if (change > limitBps + 1e-6) throw executionError('rejected', 'price-limit-exceeded');
  }

  /** 按当前 bar 撮合；没有 bar 就报错，绝不拿限价/参考价当成交价。 */
  async function fillPriceOf(intent: OrderIntent): Promise<number> {
    const code = paperCodeOf(options.venue, tickerOfIntent(intent));
    if (code === undefined) {
      throw executionError('not-covered', `eastmoney-paper-instrument-invalid: ${intent.instrumentId}`);
    }
    const bar = await barOf(code);
    if (bar === undefined || !finite(bar.close) || bar.close <= 0) {
      throw executionError('not-covered', 'history-not-installed');
    }
    if (intent.type === 'market') return bar.close;
    if (!finite(intent.limitPrice) || intent.limitPrice <= 0) {
      throw executionError('rejected', 'paper-limit-price-required');
    }
    const crossed = intent.side === 'buy' ? bar.low <= intent.limitPrice : bar.high >= intent.limitPrice;
    if (!crossed) throw executionError('rejected', 'paper-limit-not-crossed');
    // 成交价取限价：这一根 bar 的振幅穿过了限价，买单不会成交在限价之上，
    // 卖单也不会成交在限价之下。
    return intent.limitPrice;
  }

  function applyFill(book: RunBook, intent: OrderIntent, code: string, price: number, at: number): OrderFill {
    const notional = intent.qty * price;
    const fee = feeOf(notional, intent.side);
    const current = book.positions[code];
    settle(book, at);
    if (intent.side === 'buy') {
      if (intent.qty % LOT_SIZE !== 0) {
        throw executionError('rejected', `eastmoney-lot-size: 买入必须是 ${LOT_SIZE} 股的整数倍`);
      }
      if (notional + fee > book.cash) throw executionError('rejected', 'insufficient-funds');
      book.cash = book.cash - notional - fee;
      const day = shanghaiDay(at);
      if (current === undefined) {
        book.positions[code] = {
          // 持仓统一用本包的 instrument id 写法；订单里的写法只影响成交记录。
          instrumentId: `${options.venue}:${code}`,
          qty: intent.qty,
          avgPrice: price,
          sellable: 0,
          boughtToday: intent.qty,
          boughtOn: day,
        };
      } else {
        const qty = current.qty + intent.qty;
        current.avgPrice = (current.qty * current.avgPrice + notional) / qty;
        current.qty = qty;
        // `settle()` 已经把跨日的当日买入并入可卖；这里只累计「今天买的」。
        current.boughtOn = day;
        current.boughtToday += intent.qty;
      }
    } else {
      if (current === undefined) throw executionError('rejected', 'insufficient-position');
      if (intent.qty > current.qty) throw executionError('rejected', 'insufficient-position');
      if (intent.qty > current.sellable) {
        // 区分「T+1 锁着」与「根本没有这么多持仓」：两者的下一步动作不同。
        throw executionError('rejected', current.boughtToday > 0 ? 't1-not-sellable' : 'insufficient-position');
      }
      if (intent.qty % LOT_SIZE !== 0 && intent.qty !== current.qty) {
        throw executionError('rejected', `eastmoney-lot-size: 卖出必须是 ${LOT_SIZE} 股的整数倍（整笔清仓除外）`);
      }
      book.cash = book.cash + notional - fee;
      book.realizedPnl += (price - current.avgPrice) * intent.qty;
      current.qty -= intent.qty;
      current.sellable -= intent.qty;
      if (current.qty === 0) delete book.positions[code];
    }
    book.fees += fee;
    book.seq += 1;
    marks.set(code, { at, price });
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

  async function snapshotOf(account: TradingAccount, executorSessionId: string): Promise<EastmoneyPaperSnapshot> {
    const book = bookOf(account, executorSessionId);
    settle(book, now());
    let positionsValue = 0;
    const positions: HoldingView[] = [];
    for (const [code, position] of Object.entries(book.positions)) {
      if (position.qty === 0) continue;
      const mark = await markOf(code, position.avgPrice);
      const notional = position.qty * mark;
      positionsValue += notional;
      positions.push({
        instrumentId: position.instrumentId,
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
    // `market` 是核心的「现货/衍生品」轴；湖的市场键是 `options.market`（etf/stock）。
    market: 'spot',
    marketType: options.market,
    settleCurrency: 'CNY',
    accountKind: 'cash',
    supportsLeverage: false,
    supportsShort: false,
    fees: { takerBps: 2.5 },
    lotSize: 100,
    ...(options.timeframe === undefined ? {} : { timeframe: options.timeframe }),
    settlementDays: 1,
    description: {
      zh: '场内基金/股票模拟盘：T+1、100 股一手',
      en: 'CN ETF/stock paper: T+1, 100-share lots',
    },
    mode: 'paper',
    modes: ['paper'],
    orderTypes: ['limit', 'market'],
    selectable: true,

    async place(intent, account) {
      if (!finite(intent.qty) || intent.qty <= 0 || !Number.isInteger(intent.qty)) {
        throw executionError('rejected', 'paper-qty-invalid');
      }
      const code = paperCodeOf(options.venue, tickerOfIntent(intent));
      if (code === undefined) {
        throw executionError('not-covered', `eastmoney-paper-instrument-invalid: ${intent.instrumentId}`);
      }
      const price = await fillPriceOf(intent);
      let name: string | undefined;
      try {
        name = (await data?.instrument({ venue: options.venue, marketType: options.market, exchange, ticker: code }))?.name;
      } catch {
        name = undefined;
      }
      const reference = intent.type === 'limit' ? intent.limitPrice : intent.referencePrice;
      checkPriceLimit(price, reference, priceLimitBpsOf(code, name));
      return applyFill(bookOf(account, intent.executorSessionId), intent, code, price, now());
    },

    async cancel() {
      // 模拟盘立即成交，没有可撤订单。
      return false;
    },

    probe: async () => ({ state: 'connected' }),
    reconcile: async () => ({ ok: true }),

    async snapshot(account) {
      const cash = finite(account.balance) && account.balance >= 0 ? account.balance : 10_000;
      return { cash, positions: [], equity: cash, realizedPnl: 0, fees: 0 };
    },

    async snapshotExecutorSession(account, executorSessionId) {
      return await snapshotOf(account, executorSessionId);
    },

    readState(executorSessionId) {
      const book = books.get(executorSessionId);
      if (book === undefined) return undefined;
      settle(book, now());
      const positions: PositionBlob[] = Object.entries(book.positions).map(([code, position]) => {
        const markPrice = marks.get(code)?.price ?? position.avgPrice;
        return {
          instrumentId: position.instrumentId,
          qty: position.qty,
          avgPrice: position.avgPrice,
          sellable: position.sellable,
          boughtToday: position.boughtToday,
          boughtOn: position.boughtOn,
          markPrice,
          notional: position.qty * markPrice,
        };
      });
      const positionsValue = positions.reduce((sum, position) => sum + position.notional, 0);
      const state: StateBlob = {
        kind: 'eastmoney-paper',
        cash: book.cash,
        positions,
        positionsValue,
        equity: book.cash + positionsValue,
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
      const at = now();
      for (const [code, price] of parsed.marks) marks.set(code, { at, price });
    },
  };
}
