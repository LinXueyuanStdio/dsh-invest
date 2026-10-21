/**
 * Vela 侧栏的下单面板。
 *
 * 面板本身是纯 DOM(与 `chart/extensions.ts` 的其余贡献一致):Vela 的
 * `registerSidePanel` 只给一个 body 元素,这里负责把 Binance 风格的表单画进去、
 * 读账户/持仓、并在没有会话 Run 时维护一条不绑会话的 Manual Run。
 *
 * 纯映射与文案函数单独导出,便于在没有 DOM 的用例里钉住「标的怎么写、账户选谁、
 * 失败码怎么说」。
 *
 * @module dsh-invest/client/chart/order-panel
 */

import {
  accountIdOfRun,
  DEFAULT_RISK_LIMITS,
  protectiveOrderType,
  type AccountSummary,
  type HoldingView,
  type TradingAccount,
  type TradingRun,
} from '../../shared/trading/index.ts';
import { ArrowLeftRight, ChevronDown, Gem, RefreshCw, Settings, createElement as lucideElement } from 'lucide';
import { sharedBarStore } from '@luxalgo/vela';
import type { ExecutorInfo, PendingApproval, PlaceOrderInput, TradingApi, TradingState } from '../trading-api.ts';

/** 面板语言。 */
export type OrderPanelLocale = 'zh' | 'en';

/** 法币/稳定币计价货币,按最长前缀优先匹配。 */
const QUOTE_ASSETS = [
  'FDUSD', 'USDT', 'USDC', 'BUSD', 'TUSD', 'DAI',
  'BTC', 'ETH', 'BNB', 'USD', 'EUR', 'TRY', 'BRL', 'JPY',
] as const;

/**
 * 标的里的 provider 段:`BINANCE.HOST:BTCUSDT` → `binance`。
 * @param symbol - Vela 标的。
 * @returns 小写 provider;没有 provider 段时为空串。
 */
export function venueOfSymbol(symbol: string): string {
  const at = symbol.indexOf(':');
  if (at < 0) return '';
  return symbol.slice(0, at).replace(/\.host$/i, '').toLowerCase();
}

/**
 * 交易用的 `BASE/QUOTE`。
 *
 * Vela 的 ticker 是交易所写法(`BTCUSDT`、`BTC-USD`),而交易运行时用
 * `BTC/USDT` 做标的键(paper 的 allowlist 与 Binance 的 `binanceSymbol` 都吃它)。
 * @param symbol - Vela 标的。
 * @returns 规整后的交易标的。
 */
export function instrumentOfSymbol(symbol: string): string {
  const at = symbol.indexOf(':');
  const raw = (at < 0 ? symbol : symbol.slice(at + 1)).trim().toUpperCase();
  if (raw === '') return '';
  if (raw.includes('/')) return raw;
  if (raw.includes('-')) return raw.replaceAll('-', '/');
  for (const quote of QUOTE_ASSETS) {
    if (raw.length > quote.length && raw.endsWith(quote)) {
      return `${raw.slice(0, raw.length - quote.length)}/${quote}`;
    }
  }
  return raw;
}

/** 模式的安全排序:testnet → paper → live,其余按原顺序。 */
function modeRank(account: TradingAccount): number {
  if (account.mode === 'testnet') return 0;
  if (account.mode === 'paper') return 1;
  return 2;
}

/**
 * 当前 K 线 provider 对应的默认账户。
 *
 * 先按执行器 id 找(provider 段就是执行器 id);一个都没有时回落到 paper ——
 * 这也是面板会把「没有 Binance 账户,先用 Paper」说出来的原因。
 * @param accounts - 全部账户。
 * @param symbol - Vela 标的。
 * @returns 默认账户。
 */
export function defaultAccountFor(
  accounts: readonly TradingAccount[],
  symbol: string,
): TradingAccount | undefined {
  const venue = venueOfSymbol(symbol);
  const matched = accounts.filter((account) => account.executorId.toLowerCase() === venue);
  if (matched.length > 0) {
    return [...matched].sort((a, b) => modeRank(a) - modeRank(b))[0];
  }
  const paper = accounts.filter((account) => account.executorId.toLowerCase() === 'paper');
  if (paper.length > 0) return paper[0];
  return accounts[0];
}

/**
 * Manual Run 所属 strategy 的 slug。
 *
 * 用账户 id 派生,一个账户一条;它同时也是恢复时找回 Manual Run 的键。
 * @param accountId - 账户 id。
 * @returns 合法 slug。
 */
export function manualStrategySlug(accountId: string): string {
  const slug = accountId.toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-+|-+$/g, '');
  return `dsh-manual-${slug === '' ? 'account' : slug}`;
}

/** 已知失败码的双语说明。 */
const ERROR_TEXT: Record<string, readonly [string, string]> = {
  'run-not-running': ['这条 Run 不在运行中,先恢复或新建一条。', 'That run is not running; resume or create one.'],
  'run-active': ['该账户已经有一条未结束的 Run,先在交易页停止它。', 'This account already has an open run; stop it on the trade page first.'],
  'run-required': ['这笔单需要一条运行中的 Run。', 'This order needs a running run.'],
  'insufficient-funds': ['可用资金不足。', 'Not enough available funds.'],
  'insufficient-position': ['持仓不足,不能卖这么多。', 'Not enough position to sell that much.'],
  'symbol-not-allowed': ['这个标的不在账户的允许列表里。', 'This symbol is not in the account allowlist.'],
  'max-order-notional': ['超过账户的单笔名义金额上限。', 'Over the account per-order notional limit.'],
  'max-daily-notional': ['超过账户的当日名义金额上限。', 'Over the account daily notional limit.'],
  'max-daily-orders': ['超过账户的当日订单数上限。', 'Over the account daily order count.'],
  'max-position-notional': ['超过账户的持仓名义金额上限。', 'Over the account position notional limit.'],
  'max-daily-loss': ['触发当日亏损上限。', 'The daily loss limit was hit.'],
  'max-drawdown': ['触发回撤上限。', 'The drawdown limit was hit.'],
  'consecutive-losses': ['连续亏损达到上限。', 'The consecutive-loss limit was hit.'],
  'kill-switch': ['Kill switch 已拉下,先解除再下单。', 'The kill switch is latched; reset it first.'],
  'strategy-unattached': ['Strategy 还没有挂到当前会话。', 'The strategy is not attached to this session.'],
  'account-not-found': ['账户不存在,可能已被移除。', 'The account no longer exists.'],
  'strategy-not-found': ['Strategy 不存在。', 'The strategy no longer exists.'],
  'executor-missing': ['这个执行器没有注册。', 'That executor is not registered.'],
  'binance-credentials-missing': ['该账户缺少 Binance 密钥。', 'That account has no Binance credentials.'],
  'binance-order-not-filled': ['Binance 没有立即成交。', 'Binance did not fill the order immediately.'],
  'approval-rejected': ['审批被拒绝。', 'The approval was rejected.'],
  'approval-unavailable': ['审批通道不可用。', 'The approval channel is unavailable.'],
  'stale-revision': ['数据已被另一处改动,刷新后再试。', 'The data changed elsewhere; refresh and retry.'],
  'mode-unsupported': ['执行器不支持这个账户模式。', 'The executor does not support this account mode.'],
  'reduce-only-no-position': ['没有可减的持仓。', 'There is no position to reduce.'],
  'order-unknown': ['订单状态未知,先对账。', 'The order state is unknown; reconcile first.'],
};

/**
 * 交易失败的一句话。
 * @param message - host 返回的码或句子。
 * @param locale - 语言。
 * @returns 可读说明;不认识的码原样返回。
 */
export function tradingErrorText(message: string, locale: OrderPanelLocale): string {
  const key = message.trim();
  const entry = ERROR_TEXT[key];
  if (entry === undefined) return key;
  return locale === 'en' ? entry[1] : entry[0];
}


/** 面板需要的 Vela 上下文(只取实际用到的面)。 */
export interface OrderPanelContext {
  /** 当前标的;Vela 在切标的后仍返回新值。 */
  readonly symbol: string;
  readonly timeframe: string;
  /** 图表事件与当前市场;测试可以不给。 */
  readonly chart?: {
    on?(event: string, handler: (payload?: unknown) => void): () => void;
    readonly market?: { readonly symbol?: string };
    readonly data?: {
      resolve?(symbol: string): { readonly provider: string; readonly ticker: string } | null;
    };
  };
  /** 回放状态;缺省按未回放。 */
  readonly replay?: { readonly state?: { readonly active?: boolean } };
  toast(message: string, kind?: 'info' | 'success' | 'error'): void;
}

/** 面板入参。 */
export interface OrderPanelOptions {
  readonly ctx: OrderPanelContext;
  readonly body: HTMLElement;
  readonly locale: OrderPanelLocale;
  readonly api?: TradingApi;
  readonly sessionId?: string;
  readonly openSettings?: () => void;
}

