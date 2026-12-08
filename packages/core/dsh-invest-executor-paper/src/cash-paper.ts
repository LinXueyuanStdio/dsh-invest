/**
 * 现金账户（股票 / ETF / 港股）模拟盘的**通用撮合与账本**。
 *
 * 交易所规则（一手多少、是否 T+1、涨跌停幅度、税率）由 provider 以 {@link CashPaperRules}
 * 传入；这里只做所有现金账户都成立的事：整手/零股清仓、T+1 可卖、冻结资金与冻结
 * 持仓、挂单、撤单、按 bar 推进成交、权益按市值计算。
 *
 * 为什么放在核心而不是各 provider：挂单生命周期、T+1 结算、权益口径与
 * `OrderIntent`/`RestingOrder` 的形状都属于契约层。provider 仍拥有「哪只票、哪个
 * 板块、哪条数据源」的知识 —— 它们通过 `instrumentOf` / `barOf` / `metaOf` 注入。
 *
 * 三条与真实交易所一致的约束：
 *
 * - **同一根 bar 不重复撮合**：挂单记下最后一次看过的 `barAt`，只有更新的 bar
 *   才可能成交。否则「下单 → 同一条 bar 反复查询」会变成无限成交的机器。
 * - **权益 = 现金 + 持仓市值**，不是「现金 + 未实现盈亏」。后者会漏掉持仓成本，
 *   在买入后的第一帧就把账户权益画少一个持仓成本。
 * - **T+1 按上海日期滚动**，不跟浏览器/服务器的本地时区走。
 *
 * @module dsh-invest/host/trading/cash-paper
 */

import type {
  ExecutorScope,
  HoldingView,
  LocalizedText,
  OrderFill,
  OrderIntent,
  OrderStatusView,
  PaperBar,
  PaperInstrument,
  RestingOrder,
  TradingAccount,
  TradingExecutor,
} from 'dsh-invest';

/** 费用口径：佣金、过户费、印花税；币种由执行器自己的 `settleCurrency` 决定。 */
export interface CashPaperFeeSchedule {
  /** 佣金率（基点，3 = 万三）。 */
  readonly commissionBps: number;
  /** 单边佣金下限。 */
  readonly commissionMin: number;
  /** 过户费率（基点，0.1 = 十万分之一），双边。 */
  readonly transferBps?: number;
  /** 印花税率（基点，5 = 万五）。 */
  readonly stampDutyBps?: number;
  /** 只有卖出收印花税；港股是 false。 */
  readonly stampDutyOnSellOnly?: boolean;
}

/** 一个现金市场的交易规则。 */
export interface CashPaperRules {
  /** 一手多少股/份；`instrument.stepSize` 存在时以它为准。 */
  readonly lotSize: number;
  /** 当天买入当天不能卖。 */
  readonly t1: boolean;
  /** 涨跌停幅度（基点）；没有涨跌停时 undefined。 */
  readonly priceLimitBps?: number;
  /** 按标的覆盖涨跌停幅度（板块/ST）；返回 undefined 表示没有涨跌停。 */
  readonly priceLimitBpsOf?: (ref: CashPaperInstrumentRef, name: string | undefined) => number | undefined;
  /** 费用。 */
  readonly fee: CashPaperFeeSchedule;
  /** 结算周期；缺省按 `t1 ? 1 : 0`。 */
  readonly settlementDays?: number;
  /** 卖出是否允许零股清仓（A 股必须允许）；缺省 true。 */
  readonly allowOddLotClose?: boolean;
  /**
   * 没有已安装 bar 时市价单怎么办：`reference` 用委托里的参考价兜底，
   * `reject` 报 `history-not-installed`。缺省 reject —— 不编价格。
   */
  readonly missingBar?: 'reference' | 'reject';
  /** `instrumentOf` 返回 undefined 时的诊断前缀。 */
  readonly instrumentErrorLabel?: string;
}

/** 一笔订单规约到本 venue 的行情身份。 */
export interface CashPaperInstrumentRef {
  /** 持仓/成交的规范写法（同一只票的多种写法必须归一到同一个 key）。 */
  readonly key: string;
  /** 湖里的源侧代码（不含 exchange 前缀）。 */
  readonly code: string;
  /** 交易所 id（`sh` / `sz` / `bj` / `hk`）。 */
  readonly exchange: string;
}

/** 标的所在市场的交易时段；`undefined` = 连续市场。 */
export interface CashPaperMarketSession {
  readonly open: boolean;
  readonly nextOpenAt?: number;
}

/** 构造参数。 */
export interface CashPaperOptions {
  readonly scope: ExecutorScope;
  readonly id: string;
  readonly venue: string;
  readonly marketType: string;
  readonly settleCurrency: string;
  readonly rules: CashPaperRules;
  /** 订单里的标的 → 本 venue 的规范身份；返回 undefined = `not-covered`。 */
  readonly instrumentOf: (intent: OrderIntent) => CashPaperInstrumentRef | undefined;
  /** 读一根已安装 bar；没有数据时 undefined。 */
  readonly barOf: (ref: CashPaperInstrumentRef) => Promise<PaperBar | undefined>;
  /** 读标的精度/最小下单量；缺省表示不做取整。 */
  readonly metaOf?: (ref: CashPaperInstrumentRef) => Promise<PaperInstrument | undefined>;
  /**
   * 读标的所在市场的交易时段；缺省表示连续市场。
   *
   * 闭市时不能拿最后一根 bar 撮合：市价单拒绝，限价单挂到下一交易时段。
   */
  readonly sessionOf?: (ref: CashPaperInstrumentRef) => Promise<CashPaperMarketSession | undefined>;
  /** 规范 key → 行情身份；给快照/挂单刷新用。缺省时用 `instrumentOf` 反推。 */
  readonly refOfKey: (key: string) => CashPaperInstrumentRef | undefined;
  /** 展示名；进执行器说明。 */
  readonly label?: LocalizedText;
  readonly now?: () => number;
}

