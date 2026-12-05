/**
 * Binance USDⓈ-M 永续的专属票据。
 *
 * 通用 Ticket 的形状是「标的/方向/类型/数量/价格」；币安合约实际下单页还多出
 * 开仓/平仓、杠杆、可用保证金、最优价、仓位比例与「开多/开空」两个提交口。
 * 这些差异属于 provider（see docs/architecture/25-executor-ui-plugin-contract.md §1），
 * 所以表单由这里拥有，只把 `TicketIntent` 交回 session-ui。
 *
 * 币本位反向合约仍走通用 Ticket：它的数量单位是「张」，价格口径也不同，
 * 不该被这张 USDT 本位表单顺手改掉。
 *
 * @module dsh-invest-provider-binance/client/perp-ticket
 */

import { useEffect, useMemo, useRef, useState, type ReactElement } from 'react';
import {
  createTicketDraft,
  createTicketModel,
  numberLocale,
  ticketActionCall,
  validateTicket,
  type OrderType,
  type TicketDraft,
  type TicketInput,
  type TicketModel,
} from 'dsh-invest-executor-ticket';
import {
  OrderBook,
  useOrderBookFeed,
  type TicketUiProps,
} from 'dsh-invest-executor-ui';
import { ensureBinancePerpStyles } from './perp-ticket-styles.ts';

type Side = 'buy' | 'sell';

