/**
 * Binance USDⓈ-M 永续的专属票据。
 *
 * 通用 Ticket 的形状是「标的/方向/类型/数量/价格」；币安合约下单页还多出
 * 开仓/平仓、杠杆/保证金/持仓模式、可用、盘口选价、仓位比例、可开/保证金
 * 与「开多/开空」两个提交口。这些差异属于 provider（见
 * docs/architecture/25-executor-ui-plugin-contract.md §1），所以表单由这里拥有，
 * 只把 `TicketIntent` 交回 session-ui。
 *
 * 币本位反向合约仍走通用 Ticket：它的数量单位是「张」，价格口径也不同。
 *
 * @module dsh-invest-provider-binance/client/perp-ticket
 */

import { useEffect, useMemo, useRef, useState, type ReactElement } from 'react';
import {
  createOrderFormDraft,
  LOCAL_TRANSLATE,
  numberLocale,
  orderFormCall,
  orderFormEntries,
  orderFormEntryOf,
  orderFormValidation,
  quantityAtStep,
  resolveSymbolIdentity,
  symbolIdentityOptionLabel,
  useOrderFormPreview,
  type OrderFormDraft,
  type OrderType as TicketOrderType,
} from 'dsh-invest-executor-ticket';
import {
  useOrderBookFeed,
  type TicketFundingRate,
  type TicketMarkPrice,
  type TicketTicker,
  type TicketUiProps,
} from 'dsh-invest-executor-ui';
import { BinancePerpBook } from './perp-book.tsx';
import { ensureBinancePerpStyles } from './perp-ticket-styles.ts';
import { PREMIUM_SCENE, premiumData, premiumFactsOf, premiumTickerOf, subscribePremiumData, type PremiumFacts } from './premium-data.ts';

type OrderType = Extract<TicketOrderType,
  'limit' | 'market' | 'stop-limit' | 'stop-market' | 'take-profit-limit' | 'take-profit-market' | 'trailing-stop'>;

type Side = 'buy' | 'sell';

/** 币安 USDT 永续的杠杆档位；1–125，与 order.place 的 leverage 校验一致。 */
const LEVERAGES = [1, 2, 3, 5, 10, 20, 25, 50, 75, 100, 125] as const;

interface Copy {
  readonly open: string;
  readonly close: string;
  readonly openLong: string;
  readonly openShort: string;
  readonly closeLong: string;
  readonly closeShort: string;
  readonly amount: string;
  readonly unit: string;
  readonly size: string;
  readonly positionMode: string;
  readonly marginMode: string;
  readonly mid: string;
  readonly opposite: string;
  readonly min: string;
  readonly step: string;
  readonly orderQty: string;
  readonly cashInfo: string;
  readonly liveInfo: string;
  readonly estimate: string;
  readonly makerHint: string;
  readonly sizeHint: string;
  readonly rate: string;
  readonly countdown: string;
  readonly qty: string;
  readonly available: string;
  readonly equity: string;
  readonly unread: string;
  readonly postOnly: string;
  readonly margin: string;
  readonly maxOpen: string;
  readonly maxClose: string;
  readonly perpBadge: string;
  readonly cross: string;
  readonly isolated: string;
  readonly oneWay: string;
  readonly hedge: string;
  readonly change24h: string;
  readonly orderTypeInfo: string;
  readonly transferNotice: string;
  readonly typeHelp: Readonly<Record<OrderType, string>>;
  readonly emptyPosition: string;
  readonly exceedsPosition: string;
  readonly types: Readonly<Record<OrderType, string>>;
}

const ZH: Copy = {
  open: '开仓',
  close: '平仓',
  openLong: '开多',
  openShort: '开空',
  closeLong: '平多',
  closeShort: '平空',
  amount: '订单金额',
  unit: '数量单位',
  size: '仓位比例',
  positionMode: '持仓模式',
  marginMode: '保证金模式',
  mid: '中间价',
  opposite: '对手价',
  min: '最少',
  step: '步长',
  orderQty: '委托数量',
  cashInfo: '资金说明',
  liveInfo: '余额由交易账户同步。请在交易所管理资金。',
  estimate: '可开金额按余额和杠杆估算，未计手续费。',
  makerHint: '仅挂单，若会立即成交则取消。',
  sizeHint: '按数量步长向下取整',
  rate: '资金费率',
  countdown: '下次结算',
  qty: '数量',
  available: '可用',
  equity: '权益',
  unread: '尚未读到',
  postOnly: '只挂单',
  margin: '预估保证金',
  maxOpen: '预估可开',
  maxClose: '可平',
  perpBadge: '永续',
  cross: '全仓',
  isolated: '逐仓',
  oneWay: '单向',
  hedge: '双向',
  change24h: '24h',
  orderTypeInfo: '订单类型说明',
  transferNotice: '模拟账户的初始资金在创建会话时设置。',
  typeHelp: {
    limit: '指定委托价格，可点选盘口填价。限价单可能立即成交，也可能等待成交。',
    market: '按市场可用价格成交，最终价格可能与最新价不同。',
    'stop-limit': '涨至触发价时提交买入限价单，跌至触发价时提交卖出限价单。',
    'stop-market': '涨至触发价时提交买入市价单，跌至触发价时提交卖出市价单。',
    'take-profit-limit': '跌至触发价时提交买入限价单，涨至触发价时提交卖出限价单。',
    'take-profit-market': '跌至触发价时提交买入市价单，涨至触发价时提交卖出市价单。',
    'trailing-stop': '买入跟踪低点反弹，卖出跟踪高点回撤。填写百分比，如 1 代表 1%。',
  },
  emptyPosition: '当前没有可平的仓位',
  exceedsPosition: '数量超过当前仓位',
  types: {
    limit: '限价单',
    market: '市价单',
    'stop-limit': '止损限价',
    'stop-market': '止损市价',
    'take-profit-limit': '止盈限价',
    'take-profit-market': '止盈市价',
    'trailing-stop': '追踪止损',
  },
};