/** 面板句柄。 */
export interface OrderPanelHandle {
  /** 活动 cell 变了(或 Vela 重建了 widget)。 */
  onChart(chart?: unknown): void;
  /** 面板重新打开:重新读账户/Run。 */
  onOpen(): void;
  destroy(): void;
}

/** 交易失败里能带出来的码。 */
function codeOf(error: unknown): string | undefined {
  if (typeof error !== 'object' || error === null) return undefined;
  const code = (error as { code?: unknown }).code;
  return typeof code === 'string' && code !== '' ? code : undefined;
}

/** 一句话说明一个异常。 */
function describeError(error: unknown, locale: OrderPanelLocale): string {
  const code = codeOf(error);
  if (code !== undefined) {
    const mapped = tradingErrorText(code, locale);
    if (mapped !== code) return mapped;
  }
  return tradingErrorText(error instanceof Error ? error.message : String(error), locale);
}

/** 造一个元素。 */
function el<K extends keyof HTMLElementTagNameMap>(
  tag: K,
  className?: string,
  text?: string,
): HTMLElementTagNameMap[K] {
  const node = document.createElement(tag);
  if (className !== undefined) node.className = className;
  if (text !== undefined) node.textContent = text;
  return node;
}

/** 一个普通按钮。 */
function button(label: string, className: string, onClick: () => void): HTMLButtonElement {
  const node = el('button', className, label);
  node.type = 'button';
  node.addEventListener('click', onClick);
  return node;
}

/** 数字去掉多余的尾零。 */
function formatAmount(value: number): string {
  if (!Number.isFinite(value)) return '';
  return String(Number(value.toFixed(8)));
}

/** 金额两位小数。 */
function formatTotal(value: number): string {
  if (!Number.isFinite(value)) return '—';
  return value.toFixed(2);
}

/** 标的的两段。 */
function partsOf(instrument: string): { base: string; quote: string } {
  const at = instrument.indexOf('/');
  if (at < 0) return { base: instrument, quote: '' };
  return { base: instrument.slice(0, at), quote: instrument.slice(at + 1) };
}

/**
 * 从 Vela 的共享 bar 缓存读最后一根收盘价。
 *
 * Vela 的 `bar` 事件只在更新时发;初次加载历史不会补发,所以面板不能只等事件。
 * 键的格式与 `vela-controller` 的 `seriesKey` 一致,provider/ticker 必须来自
 * `chart.data.resolve()`。
 */
export function barCloseFrom(
  resolve: ((symbol: string) => { readonly provider: string; readonly ticker: string } | null) | undefined,
  symbol: string,
  timeframe: string,
  read: (key: string) => readonly { readonly close?: number }[] | undefined,
): number | undefined {
  if (resolve === undefined || symbol === '' || timeframe === '') return undefined;
  const resolved = resolve(symbol);
  if (resolved === null) return undefined;
  const bars = read(`${resolved.provider}|${resolved.ticker}|${timeframe}`);
  const close = bars?.[bars.length - 1]?.close;
  return typeof close === 'number' && Number.isFinite(close) && close > 0 ? close : undefined;
}

/**
 * 把下单面板挂进 Vela 侧栏。
 * @param options - 见 {@link OrderPanelOptions}。
 * @returns 面板句柄。
 */