interface Copy {
  readonly open: string;
  readonly close: string;
  readonly openLong: string;
  readonly openShort: string;
  readonly closeLong: string;
  readonly closeShort: string;
  readonly bullish: string;
  readonly bearish: string;
  readonly sell: string;
  readonly buy: string;
  readonly best: string;
  readonly price: string;
  readonly qty: string;
  readonly available: string;
  readonly equity: string;
  readonly unread: string;
  readonly tpsl: string;
  readonly tif: string;
  readonly postOnly: string;
  readonly margin: string;
  readonly maxOpen: string;
  readonly maxClose: string;
  readonly notional: string;
  readonly position: string;
  readonly none: string;
  readonly perpBadge: string;
  readonly linear: string;
  readonly settlement: string;
  readonly degraded: string;
  readonly last: string;
  readonly long: string;
  readonly short: string;
  readonly modePaper: string;
  readonly modeLive: string;
  readonly modeTestnet: string;
  readonly orderValue: string;
  readonly waitingBook: string;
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
  bullish: '看涨',
  bearish: '看跌',
  sell: '卖出',
  buy: '买入',
  best: '最优价',
  price: '价格',
  qty: '数量',
  available: '可用',
  equity: '权益',
  unread: '尚未读到',
  tpsl: '止盈/止损',
  tif: '生效',
  postOnly: '只做 maker',
  margin: '保证金',
  maxOpen: '可开',
  maxClose: '可平',
  notional: '名义价值',
  position: '当前仓位',
  none: '—',
  perpBadge: '永续',
  linear: 'U 本位',
  settlement: '{mode} · {unit} 结算',
  degraded: '连接不稳定',
  last: '最新',
  long: '多头',
  short: '空头',
  modePaper: '模拟',
  modeLive: '实盘',
  modeTestnet: '测试网',
  orderValue: '≈ {value} {unit}',
  waitingBook: '正在读取盘口，暂无参考价',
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
  bullish: 'Bullish',
  bearish: 'Bearish',
  sell: 'Sell',
  buy: 'Buy',
  best: 'Best',
  price: 'Price',
  qty: 'Quantity',
  available: 'Available',
  equity: 'Equity',
  unread: 'Not loaded',
  tpsl: 'TP / SL',
  tif: 'TIF',
  postOnly: 'Post only',
  margin: 'Margin',
  maxOpen: 'Max open',
  maxClose: 'Max close',
  notional: 'Notional',
  position: 'Position',
  none: '—',
  perpBadge: 'Perp',
  linear: 'USDⓈ-M',
  settlement: '{mode} · settled in {unit}',
  degraded: 'Connection degraded',
  last: 'Last',
  long: 'Long',
  short: 'Short',
  modePaper: 'Paper',
  modeLive: 'Live',
  modeTestnet: 'Testnet',
  orderValue: '≈ {value} {unit}',
  waitingBook: 'Waiting for the order book',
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

/** 文案跟 `t.locale` 走；provider 不依赖核心字典的 key。 */
function copyOf(t: TicketUiProps['t']): Copy {
  return t?.locale === 'en' ? EN : ZH;
}

const LIMIT_LIKE: ReadonlySet<OrderType> = new Set(['limit', 'stop-limit', 'take-profit-limit']);
const CONDITIONAL: ReadonlySet<OrderType> = new Set(['stop-limit', 'stop-market', 'take-profit-limit', 'take-profit-market']);
const MARKET_LIKE: ReadonlySet<OrderType> = new Set(['market', 'stop-market', 'take-profit-market', 'trailing-stop']);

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

const ERROR_FALLBACK: Readonly<Record<string, string>> = {
  'missing-instrument': '请选择标的',
  'unsupported-type': '这个执行器不支持该订单类型',
  'bad-qty': '数量格式不对',
  'lot-size': '数量不符合整手规则',
  'missing-price': '请输入价格',
  'bad-price': '价格无效',
  'missing-trigger': '请输入触发价',
  'bad-trigger': '触发价格式不对',
  'bad-trailing': '追踪比例需在 0–20% 之间',
  'unsupported-tif': '这个执行器不支持该生效时间',
  'post-only-not-supported': '这个执行器不支持只做 maker',
  'post-only-requires-limit': '只做 maker 只适用于限价类订单',
  'price-limit': '价格超出涨跌停',
  'bad-tp-sl': '止盈止损价格无效',
  'tp-sl-not-supported': '该品种不支持止盈止损',
  'quote-needs-price': '请先填写价格或等盘口到达',
  'exceeds-position': '数量超过当前仓位',
  'no-close-position': '当前没有可平的仓位',
  fallback: '请检查输入',
};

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

/** 目录 ticker 可能带市场前缀（`spot:ETH/BTC`、`binance:spot:BTC/USDT`），只留品种。 */
function displayInstrument(symbol: string): string {
  return symbol.replace(/^(?:[a-z][a-z0-9-]*(?::|\.))+/, '');
}

/** 从 `BTCUSDT` / `BTC/USDT` / `BTC-USDT` 取 base。取不到就退回价格单位。 */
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

/** 数量最多留 8 位小数；去掉尾随 0，避免 `0.00100000` 这种输入。 */
function decimalText(value: number, digits = 8): string {
  if (!Number.isFinite(value) || value <= 0) return '';
  /*
   * 不能走 String(Number(...))：2e-8 会变成 "2e-8"，而票据的十进制校验
   * （/^\d+(\.\d+)?$/）不认科学计数法 —— 报单会被判成「数量格式不对」。
   */
  const fixed = value.toFixed(digits);
  return fixed.includes('.') ? fixed.replace(/0+$/, '').replace(/\.$/, '') : fixed;
}

function formatNumber(value: number | undefined, t: TicketUiProps['t'], digits = 2): string {
  if (value === undefined || !Number.isFinite(value)) return '—';
  return value.toLocaleString(numberLocale(t), { maximumFractionDigits: digits });
}

function priceDigitsOf(levels: readonly { readonly price: string }[]): number {
  let digits = 0;
  for (const level of levels) {
    const fraction = level.price.split('.')[1];
    digits = Math.max(digits, fraction === undefined ? 0 : fraction.length);
  }
  return Math.max(1, Math.min(8, digits));
}

function modeLabel(mode: string, copy: Copy): string {
  if (mode === 'live') return copy.modeLive;
  if (mode === 'testnet') return copy.modeTestnet;
  return copy.modePaper;
}

/** 交易员读的仓位方向：正数是多头，负数是空头。 */
function positionQtyOf(props: TicketUiProps, instrument: string): number | undefined {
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
  const t = props.t;
  const copy = copyOf(t);
  const model = createTicketModel(props.action, undefined, { allowEmptyInstruments: true });
  const [draft, setDraft] = useState<TicketDraft>(() => {
    const base = createTicketDraft(model);
    if (props.seed === undefined) return base;
    return {
      ...base,
      // 目录还没到（或清单为空）时也要认持仓种子：平仓票不能因为目录慢一拍就丢掉标的。
      instrument: model.instruments.length === 0 || model.instruments.some((entry) => entry.symbol === props.seed!.instrument)
        ? props.seed!.instrument
        : base.instrument,
      side: props.seed.side,
      type: props.seed.type,
      qty: props.seed.qty,
      price: props.seed.price ?? base.price,
      reduceOnly: props.seed.reduceOnly === true,
      tpSlOpen: props.seed.tpSlOpen === true,
    };
  });
  // 持仓种子里的数量是执行器的规范单位（永续为币）；不能按显示单位重新解释。
  // 合约页默认按计价币（USDT）报数量，与币安 App 一致；切到币种仍可用。
  const [unit, setUnit] = useState<'coin' | 'quote'>(props.seed !== undefined ? 'coin' : 'quote');
  const [picking, setPicking] = useState(false);
  const [touched, setTouched] = useState(false);
  const [closeMode, setCloseMode] = useState(props.seed?.reduceOnly === true);

  const reportedInstrument = useRef<string | undefined>(undefined);
  useEffect(() => {
    if (reportedInstrument.current === draft.instrument) return;
    reportedInstrument.current = draft.instrument;
    props.onInstrumentChange?.(draft.instrument);
  }, [draft.instrument, props.onInstrumentChange]);

  /*
   * 切标的不能带着上一只的数量/价格提交：单位、tick、盘口全变了。执行器/品种变化
   * 由外层 key 重挂，这里只管标的。
   */
  const lastInstrument = useRef(draft.instrument);
  useEffect(() => {
    if (lastInstrument.current === draft.instrument) return;
    lastInstrument.current = draft.instrument;
    setDraft((current) => ({
      ...current,
      qty: '', price: '', triggerPrice: '', trailingPercent: '', takeProfit: '', stopLoss: '',
    }));
  }, [draft.instrument]);

  const hasSeam = props.loadBook !== undefined || props.subscribeBook !== undefined || props.book !== undefined;
  const book = useOrderBookFeed({
    venue: props.action.pluginId,
    instrument: draft.instrument,
    market: props.executor.marketType ?? '',
    ...(props.book === undefined ? {} : { book: props.book }),
    ...(props.loadBook === undefined ? {} : { loadBook: props.loadBook }),
    ...(props.subscribeBook === undefined ? {} : { subscribeBook: props.subscribeBook }),
  });
  const bookState = book.levels.length > 0 ? 'ready' : book.loading ? 'loading' : hasSeam ? 'empty' : 'none';

  const priceDigits = useMemo(() => priceDigitsOf(book.levels), [book.levels]);
  const best = useMemo(() => {
    let bid: number | undefined;
    let ask: number | undefined;
    for (const level of book.levels) {
      const price = numeric(level.price);
      if (price === undefined) continue;
      if (level.side === 'ask') ask = ask === undefined ? price : Math.min(ask, price);
      else bid = bid === undefined ? price : Math.max(bid, price);
    }
    const mid = bid !== undefined && ask !== undefined ? (bid + ask) / 2 : ask ?? bid;
    return { bid, ask, mid };
  }, [book.levels]);

  /* 限价类读「价格」，止损市价/追踪止损读「参考价」；纯市价不读草稿里的旧价。 */
  const typedPrice = numeric(draft.price);
  const explicitPrice = limitLike(draft.type) || (marketLike(draft.type) && draft.type !== 'market') ? typedPrice : undefined;
  const referencePrice = explicitPrice ?? best.mid;
  const baseUnit = baseOf(draft.instrument, '');
  const coinUnit = baseUnit === '' ? (unit === 'quote' ? '' : model.priceUnit) : baseUnit;
  const quoteUnit = model.priceUnit;

  const displayQty = numeric(draft.qty);
  const coinQty = displayQty === undefined
    ? undefined
    : unit === 'quote'
      ? (referencePrice === undefined || referencePrice <= 0 ? undefined : displayQty / referencePrice)
      : displayQty;
  const quoteValue = displayQty === undefined || referencePrice === undefined ? undefined : coinQty === undefined ? undefined : coinQty * referencePrice;
  const orderValue = coinQty !== undefined && (explicitPrice ?? referencePrice) !== undefined
    ? coinQty * (explicitPrice ?? referencePrice)!
    : undefined;

  const equity = numeric(props.account.equity);
  const leverage = props.account.leverage;
  const positionQty = positionQtyOf(props, draft.instrument);
  const positionLong = positionQty !== undefined && positionQty > 0;
  const positionShort = positionQty !== undefined && positionQty < 0;
  const hasClosePosition = positionLong || positionShort;
  const closeQty = positionQty !== undefined && hasClosePosition ? Math.abs(positionQty) : undefined;
  const maxCoin = closeMode
    ? closeQty
    : leverage !== undefined && equity !== undefined && referencePrice !== undefined && referencePrice > 0
      ? (equity * leverage) / referencePrice
      : undefined;
  const margin = leverage !== undefined && leverage > 0 && orderValue !== undefined ? orderValue / leverage : undefined;
  const maxNotional = maxCoin !== undefined && referencePrice !== undefined ? maxCoin * referencePrice : undefined;
  const priceReady = LIMIT_LIKE.has(draft.type) ? explicitPrice !== undefined && explicitPrice > 0 : true;

  const input: TicketInput = {
    instrument: draft.instrument,
    side: draft.side,
    type: draft.type,
    qty: coinQty === undefined ? '' : decimalText(coinQty),
    price: limitLike(draft.type) ? draft.price : undefined,
    ...(referencePrice !== undefined && referencePrice > 0 ? { referencePrice: String(referencePrice) } : {}),
    ...(CONDITIONAL.has(draft.type) ? { triggerPrice: draft.triggerPrice } : {}),
    ...(draft.type === 'trailing-stop' ? { trailingPercent: draft.trailingPercent } : {}),
    ...(LIMIT_LIKE.has(draft.type) ? { timeInForce: draft.timeInForce, postOnly: draft.postOnly } : {}),
    ...(draft.tpSlOpen && draft.takeProfit !== '' ? { takeProfit: draft.takeProfit } : {}),
    ...(draft.tpSlOpen && draft.stopLoss !== '' ? { stopLoss: draft.stopLoss } : {}),
    ...(closeMode ? { reduceOnly: true } : {}),
  };
  const validation = validateTicket(model, input);
  const localError = (() => {
    if (draft.qty === '') return undefined;
    if (closeMode && !hasClosePosition) return 'no-close-position';
    if (closeMode && closeQty !== undefined && coinQty !== undefined && coinQty > closeQty + 1e-12) return 'exceeds-position';
    if (unit === 'quote' && coinQty === undefined) return 'quote-needs-price';
    return undefined;
  })();
  const canSubmit = localError === undefined && validation.ok;
  const submitDisabled = props.disabled === true || !canSubmit;
  const errorCode = localError ?? (validation.ok ? undefined : validation.code);
  /* 选了标的/切了模式不等于填了单：空表单不弹「数量无效」。 */
  const hasAnyInput = draft.qty !== '' || draft.price !== '' || draft.triggerPrice !== ''
    || draft.trailingPercent !== '' || draft.takeProfit !== '' || draft.stopLoss !== '';

  function update(patch: Partial<TicketDraft>): void {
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
      setUnit(next);
      setDraft((entry) => ({ ...entry, qty: '' }));
      return;
    }
    const converted = next === 'coin' ? current / referencePrice : current * referencePrice;
    setUnit(next);
    setDraft((entry) => ({ ...entry, qty: decimalText(converted) }));
  }