const EN: Copy = {
  open: 'Open',
  close: 'Close',
  openLong: 'Long',
  openShort: 'Short',
  closeLong: 'Close long',
  closeShort: 'Close short',
  amount: 'Order value',
  unit: 'Quantity unit',
  size: 'Order size',
  positionMode: 'Position mode',
  marginMode: 'Margin mode',
  mid: 'Mid',
  opposite: 'Opposite',
  min: 'Min',
  step: 'Step',
  orderQty: 'Order qty',
  cashInfo: 'Balance details',
  liveInfo: 'Balance is synced from your trading account. Manage funds at the exchange.',
  estimate: 'The estimate uses balance and leverage before fees.',
  makerHint: 'Only add liquidity. Cancel if the order would fill immediately.',
  sizeHint: 'Rounded down to the quantity step',
  rate: 'Funding rate',
  countdown: 'Next funding',
  qty: 'Quantity',
  available: 'Available',
  equity: 'Equity',
  unread: 'Not loaded',
  postOnly: 'Post only',
  margin: 'Est. margin',
  maxOpen: 'Est. max',
  maxClose: 'Max close',
  perpBadge: 'Perp',
  cross: 'Cross',
  isolated: 'Isolated',
  oneWay: 'One-way',
  hedge: 'Hedge',
  change24h: '24h',
  orderTypeInfo: 'Order type help',
  transferNotice: 'Available funds are set when the session is created. For paper, create a new session to change the initial cash.',
  typeHelp: {
    limit: 'Set your limit or pick a book price. The order may fill immediately or rest in the book.',
    market: 'Fills at available prices. The final price can differ from the last trade.',
    'stop-limit': 'Buy at or above the trigger, sell at or below it. Sends a limit order.',
    'stop-market': 'Buy at or above the trigger, sell at or below it. Sends a market order.',
    'take-profit-limit': 'Buy at or below the trigger, sell at or above it. Sends a limit order.',
    'take-profit-market': 'Buy at or below the trigger, sell at or above it. Sends a market order.',
    'trailing-stop': 'Trailing stop: trigger after the price retraces the given percentage.',
  },
  emptyPosition: 'No position to close',
  exceedsPosition: 'Quantity exceeds the position',
  types: {
    limit: 'Limit',
    market: 'Market',
    'stop-limit': 'Stop-limit',
    'stop-market': 'Stop-market',
    'take-profit-limit': 'TP limit',
    'take-profit-market': 'TP market',
    'trailing-stop': 'Trailing stop',
  },
};

const ERROR_KEY: Readonly<Record<string, string>> = {
  'missing-instrument': 'executor.ticket.error.missingInstrument',
  'unsupported-type': 'executor.ticket.error.unsupportedType',
  'bad-qty': 'executor.ticket.error.badQty',
  'qty-invalid': 'executor.ticket.error.badQty',
  'price-invalid': 'executor.ticket.error.badPrice',
  'insufficient-funds': 'executor.ticket.issue.insufficientFunds',
  'order-lot-size': 'executor.ticket.error.lotSize',
  'order-too-small': 'executor.ticket.error.tooSmall',
  'min-notional': 'executor.ticket.error.minNotional',
  'missing-price': 'executor.ticket.error.missingPrice',
  'bad-price': 'executor.ticket.error.badPrice',
  'missing-trigger': 'executor.ticket.error.missingTrigger',
  'bad-trigger': 'executor.ticket.error.badTrigger',
  'bad-trailing': 'executor.ticket.error.badTrailing',
  'unsupported-tif': 'executor.ticket.error.unsupportedTif',
  'post-only-not-supported': 'executor.ticket.error.postOnlyNotSupported',
  'post-only-requires-limit': 'executor.ticket.error.postOnlyRequiresLimit',
  'price-limit-exceeded': 'executor.ticket.error.priceLimit',
  'missing-reference': 'executor.ticket.error.missingReference',
  'bad-leverage': 'executor.ticket.error.badLeverage',
  'bad-tp-sl': 'executor.ticket.error.badTpSl',
  'tp-sl-not-supported': 'executor.ticket.error.tpSlNotSupported',
};

const ERROR_FALLBACK: Readonly<Record<string, string>> = {
  'missing-instrument': '请选择标的',
  'unsupported-type': '这个执行器不支持该订单类型',
  'bad-qty': '数量格式不对',
  'order-lot-size': '数量不符合整手规则',
  'order-too-small': '数量低于最小下单量',
  'min-notional': '低于最小名义金额',
  'missing-price': '请输入价格',
  'bad-price': '价格无效',
  'missing-trigger': '请输入触发价',
  'bad-trigger': '触发价格式不对',
  'bad-trailing': '追踪比例需在 0–20% 之间',
  'unsupported-tif': '这个执行器不支持该生效时间',
  'post-only-not-supported': '这个执行器不支持只做 maker',
  'post-only-requires-limit': '只做 maker 只适用于限价类订单',
  'price-limit-exceeded': '价格超出涨跌停',
  'missing-reference': '缺少参考价',
  'bad-leverage': '杠杆无效',
  'bad-tp-sl': '止盈止损价格无效',
  'tp-sl-not-supported': '该品种不支持止盈止损',
  'quote-needs-price': '请先填写价格或等盘口到达',
  'exceeds-position': '数量超过当前仓位',
  fallback: '请检查输入',
};

function copyOf(t: TicketUiProps['t']): Copy {
  return t?.locale === 'en' ? EN : ZH;
}

function errorText(t: TicketUiProps['t'], code: string): string {
  const key = ERROR_KEY[code];
  const fromCore = key === undefined ? undefined : t?.(key);
  if (fromCore !== undefined && fromCore !== key) return fromCore;
  return ERROR_FALLBACK[code] ?? ERROR_FALLBACK['fallback']!;
}

function numeric(value: string | null | undefined): number | undefined {
  if (value === null || value === undefined || value === '') return undefined;
  const parsed = Number(value.replaceAll(',', ''));
  return Number.isFinite(parsed) ? parsed : undefined;
}

function displayInstrument(symbol: string): string {
  return symbol.replace(/^(?:[a-z][a-z0-9-]*(?::|\.))+/, '');
}

