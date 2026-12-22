import type { ActionCall } from 'dsh-invest-executor-api';
import { useEffect, useRef, useState, type ReactElement } from 'react';
import { LOCAL_TRANSLATE, numberLocale, type Translate } from './i18n.ts';
import { createTicketDraft, ticketActionCall, type TicketDraft } from './call.ts';
import { ashareQuantityRuleOf, type TicketModel } from './model.ts';
import { validateTicket, type TicketInput } from './validate.ts';
import type { OrderBookLevel } from './OrderBook.tsx';
import { MarketRail, type TicketTicker } from './MarketRail.tsx';

/** 盘口按 plugin + instrument 缓存:重挂/切回时先显示旧快照,再由刷新结果替换,避免空白一帧。 */
const BOOK_CACHE_LIMIT = 32;
const BOOK_CACHE = new Map<string, readonly OrderBookLevel[]>();

/** 最近一次画出过的盘口；还没选标的时先用它占位，不画无数据。 */
let LAST_BOOK: { readonly key: string; readonly instrument: string; readonly levels: readonly OrderBookLevel[] } | undefined;

function rememberBook(key: string, instrument: string, levels: readonly OrderBookLevel[]): void {
  if (levels.length > 0) LAST_BOOK = { key, instrument, levels };
  // 空快照不进缓存：否则下一次挂载会先画一帧「暂无盘口」，而行情其实还在路上。
  if (levels.length === 0) return;
  BOOK_CACHE.delete(key);
  BOOK_CACHE.set(key, levels);
  if (BOOK_CACHE.size <= BOOK_CACHE_LIMIT) return;
  const oldest = BOOK_CACHE.keys().next().value;
  if (oldest !== undefined) BOOK_CACHE.delete(oldest);
}

export interface TicketProps {
  readonly t?: Translate;
  readonly model: TicketModel;
  readonly draft: TicketDraft;
  readonly book?: readonly OrderBookLevel[];
  readonly disabled?: boolean;
  onChange(next: TicketDraft): void;
  onSubmit(call: ActionCall): void;
  readonly newActionId?: () => string;
  /**
   * 执行器的规范市场身份（`ExecutorView.marketType`：`spot` / `linear-usdt` / `inverse-btc`…）。
   * 盘口的市场身份不完全由 ticker 决定（长桥只认 `stock`、Polymarket 只认
   * `prediction`），缺了它订阅会在宿主侧被判 `not-covered`。老会话没有这个字段，
   * 退回 `model.kind`。
   */
  readonly market?: string;
  /** 首屏盘口；第三个参数是市场身份（`market`，缺省 `model.kind`）。 */
  readonly loadBook?: (venue: string, instrument: string, market: string) => Promise<readonly OrderBookLevel[]>;
  /** 盘口推送：首屏仍由 `loadBook` 负责，后续更新走这条订阅（通常是一条 WS）。 */
  readonly subscribeBook?: (venue: string, instrument: string, market: string, onLevels: (levels: readonly OrderBookLevel[]) => void) => () => void;
  /** 最新价/买卖一推送；右侧行情栏用它，不使用轮询。 */
  readonly subscribeTicker?: (venue: string, instrument: string, market: string, onTick: (tick: TicketTicker) => void) => () => void;
  /** 本会话当前仓位（同标的）；只用于摘要，不参与下单校验。 */
  readonly position?: { readonly qty: string; readonly instrument: string; readonly sellable?: string };
  /** 账户可用现金（已扣挂单冻结）；由 session-ui 从 AccountView 传下来。 */
  readonly availableCash?: string;
  /**
   * 覆盖内置的标的 select：点击标的行时由调用方打开自己的搜索弹窗并返回选中的
   * ticker。返回 undefined 表示取消。缺席时保留原生 select（测试/旧调用方）。
   */
  readonly onPickSymbol?: (current: string) => Promise<string | undefined>;
  /** 当前标的变了；下单 dock 左侧图靠它同步。 */
  readonly onInstrumentChange?: (instrument: string) => void;
  /** 打开标的详情（宿主页面栈）；缺席时不画按钮。 */
  readonly onOpenInstrument?: (instrument: string) => void;
}

const UNIT_KEY: Readonly<Record<TicketModel['quantityUnit'], string>> = {
  base: 'executor.ticket.unit.base', coin: 'executor.ticket.unit.coin', quote: 'executor.ticket.unit.coin',
  share: 'executor.ticket.unit.share', lot: 'executor.ticket.unit.lot',
};

const KIND_KEY: Readonly<Record<TicketModel['kind'], string>> = {
  perp: 'executor.ticket.kind.perp', spot: 'executor.ticket.kind.spot',
  hk: 'executor.ticket.kind.hk', ashare: 'executor.ticket.kind.ashare',
  fx: 'executor.ticket.kind.fx', stock: 'executor.ticket.kind.stock', etf: 'executor.ticket.kind.etf', prediction: 'executor.ticket.kind.prediction',
};

function kindLabel(t: Translate, kind: TicketModel['kind']): string {
  return t(KIND_KEY[kind]);
}