  function applyBest(): void {
    /*
     * 开仓时「最优价」填中间价：两个大按钮同时在场，没有先选边，按买一/卖一
     * 填都会把另一边的用户放到会立即成交的价格上。平仓时按要平的方向取对手价。
     */
    const price = closeMode
      ? (positionShort ? best.ask : best.bid)
      : best.mid;
    if (price === undefined) return;
    update({ price: decimalText(price, priceDigits) });
  }

  function applyQuick(amount: number): void {
    if (referencePrice === undefined || referencePrice <= 0) return;
    const coin = amount / referencePrice;
    update({ qty: decimalText(unit === 'coin' ? coin : amount) });
  }

  function applyPercent(percent: number): void {
    if (maxCoin === undefined || referencePrice === undefined || referencePrice <= 0) return;
    const coin = (maxCoin * percent) / 100;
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
    const result = ticketActionCall(model, { ...input, side }, 'binance-perp');
    if (!result.ok) return;
    props.submit({ actionName: 'order.place', args: result.call.args as Readonly<Record<string, unknown>> });
  }

  const sliderVisible = maxCoin !== undefined && maxCoin > 0 && priceReady;
  /* 有仓位比例滑块时不再叠一行快捷金额；没有可算的上限时才用 $ 快捷额度。 */
  const quickEnabled = LIMIT_LIKE.has(draft.type) && priceReady && !sliderVisible;
  const tifVisible = LIMIT_LIKE.has(draft.type);
  const sliderPercent = maxCoin === undefined || coinQty === undefined || maxCoin <= 0
    ? 0
    : Math.max(0, Math.min(100, Math.round((coinQty / maxCoin) * 100)));
  const closeBuyDisabled = closeMode && !positionShort;
  const closeSellDisabled = closeMode && !positionLong;
  /* 平仓时「可提交」的那一侧由仓位方向决定；开仓时用草稿里的方向。 */
  const primarySide: Side = closeMode
    ? (positionShort ? 'buy' : 'sell')
    : draft.side;