function baseOf(instrument: string, fallback: string): string {
  const clean = displayInstrument(instrument);
  const slash = clean.indexOf('/');
  if (slash > 0) return clean.slice(0, slash);
  const dash = clean.indexOf('-');
  if (dash > 0) return clean.slice(0, dash);
  for (const quote of ['USDT', 'USDC', 'BUSD', 'USD', 'BTC', 'ETH']) {
    if (clean.endsWith(quote) && clean.length > quote.length) return clean.slice(0, -quote.length);
  }
  return fallback;
}

/** 数量最多留 8 位小数；不能走 String(Number(...))，2e-8 会被十进制校验拒掉。 */
function decimalText(value: number, digits = 8): string {
  if (!Number.isFinite(value) || value <= 0) return '';
  const fixed = value.toFixed(digits);
  return fixed.includes('.') ? fixed.replace(/0+$/u, '').replace(/\.$/u, '') : fixed;
}

function formatNumber(value: number | undefined, t: TicketUiProps['t'], digits = 2): string {
  if (value === undefined || !Number.isFinite(value)) return '—';
  return value.toLocaleString(numberLocale(t), { maximumFractionDigits: digits });
}

function modeLabel(mode: string, t: TicketUiProps['t']): string {
  if (mode === 'live') return t?.('executor.ticket.mode.live') ?? '实盘';
  if (mode === 'testnet') return t?.('executor.ticket.mode.testnet') ?? '测试网';
  return t?.('executor.ticket.mode.paper') ?? '模拟';
}

function positiveQty(props: TicketUiProps, instrument: string): number | undefined {
  if (props.position === undefined || props.position.instrument !== instrument) return undefined;
  const qty = numeric(props.position.qty);
  return qty === undefined ? undefined : qty;
}