const ERROR_KEY: Readonly<Record<string, string>> = {
  'missing-instrument': 'executor.ticket.error.missingInstrument',
  'unsupported-type': 'executor.ticket.error.unsupportedType',
  'bad-qty': 'executor.ticket.error.badQty',
  'lot-size': 'executor.ticket.error.lotSize',
  'missing-price': 'executor.ticket.error.missingPrice',
  'bad-price': 'executor.ticket.error.badPrice',
  'missing-trigger': 'executor.ticket.error.missingTrigger',
  'bad-trigger': 'executor.ticket.error.badTrigger',
  'bad-trailing': 'executor.ticket.error.badTrailing',
  'unsupported-tif': 'executor.ticket.error.unsupportedTif',
  'post-only-not-supported': 'executor.ticket.error.postOnlyNotSupported',
  'post-only-requires-limit': 'executor.ticket.error.postOnlyRequiresLimit',
  'price-limit': 'executor.ticket.error.priceLimit',
  'bad-tp-sl': 'executor.ticket.error.badTpSl',
  'tp-sl-not-supported': 'executor.ticket.error.tpSlNotSupported',
};

function glyphOf(pluginId: string): string {
  return pluginId.slice(0, 1).toUpperCase();
}

function sideWord(t: Translate, kind: TicketModel['kind'], side: 'buy' | 'sell'): string {
  if (kind === 'perp') return side === 'buy' ? t('executor.ticket.side.long') : t('executor.ticket.side.short');
  return side === 'buy' ? t('executor.ticket.side.buy') : t('executor.ticket.side.sell');
}

const TYPE_KEY: Readonly<Record<string, string>> = {
  limit: 'executor.ticket.type.limit',
  market: 'executor.ticket.type.market',
  'stop-limit': 'executor.ticket.type.stopLimit',
  'stop-market': 'executor.ticket.type.stopMarket',
  'take-profit-limit': 'executor.ticket.type.takeProfitLimit',
  'take-profit-market': 'executor.ticket.type.takeProfitMarket',
  'trailing-stop': 'executor.ticket.type.trailingStop',
};

function typeWord(t: Translate, type: string): string {
  return t(TYPE_KEY[type] ?? 'executor.ticket.type.limit');
}

function limitLike(type: string): boolean {
  return type === 'limit' || type === 'stop-limit' || type === 'take-profit-limit';
}

function conditionalType(type: string): boolean {
  return type === 'stop-limit' || type === 'stop-market' || type === 'take-profit-limit' || type === 'take-profit-market';
}

function marketLike(type: string): boolean {
  return type === 'market' || type === 'stop-market' || type === 'take-profit-market' || type === 'trailing-stop';
}

function displayInstrument(symbol: string): string {
  // 目录 ticker 可能带市场键前缀（spot:ETH/BTC、binance:spot:BTC/USDT），显示时只留品种。
  return symbol.replace(/^(?:[a-z][a-z0-9-]*(?::|\.))+/, '');
}

function numeric(value: string): number | undefined {
  if (value === '') return undefined;
  const parsed = Number(value.replaceAll(',', ''));
  return Number.isFinite(parsed) ? parsed : undefined;
}

function finiteNumber(value: number | undefined): number | undefined {
  return value !== undefined && Number.isFinite(value) ? value : undefined;
}

/** `0.01` → 2、`0.1` → 1、`1` → 0；只用于把行情价写成票据口径的字符串。 */
function decimalsOf(tick: number): number {
  if (!Number.isFinite(tick) || tick <= 0) return 2;
  const text = String(tick);
  const dot = text.indexOf('.');
  return dot < 0 ? 0 : Math.min(8, text.length - dot - 1);
}

/** 行情价按最小价格变动对齐；不按 tick 落到整数位会被执行器当非法价格。 */
function priceAtTick(value: number, tick: number): string {
  const decimals = decimalsOf(tick);
  if (!Number.isFinite(tick) || tick <= 0) return value.toFixed(decimals);
  return (Math.round(value / tick) * tick).toFixed(decimals);
}

/** 数量步进规则：最小申报量、一次加/减多少、是否按「最小值 + n×步长」对齐。 */
interface QuantityStep {
  readonly min: number;
  readonly step: number;
  readonly grid: boolean;
}

/**
 * 股票类票据的数量步进；币/计价单位的票据没有整手概念，返回 undefined（不画 -/+）。
 *
 * A 股走 `ashareQuantityRuleOf`（主板 100 股整手、科创板 200 股起 1 股递增）；
 * 其余股票/ETF 按 `lotSize`（美股 1 股、港股 100 股）。
 */
function quantityStepOf(model: TicketModel, instrument: string): QuantityStep | undefined {
  if (model.quantityUnit !== 'lot' && model.quantityUnit !== 'share') return undefined;
  const rule = ashareQuantityRuleOf(model, instrument);
  if (rule !== undefined) return { min: rule.minQty, step: rule.stepSize, grid: true };
  const step = model.lotSize > 0 ? model.lotSize : 1;
  return { min: step, step, grid: false };
}

function currencyMark(unit: string): string {
  if (unit === 'USDT' || unit === 'USDC' || unit === 'USD') return '$';
  if (unit === 'HKD') return 'HK$';
  if (unit === 'CNY') return '¥';
  return unit;
}

/** A 股涨跌停按板块：主板 10%、创业板/科创板 20%、北交所 30%。 */
function priceLimitPctOf(model: TicketModel, instrument: string): { readonly up: number; readonly down: number } | undefined {
  if (model.priceLimitPct === undefined) return undefined;
  if (model.priceUnit !== 'CNY') return model.priceLimitPct;
  const code = displayInstrument(instrument).replace(/\D/g, '').slice(-6);
  if (/^(?:30[01]|68[89])/.test(code)) return { up: 20, down: 20 };
  if (/^(?:4|8|92)/.test(code)) return { up: 30, down: 30 };
  return model.priceLimitPct;
}