/** 一次会话快照；`positions` 带可卖与今日买入，供持仓卡与票据使用。 */
export interface CashPaperSnapshot {
  readonly cash: number;
  readonly availableCash: number;
  readonly positions: readonly HoldingView[];
  readonly equity: number;
  readonly realizedPnl: number;
  readonly fees: number;
}

/** 现金账户模拟盘执行器。 */
export interface CashPaperExecutor extends TradingExecutor {
  place(intent: OrderIntent, account: TradingAccount): Promise<OrderFill | RestingOrder>;
  snapshot(account: TradingAccount): Promise<CashPaperSnapshot>;
  snapshotExecutorSession(account: TradingAccount, executorSessionId: string): Promise<CashPaperSnapshot>;
  orderStatus(account: TradingAccount, order: RestingOrder): Promise<OrderStatusView>;
  openOrders(account: TradingAccount): Promise<readonly unknown[]>;
  cancel(account: TradingAccount, clientOrderId: string): Promise<boolean>;
  readState(executorSessionId: string): unknown;
  restoreState(executorSessionId: string, state: unknown): void;
}

/** 一个持仓；`sellable` 已扣掉 T+1 锁定，`frozenQty` 是挂着的卖单。 */
interface PositionState {
  instrument: { venue: string; ticker: string; market?: string };
  qty: number;
  avgPrice: number;
  sellable: number;
  boughtToday: number;
  boughtOn: string;
  frozenQty: number;
}

/** 还挂着的限价单。 */
interface OrderState {
  readonly clientOrderId: string;
  readonly accountId: string;
  readonly instrumentKey: string;
  readonly instrument: { venue: string; ticker: string; market?: string };
  readonly side: 'buy' | 'sell';
  readonly qty: number;
  readonly price: number;
  readonly createdAt: number;
  /** 最后一次参与撮合的 bar 时间。 */
  barAt: number;
  filledQty: number;
  filledNotional: number;
  feeNotional: number;
  status: 'open' | 'filled' | 'canceled' | 'rejected' | 'expired';
  /** 买单冻结的现金（含预估费用）。 */
  readonly reserveCash: number;
  /** 卖单冻结的持仓。 */
  readonly reserveQty: number;
  /** 下单时解析出的涨跌停幅度；ST 这类按标的走的档位不能到 refresh 时再猜。 */
  readonly limitBps?: number;
  readonly venueOrderId?: string;
}

/** 一条会话的账本。 */
interface Book {
  accountId: string;
  cash: number;
  reservedCash: number;
  realizedPnl: number;
  fees: number;
  readonly positions: Record<string, PositionState>;
  readonly orders: Record<string, OrderState>;
  readonly history: OrderState[];
  readonly marks: Record<string, number>;
  seq: number;
  readonly startingEquity: number;
  readonly openedAt: number;
}

/** checkpoint 形状；核心只原样存回。 */
interface StateBlob {
  kind: 'cash-paper';
  accountId: string;
  cash: number;
  reservedCash: number;
  positions: readonly (PositionState & {
    instrumentKey: string;
    markPrice: number;
    notional: number;
  })[];
  orders: readonly OrderState[];
  history: readonly OrderState[];
  equity: number;
  realizedPnl: number;
  fees: number;
  seq: number;
  startingEquity: number;
  openedAt: number;
}

function finite(value: unknown): value is number {
  return typeof value === 'number' && Number.isFinite(value);
}

/** 交易所日期（UTC+8）：T+1 的「当天」不能跟着本地时区走。 */
export function shanghaiDay(at: number): string {
  return new Date(at + 8 * 3_600_000).toISOString().slice(0, 10);
}

function sessionIdOf(intent: OrderIntent): string {
  const raw = (intent as unknown as { executorSessionId?: unknown }).executorSessionId;
  return typeof raw === 'string' && raw !== '' ? raw : 'default';
}


function errorWith(code: 'not-covered' | 'rejected' | 'venue-error', message: string): Error {
  return Object.assign(new Error(message), { code });
}

/** 够不够一手：允许极小的浮点误差，避免 0.1 这类步长把整手判成零股。 */
function multipleOf(value: number, step: number): boolean {
  if (!(step > 0)) return true;
  const ratio = value / step;
  return Math.abs(ratio - Math.round(ratio)) < 1e-9;
}

/** 金额按 tick 取整（只在 instrument 给了 tickSize 时做）。 */
function priceOfTick(price: number, tick: number | undefined): number {
  if (tick === undefined || !(tick > 0)) return price;
  return Number((Math.round(price / tick) * tick).toFixed(12));
}