export function mountOrderPanel(options: OrderPanelOptions): OrderPanelHandle {
  const { ctx, locale, api, sessionId } = options;
  const text = (zh: string, en: string): string => (locale === 'en' ? en : zh);

  let destroyed = false;
  let state: TradingState | undefined;
  let accounts: readonly TradingAccount[] = [];
  let accountId: string | undefined;
  let accountTouched = false;
  let run: TradingRun | undefined;
  let runKind: 'session' | 'manual' | 'none' = 'none';
  let summary: AccountSummary | undefined;
  let positions: readonly HoldingView[] = [];
  let side: 'buy' | 'sell' = 'buy';
  let orderType: 'limit' | 'market' = 'limit';
  let executors: readonly ExecutorInfo[] = [];
  let price = '';
  let amount = '';
  let amountUnit: 'base' | 'quote' = 'base';
  let reduceOnly = false;
  let tpSlOpen = false;
  let tpSlBusy = false;
  let priceDirty = false;
  let lastPrice: number | undefined;
  let pending: { readonly approval: PendingApproval; readonly order: PlaceOrderInput } | undefined;
  let confirming = false;
  let busy = false;
  let error: string | undefined;
  let notice: string | undefined;
  let replayActive = ctx.replay?.state?.active === true;
  let currentSymbol = ctx.symbol;
  let instrumentId = instrumentOfSymbol(currentSymbol);
  let timer: ReturnType<typeof setInterval> | undefined;
  let chartDisposers: Array<() => void> = [];
  let chartSource: { readonly market?: { readonly symbol?: string } } | undefined;
  let lastPriceLookup: Promise<void> | undefined;
  let accountSignature = '';

  const root = el('div', 'dsh-invest-order');

  /** 一个 Lucide 图标。 */
  function iconOf(node: unknown, size = 14): SVGSVGElement {
    const svg = lucideElement(node as Parameters<typeof lucideElement>[0]) as SVGSVGElement;
    svg.setAttribute('width', String(size));
    svg.setAttribute('height', String(size));
    svg.setAttribute('aria-hidden', 'true');
    return svg;
  }

  const head = el('div', 'dsh-invest-order-head');
  const logo = el('span', 'dsh-invest-order-logo');
  logo.append(iconOf(Gem, 20));
  const symbolBlock = el('div', 'dsh-invest-order-symbol-block');
  const symbolEl = el('span', 'dsh-invest-order-symbol');
  const venueEl = el('span', 'dsh-invest-order-venue');
  symbolBlock.append(symbolEl, venueEl);
  const accountSelect = el('select', 'dsh-invest-order-account');
  accountSelect.dataset['testid'] = 'order-panel-account';
  accountSelect.setAttribute('aria-label', text('交易账户', 'Trading account'));
  accountSelect.addEventListener('change', () => {
    accountTouched = true;
    accountId = accountSelect.value;
    confirming = false;
    pending = undefined;
    error = undefined;
    notice = undefined;
    resetOptions();
    void refreshAccount();
  });
  const accountRow = el('label', 'dsh-invest-order-account-row');
  accountRow.append(el('span', 'dsh-invest-order-caption', text('账户', 'Account')), accountSelect);
  accountRow.hidden = true;
  const gear = button('', 'dsh-invest-order-gear', () => { options.openSettings?.(); });
  gear.append(iconOf(Settings, 16));
  gear.dataset['testid'] = 'order-panel-gear';
  gear.setAttribute('aria-label', text('交易设置', 'Trading settings'));
  gear.title = text('交易设置', 'Trading settings');
  const refreshButton = button('', 'dsh-invest-order-refresh', () => { void load(); });
  refreshButton.append(iconOf(RefreshCw, 14));
  refreshButton.dataset['testid'] = 'order-panel-refresh';
  refreshButton.setAttribute('aria-label', text('刷新账户', 'Refresh accounts'));
  refreshButton.title = text('刷新账户', 'Refresh accounts');
  head.append(logo, symbolBlock, gear, refreshButton);

  const accountHint = el('span', 'dsh-invest-order-hint');
  accountHint.hidden = true;

  const types = el('div', 'dsh-invest-order-types');
  const marketType = button(text('市价', 'Market'), 'dsh-invest-order-type', () => {
    orderType = 'market';
    confirming = false;
    error = undefined;
    paint();
  });
  marketType.dataset['testid'] = 'order-panel-market';
  const limitType = button(text('限价', 'Limit'), 'dsh-invest-order-type', () => {
    orderType = 'limit';
    confirming = false;
    error = undefined;
    paint();
  });
  limitType.dataset['testid'] = 'order-panel-limit';
  limitType.dataset['active'] = 'true';
  const advancedType = button('', 'dsh-invest-order-type', () => { toggleAdvanced(); });
  advancedType.dataset['testid'] = 'order-panel-advanced';
  advancedType.setAttribute('aria-haspopup', 'menu');
  advancedType.setAttribute('aria-expanded', 'false');
  advancedType.append(document.createTextNode(text('高级', 'Advanced')), iconOf(ChevronDown, 12));
  types.append(marketType, limitType, advancedType);

  const sides = el('div', 'dsh-invest-order-sides');
  const buyButton = button(text('买入', 'Buy'), 'dsh-invest-order-side', () => { side = 'buy'; confirming = false; paint(); });
  buyButton.dataset['testid'] = 'order-panel-side-buy';
  buyButton.dataset['side'] = 'buy';
  const sellButton = button(text('卖出', 'Sell'), 'dsh-invest-order-side', () => { side = 'sell'; confirming = false; paint(); });
  sellButton.dataset['testid'] = 'order-panel-side-sell';
  sellButton.dataset['side'] = 'sell';
  sides.append(buyButton, sellButton);

  const priceCard = el('div', 'dsh-invest-order-card dsh-invest-order-price-card');
  const priceLabel = el('span', 'dsh-invest-order-card-label');
  const priceInput = el('input', 'dsh-invest-order-price-input');
  priceInput.type = 'text';
  priceInput.inputMode = 'decimal';
  priceInput.dataset['testid'] = 'order-panel-price';
  priceInput.setAttribute('aria-label', text('限价', 'Limit price'));
  priceInput.placeholder = '0';
  priceInput.addEventListener('input', () => {
    price = priceInput.value;
    priceDirty = true;
    confirming = false;
    error = undefined;
    paintComputed();
  });
  const priceUnit = el('span', 'dsh-invest-order-card-unit');
  const lastButton = button(text('最新价', 'Last'), 'dsh-invest-order-last', () => {
    if (lastPrice === undefined) return;
    price = formatAmount(lastPrice);
    priceDirty = false;
    confirming = false;
    paint();
  });
  lastButton.dataset['testid'] = 'order-panel-last';
  priceCard.append(priceLabel, priceInput, priceUnit, lastButton);

  const amountCard = el('div', 'dsh-invest-order-card dsh-invest-order-amount-card');
  const amountHead = el('div', 'dsh-invest-order-amount-head');
  const qtyLabel = el('span', 'dsh-invest-order-card-label');
  const currencyPill = button('', 'dsh-invest-order-currency-pill', () => { toggleAmountUnit(); });
  currencyPill.type = 'button';
  currencyPill.dataset['testid'] = 'order-panel-currency';
  currencyPill.setAttribute('aria-label', text('切换数量单位', 'Switch amount unit'));
  currencyPill.title = text('切换数量单位', 'Switch amount unit');
  const currencyText = el('span', 'dsh-invest-order-currency-text');
  currencyPill.append(currencyText, iconOf(ArrowLeftRight, 12));
  amountHead.append(qtyLabel, currencyPill);
  const amountRow = el('div', 'dsh-invest-order-amount-row');
  const qtyInput = el('input', 'dsh-invest-order-amount-input');
  qtyInput.type = 'text';
  qtyInput.inputMode = 'decimal';
  qtyInput.dataset['testid'] = 'order-panel-qty';
  qtyInput.setAttribute('aria-label', text('数量', 'Quantity'));
  qtyInput.placeholder = '0';
  qtyInput.addEventListener('input', () => {
    amount = qtyInput.value;
    slider.value = '0';
    sliderLabel.textContent = '0%';
    confirming = false;
    error = undefined;
    paintComputed();
  });
  const qtyUnit = el('span', 'dsh-invest-order-amount-unit');
  amountRow.append(qtyInput, qtyUnit);
  const amountSub = el('div', 'dsh-invest-order-amount-sub');
  amountCard.append(amountHead, amountRow, amountSub);

  const percents = el('div', 'dsh-invest-order-percents');
  const percentButtons: HTMLButtonElement[] = [];
  for (const percent of [25, 50, 75, 100] as const) {
    const percentButton = button(`${percent}%`, 'dsh-invest-order-percent', () => { applyPercent(percent); });
    percentButton.dataset['testid'] = `order-panel-percent-${percent}`;
    percentButtons.push(percentButton);
    percents.append(percentButton);
  }

  const sliderRow = el('div', 'dsh-invest-order-slider');
  const slider = el('input', 'dsh-invest-order-range');
  slider.type = 'range';
  slider.min = '0';
  slider.max = '100';
  slider.step = '1';
  slider.value = '0';
  slider.dataset['testid'] = 'order-panel-range';
  slider.setAttribute('aria-label', text('数量百分比', 'Amount percentage'));
  const sliderLabel = el('span', 'dsh-invest-order-slider-value', '0%');
  slider.addEventListener('input', () => { applyPercent(Number(slider.value)); });
  sliderRow.append(slider, sliderLabel);

  const tpSlRow = button('', 'dsh-invest-order-option-row', () => { toggleTpSl(); });
  tpSlRow.type = 'button';
  tpSlRow.dataset['testid'] = 'order-panel-tpsl';
  tpSlRow.setAttribute('aria-expanded', 'false');
  tpSlRow.append(el('span', 'dsh-invest-order-option-label', text('止盈 / 止损', 'TP / SL')));
  const tpSlPill = el('span', 'dsh-invest-order-option-pill');
  const tpSlPillText = el('span', 'dsh-invest-order-tpsl-state', text('关闭', 'Off'));
  tpSlPill.append(el('span', 'dsh-invest-order-option-dot'), tpSlPillText);
  tpSlRow.append(tpSlPill);

  const tpSlPanel = el('div', 'dsh-invest-order-tpsl-panel');
  tpSlPanel.dataset['testid'] = 'order-panel-tpsl-panel';
  tpSlPanel.hidden = true;
  const tpField = el('label', 'dsh-invest-order-tpsl-field');
  tpField.append(el('span', 'dsh-invest-order-tpsl-label', text('止盈价', 'Take profit')));
  const takeProfitInput = el('input', 'dsh-invest-order-tpsl-input');
  takeProfitInput.type = 'text';
  takeProfitInput.inputMode = 'decimal';
  takeProfitInput.placeholder = '0';
  takeProfitInput.dataset['testid'] = 'order-panel-take-profit';
  tpField.append(takeProfitInput);
  const slField = el('label', 'dsh-invest-order-tpsl-field');
  slField.append(el('span', 'dsh-invest-order-tpsl-label', text('止损价', 'Stop loss')));
  const stopLossInput = el('input', 'dsh-invest-order-tpsl-input');
  stopLossInput.type = 'text';
  stopLossInput.inputMode = 'decimal';
  stopLossInput.placeholder = '0';
  stopLossInput.dataset['testid'] = 'order-panel-stop-loss';
  slField.append(stopLossInput);
  const armProtection = button(text('挂保护单', 'Arm protection'), 'dsh-invest-order-tpsl-action', () => { void armProtectionOrder(); });
  armProtection.type = 'button';
  armProtection.dataset['testid'] = 'order-panel-arm-protection';
  tpSlPanel.append(tpField, slField, armProtection);

  const optionsRow = button('', 'dsh-invest-order-option-row', () => { toggleOptions(); });
  optionsRow.type = 'button';
  optionsRow.dataset['testid'] = 'order-panel-options';
  optionsRow.setAttribute('aria-expanded', 'false');
  optionsRow.append(el('span', 'dsh-invest-order-option-label', text('订单选项', 'Order options')));
  const optionsMeta = el('span', 'dsh-invest-order-option-meta');
  const optionsMetaText = el('span', 'dsh-invest-order-option-meta-text', text('可选', 'Optional'));
  optionsMeta.append(optionsMetaText, iconOf(ChevronDown, 12));
  optionsRow.append(optionsMeta);

  const optionsPanel = el('div', 'dsh-invest-order-options-panel');
  optionsPanel.dataset['testid'] = 'order-panel-options-panel';
  optionsPanel.hidden = true;
  const reduceLabel = el('label', 'dsh-invest-order-option-check');
  const reduceInput = el('input', 'dsh-invest-order-option-checkbox');
  reduceInput.type = 'checkbox';
  reduceInput.dataset['testid'] = 'order-panel-reduce-only';
  reduceInput.addEventListener('change', () => {
    reduceOnly = reduceInput.checked;
    paint();
  });
  reduceLabel.append(reduceInput, el('span', 'dsh-invest-order-option-check-label', text('只减仓', 'Reduce only')));
  optionsPanel.append(reduceLabel);

  const advancedMenu = el('div', 'dsh-invest-order-advanced-menu');
  advancedMenu.dataset['testid'] = 'order-panel-advanced-menu';
  advancedMenu.hidden = true;
  advancedMenu.setAttribute('role', 'menu');
  for (const [zh, en] of [
    ['止损限价', 'Stop-Limit'],
    ['止损市价', 'Stop-Market'],
    ['止盈限价', 'Take-Profit Limit'],
    ['止盈市价', 'Take-Profit Market'],
    ['阶梯', 'Trailing'],
  ] as const) {
    const item = button(text(zh, en), 'dsh-invest-order-advanced-item', () => {});
    item.disabled = true;
    item.setAttribute('role', 'menuitem');
    advancedMenu.append(item);
  }
  advancedMenu.append(el('p', 'dsh-invest-order-advanced-note', text('当前执行器只支持限价单。', 'The executor only supports limit orders.')));

  const summaryEl = el('section', 'dsh-invest-order-summary');
  const summaryHead = el('div', 'dsh-invest-order-summary-head');
  const summaryTitle = el('strong', 'dsh-invest-order-summary-title', text('摘要', 'Summary'));
  const summaryKind = el('span', 'dsh-invest-order-summary-kind');
  summaryHead.append(summaryTitle, summaryKind);
  const summaryList = el('dl', 'dsh-invest-order-summary-list');

  /** 摘要里的一行。 */
  const summaryRow = (label: string): { row: HTMLElement; value: HTMLElement } => {
    const row = el('div', 'dsh-invest-order-summary-row');
    const value = el('dd', 'dsh-invest-order-summary-value');
    row.append(el('dt', 'dsh-invest-order-summary-key', label), value);
    return { row, value };
  };

  const totalRow = summaryRow(text('订单价值', 'Order value'));
  const totalEl = totalRow.value;
  totalEl.dataset['testid'] = 'order-panel-total';
  const availableRow = summaryRow(text('可用', 'Available'));
  const availableEl = availableRow.value;
  availableEl.dataset['testid'] = 'order-panel-available';
  const positionRow = summaryRow(text('当前仓位', 'Position'));
  const positionEl = positionRow.value;
  const runRow = summaryRow('Run');
  const runEl = runRow.value;
  runEl.classList.add('dsh-invest-order-run');
  summaryList.append(totalRow.row, availableRow.row, positionRow.row, runRow.row);
  const warningEl = el('p', 'dsh-invest-order-warning');
  warningEl.dataset['testid'] = 'order-panel-warning';
  warningEl.hidden = true;
  summaryEl.append(summaryHead, summaryList, warningEl);

  const status = el('p', 'dsh-invest-order-status');
  status.dataset['testid'] = 'order-panel-status';
  status.setAttribute('role', 'status');

  const approval = el('div', 'dsh-invest-order-approval');
  approval.dataset['testid'] = 'order-panel-approval';
  approval.hidden = true;
  const approvalTitle = el('strong', 'dsh-invest-order-approval-title', text('这笔单需要人确认', 'This order needs approval'));
  const approvalSummary = el('p', 'dsh-invest-order-approval-summary');
  const approvalCountdown = el('p', 'dsh-invest-order-approval-countdown');
  const approvalActions = el('div', 'dsh-invest-order-approval-actions');
  const approveButton = button(text('批准', 'Approve'), 'dsh-invest-order-approve', () => { void decidePending('allowed-once'); });
  approveButton.dataset['testid'] = 'order-panel-approve';
  const rejectButton = button(text('拒绝', 'Reject'), 'dsh-invest-order-reject', () => { void decidePending('rejected'); });
  rejectButton.dataset['testid'] = 'order-panel-reject';
  approvalActions.append(approveButton, rejectButton);
  approval.append(approvalTitle, approvalSummary, approvalCountdown, approvalActions);

  const footer = el('div', 'dsh-invest-order-footer');
  const connectButton = button(text('连接 Binance', 'Connect Binance'), 'dsh-invest-order-connect-button', () => { options.openSettings?.(); });
  connectButton.dataset['testid'] = 'order-panel-connect';
  const submit = el('button', 'dsh-invest-order-submit');
  submit.type = 'button';
  submit.dataset['testid'] = 'order-panel-submit';
  submit.addEventListener('click', () => { void submitOrder(); });
  footer.append(connectButton, submit);

  const scroll = el('div', 'dsh-invest-order-scroll');
  scroll.append(head, accountRow, accountHint, types, sides, priceCard, amountCard, percents, sliderRow, tpSlRow, tpSlPanel, optionsRow, optionsPanel);
  const bottom = el('div', 'dsh-invest-order-bottom');
  bottom.append(status, approval, summaryEl, footer);
  root.append(scroll, bottom, advancedMenu);

  /*
   * Vela 的 panel body 自带 8px padding 和它自己的主题底色。下单面板要像 Binance
   * 一样铺满整列,所以把 body 的内边距/底色接管掉,并给祖先 panel 一个只作用于
   * 本面板的类(标题栏也跟着走主题色)。
   */
  options.body.style.padding = '0';
  options.body.style.overflow = 'hidden';
  const panelShell = options.body.closest('.vela-panel');
  panelShell?.classList.add('dsh-invest-order-panel');
  options.body.append(root);

  /** 当前账户。 */
  function accountOf(): TradingAccount | undefined {
    return accounts.find((item) => item.id === accountId);
  }

  /** 市价是否可用:执行器声明 + 非实盘 + 有最新价。 */
  function marketSupportedNow(): boolean {
    const account = accountOf();
    if (account === undefined || account.mode === 'live') return false;
    if (lastPrice === undefined || !(lastPrice > 0)) return false;
    const executor = executors.find((item) => item.id === account.executorId);
    if (executor === undefined || !executor.modes.includes(account.mode)) return false;
    return (executor.orderTypes ?? ['limit']).includes('market');
  }

  /** 缓存键不一致时,直接问图表注册的 provider 要最近两根 bar。 */
  function ensureLastPrice(): void {
    if (lastPrice !== undefined || lastPriceLookup !== undefined) return;
    lastPriceLookup = (async () => {
      try {
        const chart = ctx.chart as {
          data?: {
            resolve?(symbol: string): { readonly provider: string; readonly ticker: string } | null;
            providerInstance?(name: string): { getBars?(ticker: string, timeframe: string, range: { limit?: number }): Promise<readonly { readonly close?: number }[]> } | undefined;
          };
        } | undefined;
        const data = chart?.data;
        if (data?.resolve === undefined || data.providerInstance === undefined) return;
        const marketSymbol = chartSource?.market?.symbol;
        const symbols = [currentSymbol, marketSymbol, ctx.symbol, instrumentId.replace(/\//g, ''), instrumentId]
          .filter((symbol): symbol is string => typeof symbol === 'string' && symbol !== '');
        const ticker = instrumentId.replace(/\//g, '');
        const providerNames = [...new Set(['binance', venueOfSymbol(currentSymbol), 'coinbase', 'hyperliquid'])];
        const attempts: Array<{ provider: string; ticker: string }> = [];
        for (const symbol of symbols) {
          const resolved = data.resolve(symbol);
          if (resolved !== null) attempts.push({ provider: resolved.provider, ticker: resolved.ticker });
        }
        for (const providerName of providerNames) attempts.push({ provider: providerName, ticker });
        for (const attempt of attempts) {
          const provider = data.providerInstance(attempt.provider);
          if (provider?.getBars === undefined) continue;
          for (const timeframe of timeframeCandidates(ctx.timeframe)) {
            try {
              const bars = await provider.getBars(attempt.ticker, timeframe, { limit: 2 });
              const close = bars[bars.length - 1]?.close;
              if (typeof close === 'number' && Number.isFinite(close) && close > 0) {
                if (!destroyed) {
                  lastPrice = close;
                  paint();
                }
                return;
              }
            } catch {
              // 这个 provider/timeframe 写法可能不被宿主接受,试下一个。
            }
          }
        }
      } catch {
        // 图表/数据源还没就绪;下一次 paint 会再试。
      } finally {
        lastPriceLookup = undefined;
      }
    })();
  }

  /** 当前标的的持仓数量。 */
  function positionQtyOf(): number {
    return positions.find((position) => position.instrumentId === instrumentId)?.qty ?? 0;
  }

  /** 保护单是否可挂:有持仓 + paper/testnet + 执行器支持市价 + 有最新价。 */
  function protectiveEligible(): boolean {
    const account = accountOf();
    if (account === undefined) return false;
    if (positionQtyOf() <= 0 || lastPrice === undefined || !(lastPrice > 0)) return false;
    const executor = executors.find((item) => item.id === account.executorId);
    if (executor === undefined || !executor.modes.includes(account.mode)) return false;
    return protectiveOrderType(account.mode, executor.orderTypes) !== undefined;
  }

  function toggleTpSl(): void {
    if (tpSlRow.disabled) return;
    tpSlOpen = !tpSlOpen;
    tpSlPanel.hidden = !tpSlOpen;
    tpSlRow.setAttribute('aria-expanded', String(tpSlOpen));
    tpSlPillText.textContent = tpSlOpen ? text('开启', 'On') : text('关闭', 'Off');
  }

  /** 为当前持仓挂 TP/SL;两条腿共用一个 OCO 组。 */
  async function armProtectionOrder(): Promise<void> {
    if (tpSlBusy || api === undefined) return;
    const last = lastPrice;
    /* v8 ignore start -- 按钮 disabled 之外的第二道闸。 */
    if (last === undefined || !(last > 0)) {
      error = text('还没有最新价。', 'No last price yet.');
      paint();
      return;
    }
    /* v8 ignore stop */
    const tp = Number(takeProfitInput.value);
    const sl = Number(stopLossInput.value);
    const hasTp = takeProfitInput.value.trim() !== '';
    const hasSl = stopLossInput.value.trim() !== '';
    if (!hasTp && !hasSl) {
      error = text('至少填一个止盈价或止损价。', 'Enter a take-profit or stop-loss price.');
      paint();
      return;
    }
    if (hasTp && !(tp > last)) {
      error = text('止盈价必须高于最新价。', 'Take profit must be above the last price.');
      paint();
      return;
    }
    if (hasSl && !(sl < last)) {
      error = text('止损价必须低于最新价。', 'Stop loss must be below the last price.');
      paint();
      return;
    }
    tpSlBusy = true;
    error = undefined;
    notice = undefined;
    paint();
    const knownRun = run;
    try {
      if (knownRun !== undefined && knownRun.execution.kind === 'live') {
        error = text('保护单只支持 paper/testnet Run。', 'Protection only supports paper/testnet runs.');
        return;
      }
      const run = await ensureRun();
      /* v8 ignore start -- knownRun 已挡住 live,这里只是兜底。 */
      if (run.execution.kind === 'live') {
        error = text('保护单只支持 paper/testnet Run。', 'Protection only supports paper/testnet runs.');
        return;
      }
      /* v8 ignore stop */
      const qty = positionQtyOf();
      if (qty <= 0) throw new Error('protective-position-required');
      const group = `oco_${run.id}_${Date.now().toString(36)}`;
      let firstId: string | undefined;
      if (hasTp) {
        const order = await api.addProtectiveOrder({
          runId: run.id, instrumentId, side: 'sell', qty, triggerPrice: tp,
          direction: 'above', ocoGroup: group,
        });
        firstId = order.id;
      }
      if (hasSl) {
        try {
          await api.addProtectiveOrder({
            runId: run.id, instrumentId, side: 'sell', qty, triggerPrice: sl,
            direction: 'below', ocoGroup: group,
          });
        } catch (caught) {
          if (firstId !== undefined) await api.cancelProtectiveOrder(firstId).catch(() => false);
          throw caught;
        }
      }
      notice = text('保护单已挂。', 'Protection armed.');
      takeProfitInput.value = '';
      stopLossInput.value = '';
      tpSlOpen = false;
      tpSlPanel.hidden = true;
      tpSlRow.setAttribute('aria-expanded', 'false');
      tpSlPillText.textContent = text('关闭', 'Off');
    } catch (caught) {
      error = describeError(caught, locale);
    } finally {
      tpSlBusy = false;
      paint();
    }
  }

  /** 下单/风控使用的价格:市价用最新价,限价用输入价。 */
  function effectivePrice(): number {
    return orderType === 'market' ? (lastPrice ?? Number.NaN) : Number(price);
  }

  /** Vela 的 bar 缓存可能用 `60`,widget 上下文可能给 `1h`;两种都试。 */
  function timeframeCandidates(value: string): readonly string[] {
    const minute: Record<string, string> = { '1m': '1', '5m': '5', '15m': '15', '30m': '30', '1h': '60', '2h': '120', '4h': '240', '1d': 'D', '1w': 'W' };
    const inverse = Object.entries(minute).find(([, key]) => key === value)?.[0];
    return [...new Set([value, minute[value], inverse].filter((item): item is string => item !== undefined && item !== ''))];
  }

  /** 初次加载没有 bar 事件时,从共享 bar 缓存补一个最新价。 */
  function readChartLastPrice(): number | undefined {
    try {
      const chart = ctx.chart as { data?: { resolve?(symbol: string): { readonly provider: string; readonly ticker: string } | null } } | undefined;
      const resolve = chart?.data?.resolve?.bind(chart.data);
      const marketSymbol = chartSource?.market?.symbol;
      const symbols = [currentSymbol, marketSymbol, ctx.symbol, instrumentId.replace(/\//g, ''), instrumentId]
        .filter((symbol): symbol is string => typeof symbol === 'string' && symbol !== '');
      for (const symbol of symbols) {
        for (const timeframe of timeframeCandidates(ctx.timeframe)) {
          const close = barCloseFrom(resolve, symbol, timeframe, (key) => sharedBarStore.get(key));
          if (close !== undefined) return close;
        }
      }
      return undefined;
    } catch {
      return undefined;
    }
  }

  /** 输入框里的数量换算成 base 数量。quote 模式下按限价折算。 */
  function baseQtyOf(): number {
    const value = Number(amount);
    if (!(value > 0)) return Number.NaN;
    if (amountUnit === 'base') return value;
    const priceValue = effectivePrice();
    return priceValue > 0 ? value / priceValue : Number.NaN;
  }

  /** 把 base 数量写回当前单位。 */
  function setAmountForBase(qtyValue: number): void {
    if (amountUnit === 'base') {
      amount = formatAmount(qtyValue);
      return;
    }
    const priceValue = effectivePrice();
    /* v8 ignore next -- quote 模式下没价格时 applyPercent 已先报错。 */
    amount = priceValue > 0 ? formatAmount(qtyValue * priceValue) : '';
  }

  /** 在 base / quote 之间切换,尽量保留同一笔经济含义。 */
  function toggleAmountUnit(): void {
    const qtyValue = baseQtyOf();
    const priceValue = effectivePrice();
    amountUnit = amountUnit === 'base' ? 'quote' : 'base';
    if (Number.isFinite(qtyValue) && qtyValue > 0 && priceValue > 0) {
      amount = amountUnit === 'quote' ? formatAmount(qtyValue * priceValue) : formatAmount(qtyValue);
    }
    slider.value = '0';
    sliderLabel.textContent = '0%';
    confirming = false;
    error = undefined;
    paint();
  }

  /** 订单选项抽屉。 */
  function toggleOptions(): void {
    const open = optionsPanel.hidden;
    optionsPanel.hidden = !open;
    optionsRow.setAttribute('aria-expanded', String(open));
    optionsRow.dataset['open'] = String(open);
  }

  /** 收起订单选项并清掉只减仓。 */
  function resetOptions(): void {
    reduceOnly = false;
    reduceInput.checked = false;
    optionsPanel.hidden = true;
    optionsRow.setAttribute('aria-expanded', 'false');
    delete optionsRow.dataset['open'];
  }

  /** 成交后清掉数量与一次性选项,避免下一单静默沿用只减仓。 */
  function resetDraft(): void {
    amount = '';
    resetOptions();
    slider.value = '0';
    sliderLabel.textContent = '0%';
    confirming = false;
  }

  /** 百分比/滑杆:按可用资金或持仓算数量。 */
  function applyPercent(percent: number): void {
    slider.value = String(percent);
    sliderLabel.textContent = `${percent}%`;
    const priceValue = effectivePrice();
    if (!(priceValue > 0)) {
      error = text('先填价格。', 'Enter a price first.');
      paint();
      return;
    }
    if (side === 'buy') {
      const cash = summary?.cash ?? 0;
      setAmountForBase((cash * percent) / 100 / priceValue);
    } else {
      const held = positions.find((position) => position.instrumentId === instrumentId)?.qty ?? 0;
      setAmountForBase((held * percent) / 100);
    }
    error = undefined;
    notice = undefined;
    confirming = false;
    paint();
  }

  /** 停掉审批倒计时。 */
  function stopTimer(): void {
    if (timer !== undefined) clearInterval(timer);
    timer = undefined;
  }

  /** 起审批倒计时(只负责刷新那几行字)。 */
  function startTimer(): void {
    stopTimer();
    /* v8 ignore next -- 只有 pending 存在时才起计时器。 */
    if (pending === undefined) return;
    timer = setInterval(() => {
      /* v8 ignore next -- destroy 会先 clearInterval。 */
      if (destroyed) return;
      paintApproval();
    }, 1000);
  }

  /** 审批卡里的倒计时。 */
  function paintApproval(): void {
    if (pending === undefined) {
      approval.hidden = true;
      stopTimer();
      return;
    }
    approval.hidden = false;
    approvalSummary.textContent = pending.approval.summary;
    const left = pending.approval.expiresAt - Date.now();
    if (left > 0) {
      approvalCountdown.textContent = text(`剩余 ${Math.ceil(left / 1000)} 秒`, `${Math.ceil(left / 1000)}s left`);
      approveButton.disabled = busy;
    } else {
      approvalCountdown.textContent = text('审批已过期，重新下单。', 'Approval expired; place the order again.');
      approveButton.disabled = true;
    }
    rejectButton.disabled = busy;
  }

  /** 账户下拉与提示。 */
  function paintAccounts(): void {
    const signature = accounts.map((item) => `${item.id}:${item.label}:${item.mode}`).join('|');
    if (signature !== accountSignature) {
      accountSignature = signature;
      accountSelect.replaceChildren(...accounts.map((item) => {
        const option = document.createElement('option');
        option.value = item.id;
        option.textContent = `${item.label} · ${item.mode}`;
        return option;
      }));
    }
    accountSelect.value = accountId ?? '';
    accountRow.hidden = accounts.length <= 1;
    accountSelect.disabled = accounts.length === 0;
    const account = accountOf();
    const venue = venueOfSymbol(currentSymbol).toUpperCase();
    const mismatched = account !== undefined && venue !== '' && account.executorId.toLowerCase() !== venue.toLowerCase();
    accountHint.textContent = mismatched
      ? (account.executorId === 'paper'
        ? text(`没有 ${venue} 账户，先用 Paper 模拟。`, `No ${venue} account; using Paper.`)
        : text(`没有 ${venue} 账户，先用 ${account.label}。`, `No ${venue} account; using ${account.label}.`))
      : '';
    accountHint.hidden = accountHint.textContent === '';
  }

  /** 只做提示,真正的硬校验仍在 host;这里不替它拒单。 */
  function preflightWarning(
    account: TradingAccount | undefined,
    qtyValue: number,
    notional: number,
    quote: string,
  ): string | undefined {
    if (account === undefined || !(qtyValue > 0) || !Number.isFinite(notional)) return undefined;
    if (reduceOnly && side === 'buy') {
      return text('只减仓只能用于卖出。', 'Reduce-only only applies to sells.');
    }
    const held = positions.find((position) => position.instrumentId === instrumentId)?.qty ?? 0;
    if (side === 'buy') {
      if (summary !== undefined && notional > summary.cash) {
        return text('可用资金不足。', 'Not enough cash.');
      }
    } else if (qtyValue > held) {
      return text('持仓不足。', 'Not enough position.');
    }
    /*
     * 硬上限只存在于 Run 的规则配置里。没有 Run（还没选账户/还没建 Manual Run）
     * 时这里没有可依据的上限：资金检查仍然做，限额/白名单提示留给 host 的规则。
     */
    const limits = run?.riskRuleConfigSnapshot?.limits;
    if (limits === undefined) return undefined;
    if (!limits.symbolAllowlist.includes(instrumentId)) {
      return text('标的不在规则允许列表里。', 'Symbol is not in the rule allowlist.');
    }
    if (notional > limits.maxOrderNotional) {
      return text(
        `超过单笔上限 ${formatAmount(limits.maxOrderNotional)} ${quote}。`,
        `Above the ${formatAmount(limits.maxOrderNotional)} ${quote} per-order limit.`,
      );
    }
    if (side === 'buy' && (held + qtyValue) * Number(price) > limits.maxPositionNotional) {
      return text('预计超过账户持仓上限。', 'Projected position is above the account limit.');
    }
    return undefined;
  }

  /** 提交按钮、卡片数字与摘要。 */
  function paintComputed(): void {
    const { base, quote } = partsOf(instrumentId);
    if (orderType === 'market' && !marketSupportedNow()) orderType = 'limit';
    const priceValue = effectivePrice();
    const qtyValue = baseQtyOf();
    const notional = priceValue > 0 && qtyValue > 0 ? priceValue * qtyValue : Number.NaN;
    const account = accountOf();
    const disabled = account === undefined;
    const displayUnit = amountUnit === 'base' ? base : quote;
    totalEl.textContent = formatTotal(notional);
    if (amountUnit === 'base') {
      amountSub.textContent = Number.isFinite(notional)
        ? text(`≈ ${formatTotal(notional)} ${quote}`, `≈ ${formatTotal(notional)} ${quote}`)
        : text('≈ —', '≈ —');
    } else {
      amountSub.textContent = qtyValue > 0
        ? text(`≈ ${formatAmount(qtyValue)} ${base}`, `≈ ${formatAmount(qtyValue)} ${base}`)
        : text('≈ —', '≈ —');
    }
    if (side === 'buy') {
      availableEl.textContent = summary === undefined
        ? '—'
        : `${formatAmount(summary.cash)}${quote === '' ? '' : ` ${quote}`}`;
    } else {
      const held = positions.find((position) => position.instrumentId === instrumentId)?.qty;
      availableEl.textContent = held === undefined ? '—' : `${formatAmount(held)}${base === '' ? '' : ` ${base}`}`;
    }
    const held = positions.find((position) => position.instrumentId === instrumentId)?.qty;
    positionEl.textContent = held === undefined ? '—' : `${formatAmount(held)}${base === '' ? '' : ` ${base}`}`;
    priceLabel.textContent = text('限价', 'Limit');
    qtyLabel.textContent = text('订单数量', 'Amount');
    summaryKind.textContent = orderType === 'market' ? text('市价', 'Market') : text('限价', 'Limit');
    priceCard.hidden = orderType === 'market';
    limitType.dataset['active'] = String(orderType === 'limit');
    marketType.dataset['active'] = String(orderType === 'market');
    marketType.disabled = disabled || !marketSupportedNow();
    limitType.disabled = disabled;
    tpSlRow.disabled = disabled || !protectiveEligible();
    tpSlRow.title = positionQtyOf() <= 0
      ? text('先有持仓才能挂保护单。', 'Open a position first.')
      : lastPrice === undefined
        ? text('等待最新价后可用。', 'Waiting for a last price')
        : account?.mode === 'live'
          ? text('触发后以限价保护单提交，成交价受滑点上限约束。', 'Fires a marketable limit order; the fill price is capped by your slippage limit.')
          : !marketSupportedNow()
            ? text('当前执行器不支持市价保护单。', 'This executor does not support market protection.')
            : '';
    armProtection.disabled = tpSlBusy || !protectiveEligible();
    if (!protectiveEligible() && tpSlOpen) {
      tpSlOpen = false;
      tpSlPanel.hidden = true;
      tpSlRow.setAttribute('aria-expanded', 'false');
      tpSlPillText.textContent = text('关闭', 'Off');
    }
    const accountMode = account?.mode;
    marketType.title = accountMode === 'live'
      ? text('实盘只支持限价单', 'Live accounts only support limit orders')
      : lastPrice === undefined
        ? text('等待最新价后可用', 'Waiting for a last price')
        : (executors.find((item) => item.id === account?.executorId)?.orderTypes ?? ['limit']).includes('market')
          ? ''
          : text('当前执行器不支持市价', 'This executor does not support market orders');
    currencyText.textContent = displayUnit;
    priceUnit.textContent = quote;
    qtyUnit.textContent = displayUnit;
    const warning = preflightWarning(account, qtyValue, notional, quote);
    warningEl.textContent = warning ?? '';
    warningEl.hidden = warning === undefined;
    optionsMetaText.textContent = reduceOnly ? text('只减仓', 'Reduce only') : text('可选', 'Optional');
    if (document.activeElement !== priceInput) priceInput.value = price;
    if (document.activeElement !== qtyInput) qtyInput.value = amount;
    priceInput.disabled = disabled;
    qtyInput.disabled = disabled;
    slider.disabled = disabled;
    currencyPill.disabled = disabled;
    optionsRow.disabled = disabled;
    reduceInput.disabled = disabled;
    for (const percentButton of percentButtons) percentButton.disabled = disabled;
    lastButton.disabled = disabled || lastPrice === undefined;
    const valid = priceValue > 0 && qtyValue > 0;
    const invalidReduceOnly = reduceOnly && side === 'buy';
    submit.disabled = api === undefined || account === undefined || busy || replayActive || pending !== undefined || !valid || invalidReduceOnly;
    submit.hidden = accounts.length === 0 || api === undefined;
    connectButton.hidden = accounts.length > 0 || api === undefined;
    footer.hidden = connectButton.hidden && submit.hidden;
    if (pending !== undefined) {
      submit.textContent = text('等待审批', 'Awaiting approval');
    } else if (account?.mode === 'live' && confirming) {
      submit.textContent = text(`确认${side === 'buy' ? '买入' : '卖出'} ${base}`, `Confirm ${side === 'buy' ? 'buy' : 'sell'} ${base}`);
    } else {
      const prefix = orderType === 'market' ? text('市价', 'Market ') : '';
      submit.textContent = text(`${prefix}${side === 'buy' ? '买入' : '卖出'} ${base}`, `${prefix}${side === 'buy' ? 'Buy' : 'Sell'} ${base}`);
    }
    submit.dataset['orderType'] = orderType;
    submit.dataset['side'] = side;
  }

  /** 状态行。 */
  function paintStatus(): void {
    let kind: 'info' | 'success' | 'error' = 'info';
    let message = '';
    if (replayActive) {
      kind = 'error';
      message = text('回放中不能下单。', 'Orders are disabled during replay.');
    } else if (api === undefined) {
      kind = 'error';
      message = text('交易服务不可用。', 'Trading service unavailable.');
    } else if (error !== undefined) {
      kind = 'error';
      message = error;
    } else if (busy) {
      message = text('提交中…', 'Submitting…');
    } else if (notice !== undefined) {
      kind = 'success';
      message = notice;
    } else if (state === undefined) {
      message = text('正在读取交易账户…', 'Loading trading accounts…');
    }
    status.textContent = message;
    status.hidden = message === '';
    status.dataset['kind'] = kind;
  }

  /** 整块重画。 */
  function paint(): void {
    refreshSymbol();
    if (lastPrice === undefined) lastPrice = readChartLastPrice();
    if (lastPrice === undefined) void ensureLastPrice();
    symbolEl.textContent = instrumentId === '' ? currentSymbol : instrumentId;
    const venue = venueOfSymbol(currentSymbol).toUpperCase();
    venueEl.textContent = venue === '' ? '' : `${venue} · ${text('现货', 'Spot')}`;
    if (run === undefined) {
      runEl.textContent = text('随手单 · 下单时自动创建 Manual Run', 'Casual order · creates a Manual Run on submit');
    } else if (runKind === 'session') {
      runEl.textContent = text(
        `会话 Run · ${run.name}${run.status === 'running' ? '' : ` (${run.status})`}`,
        `Session run · ${run.name}${run.status === 'running' ? '' : ` (${run.status})`}`,
      );
    } else {
      runEl.textContent = text(`随手单 · ${run.name} Run`, `Casual order · ${run.name} Run`);
    }
    buyButton.dataset['active'] = String(side === 'buy');
    sellButton.dataset['active'] = String(side === 'sell');
    paintAccounts();
    paintComputed();
    paintStatus();
    paintApproval();
  }

  /** 读账户汇总与持仓。 */
  async function loadAccount(): Promise<void> {
    const account = accountOf();
    if (api === undefined || account === undefined) {
      summary = undefined;
      positions = [];
      return;
    }
    try {
      const [nextSummary, nextPositions] = await Promise.all([
        api.accountSummary(account.id),
        api.accountPositions(account.id),
      ]);
      /* v8 ignore next -- 卸载后落地的一次读取不再画。 */
      if (destroyed) return;
      summary = nextSummary;
      positions = nextPositions;
    } catch (caught) {
      if (!destroyed) error = describeError(caught, locale);
    }
  }

  /** 账户切换后重读汇总/持仓,并重新挑 Run。 */
  async function refreshAccount(): Promise<void> {
    await loadAccount();
    if (destroyed) return;
    resolveRun();
    paint();
  }

  /** 从 state 里挑出这次下单要挂的 Run:会话 Run 优先,其次账户的 Manual Run。 */
  function resolveRun(): void {
    run = undefined;
    runKind = 'none';
    const account = accountOf();
    if (state === undefined || account === undefined) return;
    const sessionRun = sessionId === undefined
      ? undefined
      : state.runs.find((item) => item.sessionId === sessionId && accountIdOfRun(item) === account.id);
    if (sessionRun !== undefined) {
      run = sessionRun;
      runKind = 'session';
      return;
    }
    const strategy = state.strategies.items.find((item) => item.slug === manualStrategySlug(account.id));
    const manual = strategy === undefined
      ? undefined
      : state.runs.find((item) => item.strategyId === strategy.id && accountIdOfRun(item) === account.id);
    if (manual !== undefined) {
      run = manual;
      runKind = 'manual';
    }
  }

  /** 读交易状态并选中账户。 */
  async function load(): Promise<void> {
    if (api === undefined) {
      paint();
      return;
    }
    error = undefined;
    try {
      const next = await api.readState();
      /* v8 ignore next -- 卸载后落地的一次读取不再画。 */
      if (destroyed) return;
      state = next;
      accounts = next.accounts.items;
      accountId = accountTouched && accounts.some((item) => item.id === accountId)
        ? accountId
        : defaultAccountFor(accounts, currentSymbol)?.id;
      try {
        executors = await api.listExecutors();
      } catch {
        // 能力读不到时 fail closed 到限价,不挡住已有的限额下单。
        executors = [];
      }
      await loadAccount();
      /* v8 ignore next -- 卸载后落地的一次读取不再画。 */
      if (destroyed) return;
      resolveRun();
    } catch (caught) {
      if (!destroyed) error = describeError(caught, locale);
    }
    paint();
  }

  /** 把一条 Run 拉起来。 */
  async function activate(target: TradingRun): Promise<TradingRun> {
    /* v8 ignore next -- 调用方已经确认客户端存在。 */
    if (api === undefined) throw new Error('trading-unavailable');
    if (target.status === 'running') return target;
    if (target.status === 'created') return await api.startRun(target.id);
    if (target.status === 'paused' || target.status === 'interrupted') return await api.resumeRun(target.id);
    /* v8 ignore next -- 调用方只把非 stopped 的 Run 交给它。 */
    throw new Error('run-not-running');
  }

  /**
   * 确保有一笔单能挂的 Run:会话 Run 不在时才维护 Manual strategy/run。
   * 这里**只在下单时**调用,打开面板本身不会留下任何 Run。
   */
  async function ensureRun(): Promise<TradingRun> {
    /* v8 ignore next -- submitOrder 已经确认客户端存在。 */
    if (api === undefined) throw new Error('trading-unavailable');
    const account = accountOf();
    /* v8 ignore next -- submitOrder 已经确认账户存在。 */
    if (account === undefined) throw new Error('account-not-found');
    let next = await api.readState();
    state = next;
    accounts = next.accounts.items;
    const sessionRun = sessionId === undefined
      ? undefined
      : next.runs.find((item) => item.sessionId === sessionId && accountIdOfRun(item) === account.id);
    if (sessionRun !== undefined && sessionRun.status !== 'stopped') return await activate(sessionRun);

    const slug = manualStrategySlug(account.id);
    let strategy = next.strategies.items.find((item) => item.slug === slug);
    if (strategy === undefined) {
      try {
        await api.createStrategy({
          id: `manual-${account.id}`,
          name: 'Manual',
          slug,
          baseRevision: next.strategies.revision,
          riskRuleId: account.mode === 'live' ? 'human-approval' : account.defaultRiskRuleId,
          // 随手单也要有可执行的规则配置：只放行当前图表标的，并给 paper 一个
          // 能容纳常见手数的默认上限；用户仍可在策略里改这份配置。
          riskRuleConfig: {
            limits: {
              ...DEFAULT_RISK_LIMITS,
              maxOrderNotional: 100_000,
              maxDailyNotional: 1_000_000,
              maxPositionNotional: 1_000_000,
              symbolAllowlist: instrumentId === '' ? [] : [instrumentId],
            },
          },
        });
      } catch (caught) {
        /* v8 ignore next -- 非 CAS 冲突没有可恢复的路径,原样抛。 */
        if (codeOf(caught) !== 'stale-revision') throw caught;
      }
      next = await api.readState();
      state = next;
      accounts = next.accounts.items;
      strategy = next.strategies.items.find((item) => item.slug === slug);
      if (strategy === undefined) throw new Error('strategy-not-found');
    }

    const existing = next.runs.find((item) => item.strategyId === strategy!.id && accountIdOfRun(item) === account.id);
    if (existing !== undefined && existing.status !== 'stopped') return await activate(existing);

    const taken = new Set(next.runs.filter((item) => item.strategyId === strategy!.id).map((item) => item.slug));
    let runSlug = 'manual';
    let index = 2;
    while (taken.has(runSlug)) {
      runSlug = `manual-${index}`;
      index += 1;
    }
    const created = await api.createRun({
      strategyId: strategy.id,
      name: 'Manual',
      slug: runSlug,
      execution: { kind: account.mode, accountId: account.id },
      riskRuleId: account.mode === 'live' ? 'human-approval' : account.defaultRiskRuleId,
    });
    next = await api.readState();
    state = next;
    accounts = next.accounts.items;
    return await api.startRun(created.id);
  }

  /** 下单。 */
  async function submitOrder(): Promise<void> {
    /* v8 ignore next -- 按钮 disabled 之外的第二道闸。 */
    if (busy || replayActive || pending !== undefined) return;
    refreshSymbol();
    const account = accountOf();
    /* v8 ignore next -- 按钮 disabled 之外的第二道闸。 */
    if (api === undefined || account === undefined) return;
    if (instrumentId === '') {
      error = text('还没有读到当前标的，等图表加载完再试。', 'No symbol yet; wait for the chart to load.');
      paint();
      return;
    }
    const priceValue = effectivePrice();
    const qtyValue = baseQtyOf();
    /* v8 ignore start -- 按钮 disabled 之外的第二道闸。 */
    if (orderType === 'market' && !marketSupportedNow()) {
      error = text('当前账户或执行器不支持市价。', 'This account or executor does not support market orders.');
      paint();
      return;
    }
    /* v8 ignore stop */
    if (!(priceValue > 0) || !(qtyValue > 0)) {
      error = text('先填数量和价格。', 'Enter quantity and price.');
      paint();
      return;
    }
    if (account.mode === 'live' && !confirming) {
      confirming = true;
      error = undefined;
      notice = text('再点一次确认这笔实盘订单。', 'Click again to confirm this live order.');
      paint();
      return;
    }
    busy = true;
    error = undefined;
    notice = undefined;
    paint();
    try {
      const target = await ensureRun();
      const common = {
        runId: target.id,
        instrumentId,
        side,
        qty: qtyValue,
        ...(reduceOnly ? { reduceOnly: true } : {}),
      };
      const order: PlaceOrderInput = orderType === 'market'
        ? { ...common, type: 'market', referencePrice: priceValue }
        : { ...common, type: 'limit', limitPrice: priceValue };
      const result = await api.placeOrder(order) as { approval?: PendingApproval; ok?: boolean; code?: string; message?: string; order?: unknown };
      if (result.approval !== undefined) {
        pending = { approval: result.approval, order };
        notice = text('等待审批。', 'Waiting for approval.');
        startTimer();
      } else if (result.ok === false) {
        error = tradingErrorText(result.code ?? result.message ?? 'order-failed', locale);
      } else {
        // 挂单与成交是两种结果：说「已提交」会让用户以为已经成交了。
        notice = result.order === undefined
          ? text('订单已成交。', 'Order filled.')
          : text('订单已挂出，等待成交。', 'Order is resting; waiting for a fill.');
        resetDraft();
        pending = undefined;
        stopTimer();
        await load();
      }
    } catch (caught) {
      error = describeError(caught, locale);
      confirming = false;
    } finally {
      busy = false;
      paint();
    }
  }

  /** 批准/拒绝待审批单。 */
  async function decidePending(outcome: 'allowed-once' | 'rejected'): Promise<void> {
    const current = pending;
    /* v8 ignore next -- 没有待审批单时不会渲染按钮。 */
    if (current === undefined || api === undefined || busy) return;
    busy = true;
    error = undefined;
    paint();
    try {
      await api.decideApproval(current.approval.id, outcome);
      if (outcome === 'allowed-once') {
        const result = await api.placeOrder({ ...current.order, approvalId: current.approval.id }) as { ok?: boolean; code?: string; message?: string; order?: unknown };
        if (result.ok === false) {
          error = tradingErrorText(result.code ?? result.message ?? 'order-failed', locale);
        } else {
          notice = result.order === undefined
            ? text('订单已成交。', 'Order filled.')
            : text('订单已挂出，等待成交。', 'Order is resting; waiting for a fill.');
          resetDraft();
          pending = undefined;
          stopTimer();
          await load();
        }
      } else {
        notice = text('已拒绝这笔订单。', 'Order rejected.');
        pending = undefined;
        stopTimer();
      }
    } catch (caught) {
      error = describeError(caught, locale);
    } finally {
      busy = false;
      paint();
    }
  }

  /** 高级订单类型菜单:视觉上对齐 Binance,当前执行器只支持限价,所以项都禁用。 */
  function closeAdvanced(): void {
    if (advancedMenu.hidden) return;
    advancedMenu.hidden = true;
    delete advancedType.dataset['open'];
    advancedType.setAttribute('aria-expanded', 'false');
    document.removeEventListener('pointerdown', onAdvancedPointer, true);
    document.removeEventListener('keydown', onAdvancedKey, true);
    scroll.removeEventListener('scroll', closeAdvanced);
  }

  function onAdvancedPointer(event: Event): void {
    const target = event.target;
    if (!(target instanceof Node)) return;
    if (advancedMenu.contains(target) || advancedType.contains(target)) return;
    closeAdvanced();
  }

  function onAdvancedKey(event: KeyboardEvent): void {
    if (event.key === 'Escape') closeAdvanced();
  }

  function toggleAdvanced(): void {
    if (!advancedMenu.hidden) {
      closeAdvanced();
      return;
    }
    const host = root.getBoundingClientRect();
    const box = advancedType.getBoundingClientRect();
    advancedMenu.style.left = `${Math.max(8, box.left - host.left)}px`;
    advancedMenu.style.top = `${box.bottom - host.top + 4}px`;
    advancedMenu.hidden = false;
    advancedType.dataset['open'] = 'true';
    advancedType.setAttribute('aria-expanded', 'true');
    document.addEventListener('pointerdown', onAdvancedPointer, true);
    document.addEventListener('keydown', onAdvancedKey, true);
    scroll.addEventListener('scroll', closeAdvanced, { passive: true });
  }

  /**
   * 把标的同步到最新的上下文。
   *
   * Vela 在面板 mount 时可能还没有活动 cell,`ctx.symbol` 是空串;等真正的图表
   * 起来后它才有值。所以每次画/下单前都再读一次,而不是只信 mount 那一刻。
   */
  function refreshSymbol(): void {
    // 面板可能先于 Vela 的活动 cell 挂载;此时 `ctx.symbol` 的 getter 会抛。
    let live = '';
    try { live = ctx.symbol; } catch { /* 还没有活动 cell */ }
    let market: string | undefined;
    try { market = chartSource?.market?.symbol; } catch { /* 还没有活动 cell */ }
    const next = typeof live === 'string' && live !== ''
      ? live
      : (typeof market === 'string' ? market : '');
    if (next === '' || next === currentSymbol) return;
    closeAdvanced();
    const nextInstrument = instrumentOfSymbol(next);
    const sameInstrument = nextInstrument === instrumentId;
    currentSymbol = next;
    instrumentId = nextInstrument;
    price = '';
    amount = '';
    priceDirty = false;
    if (!sameInstrument) lastPrice = undefined;
    pending = undefined;
    confirming = false;
    resetOptions();
    stopTimer();
    if (!accountTouched && accounts.length > 0) {
      const nextAccount = defaultAccountFor(accounts, next)?.id;
      if (nextAccount !== accountId) {
        accountId = nextAccount;
        void load();
      }
    }
  }

  /** 订阅图表事件;活动 cell 变了要重订。 */
  function bindChart(chart: unknown): void {
    for (const dispose of chartDisposers) dispose();
    chartDisposers = [];
    chartSource = undefined;
    const source = chart !== null && typeof chart === 'object' && typeof (chart as { on?: unknown }).on === 'function'
      ? chart as {
        on(event: string, handler: (payload?: unknown) => void): () => void;
        readonly market?: { readonly symbol?: string };
      }
      : undefined;
    if (source === undefined) return;
    chartSource = source;
    const marketSymbol = source.market?.symbol;
    if (typeof marketSymbol === 'string' && marketSymbol !== '' && marketSymbol !== currentSymbol) {
      const nextInstrument = instrumentOfSymbol(marketSymbol);
      const sameInstrument = nextInstrument === instrumentId;
      currentSymbol = marketSymbol;
      instrumentId = nextInstrument;
      price = '';
      amount = '';
      priceDirty = false;
      if (!sameInstrument) lastPrice = undefined;
      resetOptions();
    }
    chartDisposers.push(source.on('bar', (payload) => {
      const close = (payload as { close?: unknown } | undefined)?.close;
      if (typeof close !== 'number' || !Number.isFinite(close)) return;
      lastPrice = close;
      if (!priceDirty) price = formatAmount(close);
      paintComputed();
    }));
    chartDisposers.push(source.on('market:changed', (payload) => {
      const next = (payload as { symbol?: unknown } | undefined)?.symbol;
      const fallback = ctx.symbol !== '' ? ctx.symbol : (source.market?.symbol ?? '');
      const symbol = typeof next === 'string' && next !== '' ? next : fallback;
      if (symbol === currentSymbol) return;
      const nextInstrument = instrumentOfSymbol(symbol);
      const sameInstrument = nextInstrument === instrumentId;
      currentSymbol = symbol;
      instrumentId = nextInstrument;
      price = '';
      amount = '';
      priceDirty = false;
      if (!sameInstrument) lastPrice = undefined;
      pending = undefined;
      confirming = false;
      notice = undefined;
      error = undefined;
      resetOptions();
      stopTimer();
      void load();
    }));
    chartDisposers.push(source.on('replay:start', () => { replayActive = true; paint(); }));
    chartDisposers.push(source.on('replay:end', () => { replayActive = false; paint(); }));
  }

  /*
   * 面板可能先于 Vela 的活动 cell 挂载:这时 `ctx.chart` 的 getter 会抛
   * `VelaWorkspace has no active cell yet`。不能让它把整个 mount 打断 ——
   * 先把空态/表单画出来,等 `onChart` 再来绑事件。
   */
  try { bindChart(ctx.chart); } catch { /* 等 onChart */ }
  paint();
  void load();

  return {
    onChart(chart?: unknown) {
      try { bindChart(chart ?? ctx.chart); } catch { /* 仍然没有活动 cell */ }
      paint();
      void load();
    },
    onOpen() {
      void load();
    },
    destroy() {
      destroyed = true;
      for (const dispose of chartDisposers) dispose();
      chartDisposers = [];
      stopTimer();
      closeAdvanced();
      root.remove();
      panelShell?.classList.remove('dsh-invest-order-panel');
    },
  };
}