  return (
    <div
      className="dsh-invest-binance-perp"
      data-ticket
      data-ticket-kind={model.kind}
      data-book={bookState}
      data-side={draft.side}
      data-executor-ui="binance"
      data-executor-ui-slot="ticket"
      data-binance-perp-ticket
    >
      <div className="dsh-invest-binance-perp-head">
        <div className="dsh-invest-binance-perp-symbol">
          {props.onPickSymbol === undefined ? (
            model.instruments.length === 0 ? (
              <label className="dsh-invest-binance-perp-symbol-main">
                <span className="dsh-invest-binance-perp-mark" aria-hidden="true">B</span>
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
                <span className="dsh-invest-binance-perp-mark" aria-hidden="true">B</span>
                <select
                  className="dsh-invest-binance-perp-symbol-input"
                  data-ticket-instrument
                  aria-label={t?.('executor.ticket.symbol') ?? '标的'}
                  value={draft.instrument}
                  onChange={(event) => update({ instrument: event.target.value })}
                >
                  {model.instruments.map((entry) => (
                    <option key={entry.symbol} value={entry.symbol}>{entry.label ?? entry.symbol}</option>
                  ))}
                </select>
                <span className="dsh-invest-binance-perp-badge">{copy.perpBadge}</span>
                <svg className="dsh-invest-binance-perp-symbol-chevron" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" aria-hidden="true"><path d="m6 9 6 6 6-6" /></svg>
              </label>
            )
          ) : (
            <button
              className="dsh-invest-binance-perp-symbol-main"
              type="button"
              data-ticket-instrument-picker
              aria-haspopup="dialog"
              aria-busy={picking}
              aria-label={draft.instrument === '' ? '选择标的' : `选择标的：${displayInstrument(draft.instrument)}`}
              disabled={picking}
              onClick={() => { void pickSymbol(); }}
            >
              <span className="dsh-invest-binance-perp-mark" aria-hidden="true">B</span>
              <span className="dsh-invest-binance-perp-symbol-name">{draft.instrument === '' ? '选择标的' : displayInstrument(draft.instrument)}</span>
              <span className="dsh-invest-binance-perp-badge">{copy.perpBadge}</span>
              <svg className="dsh-invest-binance-perp-symbol-chevron" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" aria-hidden="true"><path d="m6 9 6 6 6-6" /></svg>
            </button>
          )}
          <OpenDetailButton t={t} instrument={draft.instrument} {...(props.onOpenInstrument === undefined ? {} : { onOpen: props.onOpenInstrument })} />
        </div>
        <div className="dsh-invest-binance-perp-meta">
          <span>{t?.('executor.ticket.settlement', { mode: modeLabel(props.executor.mode, copy), unit: quoteUnit }) ?? copy.settlement.replace('{mode}', modeLabel(props.executor.mode, copy)).replace('{unit}', quoteUnit)}</span>
          {props.executor.health === 'degraded' ? <span>{copy.degraded}</span> : null}
        </div>
      </div>

      <div className="dsh-invest-binance-perp-layout">
        <form className="dsh-invest-binance-perp-form" onSubmit={(event) => { event.preventDefault(); }}>
          <div className="dsh-invest-binance-perp-tabs" role="group" aria-label="开仓或平仓">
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
              aria-checked={closeMode}
              onClick={() => { setTouched(true); setCloseMode(true); }}
            >
              {copy.close}
            </button>
          </div>

          {leverage === undefined ? null : (
            <div className="dsh-invest-binance-perp-chips">
              <span className="dsh-invest-binance-perp-chip">{copy.linear}</span>
              <span className="dsh-invest-binance-perp-chip">{leverage}x</span>
            </div>
          )}

          <div className="dsh-invest-binance-perp-select" data-ticket-type={draft.type}>
            <select
              data-ticket-type-select
              aria-label={t?.('executor.ticket.orderType') ?? '订单类型'}
              value={draft.type}
              onChange={(event) => update({ type: event.target.value as OrderType })}
            >
              {model.orderTypes.map((type) => (
                <option key={type} value={type} data-ticket-type-option={type}>{copy.types[type] ?? type}</option>
              ))}
            </select>
            <svg className="dsh-invest-binance-perp-select-chevron" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" aria-hidden="true"><path d="m6 9 6 6 6-6" /></svg>
          </div>

          {LIMIT_LIKE.has(draft.type) || (MARKET_LIKE.has(draft.type) && draft.type !== 'market') ? (
            <label className="dsh-invest-binance-perp-field">
              <span className="dsh-invest-binance-perp-field-label dsh-invest-binance-perp-field-label-row">
                <span>{LIMIT_LIKE.has(draft.type) ? `${copy.price} (${quoteUnit})` : `${t?.('executor.ticket.referencePrice') ?? '参考价'} (${quoteUnit})`}</span>
                {LIMIT_LIKE.has(draft.type) && best.mid !== undefined ? <span className="dsh-invest-binance-perp-last">{copy.last} {formatNumber(best.mid, t, priceDigits)}</span> : null}
              </span>
              <span className="dsh-invest-binance-perp-field-line">
                <input
                  className="dsh-invest-binance-perp-input"
                  data-ticket-price
                  inputMode="decimal"
                  value={draft.price}
                  aria-label={copy.price}
                  placeholder="—"
                  onChange={(event) => update({ price: event.target.value })}
                />
                {LIMIT_LIKE.has(draft.type) ? (
                  <button
                    className="dsh-invest-binance-perp-best"
                    type="button"
                    data-ticket-best-price
                    disabled={best.mid === undefined}
                    onClick={applyBest}
                  >
                    {copy.best}
                  </button>
                ) : null}
              </span>
            </label>
          ) : null}

          {CONDITIONAL.has(draft.type) ? (
            <label className="dsh-invest-binance-perp-field">
              <span className="dsh-invest-binance-perp-field-label">{t?.('executor.ticket.triggerPrice') ?? '触发价'} ({quoteUnit})</span>
              <input
                className="dsh-invest-binance-perp-input"
                data-ticket-trigger
                inputMode="decimal"
                value={draft.triggerPrice}
                aria-label={t?.('executor.ticket.triggerPrice') ?? '触发价'}
                onChange={(event) => update({ triggerPrice: event.target.value })}
              />
            </label>
          ) : null}

          {draft.type === 'trailing-stop' ? (
            <label className="dsh-invest-binance-perp-field">
              <span className="dsh-invest-binance-perp-field-label">{t?.('executor.ticket.trailingPercent') ?? '追踪比例'}</span>
              <span className="dsh-invest-binance-perp-field-line">
                <input
                  className="dsh-invest-binance-perp-input"
                  data-ticket-trailing
                  inputMode="decimal"
                  value={draft.trailingPercent}
                  aria-label={t?.('executor.ticket.trailingPercent') ?? '追踪比例'}
                  onChange={(event) => update({ trailingPercent: event.target.value })}
                />
                <span className="dsh-invest-binance-perp-unit">%</span>
              </span>
            </label>
          ) : null}

          <label className="dsh-invest-binance-perp-field">
            <span className="dsh-invest-binance-perp-field-label">
              {copy.qty}
              {closeMode && closeQty !== undefined ? ` · ${copy.maxClose} ${decimalText(closeQty)} ${coinUnit}` : ''}
            </span>
            <span className="dsh-invest-binance-perp-field-line">
              <input
                className="dsh-invest-binance-perp-input"
                data-ticket-qty
                inputMode="decimal"
                value={draft.qty}
                aria-label={copy.qty}
                onChange={(event) => update({ qty: event.target.value })}
              />
              <select
                className="dsh-invest-binance-perp-unit-select"
                data-ticket-unit
                aria-label="数量单位"
                value={unit}
                onChange={(event) => changeUnit(event.target.value === 'quote' ? 'quote' : 'coin')}
              >
                <option value="quote">{quoteUnit}</option>
                <option value="coin">{coinUnit}</option>
              </select>
            </span>
          </label>

          {sliderVisible ? (
            <div className="dsh-invest-binance-perp-slider">
              <input
                type="range"
                min={0}
                max={100}
                step={1}
                value={sliderPercent}
                aria-label="仓位比例"
                data-ticket-percent
                onChange={(event) => { applyPercent(Number(event.target.value)); }}
              />
              <div className="dsh-invest-binance-perp-slider-marks" aria-hidden="true">
                <span>0%</span><span>25%</span><span>50%</span><span>75%</span><span>100%</span>
              </div>
            </div>
          ) : null}

          {quickEnabled ? (
            <span className="dsh-invest-binance-perp-chips" data-ticket-quick>
              {[25, 50, 100, 250].map((amount) => (
                <button key={amount} className="dsh-invest-binance-perp-chip" type="button" onClick={() => { applyQuick(amount); }}>
                  ${amount}
                </button>
              ))}
            </span>
          ) : null}

          <div className="dsh-invest-binance-perp-hint">
            <span>
              {draft.qty === ''
                ? null
                : unit === 'quote'
                  ? (coinQty === undefined ? copy.waitingBook : copy.orderValue.replace('{value}', formatNumber(coinQty, t, 8)).replace('{unit}', coinUnit))
                  : (quoteValue === undefined ? copy.waitingBook : copy.orderValue.replace('{value}', formatNumber(quoteValue, t, 2)).replace('{unit}', quoteUnit))}
            </span>
            {model.tickSize === undefined ? null : <b>{t?.('executor.ticket.tickSize', { tick: model.tickSize, unit: quoteUnit }) ?? `最小价格变动 ${model.tickSize} ${quoteUnit}`}</b>}
          </div>

          <div className="dsh-invest-binance-perp-available">
            <span>{props.executor.mode === 'paper' ? copy.available : copy.equity}</span>
            <b data-empty={props.account.equity === null ? '' : undefined}>
              {props.account.equity === null ? copy.unread : `${props.account.equity} ${props.account.currency ?? quoteUnit}`}
            </b>
          </div>

          <div className="dsh-invest-binance-perp-options">
            {model.supportsTpSl ? (
              <label className="dsh-invest-binance-perp-check">
                <input
                  type="checkbox"
                  data-ticket-tpsl-toggle
                  checked={draft.tpSlOpen}
                  onChange={(event) => update({ tpSlOpen: event.target.checked })}
                />
                <span>{copy.tpsl}</span>
              </label>
            ) : null}
            {tifVisible ? (
              <label className="dsh-invest-binance-perp-tif">
                <span>{copy.tif}</span>
                <select
                  data-ticket-tif
                  aria-label={t?.('executor.ticket.timeInForce') ?? '生效时间'}
                  value={draft.timeInForce}
                  onChange={(event) => update({ timeInForce: event.target.value as TicketModel['timeInForces'][number] })}
                >
                  {model.timeInForces.map((value) => (
                    <option key={value} value={value}>{value}</option>
                  ))}
                </select>
              </label>
            ) : null}
            {draft.type === 'limit' && model.postOnly ? (
              <label className="dsh-invest-binance-perp-switch">
                <input type="checkbox" data-ticket-post-only checked={draft.postOnly} onChange={(event) => update({ postOnly: event.target.checked })} />
                <span>{copy.postOnly}</span>
              </label>
            ) : null}
          </div>

          {model.supportsTpSl && draft.tpSlOpen ? (
            <div className="dsh-invest-binance-perp-tpsl-fields">
              <label className="dsh-invest-binance-perp-tpsl-field">
                <span>{t?.('executor.ticket.takeProfit') ?? '止盈'}</span>
                <input data-ticket-tp inputMode="decimal" value={draft.takeProfit} aria-label={t?.('executor.ticket.takeProfitPrice') ?? '止盈价'} onChange={(event) => update({ takeProfit: event.target.value })} />
                <span className="dsh-invest-binance-perp-tpsl-unit">{quoteUnit}</span>
              </label>
              <label className="dsh-invest-binance-perp-tpsl-field">
                <span>{t?.('executor.ticket.stopLoss') ?? '止损'}</span>
                <input data-ticket-sl inputMode="decimal" value={draft.stopLoss} aria-label={t?.('executor.ticket.stopLossPrice') ?? '止损价'} onChange={(event) => update({ stopLoss: event.target.value })} />
                <span className="dsh-invest-binance-perp-tpsl-unit">{quoteUnit}</span>
              </label>
            </div>
          ) : null}

          <div className="dsh-invest-binance-perp-footer">
            <div className="dsh-invest-binance-perp-summary" data-ticket-summary>
              <span>{copy.notional}</span>
              <b>{formatNumber(orderValue, t)}</b>
              <span>{copy.margin}</span>
              <b>{margin === undefined ? '—' : formatNumber(margin, t)}</b>
              <span>{closeMode ? copy.maxClose : copy.maxOpen}</span>
              <b>
                {closeMode
                  ? (maxCoin === undefined ? '—' : `${formatNumber(maxCoin, t, 8)} ${coinUnit}`)
                  : (maxNotional === undefined ? '—' : `${formatNumber(maxNotional, t, 2)} ${quoteUnit}`)}
              </b>
              <span>{copy.position}</span>
              <b data-ticket-position>
                {positionQty === undefined
                  ? copy.none
                  : `${formatNumber(Math.abs(positionQty), t, 8)} · ${positionQty < 0 ? copy.short : copy.long}`}
              </b>
            </div>

            {touched && hasAnyInput && errorCode !== undefined ? (
              <p className="dsh-invest-binance-perp-error" data-ticket-error role="status">{errorText(t, errorCode)}</p>
            ) : null}

            <div className="dsh-invest-binance-perp-actions">
              <button
                className="dsh-invest-binance-perp-action dsh-invest-binance-perp-action-long"
                type="button"
                data-ticket-side-buy
                data-ticket-submit-long
                {...(primarySide === 'buy' ? { 'data-ticket-submit': '' } : {})}
                aria-label={closeMode ? copy.closeShort : copy.openLong}
                disabled={submitDisabled || closeBuyDisabled}
                onClick={() => { submit('buy'); }}
              >
                {closeMode ? copy.closeShort : copy.openLong}
                <small>{closeMode ? copy.buy : copy.bullish}</small>
              </button>
              <button
                className="dsh-invest-binance-perp-action dsh-invest-binance-perp-action-short"
                type="button"
                data-ticket-side-sell
                data-ticket-submit-short
                {...(primarySide === 'sell' ? { 'data-ticket-submit': '' } : {})}
                aria-label={closeMode ? copy.closeLong : copy.openShort}
                disabled={submitDisabled || closeSellDisabled}
                onClick={() => { submit('sell'); }}
              >
                {closeMode ? copy.closeLong : copy.openShort}
                <small>{closeMode ? copy.sell : copy.bearish}</small>
              </button>
            </div>
          </div>
        </form>

        {hasSeam ? (
          <div className="dsh-invest-binance-perp-book">
            <OrderBook
              t={t}
              levels={book.levels}
              priceUnit={quoteUnit}
              quantityUnit={coinUnit}
              instrument={draft.instrument}
              loading={book.loading}
            />
          </div>
        ) : null}
      </div>
    </div>
  );
}

function limitLike(type: OrderType): boolean {
  return LIMIT_LIKE.has(type);
}

function marketLike(type: OrderType): boolean {
  return MARKET_LIKE.has(type);
}