function estimatedFeeOf(model: TicketModel, notional: number, side: 'buy' | 'sell'): number | undefined {
  const fee = model.feeSchedule;
  if (fee === undefined || !(notional > 0)) return undefined;
  const commission = Math.max(fee.commissionMin, notional * (fee.commissionBps / 10_000));
  const transfer = notional * ((fee.transferBps ?? 0) / 10_000);
  const stamp = (fee.stampDutyOnSellOnly ?? true) && side === 'buy' ? 0 : notional * ((fee.stampDutyBps ?? 0) / 10_000);
  const handling = notional * ((fee.handlingBps ?? 0) / 10_000);
  const regulatory = notional * ((fee.regulatoryBps ?? 0) / 10_000);
  const total = commission + transfer + stamp + handling + regulatory;
  return Number.isFinite(total) && total > 0 ? total : undefined;
}

function positionWord(t: Translate, kind: TicketModel['kind'], qty: string): string {
  if (kind !== 'perp') return t('executor.ticket.position.hold');
  return Number(qty) < 0 ? t('executor.ticket.position.short') : t('executor.ticket.position.long');
}

/**
 * 数量单位：币本位用标的的 base（BTC/USDT → BTC），股票用手/股，报价单位用计价币。
 * 目录 ticker 可能是 BTC/USDT、BTCUSDT 或带市场前缀，统一只认展示形态。
 */
function unitOf(t: Translate, model: TicketModel, instrument: string): string {
  if (model.kind === 'prediction') return t('executor.ticket.unit.contract');
  if (model.kind === 'fx') {
    const pair = instrument.split(':').at(-1)?.replace(/[/_-]/g, '').toUpperCase() ?? '';
    return /^[A-Z]{6}$/.test(pair) ? pair.slice(0, 3) : t('executor.ticket.unit.base');
  }
  if (model.quantityUnit === 'share') return t('executor.ticket.unit.share');
  if (model.quantityUnit === 'lot') return t('executor.ticket.unit.lot');
  if (model.quantityUnit === 'quote') return model.priceUnit;
  const clean = displayInstrument(instrument);
  const slash = clean.indexOf('/');
  if (slash > 0) return clean.slice(0, slash);
  for (const quote of ['USDT', 'USDC', 'BUSD', 'USD', 'HKD', 'CNY']) {
    if (clean.endsWith(quote) && clean.length > quote.length) return clean.slice(0, -quote.length);
  }
  return t(UNIT_KEY[model.quantityUnit]);
}

function OpenInstrumentButton({ t, instrument, onOpen }: { readonly t: Translate; readonly instrument: string; readonly onOpen?: (instrument: string) => void }): ReactElement | null {
  if (onOpen === undefined) return null;
  const label = t('executor.ticket.openDetail');
  return (
    <button
      className="dsh-invest-ticket-symbol-open"
      type="button"
      data-ticket-open-instrument
      disabled={instrument === ''}
      aria-label={label}
      title={label}
      onClick={() => { onOpen(instrument); }}
    >
      <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.9" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
        <path d="M14 4h6v6M20 4l-9 9" />
        <path d="M19 14v5a1 1 0 0 1-1 1H5a1 1 0 0 1-1-1V6a1 1 0 0 1 1-1h5" />
      </svg>
    </button>
  );
}