/**
 * 造一个现金账户模拟盘执行器。
 * @param options - provider 注入的规则、标的解析与行情读取面。
 * @returns `TradingExecutor` 加账本方法。
 */
export function createCashPaperExecutor(options: CashPaperOptions): CashPaperExecutor {
  const now = options.now ?? options.scope.now ?? (() => Date.now());
  const rules = options.rules;
  const books = new Map<string, Book>();
  const marks = new Map<string, { readonly at: number; readonly price: number }>();
  const MARK_TTL_MS = 5_000;

  function bookOf(account: TradingAccount, executorSessionId: string): Book {
    const existing = books.get(executorSessionId);
    if (existing !== undefined) {
      if (existing.accountId === '') existing.accountId = account.id;
      return existing;
    }
    const startingEquity = finite(account.balance) && account.balance >= 0 ? account.balance : 10_000;
    const created: Book = {
      accountId: account.id,
      cash: startingEquity,
      reservedCash: 0,
      realizedPnl: 0,
      fees: 0,
      positions: {},
      orders: {},
      history: [],
      marks: {},
      seq: 0,
      startingEquity,
      openedAt: now(),
    };
    books.set(executorSessionId, created);
    return created;
  }

  function refOf(key: string): CashPaperInstrumentRef | undefined {
    return options.refOfKey(key);
  }

  /** 跨日结算 T+1：昨天及更早买入的股数今天可以卖。 */
  function settle(book: Book, at: number): void {
    const day = shanghaiDay(at);
    for (const position of Object.values(book.positions)) {
      if (position.boughtOn === '' || position.boughtOn === day) continue;
      position.sellable = Math.min(position.qty, position.sellable + position.boughtToday);
      position.boughtToday = 0;
      position.boughtOn = '';
    }
  }

  /** 佣金 + 过户费（+ 卖出印花税）。 */
  function feeOf(notional: number, side: 'buy' | 'sell'): number {
    const fee = rules.fee;
    const commission = Math.max(fee.commissionMin, notional * (fee.commissionBps / 10_000));
    const transfer = notional * ((fee.transferBps ?? 0) / 10_000);
    const stamp = (fee.stampDutyOnSellOnly ?? true) && side === 'buy'
      ? 0
      : notional * ((fee.stampDutyBps ?? 0) / 10_000);
    const total = commission + transfer + stamp;
    return Number.isFinite(total) && total > 0 ? total : 0;
  }

  function priceLimitBpsOf(ref: CashPaperInstrumentRef, name: string | undefined): number | undefined {
    return rules.priceLimitBpsOf?.(ref, name) ?? rules.priceLimitBps;
  }

  /** 读市场时段；读不到按连续市场，不因为一次时钟读取失败把单子全判成闭市。 */
  async function marketSession(ref: CashPaperInstrumentRef): Promise<CashPaperMarketSession | undefined> {
    if (options.sessionOf === undefined) return undefined;
    try {
      return await options.sessionOf(ref);
    } catch {
      return undefined;
    }
  }

  /** 闭市的拒单原因；带下一开盘时刻，agent 不用再猜什么时候能下。 */
  function closedReason(session: CashPaperMarketSession): string {
    return session.nextOpenAt === undefined
      ? 'market-closed'
      : `market-closed: next open ${new Date(session.nextOpenAt).toISOString()}`;
  }

  function checkPriceLimit(price: number, reference: number, limitBps: number | undefined): void {
    if (limitBps === undefined || !(reference > 0) || !(price > 0)) return;
    const change = Math.abs(price / reference - 1) * 10_000;
    if (change > limitBps + 1e-6) throw errorWith('rejected', 'price-limit-exceeded');
  }

  /** A 股涨跌停价按 0.01 取整；没有昨收时返回空。 */
  function limitPricesOf(bar: PaperBar | undefined, limitBps: number | undefined): { upper?: number; lower?: number } {
    if (bar?.prevClose === undefined || !(bar.prevClose > 0) || limitBps === undefined) return {};
    return {
      upper: Math.round(bar.prevClose * (1 + limitBps / 10_000) * 100) / 100,
      lower: Math.round(bar.prevClose * (1 - limitBps / 10_000) * 100) / 100,
    };
  }

  /**
   * 一字板：全天只在一个价位成交时，对手盘不存在。
   *
   * 日线没有逐笔，只能用 high == low == 涨/跌停价做保守判断；振幅打开过就当作
   * 有成交机会，不因为收盘停在涨停就拒绝所有买单。
   */
  function lockedOf(bar: PaperBar | undefined, side: 'buy' | 'sell', limitBps: number | undefined): 'up' | 'down' | undefined {
    const { upper, lower } = limitPricesOf(bar, limitBps);
    if (bar === undefined) return undefined;
    if (side === 'buy' && upper !== undefined && bar.low >= upper - 0.005 && bar.high >= upper - 0.005) return 'up';
    if (side === 'sell' && lower !== undefined && bar.high <= lower + 0.005 && bar.low <= lower + 0.005) return 'down';
    return undefined;
  }

  /** 可卖数量：持仓 − 挂着的卖单 − 今日买入（T+1）。 */
  function sellableOf(position: PositionState | undefined): number {
    if (position === undefined) return 0;
    const locked = rules.t1 ? position.boughtToday : 0;
    return Math.max(0, position.qty - position.frozenQty - locked);
  }

  /** 数量/价格收敛到 instrument 约束；买入必须整手，卖出允许整笔零股清仓。 */
  function sizeOf(
    ref: CashPaperInstrumentRef,
    instrument: PaperInstrument | undefined,
    intent: OrderIntent,
    position: PositionState | undefined,
  ): { readonly qty: number; readonly price?: number } | { readonly error: string } {
    if (!finite(intent.qty) || intent.qty <= 0) return { error: 'qty-invalid' };
    const step = instrument?.stepSize ?? rules.lotSize;
    const fullClose = intent.side === 'sell'
      && position !== undefined
      && Math.abs(intent.qty - position.qty) < 1e-9
      && (rules.allowOddLotClose ?? true);
    if (!fullClose && !multipleOf(intent.qty, step)) return { error: 'order-lot-size' };
    if (instrument?.minQty !== undefined && intent.qty < instrument.minQty) return { error: 'order-too-small' };

    if (intent.type === 'market') {
      const price = intent.referencePrice;
      if (instrument?.minNotional !== undefined && Number.isFinite(price) && price > 0
        && intent.qty * price < instrument.minNotional) {
        return { error: 'order-too-small' };
      }
      return { qty: intent.qty };
    }

    if (!Number.isFinite(intent.limitPrice) || intent.limitPrice <= 0) return { error: 'paper-limit-price-required' };
    const price = priceOfTick(intent.limitPrice, instrument?.tickSize);
    if (instrument?.minNotional !== undefined && intent.qty * price < instrument.minNotional) return { error: 'order-too-small' };
    return { qty: intent.qty, price };
  }

  /** 下单前的资金/持仓校验；不写账，只在失败时抛。 */
  function validateReservation(book: Book, side: 'buy' | 'sell', qty: number, price: number, position: PositionState | undefined): void {
    if (side === 'buy') {
      const notional = qty * price;
      const fee = feeOf(notional, 'buy');
      if (notional + fee > book.cash - book.reservedCash + 1e-9) throw errorWith('rejected', 'insufficient-funds');
      return;
    }
    if (position === undefined || qty > position.qty - position.frozenQty + 1e-9) {
      throw errorWith('rejected', 'insufficient-position');
    }
    if (qty > sellableOf(position) + 1e-9) {
      throw errorWith('rejected', position.boughtToday > 0 ? 't1-not-sellable' : 'insufficient-position');
    }
  }

  function reserve(book: Book, order: OrderState): void {
    if (order.side === 'buy') {
      book.reservedCash += order.reserveCash;
      return;
    }
    const position = book.positions[order.instrumentKey];
    if (position !== undefined) position.frozenQty += order.reserveQty;
  }

  function release(book: Book, order: OrderState): void {
    if (order.side === 'buy') {
      book.reservedCash = Math.max(0, book.reservedCash - order.reserveCash);
      return;
    }
    const position = book.positions[order.instrumentKey];
    if (position !== undefined) position.frozenQty = Math.max(0, position.frozenQty - order.reserveQty);
  }

  /** 记账成交；所有调用点都已经做过校验。 */
  function applyFill(
    book: Book,
    input: {
      readonly clientOrderId: string;
      readonly accountId: string;
      readonly instrumentKey: string;
      readonly instrument: { venue: string; ticker: string; market?: string };
      readonly side: 'buy' | 'sell';
      readonly qty: number;
      readonly price: number;
    },
    at: number,
    resting?: OrderState,
  ): OrderFill {
    const day = shanghaiDay(at);
    settle(book, at);
    const position = book.positions[input.instrumentKey];
    const notional = input.qty * input.price;
    const fee = feeOf(notional, input.side);
    if (resting !== undefined) release(book, resting);

    if (input.side === 'buy') {
      if (notional + fee > book.cash + 1e-9) throw errorWith('rejected', 'insufficient-funds');
      book.cash -= notional + fee;
      if (position === undefined) {
        book.positions[input.instrumentKey] = {
          instrument: input.instrument,
          qty: input.qty,
          avgPrice: input.price,
          sellable: rules.t1 ? 0 : input.qty,
          boughtToday: input.qty,
          boughtOn: day,
          frozenQty: 0,
        };
      } else {
        const qty = position.qty + input.qty;
        position.avgPrice = (position.qty * position.avgPrice + notional) / qty;
        position.qty = qty;
        if (!rules.t1) position.sellable += input.qty;
        position.boughtToday += input.qty;
        position.boughtOn = day;
      }
    } else {
      if (position === undefined || input.qty > position.qty + 1e-9) {
        throw errorWith('rejected', 'insufficient-position');
      }
      if (input.qty > sellableOf(position) + 1e-9) throw errorWith('rejected', 't1-not-sellable');
      book.cash += notional - fee;
      book.realizedPnl += (input.price - position.avgPrice) * input.qty;
      position.qty -= input.qty;
      position.sellable = Math.max(0, position.sellable - input.qty);
      if (position.qty <= 1e-9) delete book.positions[input.instrumentKey];
    }

    book.marks[input.instrumentKey] = input.price;
    book.fees += fee;
    book.seq += 1;
    return {
      clientOrderId: input.clientOrderId,
      fillId: `${input.clientOrderId}:${book.seq}`,
      accountId: input.accountId,
      instrument: input.instrument,
      side: input.side,
      qty: input.qty,
      price: input.price,
      notional,
      ...(fee > 0 ? { feeNotional: fee } : {}),
      at,
    };
  }

  /** 读最新的 mark；同一秒里多次快照不再各打一次上游。 */
  async function markOf(ref: CashPaperInstrumentRef, fallback: number): Promise<number> {
    const cached = marks.get(ref.key);
    const at = now();
    if (cached !== undefined && at - cached.at < MARK_TTL_MS) return cached.price;
    try {
      const bar = await options.barOf(ref);
      if (bar !== undefined && finite(bar.close) && bar.close > 0) {
        marks.set(ref.key, { at, price: bar.close });
        return bar.close;
      }
    } catch {
      // 湖缺数据：退回上一次 mark / 成本价，不因为估值失败让快照失败。
    }
    return cached?.price ?? fallback;
  }

  /** 用更新的 bar 推进挂单；同一根 bar 只撮合一次。返回本轮成交。 */
  async function refresh(book: Book, at: number): Promise<void> {
    /*
     * 闭市时不能用最后一根 bar 撮合：这根 bar 是上一交易时段的，拿它成交等于
     * 用历史价成交。限价单继续挂着，等下一交易时段的新 bar。
     */
    const first = Object.values(book.orders).find((order) => order.status === 'open');
    const firstRef = first === undefined ? undefined : refOf(first.instrumentKey);
    if (firstRef !== undefined) {
      const session = await marketSession(firstRef);
      if (session !== undefined && !session.open) return;
    }
    const bars = new Map<string, PaperBar | undefined>();
    for (const order of Object.values(book.orders)) {
      if (order.status !== 'open') continue;
      const ref = refOf(order.instrumentKey);
      let bar = bars.get(order.instrumentKey);
      if (!bars.has(order.instrumentKey)) {
        bar = ref === undefined ? undefined : await options.barOf(ref).catch(() => undefined);
        bars.set(order.instrumentKey, bar);
      }
      if (bar === undefined || !(bar.at > order.barAt)) continue;
      order.barAt = bar.at;
      const orderLimitBps = order.limitBps
        ?? (ref === undefined ? undefined : priceLimitBpsOf(ref, undefined));
      if (lockedOf(bar, order.side, orderLimitBps) !== undefined) continue;
      const crossed = order.side === 'buy' ? bar.low <= order.price : bar.high >= order.price;
      if (!crossed) continue;
      try {
        applyFill(book, {
          clientOrderId: order.clientOrderId,
          accountId: order.accountId,
          instrumentKey: order.instrumentKey,
          instrument: order.instrument,
          side: order.side,
          qty: order.qty,
          price: order.price,
        }, at, order);
        order.filledQty = order.qty;
        order.filledNotional = order.qty * order.price;
        order.feeNotional = feeOf(order.filledNotional, order.side);
        order.status = 'filled';
      } catch {
        // 挂单成交时账本已经不允许（例如持仓被别处卖掉）：按拒单收口，不让快照失败。
        release(book, order);
        order.status = 'rejected';
      }
      delete book.orders[order.clientOrderId];
      book.history.push(order);
    }
  }

  /** 把一个 intent 折成挂单状态；调用前已校验并确认不会立即成交。 */
  function restingOrderOf(
    intent: OrderIntent,
    ref: CashPaperInstrumentRef,
    qty: number,
    price: number,
    barAt: number,
    at: number,
    limitBps: number | undefined,
  ): OrderState {
    const notional = qty * price;
    return {
      clientOrderId: intent.clientOrderId,
      accountId: intent.accountId,
      instrumentKey: ref.key,
      instrument: intent.instrument,
      side: intent.side,
      qty,
      price,
      createdAt: at,
      barAt,
      filledQty: 0,
      filledNotional: 0,
      feeNotional: 0,
      status: 'open',
      reserveCash: intent.side === 'buy' ? notional + feeOf(notional, 'buy') : 0,
      reserveQty: intent.side === 'sell' ? qty : 0,
      ...(limitBps === undefined ? {} : { limitBps }),
    };
  }

  function restingView(order: OrderState): RestingOrder {
    return {
      resting: true,
      clientOrderId: order.clientOrderId,
      accountId: order.accountId,
      instrument: order.instrument,
      side: order.side,
      type: 'limit',
      qty: order.qty,
      price: order.price,
      timeInForce: 'GTC',
      filledQty: order.filledQty,
      filledNotional: order.filledNotional,
      ...(order.feeNotional > 0 ? { feeNotional: order.feeNotional } : {}),
      createdAt: order.createdAt,
      ...(order.venueOrderId === undefined ? {} : { venueOrderId: order.venueOrderId }),
    };
  }

  function statusOf(order: OrderState): OrderStatusView {
    return {
      status: order.status === 'open' ? (order.filledQty > 0 ? 'partial' : 'open') : order.status,
      filledQty: order.filledQty,
      filledNotional: order.filledNotional,
      ...(order.feeNotional > 0 ? { feeNotional: order.feeNotional } : {}),
      ...(order.venueOrderId === undefined ? {} : { venueOrderId: order.venueOrderId }),
    };
  }

  function openRow(order: OrderState): Record<string, unknown> {
    return {
      id: order.clientOrderId,
      clientOrderId: order.clientOrderId,
      instrument: order.instrument,
      side: order.side,
      type: 'limit',
      qty: order.qty,
      origQty: order.qty,
      price: order.price,
      filledQty: order.filledQty,
      executedQty: order.filledQty,
      status: 'open',
      createdAt: order.createdAt,
    };
  }

  /** 按 accountId 找账本；paper 的账户按会话建，正常只会命中一本。 */
  function booksOf(account: TradingAccount): readonly Book[] {
    return [...books.values()].filter((book) => book.accountId === account.id);
  }

  function findOrder(account: TradingAccount, clientOrderId: string): { book: Book; order: OrderState } | undefined {
    for (const book of booksOf(account)) {
      const open = book.orders[clientOrderId];
      if (open !== undefined) return { book, order: open };
      const closed = book.history.find((row) => row.clientOrderId === clientOrderId);
      if (closed !== undefined) return { book, order: closed };
    }
    return undefined;
  }

  async function snapshotOf(account: TradingAccount, executorSessionId: string): Promise<CashPaperSnapshot> {
    const book = bookOf(account, executorSessionId);
    const at = now();
    settle(book, at);
    await refresh(book, at);
    let positionsValue = 0;
    const positions: HoldingView[] = [];
    for (const [key, position] of Object.entries(book.positions)) {
      if (position.qty <= 1e-9) continue;
      const ref = refOf(key);
      const fallback = book.marks[key] ?? position.avgPrice;
      const mark = ref === undefined ? fallback : await markOf(ref, fallback);
      book.marks[key] = mark;
      const notional = position.qty * mark;
      positionsValue += notional;
      positions.push({
        instrument: position.instrument,
        qty: position.qty,
        avgPrice: position.avgPrice,
        markPrice: mark,
        notional,
        sellableQty: Math.max(0, position.sellable - position.frozenQty),
        todayQty: position.boughtToday,
        frozenQty: position.frozenQty,
      });
    }
    return {
      cash: book.cash,
      availableCash: Math.max(0, book.cash - book.reservedCash),
      positions,
      equity: book.cash + positionsValue,
      realizedPnl: book.realizedPnl,
      fees: book.fees,
    };
  }

  return {
    id: options.id,
    venue: options.venue,
    marketType: options.marketType,
    market: 'spot',
    settleCurrency: options.settleCurrency,
    accountKind: 'cash',
    supportsLeverage: false,
    supportsShort: false,
    supportsTpSl: false,
    fees: { takerBps: rules.fee.commissionBps },
    lotSize: rules.lotSize,
    settlementDays: rules.settlementDays ?? (rules.t1 ? 1 : 0),
    ...(rules.priceLimitBps === undefined ? {} : { priceLimitBps: rules.priceLimitBps }),
    feeSchedule: {
      commissionBps: rules.fee.commissionBps,
      commissionMin: rules.fee.commissionMin,
      ...(rules.fee.transferBps === undefined ? {} : { transferBps: rules.fee.transferBps }),
      ...(rules.fee.stampDutyBps === undefined ? {} : { stampDutyBps: rules.fee.stampDutyBps }),
      stampDutyOnSellOnly: rules.fee.stampDutyOnSellOnly ?? true,
    },
    description: options.label ?? {
      zh: '现金账户模拟盘：整手、T+1 与费用按交易所规则',
      en: 'Cash-account paper: lots, T+1 and fees follow the exchange rules',
    },
    mode: 'paper',
    modes: ['paper'],
    orderTypes: ['limit', 'market'],
    selectable: true,

    async place(intent, account): Promise<OrderFill | RestingOrder> {
      if (intent.stopPrice !== undefined || intent.trailingStop !== undefined) {
        throw errorWith('rejected', 'unsupported-order-type');
      }
      const sessionId = sessionIdOf(intent);
      const book = bookOf(account, sessionId);
      const at = now();
      settle(book, at);
      await refresh(book, at);

      const ref = options.instrumentOf(intent);
      if (ref === undefined) throw errorWith('not-covered', `${options.rules.instrumentErrorLabel ?? 'cash-paper-instrument-invalid'}: ${intent.instrument === undefined ? 'unknown' : `${intent.instrument.venue}:${intent.instrument.ticker}`}`);
      const session = await marketSession(ref);
      const open = session === undefined || session.open;
      if (intent.type === 'market' && session !== undefined && !session.open) {
        throw errorWith('rejected', closedReason(session));
      }
      let instrument: PaperInstrument | undefined;
      try {
        instrument = await options.metaOf?.(ref);
      } catch {
        instrument = undefined;
      }
      const position = book.positions[ref.key];
      const sized = sizeOf(ref, instrument, intent, position);
      if ('error' in sized) {
        const error = sized.error;
        throw errorWith(error === 'paper-limit-price-required' ? 'rejected' : 'rejected', error);
      }

      const bar = await options.barOf(ref).catch(() => undefined);
      const reference = finite(intent.referencePrice) && intent.referencePrice > 0 ? intent.referencePrice : 0;
      const limitBps = priceLimitBpsOf(ref, instrument?.name);
      const prevClose = bar?.prevClose !== undefined && bar.prevClose > 0 ? bar.prevClose : undefined;
      /*
       * 闭市时最后一根 bar 是刚收盘的那一场，它的 close 才是下一场的昨收；
       * 用它当涨跌停分母，否则周五盘后挂周一的价格会按周四的收盘判。
       */
      const bandReference = open
        ? (prevClose ?? (reference > 0 ? reference : (bar?.open ?? 0)))
        : (bar !== undefined && bar.close > 0 ? bar.close : (prevClose ?? reference));

      if (intent.type === 'limit') {
        const price = sized.price ?? intent.limitPrice;
        checkPriceLimit(price, bandReference, limitBps);
        validateReservation(book, intent.side, sized.qty, price, position);
        const crossed = open
          && bar !== undefined
          && lockedOf(bar, intent.side, limitBps) === undefined
          && (intent.side === 'buy' ? bar.low <= price : bar.high >= price);
        if (!crossed) {
          const order = restingOrderOf(intent, ref, sized.qty, price, bar?.at ?? 0, at, limitBps);
          book.orders[order.clientOrderId] = order;
          reserve(book, order);
          return restingView(order);
        }
        return applyFill(book, {
          clientOrderId: intent.clientOrderId,
          accountId: intent.accountId,
          instrumentKey: ref.key,
          instrument: intent.instrument,
          side: intent.side,
          qty: sized.qty,
          price,
        }, at);
      }

      const fallback = (rules.missingBar ?? 'reject') === 'reference' ? reference : 0;
      const price = bar !== undefined && finite(bar.close) && bar.close > 0 ? bar.close : fallback;
      if (!(price > 0)) throw errorWith('not-covered', 'history-not-installed');
      checkPriceLimit(price, bandReference, limitBps);
      const locked = lockedOf(bar, intent.side, limitBps);
      if (locked === 'up') throw errorWith('rejected', 'limit-up-locked');
      if (locked === 'down') throw errorWith('rejected', 'limit-down-locked');
      validateReservation(book, intent.side, sized.qty, price, position);
      return applyFill(book, {
        clientOrderId: intent.clientOrderId,
        accountId: intent.accountId,
        instrumentKey: ref.key,
        instrument: intent.instrument,
        side: intent.side,
        qty: sized.qty,
        price,
      }, at);
    },

    async orderStatus(account, order): Promise<OrderStatusView> {
      const found = findOrder(account, order.clientOrderId);
      if (found === undefined) {
        return { status: 'unknown', filledQty: 0, filledNotional: 0 };
      }
      const at = now();
      settle(found.book, at);
      await refresh(found.book, at);
      return statusOf(found.order);
    },

    async openOrders(account): Promise<readonly unknown[]> {
      const at = now();
      const rows: Record<string, unknown>[] = [];
      for (const book of booksOf(account)) {
        settle(book, at);
        // 刻意不在这里推进挂单：`order.sync` 要靠「同步前」的累计成交做差额。
        for (const order of Object.values(book.orders)) rows.push(openRow(order));
      }
      return rows;
    },

    async cancel(account, clientOrderId): Promise<boolean> {
      const found = findOrder(account, clientOrderId);
      if (found === undefined) return false;
      release(found.book, found.order);
      found.order.status = 'canceled';
      delete found.book.orders[clientOrderId];
      found.book.history.push(found.order);
      return true;
    },

    async snapshot(account) {
      const cash = finite(account.balance) && account.balance >= 0 ? account.balance : 10_000;
      return { cash, availableCash: cash, positions: [], equity: cash, realizedPnl: 0, fees: 0 };
    },

    async snapshotExecutorSession(account, executorSessionId) {
      return await snapshotOf(account, executorSessionId);
    },

    readState(executorSessionId) {
      const book = books.get(executorSessionId);
      if (book === undefined) return undefined;
      settle(book, now());
      let positionsValue = 0;
      const positions = Object.entries(book.positions)
        .filter(([, position]) => position.qty > 1e-9)
        .map(([key, position]) => {
          const markPrice = book.marks[key] ?? position.avgPrice;
          const notional = position.qty * markPrice;
          positionsValue += notional;
          return {
            instrument: position.instrument,
            instrumentKey: key,
            qty: position.qty,
            avgPrice: position.avgPrice,
            sellable: position.sellable,
            boughtToday: position.boughtToday,
            boughtOn: position.boughtOn,
            frozenQty: position.frozenQty,
            markPrice,
            notional,
          };
        });
      const state: StateBlob = {
        kind: 'cash-paper',
        accountId: book.accountId,
        cash: book.cash,
        reservedCash: book.reservedCash,
        positions,
        orders: Object.values(book.orders),
        history: book.history,
        equity: book.cash + positionsValue,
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
      if (parsed === undefined) throw errorWith('venue-error', 'cash-paper-state-corrupt');
      books.set(executorSessionId, parsed);
    },
  };
}

/**
 * checkpoint 的严格解析：坏数据必须抛错，不能静默清空一本可能有仓位的账。
 *
 * 同时接受迁移前 tencent/eastmoney 写下的两种旧形状（只有 `positions`，没有挂单）：
 * 用户已有的模拟盘会话在升级后不应该因为账本格式变化而失败。
 */
function parseState(raw: unknown): Book | undefined {
  if (typeof raw !== 'object' || raw === null) return undefined;
  const value = raw as Record<string, unknown>;
  const cash = value['cash'];
  if (!finite(cash) || !Array.isArray(value['positions'])) return undefined;

  const positions: Record<string, PositionState> = {};
  const marks: Record<string, number> = {};
  for (const row of value['positions']) {
    if (typeof row !== 'object' || row === null) return undefined;
    const position = row as Record<string, unknown>;
    const instrumentKey = position['instrumentKey'];
    if (typeof instrumentKey !== 'string' || instrumentKey === '') return undefined;
    const rawInstrument = position['instrument'];
    const instrument = typeof rawInstrument === 'object' && rawInstrument !== null
      ? rawInstrument as { venue?: unknown; ticker?: unknown; market?: unknown }
      : undefined;
    const qty = position['qty'];
    const avgPrice = position['avgPrice'];
    if (instrument === undefined || typeof instrument.venue !== 'string' || typeof instrument.ticker !== 'string' || !finite(qty) || qty <= 0 || !finite(avgPrice)) return undefined;
    const key = instrumentKey;
    positions[key] = {
      instrument: { venue: instrument.venue, ticker: instrument.ticker, ...(typeof instrument.market === 'string' ? { market: instrument.market } : {}) },
      qty,
      avgPrice,
      sellable: finite(position['sellable']) ? Math.min(qty, Math.max(0, position['sellable'])) : qty,
      boughtToday: finite(position['boughtToday']) ? Math.min(qty, Math.max(0, position['boughtToday'])) : 0,
      // 旧 tencent 用 `boughtDay`，旧 eastmoney 用 `boughtOn`。
      boughtOn: typeof position['boughtOn'] === 'string'
        ? position['boughtOn']
        : typeof position['boughtDay'] === 'string' ? position['boughtDay'] : '',
      frozenQty: finite(position['frozenQty']) ? Math.max(0, position['frozenQty']) : 0,
    };
    if (finite(position['markPrice']) && position['markPrice'] > 0) marks[key] = position['markPrice'];
  }

  const orders: Record<string, OrderState> = {};
  const history: OrderState[] = [];
  const readOrder = (row: unknown): OrderState | undefined => {
    if (typeof row !== 'object' || row === null) return undefined;
    const order = row as Record<string, unknown>;
    if (typeof order['clientOrderId'] !== 'string' || typeof order['instrumentKey'] !== 'string') return undefined;
    const rawInstrument = order['instrument'];
    if (typeof rawInstrument !== 'object' || rawInstrument === null) return undefined;
    const instrument = rawInstrument as { venue?: unknown; ticker?: unknown; market?: unknown };
    if (typeof instrument.venue !== 'string' || typeof instrument.ticker !== 'string') return undefined;
    if (order['side'] !== 'buy' && order['side'] !== 'sell') return undefined;
    if (!finite(order['qty']) || !finite(order['price']) || !finite(order['createdAt'])) return undefined;
    return {
      clientOrderId: order['clientOrderId'],
      accountId: typeof order['accountId'] === 'string' ? order['accountId'] : '',
      instrumentKey: order['instrumentKey'],
      instrument: { venue: instrument.venue, ticker: instrument.ticker, ...(typeof instrument.market === 'string' ? { market: instrument.market } : {}) },
      side: order['side'],
      qty: order['qty'],
      price: order['price'],
      createdAt: order['createdAt'],
      barAt: finite(order['barAt']) ? order['barAt'] : 0,
      filledQty: finite(order['filledQty']) ? order['filledQty'] : 0,
      filledNotional: finite(order['filledNotional']) ? order['filledNotional'] : 0,
      feeNotional: finite(order['feeNotional']) ? order['feeNotional'] : 0,
      status: order['status'] === 'filled' || order['status'] === 'canceled'
        || order['status'] === 'rejected' || order['status'] === 'expired'
        ? order['status'] : 'open',
      reserveCash: finite(order['reserveCash']) ? order['reserveCash'] : 0,
      reserveQty: finite(order['reserveQty']) ? order['reserveQty'] : 0,
      ...(finite(order['limitBps']) ? { limitBps: order['limitBps'] } : {}),
      ...(typeof order['venueOrderId'] === 'string' ? { venueOrderId: order['venueOrderId'] } : {}),
    };
  };
  for (const row of Array.isArray(value['orders']) ? value['orders'] : []) {
    const order = readOrder(row);
    if (order === undefined || order.status !== 'open') return undefined;
    orders[order.clientOrderId] = order;
  }
  for (const row of Array.isArray(value['history']) ? value['history'] : []) {
    const order = readOrder(row);
    if (order !== undefined) history.push(order);
  }

  return {
    accountId: typeof value['accountId'] === 'string' ? value['accountId'] : '',
    cash,
    reservedCash: finite(value['reservedCash']) ? value['reservedCash'] : 0,
    realizedPnl: finite(value['realizedPnl']) ? value['realizedPnl'] : 0,
    fees: finite(value['fees']) ? value['fees'] : 0,
    positions,
    orders,
    history,
    marks,
    seq: finite(value['seq']) ? value['seq'] : 0,
    startingEquity: finite(value['startingEquity']) ? value['startingEquity'] : cash,
    openedAt: finite(value['openedAt']) ? value['openedAt'] : 0,
  };
}