function OpenDetailButton({ t, instrument, onOpen }: { readonly t: TicketUiProps['t']; readonly instrument: string; readonly onOpen?: (instrument: string) => void }): ReactElement | null {
  if (onOpen === undefined) return null;
  const label = t?.('executor.ticket.openDetail') ?? '打开标的详情';
  return (
    <button
      className="dsh-invest-binance-perp-open"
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

export function BinancePerpTicket(props: TicketUiProps): ReactElement {
  if (typeof document !== 'undefined') ensureBinancePerpStyles(document);
  const t = props.t ?? LOCAL_TRANSLATE;
  const copy = copyOf(t);
  const form = props.form;
  const entries = orderFormEntries(form).filter(entry => Object.hasOwn(copy.types, entry.type));
  const [draft, setDraft] = useState<OrderFormDraft>(() => {
    const base = createOrderFormDraft(form);
    const seed = props.seed;
    if (seed === undefined) return { ...base, instrument: props.instruments[0]?.symbol ?? '' };
    const available = entries.map((entry) => entry.type);
    const type = available.includes(seed.type) ? seed.type : base.type;
    const entry = orderFormEntryOf(form, type);
    const tifs = entry?.timeInForces ?? ['GTC'];
    return {
      ...base,
      // 目录还没到时也要认持仓种子。
      instrument: seed.instrument === '' || props.instruments.length === 0 || props.instruments.some((entry) => entry.symbol === seed.instrument)
        ? seed.instrument
        : base.instrument,
      side: seed.side,
      type,
      qty: seed.qty,
      price: seed.price ?? base.price,
      timeInForce: tifs.includes('GTC') ? 'GTC' : tifs[0]!,
      reduceOnly: seed.reduceOnly === true,
    };
  });
  const activeEntry = orderFormEntryOf(form, draft.type);
  const orderType = draft.type as OrderType;
  const fields = new Set(activeEntry?.fields ?? []);
  const hasPrice = fields.has('price');
  const timeInForces = activeEntry?.timeInForces ?? ['GTC'];
  // 合约页默认按 USDT 报数量；持仓种子里的数量是规范单位（币），不能按显示单位解释。
  const [unit, setUnit] = useState<'coin' | 'quote'>(props.seed !== undefined ? 'coin' : 'quote');
  const [picking, setPicking] = useState(false);
  const [touched, setTouched] = useState(false);
  const [closeMode, setCloseMode] = useState(props.seed?.reduceOnly === true);
  const [ticker, setTicker] = useState<TicketTicker | undefined>(undefined);
  const [mark, setMark] = useState<number | undefined>(undefined);
  const [funding, setFunding] = useState<TicketFundingRate | undefined>(undefined);
  const [lastTone, setLastTone] = useState<'up' | 'down' | 'flat'>('flat');
  const [premium, setPremium] = useState<PremiumFacts | undefined>(undefined);
  const [premiumApi, setPremiumApi] = useState(() => premiumData());
  const priceEdited = useRef(false);

  const venue = props.action.pluginId;
  const market = props.executor.marketType ?? '';
  const reportedInstrument = useRef<string | undefined>(undefined);
  useEffect(() => {
    if (reportedInstrument.current === draft.instrument) return;
    reportedInstrument.current = draft.instrument;
    props.onInstrumentChange?.(draft.instrument);
  }, [draft.instrument, props.onInstrumentChange]);

  const lastInstrument = useRef(draft.instrument);
  useEffect(() => {
    if (lastInstrument.current === draft.instrument) return;
    lastInstrument.current = draft.instrument;
    priceEdited.current = false;
    setTouched(false);
    setDraft((current) => ({
      ...current,
      qty: '', price: '', triggerPrice: '', trailingPercent: '',
    }));
  }, [draft.instrument]);

  const tickerSub = useRef(props.subscribeTicker);
  const markSub = useRef(props.subscribeMarkPrice);
  const fundingSub = useRef(props.subscribeFundingRate);
  const previousLast = useRef<number | undefined>(undefined);
  useEffect(() => { tickerSub.current = props.subscribeTicker; }, [props.subscribeTicker]);
  useEffect(() => { markSub.current = props.subscribeMarkPrice; }, [props.subscribeMarkPrice]);
  useEffect(() => { fundingSub.current = props.subscribeFundingRate; }, [props.subscribeFundingRate]);
  useEffect(() => {
    setTicker(undefined);
    setMark(undefined);
    setFunding(undefined);
    setLastTone('flat');
    previousLast.current = undefined;
    if (draft.instrument === '' || market === '') return undefined;
    const offTicker = tickerSub.current?.(venue, draft.instrument, market, (tick) => {
      if (tick.last !== undefined) {
        const previous = previousLast.current;
        previousLast.current = tick.last;
        if (previous !== undefined && tick.last !== previous) setLastTone(tick.last > previous ? 'up' : 'down');
      }
      setTicker(tick);
    });
    const offMark = markSub.current?.(venue, draft.instrument, market, (price: TicketMarkPrice) => {
      setMark(price.markPrice);
    });
    const offFunding = fundingSub.current?.(venue, draft.instrument, market, (rate: TicketFundingRate) => {
      setFunding(rate);
    });
    return () => {
      offTicker?.();
      offMark?.();
      offFunding?.();
    };
  }, [draft.instrument, market, venue]);

  /*
   * 期货 WS 的 markPrice/ticker 频道在部分网络没有帧；provider 自己的 dataset 走
   * 宿主 2s 轮询 REST，页面仍是一条推送。两个来源都保留：dataset 先到就用它。
   */
  useEffect(() => subscribePremiumData(() => { setPremiumApi(premiumData()); }), []);
  useEffect(() => {
    setPremium(undefined);
    const scene = premiumApi;
    const ticker = premiumTickerOf(draft.instrument);
    if (scene === undefined || ticker === '') return undefined;
    try {
      return scene.subscribe(PREMIUM_SCENE, { ticker }, (event) => {
        const payload = premiumFactsOf(event.data);
        if (payload !== undefined) setPremium(payload);
      });
    } catch {
      return undefined;
    }
  }, [draft.instrument, premiumApi]);
  const previousPremiumLast = useRef<number | undefined>(undefined);
  useEffect(() => {
    const last = premium?.last;
    if (last === undefined) return;
    const previous = previousPremiumLast.current;
    previousPremiumLast.current = last;
    if (previous !== undefined && last !== previous) setLastTone(last > previous ? 'up' : 'down');
  }, [premium?.last]);

  const hasSeam = props.loadBook !== undefined || props.subscribeBook !== undefined || props.book !== undefined;
  const book = useOrderBookFeed({
    venue,
    instrument: draft.instrument,
    market,
    ...(props.book === undefined ? {} : { book: props.book }),
    ...(props.loadBook === undefined ? {} : { loadBook: props.loadBook }),
    ...(props.subscribeBook === undefined ? {} : { subscribeBook: props.subscribeBook }),
  });
  const bookState = book.levels.length > 0 ? 'ready' : book.loading ? 'loading' : hasSeam ? 'empty' : 'none';

  const best = useMemo(() => {
    let bid: number | undefined;
    let ask: number | undefined;
    for (const level of book.levels) {
      const price = numeric(level.price);
      if (price === undefined) continue;
      if (level.side === 'ask') ask = ask === undefined ? price : Math.min(ask, price);
      else bid = bid === undefined ? price : Math.max(bid, price);
    }
    return { bid, ask, mid: bid !== undefined && ask !== undefined ? (bid + ask) / 2 : ask ?? bid };
  }, [book.levels]);

  const referencePrice = hasPrice ? numeric(draft.price) : premium?.last ?? ticker?.last ?? best.mid;
  const baseUnit = baseOf(draft.instrument, '');
  const coinUnit = baseUnit === '' ? (unit === 'quote' ? '' : form.currency) : baseUnit;
  const quoteUnit = form.currency;
  const displayQty = numeric(draft.qty);
  const { minQty, step } = form.quantity;
  const coinQty = displayQty === undefined
    ? undefined
    : unit === 'quote'
      ? (referencePrice === undefined || referencePrice <= 0 ? undefined : quantityAtStep(displayQty / referencePrice, form.quantity))
      : displayQty;
  const orderValue = coinQty !== undefined && referencePrice !== undefined ? coinQty * referencePrice : undefined;

  const available = numeric(props.account.availableCash);
  const balance = available ?? numeric(props.account.equity);
  const accountLeverage = props.account.leverage ?? (props.account.mode === 'paper' ? form.leverage?.min ?? 1 : undefined);
  const [leverage, setLeverage] = useState<number | undefined>(accountLeverage);
  const [showBalance, setShowBalance] = useState(false);
  const [typeHelp, setTypeHelp] = useState(fields.has('triggerPrice') || fields.has('trailingPercent'));
  const range = form.leverage;
  const leverageOptions = range === undefined ? [] : Array.from(new Set<number>([
    range.min, ...LEVERAGES, range.max, ...(leverage === undefined ? [] : [leverage]),
  ])).filter(value => value >= range.min && value <= range.max
    && (range.step <= 0 || Number.isInteger((value - range.min) / range.step))).sort((a, b) => a - b);
  useEffect(() => { setLeverage(accountLeverage); }, [accountLeverage]);
  const marginMode = props.account.marginMode ?? 'cross';
  const positionMode = props.account.positionMode ?? 'one-way';
  const positionQty = positiveQty(props, draft.instrument);
  const positionLong = positionQty !== undefined && positionQty > 0;
  const positionShort = positionQty !== undefined && positionQty < 0;
  const hasClosePosition = positionLong || positionShort;
  const closeQty = positionQty !== undefined && hasClosePosition ? Math.abs(positionQty) : undefined;
  const maxNotional = leverage !== undefined && balance !== undefined && balance >= 0 ? balance * leverage : undefined;
  const maxCoin = closeMode
    ? closeQty
    : maxNotional !== undefined && referencePrice !== undefined && referencePrice > 0
      ? maxNotional / referencePrice
      : undefined;
  const margin = leverage !== undefined && leverage > 0 && orderValue !== undefined ? orderValue / leverage : undefined;

  /*
   * 首帧盘口/报价到达时把限价填成中间价：币安下单页也是带默认价的。用户一改
   * 价格（包括清空）就不再自动覆盖，校验错误仍然看得见。
   */
  useEffect(() => {
    if (priceEdited.current || draft.price !== '' || !hasPrice) return;
    const price = best.mid ?? premium?.last ?? ticker?.last;
    if (price === undefined || price <= 0) return;
    setDraft((current) => current.price === ''
      ? { ...current, price: decimalText(price, priceDigits(best.ask, best.bid, book.levels)) }
      : current);
  }, [best.mid, best.ask, best.bid, premium?.last, ticker?.last, draft.price, hasPrice, book.levels]);

  const primarySide: Side = closeMode ? (positionShort ? 'buy' : 'sell') : draft.side;
  const validationDraft = useMemo<OrderFormDraft>(() => ({
    ...draft,
    side: primarySide,
    qty: coinQty === undefined ? '' : decimalText(coinQty),
    reduceOnly: closeMode,
    leverage: leverage === undefined ? '' : String(leverage),
  }), [draft, coinQty, closeMode, leverage, primarySide]);
  const validation = orderFormValidation(form, validationDraft, referencePrice !== undefined && referencePrice > 0 ? { referencePrice } : {});
  const preview = useOrderFormPreview({
    form,
    draft: validationDraft,
    accountId: props.account.accountId,
    ...(referencePrice === undefined ? {} : { referencePrice }),
    ...(props.loadOrderPreview === undefined ? {} : { load: props.loadOrderPreview }),
  });
  const localError = (() => {
    if (closeMode && !hasClosePosition) return 'no-close-position';
    if (draft.qty === '') return undefined;
    if (hasPrice && draft.price.trim() === '') return 'missing-price';
    if (hasPrice && !(referencePrice !== undefined && referencePrice > 0)) return 'bad-price';
    if (closeMode && closeQty !== undefined && coinQty !== undefined && coinQty > closeQty + 1e-12) return 'exceeds-position';
    if (unit === 'quote' && coinQty === undefined) return 'quote-needs-price';
    return undefined;
  })();
  const canSubmit = localError === undefined && validation.ok && preview?.ok !== false && (preview?.issues?.length ?? 0) === 0;
  const submitDisabled = props.disabled === true || !canSubmit;
  const errorCode = localError ?? (validation.ok ? preview?.issues?.[0] ?? (preview?.ok === false ? 'fallback' : undefined) : validation.code);
  const error = errorCode === 'no-close-position' ? copy.emptyPosition
    : errorCode === 'exceeds-position' ? copy.exceedsPosition
    : errorCode === 'quote-needs-price' ? t('executor.ticket.error.missingReference')
    : errorCode !== undefined && touched && draft.qty !== '' ? errorText(t, errorCode.split(':')[0]!) : undefined;
  const closeBuyDisabled = closeMode && !positionShort;
  const closeSellDisabled = closeMode && !positionLong;
  const sliderPercent = maxCoin === undefined || maxCoin <= 0 || coinQty === undefined
    ? 0
    : Math.max(0, Math.min(100, Math.round((coinQty / maxCoin) * 100)));
  function chooseType(type: string): void {
    const next = orderFormEntryOf(form, type);
    if (!next) return;
    const allowed = next.timeInForces ?? ['GTC'];
    setTypeHelp(next.fields.includes('triggerPrice') || next.fields.includes('trailingPercent'));
    setTouched(false);
    setDraft(current => ({
      ...current, type,
      timeInForce: allowed.includes(current.timeInForce) ? current.timeInForce : allowed[0]!,
      postOnly: next.fields.includes('postOnly') && current.postOnly,
      triggerPrice: next.fields.includes('triggerPrice') ? current.triggerPrice : '',
      trailingPercent: next.fields.includes('trailingPercent') ? current.trailingPercent : '',
    }));
  }

  function update(patch: Partial<OrderFormDraft>): void {
    setTouched(true);
    setDraft((current) => ({ ...current, ...patch }));
  }

  function changeUnit(next: 'coin' | 'quote'): void {
    if (next === unit) return;
    const current = numeric(draft.qty);
    if (current === undefined) {
      setUnit(next);
      return;
    }
    if (referencePrice === undefined || referencePrice <= 0) {
      return;
    }
    const converted = next === 'coin' ? quantityAtStep(current / referencePrice, form.quantity) : current * referencePrice;
    setUnit(next);
    setDraft((entry) => ({ ...entry, qty: decimalText(converted) }));
  }

  function editPrice(price: string): void {
    priceEdited.current = true;
    update({ price });
  }

  function applyBest(): void {
    if (bestPrice === undefined) return;
    editPrice(decimalText(bestPrice, priceDigits(best.ask, best.bid, book.levels)));
  }

  function applyPercent(percent: number): void {
    if (maxCoin === undefined || referencePrice === undefined || referencePrice <= 0) return;
    const coin = quantityAtStep((maxCoin * percent) / 100, form.quantity);
    update({ qty: decimalText(unit === 'coin' ? coin : coin * referencePrice) });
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

  function submit(side: Side): void {
    setTouched(true);
    setDraft((current) => ({ ...current, side }));
    if (submitDisabled) return;
    const result = orderFormCall(
      form,
      { ...validationDraft, side },
      referencePrice !== undefined && referencePrice > 0 ? { referencePrice } : {},
    );
    if (!result.ok) return;
    props.submit(result.call);
  }

  const effectiveLast = premium?.last ?? ticker?.last;
  const effectiveMark = premium?.markPrice ?? mark;
  const effectiveFunding = premium?.fundingRate === undefined
    ? funding
    : { fundingRate: premium.fundingRate, ...(premium.nextFundingTime === undefined ? {} : { nextFundingTime: premium.nextFundingTime }) };
  const changePct = ticker?.changePct;
  const selectedInstrument = props.instruments.find((entry) => entry.symbol === draft.instrument
    && entry.label !== undefined && entry.label.trim() !== '')
    ?? props.instruments.find((entry) => entry.symbol === draft.instrument);
  const symbol = resolveSymbolIdentity(props.symbolIdentity, {
    ticker: draft.instrument,
    ...(selectedInstrument?.label === undefined || selectedInstrument.label.trim() === '' ? {} : { name: selectedInstrument.label }),
    executor: props.executor,
  });
  const showCode = symbol.code !== undefined && symbol.name.replaceAll(' ', '') !== symbol.code.replaceAll(' ', '');
  const tifVisible = fields.has('timeInForce') && timeInForces.length > 1;
  const bestPrice = closeMode ? (positionShort ? best.ask : best.bid) : best.mid;
  const bestLabel = closeMode ? copy.opposite : copy.mid;
  const maxLabel = closeMode ? copy.maxClose : copy.maxOpen;
  const maxValue = closeMode
    ? (closeQty === undefined ? '—' : `${formatNumber(closeQty, t, 8)} ${coinUnit}`)
    : (maxNotional === undefined ? '—' : `${formatNumber(maxNotional, t, 2)} ${quoteUnit}`);
  const marginValue = margin === undefined ? '—' : `${formatNumber(margin, t, 4)} ${quoteUnit}`;

  return (
    <div
      className="dsh-invest-binance-perp"
      data-ticket
      data-ticket-kind={props.action.kind}
      data-book={bookState}
      data-side={draft.side}
      data-executor-ui="binance"
      data-executor-ui-slot="ticket"
      data-binance-perp-ticket
    >
      <div className="dsh-invest-binance-perp-head">
        <div className="dsh-invest-binance-perp-symbol">
          {props.onPickSymbol === undefined ? (
            props.instruments.length === 0 ? (
              <label className="dsh-invest-binance-perp-symbol-main">
                <input
                  className="dsh-invest-binance-perp-symbol-input"
                  data-ticket-instrument
                  aria-label={t?.('executor.ticket.symbol') ?? '标的'}
                  value={draft.instrument}
                  placeholder="BTCUSDT"
                  onChange={(event) => update({ instrument: event.target.value })}
                />
                <span className="dsh-invest-binance-perp-badge">{copy.perpBadge}</span>
              </label>
            ) : (
              <label className="dsh-invest-binance-perp-symbol-main">
                <select
                  className="dsh-invest-binance-perp-symbol-input"
                  data-ticket-instrument
                  aria-label={t?.('executor.ticket.symbol') ?? '标的'}
                  value={draft.instrument}
                  onChange={(event) => update({ instrument: event.target.value })}
                >
                  {props.instruments.map((entry) => (
                    <option key={entry.symbol} value={entry.symbol}>
                      {symbolIdentityOptionLabel(resolveSymbolIdentity(props.symbolIdentity, {
                        ticker: entry.symbol,
                        ...(entry.label === undefined || entry.label.trim() === '' ? {} : { name: entry.label }),
                        executor: props.executor,
                      }))}
                    </option>
                  ))}
                </select>
                <span className="dsh-invest-binance-perp-badge">{copy.perpBadge}</span>
                <svg className="dsh-invest-binance-perp-chevron" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" aria-hidden="true"><path d="m6 9 6 6 6-6" /></svg>
              </label>
            )
          ) : (
            <button
              className="dsh-invest-binance-perp-symbol-main"
              type="button"
              data-ticket-instrument-picker
              aria-haspopup="dialog"
              aria-busy={picking}
              aria-label={t('executor.ticket.pickSymbolLabel', { symbol: draft.instrument === '' ? t('executor.ticket.notPicked') : symbol.title })}
              disabled={picking}
              onClick={() => { void pickSymbol(); }}
            >
              <span className="dsh-invest-binance-perp-symbol-name" title={symbol.title}>{draft.instrument === '' ? t('executor.ticket.pickSymbol') : symbol.name}</span>
              {draft.instrument === '' || !showCode ? null : <span className="dsh-invest-binance-perp-symbol-code">{symbol.code}</span>}
              <span className="dsh-invest-binance-perp-badge">{copy.perpBadge}</span>
              <svg className="dsh-invest-binance-perp-chevron" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" aria-hidden="true"><path d="m6 9 6 6 6-6" /></svg>
            </button>
          )}
          <OpenDetailButton t={t} instrument={draft.instrument} {...(props.onOpenInstrument === undefined ? {} : { onOpen: props.onOpenInstrument })} />
        </div>
        <div className="dsh-invest-binance-perp-sub">
          {changePct === undefined ? null : (
            <span className="dsh-invest-binance-perp-change" data-tone={changePct >= 0 ? 'up' : 'down'}>
              {`${changePct >= 0 ? '+' : ''}${changePct.toFixed(2)}%`} <i>{copy.change24h}</i>
            </span>
          )}
          <span>{t?.('executor.ticket.settlement', { mode: modeLabel(props.executor.mode, t), unit: quoteUnit }) ?? `${modeLabel(props.executor.mode, t)} · ${quoteUnit} 结算`}</span>
        </div>
      </div>

      <div className="dsh-invest-binance-perp-layout">
        <form className="dsh-invest-binance-perp-form" onSubmit={(event) => { event.preventDefault(); }}>
          <div className="dsh-invest-binance-perp-tabs" role="group" aria-label={`${copy.open} / ${copy.close}`}>
            <button
              className="dsh-invest-binance-perp-tab"
              type="button"
              data-ticket-mode="open"
              aria-pressed={!closeMode}
              onClick={() => { setTouched(true); setCloseMode(false); }}
            >
              {copy.open}
            </button>
            <button
              className="dsh-invest-binance-perp-tab"
              type="button"
              data-ticket-mode="close"
              data-ticket-reduce-only
              aria-pressed={closeMode}
              onClick={() => { setTouched(true); setCloseMode(true); }}
            >
              {copy.close}
            </button>
          </div>

          <div className="dsh-invest-binance-perp-chips" role="group">
            <div className="dsh-invest-binance-perp-chip" title={copy.marginMode}>
              <span>{marginMode === 'isolated' ? copy.isolated : copy.cross}</span>
              <select
                className="dsh-invest-binance-perp-leverage-select"
                disabled={props.disabled}
                data-ticket-margin-select
                aria-label={copy.marginMode}
                value={marginMode ?? 'cross'}
                onChange={(event) => {
                  const next = event.target.value === 'isolated' ? 'isolated' as const : 'cross' as const;
                  props.submit({ actionName: 'account.setMarginMode', args: { marginMode: next, instrument: draft.instrument } });
                }}
              >
                <option value="cross">{copy.cross}</option>
                <option value="isolated">{copy.isolated}</option>
              </select>
            </div>
            {fields.has('leverage') && range !== undefined ? (
              <div className="dsh-invest-binance-perp-chip dsh-invest-binance-perp-chip-leverage" title={t?.('executor.ticket.leverage') ?? '杠杆'}>
                <span>{leverage === undefined ? '—' : `${leverage}x`}</span>
                <select
                  className="dsh-invest-binance-perp-leverage-select"
                  data-ticket-leverage-select
                  aria-label={t?.('executor.ticket.leverage') ?? '杠杆'}
                  value={leverage === undefined ? '' : String(leverage)}
                  onChange={(event) => {
                    const next = Number(event.target.value);
                    if (Number.isFinite(next) && next > 0) {
                      setLeverage(next);
                      setTouched(true);
                    }
                  }}
                >
                  {leverage === undefined ? <option value="">—</option> : null}
                  {leverageOptions.map((value) => <option key={value} value={value}>{value}x</option>)}
                </select>
              </div>
            ) : null}
            <div className="dsh-invest-binance-perp-chip" title={copy.positionMode}>
              <span>{positionMode === 'hedge' ? copy.hedge : copy.oneWay}</span>
              <select
                className="dsh-invest-binance-perp-leverage-select"
                disabled={props.disabled}
                data-ticket-position-select
                aria-label={copy.positionMode}
                value={positionMode ?? 'one-way'}
                onChange={(event) => {
                  const next = event.target.value === 'hedge' ? 'hedge' as const : 'one-way' as const;
                  props.submit({ actionName: 'account.setPositionMode', args: { positionMode: next, instrument: draft.instrument } });
                }}
              >
                <option value="one-way">{copy.oneWay}</option>
                <option value="hedge">{copy.hedge}</option>
              </select>
            </div>
          </div>

          <div className="dsh-invest-binance-perp-select" data-ticket-type={draft.type}>
            <span className="dsh-invest-binance-perp-type-value" aria-hidden="true">{copy.types[orderType] ?? draft.type}</span>
            <select
              className="dsh-invest-binance-perp-type-select"
              data-ticket-type-select
              aria-label={t?.('executor.ticket.orderType') ?? '订单类型'}
              value={draft.type}
              onChange={(event) => chooseType(event.target.value)}
            >
              {entries.map(({ type }) => (
                <option key={type} value={type} data-ticket-type-option={type}>{copy.types[type as OrderType] ?? type}</option>
              ))}
            </select>
            <button
              type="button"
              className="dsh-invest-binance-perp-type-info"
              aria-label={copy.orderTypeInfo}
              aria-expanded={typeHelp}
              onClick={() => setTypeHelp((value) => !value)}
            >
              <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" aria-hidden="true">
                <circle cx="12" cy="12" r="9" />
                <path d="M12 11v5M12 8h.01" strokeLinecap="round" />
              </svg>
            </button>
            <svg className="dsh-invest-binance-perp-chevron" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" aria-hidden="true"><path d="m6 9 6 6 6-6" /></svg>
          </div>
          {typeHelp ? <p className="dsh-invest-binance-perp-type-help">{copy.typeHelp[orderType]}</p> : null}

          {fields.has('triggerPrice') ? (
            <label className="dsh-invest-binance-perp-field">
              <span>{t('executor.ticket.triggerPrice')}</span>
              <input data-ticket-trigger inputMode="decimal" value={draft.triggerPrice} placeholder="0.00"
                aria-label={t('executor.ticket.triggerPrice')} onChange={(event) => update({ triggerPrice: event.target.value })} />
              <small>{quoteUnit}</small>
            </label>
          ) : null}
          {fields.has('trailingPercent') ? (
            <label className="dsh-invest-binance-perp-field">
              <span>{t('executor.ticket.trailingPercent')}</span>
              <input data-ticket-trailing inputMode="decimal" value={draft.trailingPercent} placeholder="0.00"
                aria-label={t('executor.ticket.trailingPercent')} onChange={(event) => update({ trailingPercent: event.target.value })} />
              <small>%</small>
            </label>
          ) : null}
          {hasPrice ? (
            <div className="dsh-invest-binance-perp-field">
              <span>{t('executor.ticket.limitPrice')}</span>
              <button type="button" className="dsh-invest-binance-perp-best" data-ticket-best-price
                disabled={bestPrice === undefined} onClick={applyBest}>{bestLabel}</button>
              <input data-ticket-price inputMode="decimal" value={draft.price} placeholder="0.00"
                aria-label={t('executor.ticket.limitPrice')} onChange={(event) => editPrice(event.target.value)} />
              <small>{quoteUnit}</small>
            </div>
          ) : null}

          <div className="dsh-invest-binance-perp-field">
            <span>{unit === 'quote' ? copy.amount : copy.qty}</span>
            <input data-ticket-qty inputMode="decimal" value={draft.qty} placeholder="0.00"
              aria-label={unit === 'quote' ? copy.amount : copy.qty} onChange={(event) => update({ qty: event.target.value })} />
            <select className="dsh-invest-binance-perp-unit" data-ticket-unit aria-label={copy.unit} value={unit}
              disabled={displayQty !== undefined && !(referencePrice !== undefined && referencePrice > 0)}
              onChange={(event) => changeUnit(event.target.value === 'quote' ? 'quote' : 'coin')}>
              <option value="quote">{quoteUnit}</option>
              <option value="coin">{coinUnit}</option>
            </select>
          </div>
          <div className="dsh-invest-binance-perp-percent" role="group" aria-label={copy.size}>
            {[25, 50, 75, 100].map(percent => (
              <button key={percent} type="button" data-ticket-percent-stop={percent}
                disabled={maxCoin === undefined || maxCoin <= 0 || referencePrice === undefined || referencePrice <= 0}
                aria-pressed={sliderPercent === percent} onClick={() => applyPercent(percent)}>
                {percent}%
              </button>
            ))}
          </div>
          {minQty > 0 || step > 0 ? (
            <small className="dsh-invest-binance-perp-rules">
              {minQty > 0 ? <span>{copy.min} {decimalText(minQty)} {coinUnit}</span> : null}
              {step > 0 ? <span>{copy.step} {decimalText(step)}</span> : null}
            </small>
          ) : null}

          {tifVisible || fields.has('postOnly') ? (
            <div className="dsh-invest-binance-perp-tif-row">
              {tifVisible ? (
                <label className="dsh-invest-binance-perp-tif" title={t(`executor.ticket.tif.${draft.timeInForce}`)}>
                  <span aria-hidden="true">{draft.timeInForce}</span>
                  <select data-ticket-tif aria-label={t('executor.ticket.timeInForce')}
                    value={draft.timeInForce} disabled={draft.postOnly}
                    onChange={(event) => update({ timeInForce: event.target.value as OrderFormDraft['timeInForce'] })}>
                    {timeInForces.map(value => <option key={value} value={value}>{value} · {t(`executor.ticket.tif.${value}`)}</option>)}
                  </select>
                </label>
              ) : null}
              {fields.has('postOnly') ? (
                <label className="dsh-invest-binance-perp-post">
                  <input type="checkbox" data-ticket-post-only checked={draft.postOnly}
                    onChange={(event) => update({ postOnly: event.target.checked,
                      ...(event.target.checked && timeInForces.includes('GTC') ? { timeInForce: 'GTC' } : {}) })} />
                  <span>{copy.postOnly}</span>
                </label>
              ) : null}
            </div>
          ) : null}
          {draft.postOnly ? <p className="dsh-invest-binance-perp-type-help">{copy.makerHint}</p> : null}

          <div className="dsh-invest-binance-perp-actions-panel" data-ticket-footer>
            <div className="dsh-invest-binance-perp-available">
              <button type="button" className="dsh-invest-binance-perp-plus" title={copy.cashInfo}
                aria-label={copy.cashInfo} aria-expanded={showBalance} onClick={() => setShowBalance(value => !value)}>
                {available === undefined ? copy.equity : copy.available}
                <svg viewBox="0 0 16 16" fill="none" stroke="currentColor" aria-hidden="true">
                  <circle cx="8" cy="8" r="6" /><path d="M8 7v4M8 5v1" strokeWidth="1.5" />
                </svg>
              </button>
              <b>{balance === undefined ? copy.unread : `${formatNumber(balance, t)} ${props.account.currency ?? quoteUnit}`}</b>
            </div>
            {showBalance ? <p className="dsh-invest-binance-perp-notice" role="status">
              {props.executor.mode === 'paper' ? copy.transferNotice : copy.liveInfo} {copy.estimate}
            </p> : null}
            <div className="dsh-invest-binance-perp-stats">
              <span>{maxLabel}</span><b>{maxValue}</b>
              {unit === 'quote' ? (
                <>
                  <span title={copy.sizeHint}>{copy.orderQty}</span>
                  <b data-ticket-order-qty>{coinQty === undefined ? '—' : `${formatNumber(coinQty, t, 8)} ${coinUnit}`}</b>
                </>
              ) : (
                <>
                  <span>{copy.amount}</span>
                  <b>{orderValue === undefined ? '—' : `${formatNumber(orderValue, t, 4)} ${quoteUnit}`}</b>
                </>
              )}
              {closeMode ? null : <><span>{copy.margin}</span><b>{marginValue}</b></>}
            </div>
            {error === undefined ? null : <p className="dsh-invest-binance-perp-error" data-ticket-error role="status">{error}</p>}
            <div className="dsh-invest-binance-perp-actions">
              <button className="dsh-invest-binance-perp-action dsh-invest-binance-perp-action-long"
                type="button" data-ticket-side-buy data-ticket-submit-long
                {...(primarySide === 'buy' ? { 'data-ticket-submit': '' } : {})}
                disabled={submitDisabled || closeBuyDisabled} onClick={() => submit('buy')}>
                {closeMode ? copy.closeShort : copy.openLong}
              </button>
              <button className="dsh-invest-binance-perp-action dsh-invest-binance-perp-action-short"
                type="button" data-ticket-side-sell data-ticket-submit-short
                {...(primarySide === 'sell' ? { 'data-ticket-submit': '' } : {})}
                disabled={submitDisabled || closeSellDisabled} onClick={() => submit('sell')}>
                {closeMode ? copy.closeLong : copy.openShort}
              </button>
            </div>
          </div>
        </form>

        <div className="dsh-invest-binance-perp-book-col">
          <BinancePerpBook
            t={t}
            levels={book.levels}
            rateLabel={copy.rate}
            countdownLabel={copy.countdown}
            priceUnit={quoteUnit}
            instrument={draft.instrument}
            loading={book.loading}
            {...(draft.instrument !== '' && hasPrice ? { onPickPrice: editPrice } : {})}
            {...(effectiveLast === undefined ? {} : { last: effectiveLast })}
            lastTone={lastTone}
            {...(effectiveMark === undefined ? {} : { mark: effectiveMark })}
            {...(effectiveFunding === undefined ? {} : { funding: effectiveFunding })}
          />
        </div>
      </div>
    </div>
  );
}

function priceDigits(ask: number | undefined, bid: number | undefined, levels: readonly { readonly price: string }[]): number {
  let digits = 0;
  for (const value of [ask, bid]) {
    if (value === undefined) continue;
    const fraction = String(value).split('.')[1];
    digits = Math.max(digits, fraction === undefined ? 0 : fraction.length);
  }
  if (digits > 0) return Math.min(8, digits);
  for (const level of levels) {
    const fraction = String(level.price).split('.')[1];
    digits = Math.max(digits, fraction === undefined ? 0 : fraction.length);
  }
  return Math.max(0, Math.min(8, digits));
}