export function Ticket(props: TicketProps): ReactElement {
  const { t = LOCAL_TRANSLATE, model, draft, disabled, onChange, onSubmit } = props;
  const [loadedBook, setLoadedBook] = useState<{ readonly key: string; readonly levels: readonly OrderBookLevel[] } | undefined>(undefined);
  const [ticker, setTicker] = useState<TicketTicker | undefined>(undefined);
  const [touched, setTouched] = useState(false);
  const [picking, setPicking] = useState(false);
  const bookKey = `${model.pluginId}:${draft.instrument}`;
  /*
   * loader 的引用每次父级渲染都会变。若把它放进 effect 依赖，页面每次轮询都会
   * 重新拉盘口，失败/空结果时盘口闪一下。这里只按 instrument 变化重拉。
   */
  const loadBookRef = useRef(props.loadBook);
  const subscribeBookRef = useRef(props.subscribeBook);
  const subscribeTickerRef = useRef(props.subscribeTicker);
  /** 订阅一旦推过快照，晚到的 HTTP 首屏不再覆盖它（避免慢请求把实时盘口打回旧值/空）。 */
  const liveBook = useRef(false);
  /** 用户动过的输入框：自动填值只补「没动过且还空着」的格子。 */
  const edited = useRef({ price: false, qty: false });
  const lastInstrument = useRef(draft.instrument);
  if (lastInstrument.current !== draft.instrument) {
    // 切品种连步长/单位都换了，上一只的「用户改过」不该挡住新票的默认值。
    lastInstrument.current = draft.instrument;
    edited.current = { price: false, qty: false };
  }
  const hasLoader = props.loadBook !== undefined;
  const reportedInstrument = useRef<string | undefined>(undefined);
  useEffect(() => {
    if (reportedInstrument.current === draft.instrument) return;
    reportedInstrument.current = draft.instrument;
    props.onInstrumentChange?.(draft.instrument);
  }, [draft.instrument, props.onInstrumentChange]);
  const hasSubscriber = props.subscribeBook !== undefined;
  const hasTickerSubscriber = props.subscribeTicker !== undefined;
  /** 没有市场身份（执行器已不在注册表）就不订盘口：不拿品种名去猜市场。 */
  const bookMarket = props.market === undefined || props.market === '' ? undefined : props.market;
  useEffect(() => { loadBookRef.current = props.loadBook; }, [props.loadBook]);
  useEffect(() => { subscribeBookRef.current = props.subscribeBook; }, [props.subscribeBook]);
  useEffect(() => { subscribeTickerRef.current = props.subscribeTicker; }, [props.subscribeTicker]);
  useEffect(() => {
    const loader = loadBookRef.current;
    liveBook.current = false;
    if (loader === undefined || bookMarket === undefined || draft.instrument === '') { setLoadedBook(undefined); return; }
    let alive = true;
    void loader(model.pluginId, draft.instrument, bookMarket)
      .then((levels) => {
        if (!alive || liveBook.current) return;
        rememberBook(bookKey, draft.instrument, levels);
        setLoadedBook({ key: bookKey, levels });
      })
      .catch(() => { if (alive && !liveBook.current) setLoadedBook({ key: bookKey, levels: [] }); });
    return () => { alive = false; };
  }, [bookKey, model.pluginId, draft.instrument, bookMarket, hasLoader]);
  /*
   * 盘口的后续更新走调用方给的订阅（核心接的是 market 的 `orderbook` 通道，和
   * 详情面板的盘口 tab 同一份上游）。loader 只负责首屏与断线兜底，这里不轮询；
   * 订阅函数身份变化不重建订阅，避免页面每次视图刷新都退订重连。
   */
  useEffect(() => {
    const subscribe = subscribeBookRef.current;
    if (subscribe === undefined || bookMarket === undefined || draft.instrument === '') return undefined;
    let alive = true;
    const off = subscribe(model.pluginId, draft.instrument, bookMarket, (levels) => {
      if (!alive) return;
      liveBook.current = true;
      rememberBook(bookKey, draft.instrument, levels);
      setLoadedBook({ key: bookKey, levels });
    });
    return () => {
      alive = false;
      off();
    };
  }, [bookKey, model.pluginId, draft.instrument, bookMarket, hasSubscriber]);
  useEffect(() => {
    const subscribe = subscribeTickerRef.current;
    if (subscribe === undefined || bookMarket === undefined || draft.instrument === '') {
      setTicker(undefined);
      return undefined;
    }
    let alive = true;
    let off: (() => void) | undefined;
    try {
      off = subscribe(model.pluginId, draft.instrument, bookMarket, (next) => {
        if (alive) setTicker(next);
      });
    } catch {
      setTicker(undefined);
      return undefined;
    }
    return () => {
      alive = false;
      off?.();
    };
  }, [bookKey, model.pluginId, draft.instrument, bookMarket, hasTickerSubscriber]);
  /*
   * `props.book` 是调用方的首帧占位（session-ui 传的是空数组）。空数组不能当成
   * 「盘口就是空的」：那会在第一帧到达前就把空态画出来，而行情明明是通的。
   * 只有 loader/推送给了结果，或者调用方给了非空档位，才算有盘口。
   */
  const suppliedBook = props.book !== undefined && props.book.length > 0 ? props.book : undefined;
  /*
   * 还没选标的（目录/种子都还没到）时，盘口面板已经在场：用同一执行器上一次画过的
   * 快照占位，标题跟着那份快照的标的走 —— 不画「暂无盘口」也不冒充当前标的。
   */
  const fallback = draft.instrument === '' && LAST_BOOK !== undefined && LAST_BOOK.key.startsWith(`${model.pluginId}:`)
    ? LAST_BOOK
    : undefined;
  const book = (loadedBook?.key === bookKey ? loadedBook.levels : undefined) ?? BOOK_CACHE.get(bookKey) ?? suppliedBook ?? fallback?.levels;
  const bookInstrument = fallback !== undefined && book === fallback.levels ? fallback.instrument : draft.instrument;
  /* 有盘口接缝就一直画在那：没标/没市场/没数据只换里面的状态，面板本身不消失。 */
  const hasBookSeam = hasLoader || hasSubscriber || props.book !== undefined;
  const hasMarketRail = hasBookSeam || hasTickerSubscriber;
  const waitingForBook = book === undefined && bookMarket !== undefined && draft.instrument !== '' && (hasLoader || hasSubscriber);
  const bookState = book !== undefined ? 'ready' : waitingForBook ? 'loading' : hasBookSeam ? 'empty' : 'none';
  /*
   * 市价单没有价格输入，但执行器与风控都需要一个参考价（`order.place` 的
   * referencePrice）。取盘口买卖一的中间价：它只用于名义价值与待批单摘要，
   * 成交价仍由执行器/纸面撮合决定。
   */
  const marketReference = (() => {
    if (book === undefined) return undefined;
    let bestAsk: number | undefined;
    let bestBid: number | undefined;
    for (const level of book) {
      const price = numeric(level.price);
      if (price === undefined) continue;
      if (level.side === 'ask') bestAsk = bestAsk === undefined ? price : Math.min(bestAsk, price);
      else bestBid = bestBid === undefined ? price : Math.max(bestBid, price);
    }
    return bestAsk !== undefined && bestBid !== undefined ? (bestAsk + bestBid) / 2 : bestAsk ?? bestBid;
  })();
  /*
   * 自动填值：开盘、换品种、切到限价类订单时，价格与最小数量该已经在框里。
   * 只补空着的格子，用户改过的（edited）不覆盖 —— 行情每跳一次都重写价格会让人
   * 没法在输入框里打字。
   */
  const livePrice = (() => {
    const last = finiteNumber(ticker?.last);
    if (last !== undefined) return last;
    const bid = finiteNumber(ticker?.bid);
    const ask = finiteNumber(ticker?.ask);
    if (bid !== undefined && ask !== undefined) return (bid + ask) / 2;
    return bid ?? ask ?? marketReference;
  })();
  const autoPrice = livePrice === undefined ? '' : priceAtTick(livePrice, model.tickSize);
  const quantity = quantityStepOf(model, draft.instrument);
  /** 这一单有没有价格输入（限价类，或市价类的参考价）。 */
  const hasPriceField = limitLike(draft.type) || (marketLike(draft.type) && draft.type !== 'market');
  useEffect(() => {
    const patch: { price?: string; qty?: string } = {};
    if (hasPriceField && !edited.current.price && draft.price === '' && autoPrice !== '') patch.price = autoPrice;
    if (quantity !== undefined && !edited.current.qty && draft.qty === '') patch.qty = String(quantity.min);
    if (patch.price === undefined && patch.qty === undefined) return;
    onChange({ ...draft, ...patch });
  }, [draft, autoPrice, hasPriceField, quantity?.min, onChange]);
  const input: TicketInput = {
    instrument: draft.instrument,
    side: draft.side,
    type: draft.type,
    qty: draft.qty,
    price: limitLike(draft.type) ? draft.price : undefined,
    ...(marketLike(draft.type) && draft.type !== 'market' ? { referencePrice: draft.price } : {}),
    ...(draft.type === 'market' && marketReference !== undefined ? { referencePrice: String(marketReference) } : {}),
    ...(conditionalType(draft.type) ? { triggerPrice: draft.triggerPrice } : {}),
    ...(draft.type === 'trailing-stop' ? { trailingPercent: draft.trailingPercent } : {}),
    ...(limitLike(draft.type) ? { timeInForce: draft.timeInForce, postOnly: draft.postOnly } : {}),
    ...(draft.tpSlOpen && draft.takeProfit !== '' ? { takeProfit: draft.takeProfit } : {}),
    ...(draft.tpSlOpen && draft.stopLoss !== '' ? { stopLoss: draft.stopLoss } : {}),
  };
  const validation = validateTicket(model, input);
  const generator = props.newActionId ?? (typeof globalThis.crypto?.randomUUID === 'function'
    ? () => globalThis.crypto.randomUUID()
    : undefined);
  /*
   * 市价单没有价格输入，但 order.place 与风控都要一个 referencePrice。盘口还没到
   * 时若允许提交，风控会以 bad-args 拒单（用户只看到「被拒绝」）；宁可不给提交。
   */
  const submitDisabled = disabled === true || !validation.ok || generator === undefined
    || (draft.type === 'market' && marketReference === undefined);
  const unit = unitOf(t, model, draft.instrument);
  const orderValue = limitLike(draft.type)
    ? (numeric(draft.qty) !== undefined && numeric(draft.price) !== undefined ? (numeric(draft.qty)! * numeric(draft.price)!) : undefined)
    : undefined;
  const estimatePrice = limitLike(draft.type) ? numeric(draft.price) : marketReference;
  const estimateQty = numeric(draft.qty);
  const estimatedNotional = estimatePrice !== undefined && estimateQty !== undefined ? estimatePrice * estimateQty : undefined;
  const estimatedFee = estimatedNotional === undefined ? undefined : estimatedFeeOf(model, estimatedNotional, draft.side);
  const availableCash = props.availableCash;
  const sellableQty = props.position !== undefined && props.position.instrument === draft.instrument
    ? props.position.sellable ?? props.position.qty
    : undefined;
  const t1 = model.settlementDays === 1;
  const limitPct = priceLimitPctOf(model, draft.instrument);
  const quickPrice = numeric(draft.price);
  const quickEnabled = (model.kind === 'perp' || model.kind === 'spot') && limitLike(draft.type) && quickPrice !== undefined && quickPrice > 0;
  const quickAmounts = [25, 50, 100, 250] as const;
  function applyQuick(amount: number): void {
    if (quickPrice === undefined || quickPrice <= 0) return;
    const raw = model.quantityUnit === 'quote' ? amount : amount / quickPrice;
    const rounded = Math.floor(raw * 1_000_000) / 1_000_000;
    update({ qty: String(rounded) });
  }

  function update(patch: Partial<TicketDraft>): void {
    setTouched(true);
    onChange({ ...draft, ...patch });
  }

  /** 用户改了价格：之后行情跳价不再覆盖这一格。 */
  function editPrice(next: string): void {
    edited.current.price = true;
    update({ price: next });
  }

  /** 用户改了数量：-/+ 与手输都从这一刻起算「用户自己的值」。 */
  function editQty(next: string): void {
    edited.current.qty = true;
    update({ qty: next });
  }

  /**
   * 数量按步长加减。
   *
   * A 股是「最小申报量 + n×步长」（主板 100/100、科创板 200/1）；其余股票/ETF 按
   * 整手倍数。用户手输的非法中间值先对齐到最近的合法档位，再加减。
   */
  function stepQuantity(direction: 1 | -1): void {
    if (quantity === undefined) return;
    const current = numeric(draft.qty) ?? quantity.min;
    const raw = current + direction * quantity.step;
    const snapped = quantity.grid
      ? quantity.min + Math.round((raw - quantity.min) / quantity.step) * quantity.step
      : Math.round(raw / quantity.step) * quantity.step;
    editQty(String(Math.max(quantity.min, snapped)));
  }

  async function pickSymbol(): Promise<void> {
    if (props.onPickSymbol === undefined || picking) return;
    setPicking(true);
    try {
      const next = await props.onPickSymbol(draft.instrument);
      if (next !== undefined && next !== '') update({ instrument: next });
    } finally {
      setPicking(false);
    }
  }

  function submit(): void {
    if (submitDisabled) return;
    const actionId = generator?.();
    if (actionId === undefined) return;
    const result = ticketActionCall(model, input, actionId);
    if (result.ok) onSubmit(result.call);
  }

  return (
    <div className="dsh-invest-ticket" data-ticket data-ticket-kind={model.kind} data-book={bookState} data-side={draft.side}>
      <div className="dsh-invest-ticket-layout">
        <form className="dsh-invest-ticket-form" onSubmit={(event) => { event.preventDefault(); submit(); }}>
          <div className="dsh-invest-ticket-symbol">
            <div className="dsh-invest-ticket-symbol-row">
            {props.onPickSymbol === undefined ? (
              <label className="dsh-invest-ticket-symbol-trigger">
                <span className="dsh-invest-ticket-symbol-venue" aria-hidden="true">{glyphOf(model.pluginId)}</span>
                {model.instruments.length === 0 ? (
                  <input
                    className="dsh-invest-ticket-symbol-input"
                    data-ticket-instrument
                    aria-label={t('executor.ticket.symbol')}
                    value={draft.instrument}
                    placeholder={t('executor.ticket.symbolPlaceholder')}
                    onChange={(event) => update({ instrument: event.target.value })}
                  />
                ) : (
                  <select
                    className="dsh-invest-ticket-symbol-input"
                    data-ticket-instrument
                    aria-label={t('executor.ticket.symbol')}
                    value={draft.instrument}
                    onChange={(event) => update({ instrument: event.target.value })}
                  >
                    {model.instruments.map((instrument) => (
                      <option key={instrument.symbol} value={instrument.symbol}>{instrument.label ?? instrument.symbol}</option>
                    ))}
                  </select>
                )}
                {model.instruments.length === 0 ? null : (
                  <svg className="dsh-invest-ticket-symbol-chevron" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" aria-hidden="true"><path d="m6 9 6 6 6-6" /></svg>
                )}
              </label>
            ) : (
              <button
                className="dsh-invest-ticket-symbol-trigger dsh-invest-ticket-symbol-picker"
                type="button"
                data-ticket-instrument-picker
                aria-haspopup="dialog"
                aria-busy={picking}
                aria-label={t('executor.ticket.pickSymbolLabel', { symbol: draft.instrument === '' ? t('executor.ticket.notPicked') : displayInstrument(draft.instrument) })}
                disabled={picking}
                onClick={() => { void pickSymbol(); }}
              >
                <span className="dsh-invest-ticket-symbol-venue" aria-hidden="true">{glyphOf(model.pluginId)}</span>
                <span className="dsh-invest-ticket-symbol-picked">{draft.instrument === '' ? t('executor.ticket.pickSymbol') : displayInstrument(draft.instrument)}</span>
                <svg className="dsh-invest-ticket-symbol-chevron" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" aria-hidden="true"><path d="m6 9 6 6 6-6" /></svg>
              </button>
            )}
              <OpenInstrumentButton t={t} instrument={draft.instrument} {...(props.onOpenInstrument === undefined ? {} : { onOpen: props.onOpenInstrument })} />
            </div>
            <div className="dsh-invest-ticket-product">
              <span className="dsh-invest-ticket-product-badge">{kindLabel(t, model.kind)}</span>
              <span>{t('executor.ticket.settlement', { mode: model.mode === 'live' ? t('executor.ticket.mode.live') : model.mode === 'testnet' ? t('executor.ticket.mode.testnet') : t('executor.ticket.mode.paper'), unit: model.priceUnit })}</span>
              {model.priceLimit === undefined ? null : <span>{t('executor.ticket.priceLimit', { up: model.priceLimit.up, down: model.priceLimit.down })}</span>}
              {limitPct === undefined ? null : <span>{t('executor.ticket.priceLimitPct', { pct: String(limitPct.up) })}</span>}
              {t1 ? <span>{t('executor.ticket.t1')}</span> : null}
            </div>
          </div>
          <div className="dsh-invest-ticket-type" role="group" aria-label={t('executor.ticket.orderType')} data-ticket-type={draft.type}>
            {model.orderTypes.map((type) => (
              <button
                key={type}
                className="dsh-invest-ticket-type-option"
                type="button"
                data-ticket-type-option={type}
                aria-pressed={draft.type === type}
                onClick={() => update({ type })}
              >
                {typeWord(t, type)}
              </button>
            ))}
          </div>
          <div className="dsh-invest-ticket-side" role="group" aria-label={t('executor.ticket.side')}>
            <button className="dsh-invest-ticket-side-buy" type="button" data-ticket-side-buy aria-pressed={draft.side === 'buy'} onClick={() => update({ side: 'buy' })}>
              {sideWord(t, model.kind, 'buy')}
            </button>
            <button className="dsh-invest-ticket-side-sell" type="button" data-ticket-side-sell aria-pressed={draft.side === 'sell'} onClick={() => update({ side: 'sell' })}>
              {sideWord(t, model.kind, 'sell')}
            </button>
          </div>
          {limitLike(draft.type) || (marketLike(draft.type) && draft.type !== 'market') ? (
            <label className="dsh-invest-ticket-price">
              <span className="dsh-invest-ticket-price-label">{limitLike(draft.type) ? t('executor.ticket.limitPrice') : t('executor.ticket.referencePrice')}</span>
              <input data-ticket-price inputMode="decimal" value={draft.price} aria-label={t('executor.ticket.price')} onChange={(event) => editPrice(event.target.value)} />
              <span className="dsh-invest-ticket-price-unit">{model.priceUnit}</span>
            </label>
          ) : null}
          {conditionalType(draft.type) ? (
            <label className="dsh-invest-ticket-price">
              <span className="dsh-invest-ticket-price-label">{t('executor.ticket.triggerPrice')}</span>
              <input data-ticket-trigger inputMode="decimal" value={draft.triggerPrice} aria-label={t('executor.ticket.triggerPrice')} onChange={(event) => update({ triggerPrice: event.target.value })} />
              <span className="dsh-invest-ticket-price-unit">{model.priceUnit}</span>
            </label>
          ) : null}
          {draft.type === 'trailing-stop' ? (
            <label className="dsh-invest-ticket-price">
              <span className="dsh-invest-ticket-price-label">{t('executor.ticket.trailingPercent')}</span>
              <input data-ticket-trailing inputMode="decimal" value={draft.trailingPercent} aria-label={t('executor.ticket.trailingPercent')} onChange={(event) => update({ trailingPercent: event.target.value })} />
              <span className="dsh-invest-ticket-price-unit">%</span>
            </label>
          ) : null}
          <label className="dsh-invest-ticket-size">
            <span className="dsh-invest-ticket-size-top">
              <span className="dsh-invest-ticket-size-label">{t('executor.ticket.qty')}</span>
            </span>
            <span className="dsh-invest-ticket-size-input">
              {quantity === undefined ? null : (
                <button
                  className="dsh-invest-ticket-size-step"
                  type="button"
                  data-ticket-qty-dec
                  aria-label={t('executor.ticket.qtyDecrease')}
                  disabled={numeric(draft.qty) === undefined || numeric(draft.qty)! <= quantity.min}
                  onClick={() => { stepQuantity(-1); }}
                >−</button>
              )}
              <input data-ticket-qty inputMode="decimal" value={draft.qty} aria-label={t('executor.ticket.qty')} onChange={(event) => editQty(event.target.value)} />
              {quantity === undefined ? null : (
                <button
                  className="dsh-invest-ticket-size-step"
                  type="button"
                  data-ticket-qty-inc
                  aria-label={t('executor.ticket.qtyIncrease')}
                  onClick={() => { stepQuantity(1); }}
                >+</button>
              )}
              <span data-ticket-unit>{unit}</span>
            </span>
            <span className="dsh-invest-ticket-size-sub">
              {orderValue === undefined ? null : <span data-ticket-value>{t('executor.ticket.orderValue', { value: orderValue.toLocaleString(numberLocale(t), { maximumFractionDigits: 2 }), unit: model.priceUnit })}</span>}
              <span>{(() => {
                const rule = ashareQuantityRuleOf(model, draft.instrument);
                if (rule !== undefined) return t('executor.ticket.quantityRule', { min: String(rule.minQty), step: String(rule.stepSize) });
                return model.kind === 'hk' || model.kind === 'ashare'
                  ? t('executor.ticket.lotSize', { size: model.lotSize })
                  : t('executor.ticket.tickSize', { tick: model.tickSize, unit: model.priceUnit });
              })()}</span>
            </span>
            {quickEnabled ? (
              <span className="dsh-invest-ticket-quick" data-ticket-quick>
                {quickAmounts.map((amount) => (
                  <button key={amount} type="button" onClick={() => applyQuick(amount)}>{currencyMark(model.priceUnit)}{amount}</button>
                ))}
              </span>
            ) : null}
          </label>
          <div className="dsh-invest-ticket-tpsl" data-tpsl>
            <button
              className="dsh-invest-ticket-tpsl-head"
              type="button"
              role="switch"
              data-ticket-tpsl-toggle
              aria-checked={draft.tpSlOpen}
              disabled={!model.supportsTpSl}
              onClick={() => update({ tpSlOpen: !draft.tpSlOpen })}
            >
              <span className="dsh-invest-ticket-tpsl-title">{t('executor.ticket.tpSl')}</span>
              <span className="dsh-invest-ticket-tpsl-state">{model.supportsTpSl ? (draft.tpSlOpen ? t('executor.ticket.tpSlOn') : t('executor.ticket.tpSlOff')) : t('executor.ticket.tpSlUnsupported')}</span>
              <span className="dsh-invest-ticket-switch" aria-hidden="true"><i /></span>
            </button>
            {draft.tpSlOpen && model.supportsTpSl ? (
              <div className="dsh-invest-ticket-tpsl-panel">
                <div className="dsh-invest-ticket-tpsl-note">{t('executor.ticket.tpSlNote')}</div>
                <div className="dsh-invest-ticket-tpsl-fields">
                  <label className="dsh-invest-ticket-tpsl-field">
                    <span>{t('executor.ticket.takeProfit')}</span>
                    <input data-ticket-tp inputMode="decimal" value={draft.takeProfit} aria-label={t('executor.ticket.takeProfitPrice')} onChange={(event) => update({ takeProfit: event.target.value })} />
                    <span className="dsh-invest-ticket-tpsl-unit">{model.priceUnit}</span>
                  </label>
                  <label className="dsh-invest-ticket-tpsl-field">
                    <span>{t('executor.ticket.stopLoss')}</span>
                    <input data-ticket-sl inputMode="decimal" value={draft.stopLoss} aria-label={t('executor.ticket.stopLossPrice')} onChange={(event) => update({ stopLoss: event.target.value })} />
                    <span className="dsh-invest-ticket-tpsl-unit">{model.priceUnit}</span>
                  </label>
                </div>
              </div>
            ) : null}
          </div>
          {limitLike(draft.type) && model.timeInForces.length > 1 ? (
            <label className="dsh-invest-ticket-price">
              <span className="dsh-invest-ticket-price-label">{t('executor.ticket.timeInForce')}</span>
              <select data-ticket-tif className="dsh-invest-ticket-symbol-input" value={draft.timeInForce} aria-label={t('executor.ticket.timeInForce')} onChange={(event) => update({ timeInForce: event.target.value as TicketModel['timeInForces'][number] })}>
                {model.timeInForces.map((value) => <option key={value} value={value}>{t(`executor.ticket.tif.${value}`)}</option>)}
              </select>
            </label>
          ) : null}
          {draft.type === 'limit' && model.postOnly ? (
            <button
              className="dsh-invest-ticket-option"
              type="button"
              role="switch"
              data-ticket-post-only
              aria-checked={draft.postOnly}
              onClick={() => update({ postOnly: !draft.postOnly })}
            >
              <span className="dsh-invest-ticket-option-title">{t('executor.ticket.postOnly')}</span>
              <span className="dsh-invest-ticket-option-key">postOnly</span>
              <span className="dsh-invest-ticket-switch" aria-hidden="true"><i /></span>
            </button>
          ) : null}
          {model.supportsReduceOnly ? (
            <button
              className="dsh-invest-ticket-option"
              type="button"
              role="switch"
              data-ticket-reduce-only
              aria-checked={draft.reduceOnly}
              onClick={() => update({ reduceOnly: !draft.reduceOnly })}
            >
              <span className="dsh-invest-ticket-option-title">{t('executor.ticket.reduceOnly')}</span>
              <span className="dsh-invest-ticket-option-key">reduceOnly</span>
              <span className="dsh-invest-ticket-switch" aria-hidden="true"><i /></span>
            </button>
          ) : null}
          <div className="dsh-invest-ticket-footer">
            <div className="dsh-invest-ticket-summary" data-ticket-summary>
              <span className="dsh-invest-ticket-summary-key">{t('executor.ticket.orderValueLabel')}</span>
              <span className="dsh-invest-ticket-summary-value">{marketLike(draft.type) ? t('executor.ticket.marketValue') : orderValue === undefined ? '—' : `${orderValue.toLocaleString(numberLocale(t), { maximumFractionDigits: 2 })} ${model.priceUnit}`}</span>
              <span className="dsh-invest-ticket-summary-key">{t('executor.ticket.currentPosition')}</span>
              <span className="dsh-invest-ticket-summary-value" data-ticket-position>
                {props.position === undefined || props.position.instrument !== draft.instrument
                  ? '—'
                  : `${Number.isFinite(Number(props.position.qty)) ? String(Math.abs(Number(props.position.qty))) : props.position.qty} · ${positionWord(t, model.kind, props.position.qty)}`}
              </span>
              {sellableQty === undefined ? null : (
                <>
                  <span className="dsh-invest-ticket-summary-key">{t('executor.ticket.sellable')}</span>
                  <span className="dsh-invest-ticket-summary-value" data-ticket-sellable>{sellableQty} {unit}</span>
                </>
              )}
              {availableCash === undefined ? null : (
                <>
                  <span className="dsh-invest-ticket-summary-key">{t('executor.ticket.available')}</span>
                  <span className="dsh-invest-ticket-summary-value" data-ticket-available>
                    {Number(availableCash).toLocaleString(numberLocale(t), { maximumFractionDigits: 2 })} {model.priceUnit}
                  </span>
                </>
              )}
              {estimatedFee === undefined ? null : (
                <>
                  <span className="dsh-invest-ticket-summary-key">{t('executor.ticket.commission')}</span>
                  <span className="dsh-invest-ticket-summary-value" data-ticket-fee>
                    {estimatedFee.toLocaleString(numberLocale(t), { maximumFractionDigits: 2 })} {model.priceUnit}
                  </span>
                </>
              )}
              <span className="dsh-invest-ticket-summary-key">{t('executor.ticket.executor')}</span>
              <span className="dsh-invest-ticket-summary-value">{model.pluginId} · {kindLabel(t, model.kind)}</span>
              <span className="dsh-invest-ticket-summary-key">{t('executor.ticket.mode')}</span>
              <span className="dsh-invest-ticket-summary-value">{model.mode === 'live' ? t('executor.ticket.mode.live') : model.mode === 'testnet' ? t('executor.ticket.mode.testnet') : t('executor.ticket.mode.paper')}</span>
            </div>
            {!validation.ok && touched ? (
              <p className="dsh-invest-ticket-error" data-ticket-error role="status">{ERROR_KEY[validation.code] === undefined ? t('executor.ticket.error.fallback') : t(ERROR_KEY[validation.code]!)}</p>
            ) : null}
            <button className="dsh-invest-ticket-submit" data-ticket-submit type="submit" disabled={submitDisabled}>
              {model.kind === 'perp'
                ? (draft.side === 'buy' ? t('executor.ticket.submit.perpBuy') : t('executor.ticket.submit.perpSell'))
                : sideWord(t, model.kind, draft.side)}
              {draft.instrument === '' ? '' : ` ${displayInstrument(draft.instrument)}`}
            </button>
          </div>
        </form>
        {hasMarketRail ? (
          <MarketRail t={t} levels={book ?? []} {...(ticker === undefined ? {} : { ticker })} priceUnit={model.priceUnit} quantityUnit={unit} instrument={bookInstrument} loading={waitingForBook} />
        ) : null}
      </div>
    </div>
  );
}
