/**
 * Binance USDⓈ-M 与 COIN-M 永续共用的下单票据。
 *
 * 通用 Ticket 的形状是「标的/方向/类型/数量/价格」；币安合约下单页还多出
 * 开仓/平仓、杠杆/保证金/持仓模式、可用、盘口选价、仓位比例、可开/保证金
 * 与「开多/开空」两个提交口。这些差异属于 provider（见
 * docs/architecture/25-executor-ui-plugin-contract.md §1），所以表单由这里拥有，
 * 只把 `TicketIntent` 交回 session-ui。
 *
 * 币本位按张提交，面值和保证金分别以报价币和结算币显示。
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
  unitNotional,
  TicketHeader,
  ticketLayoutProps,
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
import { EMPTY_PROTECTION, protectedDraft, ProtectionEditor } from './perp-protection.tsx';
import { BinancePerpBook } from './perp-book.tsx';
import { ensureBinancePerpStyles } from './perp-ticket-styles.ts';
import { binanceCoinmSymbol } from '../shared/market.ts';
import { PREMIUM_SCENE, premiumData, premiumFactsOf, premiumTickerOf, subscribePremiumData, type PremiumFacts } from './premium-data.ts';

type OrderType = Extract<TicketOrderType,
  'limit' | 'market' | 'stop-limit' | 'stop-market' | 'take-profit-limit' | 'take-profit-market' | 'trailing-stop'>;

type Side = 'buy' | 'sell';

/** 币安永续的杠杆档位；1–125，与 order.place 的 leverage 校验一致。 */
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
  readonly decrease: string;
  readonly increase: string;
  readonly dismiss: string;
  readonly positionMode: string;
  readonly marginMode: string;
  readonly modeOptions: Readonly<Record<'cross' | 'isolated' | 'oneWay' | 'hedge', string>>;
  readonly mid: string;
  readonly opposite: string;
  readonly min: string;
  readonly step: string;
  readonly orderQty: string;
  readonly cashInfo: string;
  readonly liveInfo: string;
  readonly estimate: string;
  readonly inverseEstimate: string;
  readonly missingFaceValue: string;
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
  decrease: '减少',
  increase: '增加',
  dismiss: '关闭',
  positionMode: '持仓模式',
  marginMode: '保证金模式',
  modeOptions: { cross: '全仓保证金', isolated: '逐仓保证金', oneWay: '单向持仓', hedge: '双向持仓' },
  mid: '中间价',
  opposite: '对手价',
  min: '最少',
  step: '步长',
  orderQty: '委托数量',
  cashInfo: '资金说明',
  liveInfo: '余额由交易账户同步。请在交易所管理资金。',
  inverseEstimate: '按整张向下取整。预估保证金为张数 × 每张面值 ÷ 参考价 ÷ 杠杆，未计手续费。',
  missingFaceValue: '暂时无法获取合约面值，请刷新后重试。',
  estimate: '可开金额按余额和杠杆估算，未计手续费。',
  makerHint: '仅挂单，若会立即成交则取消。',
  sizeHint: '按数量步长向下取整',
  rate: '资金费率',
  countdown: '倒计时',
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
  decrease: 'Decrease by',
  increase: 'Increase by',
  dismiss: 'Dismiss',
  positionMode: 'Position mode',
  marginMode: 'Margin mode',
  modeOptions: { cross: 'Cross margin', isolated: 'Isolated margin', oneWay: 'One-way mode', hedge: 'Hedge mode' },
  mid: 'Mid',
  opposite: 'Opposite',
  min: 'Min',
  step: 'Step',
  orderQty: 'Order qty',
  cashInfo: 'Balance details',
  liveInfo: 'Balance is synced from your trading account. Manage funds at the exchange.',
  inverseEstimate: 'Rounded down to whole contracts. Estimated margin = contracts × face value ÷ reference price ÷ leverage, before fees.',
  missingFaceValue: 'Contract size unavailable. Refresh and try again.',
  estimate: 'The estimate uses balance and leverage before fees.',
  makerHint: 'Only add liquidity. Cancel if the order would fill immediately.',
  sizeHint: 'Rounded down to the quantity step',
  rate: 'Funding rate',
  countdown: 'Timer',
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
    const type = seed.tpSlOpen ? 'stop-market' : available.includes(seed.type) ? seed.type : base.type;
    const entry = orderFormEntryOf(form, type);
    const tifs = entry?.timeInForces ?? ['GTC'];
    return {
      ...base,
      // 搜索结果可以在目录首屏之外，保持与会话刚刚读取的表单一致。
      instrument: seed.instrument,
      side: seed.side,
      type,
      qty: seed.qty,
      price: seed.price ?? base.price,
      timeInForce: tifs.includes('GTC') ? 'GTC' : tifs[0]!,
      reduceOnly: seed.tpSlOpen === true || seed.reduceOnly === true,
    };
  });
  const activeEntry = orderFormEntryOf(form, draft.type);
  const orderType = draft.type as OrderType;
  const fields = new Set(activeEntry?.fields ?? []);
  const hasPrice = fields.has('price');
  const timeInForces = activeEntry?.timeInForces ?? ['GTC'];
  const inverse = form.quantity.inverse === true;
  const [unit, setUnit] = useState<'coin' | 'quote'>(inverse || props.seed !== undefined ? 'coin' : 'quote');
  const [touched, setTouched] = useState(false);
  const [closeMode, setCloseMode] = useState(draft.reduceOnly);
  const defaults = useMemo(() => props.executor.mode === 'paper'
    ? EMPTY_PROTECTION : { ...EMPTY_PROTECTION, triggerSource: 'mark' as const }, [props.executor.mode]);
  const [options, setOptions] = useState(defaults);
  const protectionEnabled = fields.has('protection') && props.amend === undefined;
  const [ticker, setTicker] = useState<TicketTicker | undefined>(undefined);
  const [mark, setMark] = useState<number | undefined>(undefined);
  const [funding, setFunding] = useState<TicketFundingRate | undefined>(undefined);
  const [lastTone, setLastTone] = useState<'up' | 'down' | 'flat'>('flat');
  const [premium, setPremium] = useState<PremiumFacts | undefined>(undefined);
  const [premiumApi, setPremiumApi] = useState(() => premiumData());
  const priceEdited = useRef(false);

  const venue = props.action.pluginId;
  const market = props.executor.marketType ?? '';
  const lastInstrument = useRef(draft.instrument);
  useEffect(() => {
    if (lastInstrument.current === draft.instrument) return;
    lastInstrument.current = draft.instrument;
    setOptions(defaults);
    priceEdited.current = false;
    setTouched(false);
    setDraft((current) => ({
      ...current,
      qty: '', price: '', triggerPrice: '', trailingPercent: '',
    }));
  }, [draft.instrument, defaults]);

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
    const ticker = inverse ? binanceCoinmSymbol(draft.instrument) : premiumTickerOf(draft.instrument);
    if (scene === undefined || ticker === '') return undefined;
    try {
      return scene.subscribe(PREMIUM_SCENE, { ticker }, (event) => {
        const payload = premiumFactsOf(event.data);
        if (payload !== undefined) setPremium(payload);
      });
    } catch {
      return undefined;
    }
  }, [draft.instrument, premiumApi, inverse]);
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
  const settlement = form.settlement?.currency ?? form.currency;
  const nativeUnit = inverse ? (t.locale === 'en' ? 'Cont.' : t('executor.ticket.unit.contract')) : baseUnit === '' ? (unit === 'quote' ? '' : form.currency) : baseUnit;
  const quoteUnit = form.currency;
  // 本位数量是币或张。币本位每张的 USD 面值固定，不能再乘行情价。
  const multiplier = unitNotional(form.quantity, referencePrice);
  const displayQty = numeric(draft.qty);
  const { minQty, step } = form.quantity;
  const nativeQty = displayQty === undefined
    ? undefined
    : unit === 'quote'
      ? (multiplier === undefined || multiplier <= 0 ? undefined : quantityAtStep(displayQty / multiplier, form.quantity))
      : displayQty;
  const orderValue = nativeQty !== undefined && multiplier !== undefined ? nativeQty * multiplier : undefined;

  const available = numeric(props.account.availableCash);
  const balance = inverse && props.account.currency && props.account.currency !== settlement
    ? undefined : available ?? numeric(props.account.equity);
  const accountLeverage = props.account.leverage ?? (props.account.mode === 'paper' ? form.leverage?.min ?? 1 : undefined);
  const [leverage, setLeverage] = useState<number | undefined>(accountLeverage);
  const [showBalance, setShowBalance] = useState(false);
  const typeDialog = useRef<HTMLDialogElement>(null);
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
  const settlementPrice = inverse ? referencePrice : 1;
  const maxNotional = leverage !== undefined && balance !== undefined && balance >= 0 && settlementPrice
    ? balance * leverage * settlementPrice : undefined;
  const maxQty = closeMode ? closeQty
    : maxNotional !== undefined && multiplier && multiplier > 0
      ? (inverse ? Math.floor(maxNotional / multiplier) : maxNotional / multiplier)
      : undefined;
  const margin = leverage !== undefined && leverage > 0 && orderValue !== undefined && settlementPrice
    ? orderValue / leverage / settlementPrice : undefined;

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

  const effectiveMark = premium?.markPrice ?? mark;
  const needsBook = options.tolerance && orderType === 'market';
  const ask = needsBook ? best.ask : undefined;
  const bid = needsBook ? best.bid : undefined;
  const exitReference = options.exits ? referencePrice : undefined;
  const sides = useMemo(() => {
    function build(side: Side): ReturnType<typeof protectedDraft> {
      const base = {
        ...draft, side, qty: nativeQty === undefined ? '' : decimalText(nativeQty),
        reduceOnly: closeMode, leverage: leverage === undefined ? '' : String(leverage),
      };
      if (!protectionEnabled) return { draft: base };
      return protectedDraft(base, options, exitReference, side === 'buy' ? ask : bid,
        form.price.tick, form.price.maxSlippageRate, props.executor.mode === 'live', effectiveMark);
    }
    return { buy: build('buy'), sell: build('sell') };
  }, [draft, closeMode, nativeQty, leverage, options, protectionEnabled, exitReference, ask, bid, effectiveMark, form.price, props.executor.mode]);
  const primarySide: Side = closeMode ? (positionShort ? 'buy' : 'sell')
    : sides.buy.issue ? 'sell' : sides.sell.issue ? 'buy' : draft.side;
  const validationDraft = sides[primarySide].draft;
  const validation = orderFormValidation(form, validationDraft, referencePrice !== undefined && referencePrice > 0 ? { referencePrice } : {});
  const preview = useOrderFormPreview({
    form,
    draft: validationDraft,
    accountId: props.account.accountId,
    ...(referencePrice === undefined ? {} : { referencePrice }),
    ...(props.loadOrderPreview === undefined ? {} : { load: props.loadOrderPreview }),
  });
  const localError = (() => {
    if (inverse && !multiplier) return 'missing-face-value';
    if (closeMode && !hasClosePosition) return 'no-close-position';
    if (draft.qty === '') return undefined;
    if (hasPrice && draft.price.trim() === '') return 'missing-price';
    if (hasPrice && !(referencePrice !== undefined && referencePrice > 0)) return 'bad-price';
    if (closeMode && closeQty !== undefined && nativeQty !== undefined && nativeQty > closeQty + 1e-12) return 'exceeds-position';
    if (unit === 'quote' && nativeQty === undefined) return 'quote-needs-price';
    return undefined;
  })();
  const canSubmit = localError === undefined && validation.ok && preview?.ok !== false && (preview?.issues?.length ?? 0) === 0;
  const submitDisabled = props.disabled === true || !canSubmit;
  const errorCode = localError ?? (validation.ok ? preview?.issues?.[0] ?? (preview?.ok === false ? 'fallback' : undefined) : validation.code);
  const error = errorCode === 'no-close-position' ? copy.emptyPosition
    : errorCode === 'missing-face-value' ? copy.missingFaceValue
    : errorCode === 'exceeds-position' ? copy.exceedsPosition
    : errorCode === 'quote-needs-price' ? t('executor.ticket.error.missingReference')
    : errorCode !== undefined && touched && draft.qty !== '' ? errorText(t, errorCode.split(':')[0]!) : undefined;
  const closeBuyDisabled = !!sides.buy.issue || (closeMode && !positionShort);
  const closeSellDisabled = !!sides.sell.issue || (closeMode && !positionLong);
  const sliderPercent = maxQty === undefined || maxQty <= 0 || nativeQty === undefined
    ? 0
    : Math.max(0, Math.min(100, Math.round((nativeQty / maxQty) * 100)));
  function chooseType(type: string): void {
    const next = orderFormEntryOf(form, type);
    if (!next) return;
    if (type !== draft.type) {
      setOptions(current => ({
        ...current, tolerance: false, value: '',
        ...(type === 'market' || type === 'limit' ? {} : { exits: false, takeProfit: '', stopLoss: '' }),
      }));
    }
    const allowed = next.timeInForces ?? ['GTC'];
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
    if (multiplier === undefined || multiplier <= 0) return;
    const converted = next === 'coin' ? quantityAtStep(current / multiplier, form.quantity) : current * multiplier;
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

  // 加减和滑杆先按原生数量步长计算，再转换成输入框的单位。
  const hasReference = multiplier !== undefined && multiplier > 0;
  const showStepper = step > 0 || unit === 'quote';
  const canStep = unit === 'coin' || hasReference;
  const stepLabel = step > 0 ? `${decimalText(step)} ${nativeUnit}` : `1 ${quoteUnit}`;
  function setNativeQuantity(qty: number): void {
    const factor = unit === 'coin' ? 1 : multiplier;
    if (factor === undefined || factor <= 0) return;
    update({ qty: decimalText(qty * factor) });
  }

  function stepQuantity(direction: 1 | -1): void {
    if (!canStep) return;
    // 未知合约步长时只允许直接增减结算金额，不推断币的精度。
    if (!(step > 0)) {
      if (unit === 'quote') update({ qty: decimalText((displayQty ?? 0) + direction) });
      return;
    }
    const first = minQty > 0 ? minQty : step;
    const current = quantityAtStep(nativeQty ?? 0, form.quantity);
    const next = current < first ? (direction > 0 ? first : 0) : current + direction * step;
    setNativeQuantity(next < first - step * 1e-8 ? 0 : next);
  }

  function applyPercent(percent: number): void {
    if (maxQty === undefined || (unit === 'quote' && !hasReference)) return;
    const target = (maxQty * percent) / 100;
    setNativeQuantity(quantityAtStep(inverse ? Math.floor(target) : target, form.quantity));
  }

  function submit(side: Side): void {
    setTouched(true);
    setDraft((current) => ({ ...current, side }));
    if (submitDisabled || (side === 'buy' ? closeBuyDisabled : closeSellDisabled)) return;
    const result = orderFormCall(
      form,
      sides[side].draft,
      referencePrice !== undefined && referencePrice > 0 ? { referencePrice } : {},
    );
    if (!result.ok) return;
    // 交易所客户单号最多 36 字符；会话前缀加 actionId 会超长。
    const clientOrderId = globalThis.crypto?.randomUUID?.() ?? (globalThis.crypto?.getRandomValues
      ? Array.from(globalThis.crypto.getRandomValues(new Uint8Array(16)), byte => byte.toString(16).padStart(2, '0')).join('')
      : undefined);
    props.submit(clientOrderId ? { ...result.call, args: { ...result.call.args, clientOrderId } } : result.call);
  }

  const effectiveLast = premium?.last ?? ticker?.last;
  const effectiveFunding = premium?.fundingRate === undefined
    ? funding
    : { fundingRate: premium.fundingRate, ...(premium.nextFundingTime === undefined ? {} : { nextFundingTime: premium.nextFundingTime }) };
  const changePct = ticker?.changePct;
  const tifVisible = fields.has('timeInForce') && timeInForces.length > 1;
  const bestPrice = closeMode ? (positionShort ? best.ask : best.bid) : best.mid;
  const bestLabel = closeMode ? copy.opposite : copy.mid;
  const maxLabel = closeMode ? copy.maxClose : copy.maxOpen;
  const maxValue = closeMode || inverse
    ? (maxQty === undefined ? '—' : `${formatNumber(maxQty, t, 8)} ${nativeUnit}`)
    : (maxNotional === undefined ? '—' : `${formatNumber(maxNotional, t, 2)} ${quoteUnit}`);
  const amountHint = orderValue !== undefined && orderValue > 0 ? `≈ ${formatNumber(orderValue, t, 4)} ${quoteUnit}` : undefined;
  const marginValue = margin === undefined ? '—' : `${formatNumber(margin, t, inverse ? 8 : 4)} ${settlement}`;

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
      <TicketHeader t={t} source={props} instrument={draft.instrument} onInstrument={props.onInstrumentChange ?? (instrument => update({ instrument }))}>
        <div className="dsh-invest-ticket-ticker" data-ticket-ticker>
          {changePct === undefined ? null : (
            <div className="dsh-invest-ticket-ticker-head">
              <b data-ticket-ticker-change data-tone={changePct === 0 ? 'flat' : changePct > 0 ? 'up' : 'down'}>
                {changePct > 0 ? '+' : ''}{changePct.toFixed(2)}%
              </b>
              <span>{copy.change24h}</span>
            </div>
          )}
          <div className="dsh-invest-ticket-product" data-ticket-product>
            <span className="dsh-invest-ticket-product-badge">{copy.perpBadge}</span>
            <span>{t('executor.ticket.settlement', { mode: modeLabel(props.executor.mode, t), unit: settlement })}</span>
          </div>
        </div>
      </TicketHeader>

      <div className="dsh-invest-binance-perp-layout" {...ticketLayoutProps(props.pendingInstrument)}>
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
              onClick={() => { setTouched(true); setCloseMode(true); setOptions(current => ({ ...current, exits: false, takeProfit: '', stopLoss: '' })); }}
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
                <option value="cross">{copy.modeOptions.cross}</option>
                <option value="isolated">{copy.modeOptions.isolated}</option>
              </select>
            </div>
            {fields.has('leverage') && range !== undefined ? (
              <div className="dsh-invest-binance-perp-chip dsh-invest-binance-perp-chip-leverage" title={t?.('executor.ticket.leverage') ?? '杠杆'}>
                <span>{leverage === undefined ? '—' : `${leverage}x`}</span>
                <select
                  className="dsh-invest-binance-perp-leverage-select"
                  disabled={props.disabled}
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
                <option value="one-way">{copy.modeOptions.oneWay}</option>
                <option value="hedge">{copy.modeOptions.hedge}</option>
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
              aria-haspopup="dialog"
              onClick={() => typeDialog.current?.showModal()}
            >
              <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" aria-hidden="true">
                <circle cx="12" cy="12" r="9" />
                <path d="M12 11v5M12 8h.01" strokeLinecap="round" />
              </svg>
            </button>
            <svg className="dsh-invest-binance-perp-chevron" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" aria-hidden="true"><path d="m6 9 6 6 6-6" /></svg>
          </div>
          <dialog ref={typeDialog} className="dsh-invest-binance-perp-sheet" aria-label={copy.orderTypeInfo}
            onKeyDown={event => {
              if (event.key !== 'Escape') return;
              // 页面栈也监听 Escape，只关最上层的订单说明。
              event.preventDefault();
              event.currentTarget.close();
            }}
            onClick={event => { if (event.target === event.currentTarget) event.currentTarget.close(); }}>
            <div>
              <header>
                <strong>{copy.orderTypeInfo}</strong>
                <button type="button" aria-label={copy.dismiss} onClick={() => typeDialog.current?.close()}>
                  <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" aria-hidden="true"><path d="m6 6 12 12M6 18 18 6" /></svg>
                </button>
              </header>
              {entries.map(({ type }) => (
                <button type="button" key={type} data-ticket-type-choice={type} aria-pressed={type === orderType}
                  onClick={() => { if (type !== orderType) chooseType(type); typeDialog.current?.close(); }}>
                  <b>{copy.types[type as OrderType]}</b>
                  <span>{copy.typeHelp[type as OrderType]}</span>
                </button>
              ))}
            </div>
          </dialog>

          {protectionEnabled && orderType !== 'market' && orderType !== 'limit' ? (
            <ProtectionEditor value={options} change={patch => setOptions(current => ({ ...current, ...patch }))}
              english={t.locale === 'en'} currency={quoteUnit} conditional market={false} close={closeMode} />
          ) : null}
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

          <div className="dsh-invest-binance-perp-quantity" data-long={draft.qty.length > 6}>
            {showStepper ? (
              <button type="button" data-ticket-decrease aria-label={`${copy.decrease} ${stepLabel}`}
                disabled={!canStep || (displayQty ?? 0) <= 0} onClick={() => stepQuantity(-1)}>−</button>
            ) : null}
            <label>
              {draft.qty !== '' ? <span>{unit === 'quote' ? copy.amount : copy.qty}</span> : null}
              <input data-ticket-qty inputMode={inverse && unit === 'coin' ? 'numeric' : 'decimal'} value={draft.qty} placeholder={unit === 'quote' ? copy.amount : copy.qty}
                aria-label={unit === 'quote' ? copy.amount : copy.qty} onChange={(event) => update({ qty: event.target.value })} />
            </label>
            {showStepper ? (
              <button type="button" data-ticket-increase aria-label={`${copy.increase} ${stepLabel}`}
                disabled={!canStep} onClick={() => stepQuantity(1)}>+</button>
            ) : null}
            <select className="dsh-invest-binance-perp-unit" data-ticket-unit aria-label={copy.unit} value={unit}
              disabled={displayQty !== undefined && !hasReference}
              onChange={(event) => changeUnit(event.target.value === 'quote' ? 'quote' : 'coin')}>
              <option value="quote">{quoteUnit}</option>
              <option value="coin">{nativeUnit}</option>
            </select>
          </div>
          <SizeSlider label={copy.size} value={sliderPercent} onChange={applyPercent}
            disabled={maxQty === undefined || maxQty <= 0 || (unit === 'quote' && !hasReference)} />
          {minQty > 0 || step > 0 ? (
            <small className="dsh-invest-binance-perp-rules">
              {minQty > 0 ? <span>{copy.min} {decimalText(minQty)} {nativeUnit}</span> : null}
              {inverse && multiplier ? <span data-ticket-face-value>1 {nativeUnit} = {multiplier} {quoteUnit}</span>
                : step > 0 ? <span>{copy.step} {decimalText(step)}</span> : null}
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
              <b>{balance === undefined ? copy.unread : `${formatNumber(balance, t, inverse ? 8 : 2)} ${props.account.currency ?? settlement}`}</b>
            </div>
            {showBalance ? <p className="dsh-invest-binance-perp-notice" role="status">
              {props.executor.mode === 'paper' ? copy.transferNotice : copy.liveInfo} {inverse ? copy.inverseEstimate : copy.estimate}
            </p> : null}
            {protectionEnabled && (orderType === 'limit' || orderType === 'market') ? (
              <ProtectionEditor value={options} change={patch => setOptions(current => ({ ...current, ...patch }))}
                english={t.locale === 'en'} currency={quoteUnit} market={orderType === 'market'} conditional={false}
                close={closeMode} cap={form.price.maxSlippageRate} issue={sides[primarySide].issue}
                buyLimit={!closeBuyDisabled && sides.buy.draft.protection?.slippage ? sides.buy.draft.price : undefined}
                sellLimit={!closeSellDisabled && sides.sell.draft.protection?.slippage ? sides.sell.draft.price : undefined}
                only={options.exits && !closeMode && closeBuyDisabled !== closeSellDisabled ? (closeBuyDisabled ? 'short' : 'long') : undefined} />
            ) : null}
            <div className="dsh-invest-binance-perp-stats">
              <span>{maxLabel}</span><b>{maxValue}</b>
              <span title={copy.sizeHint}>{copy.orderQty}</span>
              <b data-ticket-order-qty>{nativeQty === undefined ? '—' : `${formatNumber(nativeQty, t, 8)} ${nativeUnit}`}</b>
              {closeMode ? null : <><span>{copy.margin}</span><b data-ticket-margin-value>{marginValue}</b></>}
            </div>
            {error === undefined ? null : <p className="dsh-invest-binance-perp-error" data-ticket-error role="status">{error}</p>}
            {props.submitIssue ? (
              <p className="dsh-invest-binance-perp-error" data-ticket-submit-issue role="alert">{props.submitIssue}</p>
            ) : null}
            <div className="dsh-invest-binance-perp-actions">
              <button className="dsh-invest-binance-perp-action dsh-invest-binance-perp-action-long"
                type="button" data-ticket-side-buy data-ticket-submit-long
                {...(primarySide === 'buy' ? { 'data-ticket-submit': '' } : {})}
                disabled={submitDisabled || closeBuyDisabled} onClick={() => submit('buy')}>
                {closeMode ? copy.closeShort : copy.openLong}
                {amountHint ? <small>{amountHint}</small> : null}
              </button>
              <button className="dsh-invest-binance-perp-action dsh-invest-binance-perp-action-short"
                type="button" data-ticket-side-sell data-ticket-submit-short
                {...(primarySide === 'sell' ? { 'data-ticket-submit': '' } : {})}
                disabled={submitDisabled || closeSellDisabled} onClick={() => submit('sell')}>
                {closeMode ? copy.closeLong : copy.openShort}
                {amountHint ? <small>{amountHint}</small> : null}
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

function SizeSlider({ label, value, disabled, onChange }: {
  readonly label: string;
  readonly value: number;
  readonly disabled: boolean;
  readonly onChange: (percent: number) => void;
}): ReactElement {
  // 拖动时跟手，松手后按实际委托量显示比例。
  const [drag, setDrag] = useState<number>();
  const percent = drag ?? value;
  return (
    <div className="dsh-invest-binance-perp-percent" role="group" aria-label={label}>
      <div className="dsh-invest-binance-perp-track" aria-hidden="true">
        <i style={{ width: `${percent}%` }} />
        {[0, 25, 50, 75, 100].map(stop => <i key={stop} data-filled={stop <= percent} />)}
        <b style={{ left: `${percent}%` }} />
        <span style={{ left: `clamp(12px, ${percent}%, 100% - 12px)` }}>{percent}%</span>
      </div>
      <input type="range" min="0" max="100" step="1" value={percent} aria-label={label} aria-valuetext={`${percent}%`}
        disabled={disabled} data-ticket-size-slider
        onPointerDown={() => setDrag(value)} onPointerUp={() => setDrag(undefined)}
        onPointerCancel={() => setDrag(undefined)} onBlur={() => setDrag(undefined)}
        onChange={event => {
          const next = event.currentTarget.valueAsNumber;
          if (drag !== undefined) setDrag(next);
          onChange(next);
        }} />
      <button type="button" disabled={disabled} onClick={() => onChange(0)}>0%</button>
      {[25, 50, 75, 100].map(stop => (
        <button key={stop} type="button" data-ticket-percent-stop={stop} disabled={disabled}
          aria-pressed={percent === stop} onClick={() => onChange(stop)}>{stop}%</button>
      ))}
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
