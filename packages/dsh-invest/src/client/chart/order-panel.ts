/**
 * Vela 侧栏的下单面板。
 *
 * 面板本身是纯 DOM(与 `chart/extensions.ts` 的其余贡献一致):Vela 的
 * `registerSidePanel` 只给一个 body 元素,这里负责把 Binance 风格的表单画进去、
 * 读账户/持仓、并在没有会话 Executor Session 时维护一条不绑会话的 Manual Executor Session。
 *
 * 纯映射与文案函数单独导出,便于在没有 DOM 的用例里钉住「标的怎么写、账户选谁、
 * 失败码怎么说」。
 *
 * @module dsh-invest/client/chart/order-panel
 */

import {
  accountIdOfExecutorSession,
  DEFAULT_RISK_LIMITS,
  executionForAccount,
  protectiveOrderType,
  type AccountSummary,
  type HoldingView,
  type TradingAccount,
  type ExecutorSession,
} from '../../shared/trading/index.ts';
import { ArrowLeftRight, ChevronDown, Gem, Info, Minus, Percent, Plus, RefreshCw, Settings, X, createElement as lucideElement } from 'lucide';
import { sharedBarStore } from '@luxalgo/vela';
import { createElement } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { ChartExecutorTicket } from './executor-ticket.tsx';
import { marketOfKey } from '../../shared/invest/identity.ts';
import type { ExecutorInfo, PendingApproval, PlaceOrderInput, TradingApi, TradingState } from '../trading-api.ts';
import { clientChartProviders } from './provider-registry.ts';
import { hostVenueIds } from './host-provider.ts';

/** 面板语言。 */
export type OrderPanelLocale = 'zh' | 'en';

/** 法币/稳定币计价货币,按最长前缀优先匹配。 */
const QUOTE_ASSETS = [
  'FDUSD', 'USDT', 'USDC', 'BUSD', 'TUSD', 'DAI',
  'BTC', 'ETH', 'BNB', 'USD', 'EUR', 'TRY', 'BRL', 'JPY',
] as const;

/**
 * 标的里的 provider 段:`BINANCE:BTCUSDT` → `binance`。
 * @param symbol - Vela 标的。
 * @returns 小写 provider;没有 provider 段时为空串。
 */
export function venueOfSymbol(symbol: string): string {
  const at = symbol.indexOf(':');
  if (at < 0) return '';
  return symbol.slice(0, at).toLowerCase();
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
  let raw = (at < 0 ? symbol : symbol.slice(at + 1)).trim().toUpperCase();
  if (raw === '') return '';
  /*
   * 迁移后的行情面 ticker 以市场键开头（`inverse-btc:BTC/USD:BTC`）。市场键是核心
   * 自己的语法（`marketOfKey`），所以这一刀不需要交易所知识；`BTC/USD:BTC` 的冒号
   * 前是交易对，`marketOfKey` 认不出，原样保留。
   */
  const keyColon = raw.indexOf(':');
  if (keyColon > 0 && marketOfKey(raw.slice(0, keyColon).toLowerCase()) !== undefined) {
    raw = raw.slice(keyColon + 1).trim();
  }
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

/** 执行器 id 里可能的模式前缀；只有它在第一段时才按三段式读 venue。 */
const EXECUTION_MODES: ReadonlySet<string> = new Set(['paper', 'testnet', 'live']);

/**
 * 执行器 id → venue 段。
 *
 * 真实 id 是 `${mode}:${venue}:${market}`（`live:binance:spot`），不是裸 venue；
 * 直接拿整个 id 和 `venueOfSymbol()` 比永远不相等。这里按段取第二段；旧的两段
 * `venue:market` 与裸 `venue` 也兼容。
 * @param executorId - `TradingAccount.executorId`。
 * @returns 小写 venue（`binance` / `coinbase` / `paper`）。
 */
function executorVenueOf(executorId: string): string {
  const parts = executorId.trim().toLowerCase().split(':');
  const first = parts[0] ?? '';
  if (EXECUTION_MODES.has(first) && parts.length >= 2) return parts[1] ?? '';
  return first;
}

/**
 * 当前 K 线 provider 对应的默认账户。
 *
 * 先按执行器 id 的 venue 段找；没有匹配时只回落到 paper / testnet ——
 * **绝不默认选实盘**：用户没选过账户时，一个别的交易所的 live 账户比空白更危险。
 * 两种安全模式都不存在时返回 undefined，面板保持未选中并提示用户自己选。
 * @param accounts - 全部账户。
 * @param symbol - Vela 标的。
 * @returns 默认账户；没有安全默认值时 undefined。
 */
export function defaultAccountFor(
  accounts: readonly TradingAccount[],
  symbol: string,
): TradingAccount | undefined {
  const venue = venueOfSymbol(symbol);
  const matched = accounts.filter((account) => executorVenueOf(account.executorId) === venue);
  if (matched.length > 0) {
    return [...matched].sort((a, b) => modeRank(a) - modeRank(b))[0];
  }
  const paper = accounts.filter((account) => account.mode === 'paper');
  if (paper.length > 0) return paper[0];
  const testnet = accounts.filter((account) => account.mode === 'testnet');
  if (testnet.length > 0) return testnet[0];
  return undefined;
}

/**
 * 面板可选的账户：真实账户 + 每条 Executor Session 的 paper 账户。
 *
 * paper 不再是全局账户：它随 Executor Session 生成，只出现在 `/trading/state.paperAccounts`，
 * 而图表随手单仍要能把它选成执行目标。
 * @param snapshot - 交易状态快照。
 * @returns 账户列表（真实在前，paper 在后）。
 */
export function accountItemsOf(snapshot: TradingState): readonly TradingAccount[] {
  return [...snapshot.accounts.items, ...(snapshot.paperAccounts ?? [])];
}

/**
 * Manual Executor Session 所属 strategy 的 slug。
 *
 * 用账户 id 派生,一个账户一条;它同时也是恢复时找回 Manual Executor Session 的键。
 * @param accountId - 账户 id。
 * @returns 合法 slug。
 */
export function manualStrategySlug(accountId: string): string {
  const slug = accountId.toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-+|-+$/g, '');
  return `dsh-manual-${slug === '' ? 'account' : slug}`;
}

/** 已知失败码的双语说明。 */
const ERROR_TEXT: Record<string, readonly [string, string]> = {
  'session-not-running': ['这个执行会话不在运行中,先恢复或新建一个。', 'That executor session is not running; resume or create one.'],
  'session-active': ['该账户已经有一个未结束的执行会话,先在交易页停止它。', 'This account already has an open executor session; stop it on the trade page first.'],
  'session-required': ['这笔单需要一个运行中的执行会话。', 'This order needs a running executor session.'],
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
  /*
   * 交易所无关的封闭码：provider 自己把「缺密钥 / 拒单 / 上游错误」折成这三类，
   * 界面因此不需要知道任何交易所的名字。
   */
  'unauthorized': ['该账户缺少可用的 API 密钥或权限不足。', 'That account has no usable API key or permission.'],
  'rejected': ['交易所拒绝了这笔订单,可能没有立即成交。', 'The venue rejected the order; it may not have filled immediately.'],
  'venue-error': ['交易所返回错误,稍后再试。', 'The venue returned an error; try again later.'],
  'not-covered': ['这个标的或市场不在当前数据源覆盖范围内。', 'This instrument or market is not covered by the current source.'],
  'approval-rejected': ['审批被拒绝。', 'The approval was rejected.'],
  'approval-unavailable': ['审批通道不可用。', 'The approval channel is unavailable.'],
  'stale-revision': ['数据已被另一处改动,刷新后再试。', 'The data changed elsewhere; refresh and retry.'],
  'mode-unsupported': ['执行器不支持这个账户模式。', 'The executor does not support this account mode.'],
  'reduce-only-no-position': ['没有可减的持仓。', 'There is no position to reduce.'],
  'order-unknown': ['订单状态未知,先对账。', 'The order state is unknown; reconcile first.'],
  'bad-args': ['请求参数不合法。', 'Invalid request arguments.'],
  'market-not-allowed-live': ['实盘账户不接受普通市价单。', 'Live accounts do not accept plain market orders.'],
  'market-not-supported': ['这个执行器不支持市价。', 'This executor does not support market orders.'],
  'order-type-not-supported': ['这个执行器不支持该订单类型。', 'This executor does not support that order type.'],
  'post-only-not-supported': ['这个执行器不支持只做 maker。', 'This executor does not support post-only.'],
  'post-only-requires-limit': ['只做 maker 只适用于普通限价单。', 'Post-only only applies to plain limit orders.'],
  'tif-not-supported': ['这个执行器不支持该生效时间。', 'This executor does not support that time in force.'],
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
  /** 面板重新打开:重新读账户/Executor Session。 */
  onOpen(): void;
  destroy(): void;
}

/** 交易失败里能带出来的码。 */
function codeOf(error: unknown): string | undefined {
  if (typeof error !== 'object' || error === null) return undefined;
  const code = (error as { code?: unknown }).code;
  return typeof code === 'string' && code !== '' ? code : undefined;
}

/**
 * 把一次失败折成一句话。
 *
 * 执行面的封闭码已经由 provider 折好；`ERROR_TEXT` 以外的一切 code 都按
 * 「未知执行码」处理，只显示通用 `venue-error` 文案。这样新增一个 provider 不需要
 * 在客户端再加交易所名/私有前缀 —— 界面上永远不会出现 `kraken-...` 之类的内部串。
 * 没有 `code` 的异常仍按 message 显示（那通常是宿主/网络给的已可读文本）。
 * @param error - 抛出的错误或 `{ code, message }`。
 * @param locale - 语言。
 * @returns 可读文案。
 */
export function describeError(error: unknown, locale: OrderPanelLocale): string {
  const code = codeOf(error);
  if (code !== undefined) {
    const mapped = tradingErrorText(code, locale);
    // `tradingErrorText` 对未知码原样返回；在 describeError 这一层把它收口。
    return mapped === code ? tradingErrorText('venue-error', locale) : mapped;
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
  let executorSession: ExecutorSession | undefined;
  let sessionKind: 'session' | 'manual' | 'none' = 'none';
  let summary: AccountSummary | undefined;
  let positions: readonly HoldingView[] = [];
  let side: 'buy' | 'sell' = 'buy';
  /**
   * 永续的「开仓 / 平仓」。现货没有这一维：买入卖出本身就是全部。
   *
   * 它只影响 `reduceOnly` 与两个动作按钮的文案；方向仍由 `side` 表达 ——
   * 「平多」是卖出，「平空」是买入，与交易所的 reduceOnly 语义一致。
   */
  let intent: 'open' | 'close' = 'open';
  let orderType = 'limit';
  let executors: readonly ExecutorInfo[] = [];
  let price = '';
  let triggerPrice = '';
  let trailingPercent = '';
  let timeInForce: 'GTC' | 'IOC' | 'FOK' = 'GTC';
  let postOnly = false;
  let amount = '';
  let amountUnit: 'base' | 'quote' = 'base';
  /** 用户手动切过单位后，账户刷新不再改它。 */
  let unitTouched = false;
  let reduceOnly = false;
  let tpSlOpen = false;
  let tpSlBusy = false;
  let priceDirty = false;
  let lastPrice: number | undefined;
  let pending: { readonly approval: PendingApproval; readonly order: PlaceOrderInput } | undefined;
  /** 实盘二次确认的方向；未确认时为 undefined。 */
  let confirmingSide: 'buy' | 'sell' | undefined;
  let busy = false;
  let error: string | undefined;
  let notice: string | undefined;
  /**
   * 余额/持仓读取失败。它不占用整块状态行：读不到余额不该让下单表单看起来坏了，
   * 所以落在「可用」那一行下面，自带重试。
   */
  let accountError: string | undefined;
  let leverageOpen = false;
  let leverageDraft = 1;
  let leverageMargin: 'cross' | 'isolated' = 'cross';
  let leverageError: string | undefined;
  let leverageBusy = false;
  let replayActive = ctx.replay?.state?.active === true;
  let currentSymbol = ctx.symbol;
  let instrumentId = instrumentOfSymbol(currentSymbol);
  let timer: ReturnType<typeof setInterval> | undefined;
  let chartDisposers: Array<() => void> = [];
  let chartSource: { readonly market?: { readonly symbol?: string } } | undefined;
  let lastPriceLookup: Promise<void> | undefined;
  let accountSignature = '';
  let layoutObserver: ResizeObserver | undefined;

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
  logo.append(iconOf(Gem, 18));
  const symbolBlock = el('div', 'dsh-invest-order-symbol-block');
  const symbolEl = el('span', 'dsh-invest-order-symbol');
  const venueEl = el('span', 'dsh-invest-order-venue');
  symbolBlock.append(symbolEl, venueEl);
  const gear = button('', 'dsh-invest-order-gear', () => { options.openSettings?.(); });
  gear.append(iconOf(Settings, 15));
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

  /*
   * 顶部胶囊行。参考界面的「全仓 / 20x / 账户」三颗胶囊是这一列里唯一的账户级
   * 上下文；现货没有杠杆与保证金，只留一颗「现货」说明当前是哪种市场。
   */
  const accountRow = el('div', 'dsh-invest-order-chips dsh-invest-order-account-row');
  const marketChip = el('span', 'dsh-invest-order-chip dsh-invest-order-chip-market');
  const marginChip = button('', 'dsh-invest-order-chip dsh-invest-order-chip-mode', () => { openLeverage(); });
  marginChip.dataset['testid'] = 'order-panel-margin-mode';
  const leverageChip = button('', 'dsh-invest-order-chip dsh-invest-order-chip-leverage', () => { openLeverage(); });
  leverageChip.dataset['testid'] = 'order-panel-leverage';
  const accountChip = el('label', 'dsh-invest-order-account-chip');
  const accountSelect = el('select', 'dsh-invest-order-account');
  accountSelect.dataset['testid'] = 'order-panel-account';
  accountSelect.setAttribute('aria-label', text('交易账户', 'Trading account'));
  accountSelect.addEventListener('change', () => {
    accountTouched = true;
    accountId = accountSelect.value;
    unitTouched = false;
    const nextUnit: 'base' | 'quote' = isPerp() ? 'quote' : 'base';
    if (nextUnit !== amountUnit) {
      amountUnit = nextUnit;
      amount = '';
    }
    confirmingSide = undefined;
    pending = undefined;
    error = undefined;
    notice = undefined;
    accountError = undefined;
    intent = 'open';
    closeLeverage();
    resetOptions();
    void refreshAccount();
  });
  accountChip.append(accountSelect);
  accountRow.append(marketChip, marginChip, leverageChip, accountChip);

  const intents = el('div', 'dsh-invest-order-intents');
  const buyButton = button('', 'dsh-invest-order-intent', () => { chooseIntent('buy'); });
  buyButton.dataset['testid'] = 'order-panel-side-buy';
  buyButton.dataset['side'] = 'buy';
  const sellButton = button('', 'dsh-invest-order-intent', () => { chooseIntent('sell'); });
  sellButton.dataset['testid'] = 'order-panel-side-sell';
  sellButton.dataset['side'] = 'sell';
  intents.append(buyButton, sellButton);

  const types = el('div', 'dsh-invest-order-types');
  const limitType = button(text('限价', 'Limit'), 'dsh-invest-order-type', () => {
    orderType = 'limit';
    confirmingSide = undefined;
    error = undefined;
    paint();
  });
  limitType.dataset['testid'] = 'order-panel-limit';
  limitType.dataset['active'] = 'true';
  const marketType = button(text('市价', 'Market'), 'dsh-invest-order-type', () => {
    orderType = 'market';
    confirmingSide = undefined;
    error = undefined;
    paint();
  });
  marketType.dataset['testid'] = 'order-panel-market';
  const advancedType = button('', 'dsh-invest-order-type dsh-invest-order-type-more', () => { toggleAdvanced(); });
  advancedType.dataset['testid'] = 'order-panel-advanced';
  advancedType.setAttribute('aria-haspopup', 'menu');
  advancedType.setAttribute('aria-expanded', 'false');
  advancedType.append(document.createTextNode(text('条件委托', 'Conditional')), iconOf(ChevronDown, 12));
  const typeInfo = button('', 'dsh-invest-order-type-info', () => { toggleTypeInfo(); });
  typeInfo.dataset['testid'] = 'order-panel-type-info';
  typeInfo.setAttribute('aria-label', text('订单类型说明', 'About order types'));
  typeInfo.title = text('订单类型说明', 'About order types');
  typeInfo.setAttribute('aria-expanded', 'false');
  typeInfo.append(iconOf(Info, 14));
  types.append(limitType, marketType, advancedType, typeInfo);
  const typeInfoNote = el('p', 'dsh-invest-order-type-info-note', text(
    '限价按你填的价格挂单；市价用最新价立即成交。条件委托与保护单需要执行器支持触发单。',
    'Limit rests at your price; market takes the last price now. Conditional and protection entries need executor trigger support.',
  ));
  typeInfoNote.hidden = true;

  const available = el('div', 'dsh-invest-order-available');
  const availableLabel = el('span', 'dsh-invest-order-available-label', text('可用', 'Available'));
  const availableValue = el('span', 'dsh-invest-order-available-value', '—');
  availableValue.dataset['testid'] = 'order-panel-available';
  const availableUnit = el('span', 'dsh-invest-order-available-unit');
  const availableSwap = el('span', 'dsh-invest-order-available-swap');
  availableSwap.append(iconOf(ArrowLeftRight, 12));
  availableSwap.setAttribute('aria-hidden', 'true');
  availableSwap.title = text('余额由交易账户提供', 'Balance comes from the trading account');
  const maxButton = button('+/-', 'dsh-invest-order-max', () => { applyPercent(100); });
  maxButton.dataset['testid'] = 'order-panel-max';
  maxButton.setAttribute('aria-label', text('用满可用资金', 'Use the full balance'));
  maxButton.title = text('用满可用资金', 'Use the full balance');
  available.append(availableLabel, availableValue, availableUnit, availableSwap, maxButton);

  const accountNote = el('div', 'dsh-invest-order-account-note');
  accountNote.dataset['testid'] = 'order-panel-account-note';
  accountNote.hidden = true;
  const accountNoteText = el('span', 'dsh-invest-order-account-note-text');
  const accountRetry = button(text('重试', 'Retry'), 'dsh-invest-order-account-retry', () => { void loadAccount().then(() => { paint(); }); });
  accountNote.append(accountNoteText, accountRetry);

  const priceField = el('div', 'dsh-invest-order-field dsh-invest-order-price-field');
  const priceLabel = el('span', 'dsh-invest-order-field-label');
  const priceRow = el('div', 'dsh-invest-order-price-row');
  const priceCard = el('div', 'dsh-invest-order-input-card dsh-invest-order-price-card');
  const priceInput = el('input', 'dsh-invest-order-price-input');
  priceInput.type = 'text';
  priceInput.inputMode = 'decimal';
  priceInput.dataset['testid'] = 'order-panel-price';
  priceInput.setAttribute('aria-label', text('委托价格', 'Order price'));
  priceInput.placeholder = '0';
  priceInput.addEventListener('input', () => {
    price = priceInput.value;
    priceDirty = true;
    confirmingSide = undefined;
    error = undefined;
    paintComputed();
  });
  const priceUnit = el('span', 'dsh-invest-order-card-unit');
  priceCard.append(priceInput, priceUnit);
  const lastButton = button(text('最新价', 'Last'), 'dsh-invest-order-last', () => {
    if (lastPrice === undefined) return;
    price = formatAmount(lastPrice);
    priceDirty = false;
    confirmingSide = undefined;
    paint();
  });
  lastButton.dataset['testid'] = 'order-panel-last';
  priceRow.append(priceCard, lastButton);
  priceField.append(priceLabel, priceRow);

  const triggerField = el('div', 'dsh-invest-order-field dsh-invest-order-price-field');
  const triggerLabel = el('span', 'dsh-invest-order-field-label', text('触发价', 'Trigger price'));
  const triggerInput = el('input', 'dsh-invest-order-price-input');
  triggerInput.type = 'text';
  triggerInput.inputMode = 'decimal';
  triggerInput.dataset['testid'] = 'order-panel-trigger';
  triggerInput.setAttribute('aria-label', text('触发价', 'Trigger price'));
  triggerInput.placeholder = '0';
  triggerInput.addEventListener('input', () => {
    triggerPrice = triggerInput.value;
    confirmingSide = undefined;
    error = undefined;
    paintComputed();
  });
  const triggerCard = el('div', 'dsh-invest-order-input-card dsh-invest-order-price-card');
  triggerCard.append(triggerInput);
  triggerField.append(triggerLabel, triggerCard);

  const trailingField = el('div', 'dsh-invest-order-field dsh-invest-order-price-field');
  const trailingLabel = el('span', 'dsh-invest-order-field-label', text('追踪比例', 'Trailing percent'));
  const trailingInput = el('input', 'dsh-invest-order-price-input');
  trailingInput.type = 'text';
  trailingInput.inputMode = 'decimal';
  trailingInput.dataset['testid'] = 'order-panel-trailing';
  trailingInput.setAttribute('aria-label', text('追踪比例', 'Trailing percent'));
  trailingInput.placeholder = '0-20';
  trailingInput.addEventListener('input', () => {
    trailingPercent = trailingInput.value;
    confirmingSide = undefined;
    error = undefined;
    paintComputed();
  });
  const trailingCard = el('div', 'dsh-invest-order-input-card dsh-invest-order-price-card');
  trailingCard.append(trailingInput, el('span', 'dsh-invest-order-card-unit', '%'));
  trailingField.append(trailingLabel, trailingCard);

  const amountField = el('div', 'dsh-invest-order-field dsh-invest-order-amount-field');
  const qtyLabel = el('span', 'dsh-invest-order-field-label');
  const amountCard = el('div', 'dsh-invest-order-input-card dsh-invest-order-amount-card');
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
    confirmingSide = undefined;
    error = undefined;
    paintComputed();
  });
  const currencyPill = button('', 'dsh-invest-order-currency-pill', () => { toggleAmountUnit(); });
  currencyPill.type = 'button';
  currencyPill.dataset['testid'] = 'order-panel-currency';
  currencyPill.setAttribute('aria-label', text('切换数量单位', 'Switch amount unit'));
  currencyPill.title = text('切换数量单位', 'Switch amount unit');
  const currencyText = el('span', 'dsh-invest-order-currency-text');
  currencyPill.append(currencyText, iconOf(ChevronDown, 12));
  const amountRow = el('div', 'dsh-invest-order-amount-row');
  amountRow.append(qtyInput, currencyPill);
  const amountSub = el('div', 'dsh-invest-order-amount-sub');
  amountCard.append(amountRow);
  amountField.append(qtyLabel, amountCard, amountSub);

  /*
   * 滑杆的四个菱形刻度就是 25/50/75/100%。参考界面用它们标出仓位档位；做成
   * 按钮后既有同样的视觉，又是可点的快捷档位（旧面板的百分比按钮并入这里）。
   */
  const sliderRow = el('div', 'dsh-invest-order-slider');
  const sliderTrack = el('div', 'dsh-invest-order-slider-track');
  const slider = el('input', 'dsh-invest-order-range');
  slider.type = 'range';
  slider.min = '0';
  slider.max = '100';
  slider.step = '1';
  slider.value = '0';
  slider.dataset['testid'] = 'order-panel-range';
  slider.setAttribute('aria-label', text('数量百分比', 'Amount percentage'));
  slider.addEventListener('input', () => { applyPercent(Number(slider.value)); });
  sliderTrack.append(slider);
  const percentButtons: HTMLButtonElement[] = [];
  for (const percent of [25, 50, 75, 100] as const) {
    const percentButton = el('button', 'dsh-invest-order-percent');
    percentButton.type = 'button';
    percentButton.dataset['testid'] = `order-panel-percent-${percent}`;
    percentButton.setAttribute('aria-label', `${percent}%`);
    percentButton.title = `${percent}%`;
    percentButton.style.left = `${percent}%`;
    percentButton.addEventListener('click', () => { applyPercent(percent); });
    percentButtons.push(percentButton);
    sliderTrack.append(percentButton);
  }
  const sliderLabel = el('span', 'dsh-invest-order-slider-value', '0%');
  sliderRow.append(sliderTrack, sliderLabel);

  const tpSlRow = button('', 'dsh-invest-order-check-row dsh-invest-order-tpsl-row', () => { toggleTpSl(); });
  tpSlRow.type = 'button';
  tpSlRow.dataset['testid'] = 'order-panel-tpsl';
  tpSlRow.setAttribute('role', 'checkbox');
  tpSlRow.setAttribute('aria-checked', 'false');
  tpSlRow.setAttribute('aria-expanded', 'false');
  const tpSlBox = el('span', 'dsh-invest-order-check-box');
  tpSlRow.append(tpSlBox, el('span', 'dsh-invest-order-check-label', text('止盈 / 止损', 'TP / SL')));

  const tpSlPanel = el('div', 'dsh-invest-order-tpsl-panel');
  tpSlPanel.dataset['testid'] = 'order-panel-tpsl-panel';
  tpSlPanel.hidden = true;
  tpSlPanel.append(el('p', 'dsh-invest-order-tpsl-note', text(
    '为当前持仓挂一张独立的 OCO 保护单，不随这笔下单提交。',
    'Arms a separate OCO protection order for the current position; it is not part of this order.',
  )));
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

  const tifRow = el('div', 'dsh-invest-order-tif');
  const tifLabel = el('span', 'dsh-invest-order-tif-label', text('生效时间', 'Time in force'));
  const tifSelect = el('select', 'dsh-invest-order-tif-value');
  tifSelect.dataset['testid'] = 'order-panel-tif';
  for (const value of ['GTC', 'IOC', 'FOK'] as const) {
    const option = el('option', '', value);
    option.value = value;
    tifSelect.append(option);
  }
  tifSelect.addEventListener('change', () => {
    timeInForce = tifSelect.value as 'GTC' | 'IOC' | 'FOK';
    confirmingSide = undefined;
    paint();
  });
  tifRow.append(tifLabel, tifSelect);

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
    if (isPerp()) intent = reduceOnly ? 'close' : 'open';
    confirmingSide = undefined;
    paint();
  });
  reduceLabel.append(reduceInput, el('span', 'dsh-invest-order-option-check-label', text('只减仓', 'Reduce only')));
  const postOnlyLabel = el('label', 'dsh-invest-order-option-check');
  const postOnlyInput = el('input', 'dsh-invest-order-option-checkbox');
  postOnlyInput.type = 'checkbox';
  postOnlyInput.dataset['testid'] = 'order-panel-post-only';
  postOnlyInput.addEventListener('change', () => {
    postOnly = postOnlyInput.checked;
    confirmingSide = undefined;
    paint();
  });
  postOnlyLabel.append(postOnlyInput, el('span', 'dsh-invest-order-option-check-label', text('只做 maker', 'Post-only')));
  optionsPanel.append(reduceLabel, postOnlyLabel);

  const advancedMenu = el('div', 'dsh-invest-order-advanced-menu');
  advancedMenu.dataset['testid'] = 'order-panel-advanced-menu';
  advancedMenu.hidden = true;
  advancedMenu.setAttribute('role', 'menu');
  const advancedItems = new Map<string, HTMLButtonElement>();
  for (const [zh, en, type] of [
    ['止损限价', 'Stop-Limit', 'stop-limit'],
    ['止损市价', 'Stop-Market', 'stop-market'],
    ['止盈限价', 'Take-Profit Limit', 'take-profit-limit'],
    ['止盈市价', 'Take-Profit Market', 'take-profit-market'],
    ['追踪止损', 'Trailing stop', 'trailing-stop'],
  ] as const) {
    const item = button(text(zh, en), 'dsh-invest-order-advanced-item', () => {
      orderType = type;
      advancedMenu.hidden = true;
      advancedType.setAttribute('aria-expanded', 'false');
      confirmingSide = undefined;
      error = undefined;
      paint();
    });
    item.disabled = true;
    item.dataset['orderType'] = type;
    item.setAttribute('role', 'menuitem');
    advancedItems.set(type, item);
    advancedMenu.append(item);
  }
  const advancedNote = el('p', 'dsh-invest-order-advanced-note', text(
    '当前执行器只支持限价与市价入场；保护单请在「止盈 / 止损」里挂。',
    'This executor only supports limit and market entries; arm protection under TP / SL.',
  ));
  advancedMenu.append(advancedNote);

  const status = el('p', 'dsh-invest-order-status');
  status.dataset['testid'] = 'order-panel-status';
  status.setAttribute('role', 'status');

  const warningEl = el('p', 'dsh-invest-order-warning');
  warningEl.dataset['testid'] = 'order-panel-warning';
  warningEl.hidden = true;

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

  /*
   * 底部动作区：参考界面把「开多 / 开空」并排放，点哪边就是哪边，不再先选方向
   * 再点一次提交。`order-panel-submit` 这个 testid 跟着当前方向走，所以旧的
   * 「先点卖出再点提交」轨迹仍然是一个真实可点的按钮。
   */
  const footer = el('div', 'dsh-invest-order-footer');
  const connectButton = button(text('连接交易账户', 'Connect trading account'), 'dsh-invest-order-connect-button', () => { options.openSettings?.(); });
  connectButton.dataset['testid'] = 'order-panel-connect';
  const actions = el('div', 'dsh-invest-order-actions');
  const longAction = el('button', 'dsh-invest-order-action dsh-invest-order-action-long');
  longAction.type = 'button';
  longAction.dataset['testid'] = 'order-panel-submit';
  longAction.dataset['side'] = 'buy';
  longAction.addEventListener('click', () => { chooseAction('buy'); });
  const shortAction = el('button', 'dsh-invest-order-action dsh-invest-order-action-short');
  shortAction.type = 'button';
  shortAction.dataset['testid'] = 'order-panel-submit-alt';
  shortAction.dataset['side'] = 'sell';
  shortAction.addEventListener('click', () => { chooseAction('sell'); });
  actions.append(longAction, shortAction);
  footer.append(connectButton, actions);

  const stats = el('div', 'dsh-invest-order-stats');
  const statColumn = (which: 'buy' | 'sell'): { root: HTMLElement; liq: HTMLElement; margin: HTMLElement; max: HTMLElement } => {
    const column = el('div', 'dsh-invest-order-stat-col');
    column.dataset['side'] = which;
    const row = (label: string): HTMLElement => {
      const line = el('div', 'dsh-invest-order-stat');
      const value = el('span', 'dsh-invest-order-stat-value');
      line.append(el('span', 'dsh-invest-order-stat-label', label), value);
      column.append(line);
      return value;
    };
    return { root: column, liq: row(text('强平价格', 'Liq. price')), margin: row(text('保证金', 'Margin')), max: row(text('可开', 'Max open')) };
  };
  const longStats = statColumn('buy');
  const shortStats = statColumn('sell');
  stats.append(longStats.root, shortStats.root);

  const feeRow = el('div', 'dsh-invest-order-fee');
  const feeIcon = el('span', 'dsh-invest-order-fee-icon');
  feeIcon.append(iconOf(Percent, 12));
  const feeValue = el('span', 'dsh-invest-order-fee-value', '--');
  feeRow.append(feeIcon, el('span', 'dsh-invest-order-fee-label', text('手续费等级', 'Fee tier')), feeValue);
  feeRow.title = text('执行器还没有提供费率。', 'The executor does not expose a fee rate yet.');

  const sessionNote = el('p', 'dsh-invest-order-session-note');

  const scroll = el('div', 'dsh-invest-order-scroll');
  const ticketHost = el('div', 'dsh-invest-order-executor-ticket');
  ticketHost.dataset['testid'] = 'order-panel-executor-ticket';
  ticketHost.hidden = true;
  /*
   * ticket 的账户条放在滚动区外面：它要像 Executor Session dock 一样一直贴在
   * 面板底部，而不是跟着票据一起滚走、盖住表单。
   */
  const accountsFooter = el('div', 'dsh-invest-order-accounts-footer');
  accountsFooter.dataset['testid'] = 'order-panel-accounts';
  accountsFooter.hidden = true;
  const legacyForm = el('div', 'dsh-invest-order-legacy-form');
  legacyForm.append(
    head,
    accountRow,
    accountHint,
    intents,
    types,
    typeInfoNote,
    available,
    accountNote,
    priceField,
    triggerField,
    trailingField,
    amountField,
    sliderRow,
    tpSlRow,
    tpSlPanel,
    tifRow,
    optionsRow,
    optionsPanel,
  );
  const bottom = el('div', 'dsh-invest-order-bottom');
  // 参考图的顺序是动作按钮 → 统计 → 手续费。把整块放进滚动区并 sticky 到底部：
  // 内容短时它紧跟在表单后面（和参考图一样），内容长时它固定在底部不滚走。
  bottom.append(status, approval, warningEl, footer, stats, feeRow, sessionNote);
  scroll.append(ticketHost, legacyForm, bottom);

  /* —— 调整杠杆（参考界面的第二张截图） —— */
  const leverageOverlay = el('div', 'dsh-invest-order-leverage');
  leverageOverlay.dataset['testid'] = 'order-panel-leverage-dialog';
  leverageOverlay.hidden = true;
  leverageOverlay.setAttribute('role', 'dialog');
  leverageOverlay.setAttribute('aria-modal', 'true');
  leverageOverlay.setAttribute('aria-label', text('调整杠杆', 'Adjust leverage'));
  const leverageCard = el('div', 'dsh-invest-order-leverage-card');
  const leverageHead = el('div', 'dsh-invest-order-leverage-head');
  leverageHead.append(el('strong', 'dsh-invest-order-leverage-title', text('调整杠杆', 'Adjust leverage')));
  const leverageClose = button('', 'dsh-invest-order-leverage-close', () => { closeLeverage(); });
  leverageClose.append(iconOf(X, 16));
  leverageClose.setAttribute('aria-label', text('关闭', 'Close'));
  leverageHead.append(leverageClose);
  const leverageSection = el('div', 'dsh-invest-order-leverage-section');
  leverageSection.append(el('span', 'dsh-invest-order-leverage-label', text('杠杆', 'Leverage')));
  const leverageStepper = el('div', 'dsh-invest-order-leverage-stepper');
  const leverageMinus = button('', 'dsh-invest-order-leverage-step', () => { stepLeverage(-1); });
  leverageMinus.append(iconOf(Minus, 14));
  leverageMinus.dataset['testid'] = 'order-panel-leverage-minus';
  leverageMinus.setAttribute('aria-label', text('降低杠杆', 'Lower leverage'));
  const leverageValue = el('span', 'dsh-invest-order-leverage-value', '20x');
  const leveragePlus = button('', 'dsh-invest-order-leverage-step', () => { stepLeverage(1); });
  leveragePlus.append(iconOf(Plus, 14));
  leveragePlus.dataset['testid'] = 'order-panel-leverage-plus';
  leveragePlus.setAttribute('aria-label', text('提高杠杆', 'Raise leverage'));
  leverageStepper.append(leverageMinus, leverageValue, leveragePlus);
  const leverageRange = el('input', 'dsh-invest-order-leverage-range');
  leverageRange.type = 'range';
  leverageRange.min = '1';
  leverageRange.max = '125';
  leverageRange.step = '1';
  leverageRange.dataset['testid'] = 'order-panel-leverage-range';
  leverageRange.setAttribute('aria-label', text('杠杆倍数', 'Leverage multiplier'));
  leverageRange.addEventListener('input', () => {
    leverageDraft = clampLeverage(Number(leverageRange.value));
    paintLeverage();
  });
  const leverageTicks = el('div', 'dsh-invest-order-leverage-ticks');
  for (const tick of [1, 25, 50, 75, 100, 125]) leverageTicks.append(el('span', 'dsh-invest-order-leverage-tick', `${tick}x`));
  const leverageNotes = el('ul', 'dsh-invest-order-leverage-notes');
  const leverageMaxNote = el('li', 'dsh-invest-order-leverage-note');
  const leverageRiskNote = el('li', 'dsh-invest-order-leverage-note');
  const leverageAlignNote = el('li', 'dsh-invest-order-leverage-note', text(
    '确认后执行器会在下一笔订单前把杠杆与保证金模式对齐到交易账户。',
    'On confirm, the executor aligns leverage and margin mode before the next order.',
  ));
  leverageNotes.append(leverageMaxNote, leverageAlignNote, leverageRiskNote);
  const leverageMarginRow = el('div', 'dsh-invest-order-leverage-margin');
  leverageMarginRow.append(el('span', 'dsh-invest-order-leverage-label', text('保证金模式', 'Margin mode')));
  const leverageMarginGroup = el('div', 'dsh-invest-order-leverage-margin-group');
  const marginCross = button(text('全仓', 'Cross'), 'dsh-invest-order-leverage-margin-option', () => { leverageMargin = 'cross'; paintLeverage(); });
  marginCross.dataset['testid'] = 'order-panel-margin-cross';
  const marginIsolated = button(text('逐仓', 'Isolated'), 'dsh-invest-order-leverage-margin-option', () => { leverageMargin = 'isolated'; paintLeverage(); });
  marginIsolated.dataset['testid'] = 'order-panel-margin-isolated';
  leverageMarginGroup.append(marginCross, marginIsolated);
  leverageMarginRow.append(leverageMarginGroup);
  const leverageErrorEl = el('p', 'dsh-invest-order-leverage-error');
  leverageErrorEl.setAttribute('role', 'alert');
  leverageErrorEl.hidden = true;
  const leverageConfirm = button(text('确认', 'Confirm'), 'dsh-invest-order-leverage-confirm', () => { void saveLeverage(); });
  leverageConfirm.dataset['testid'] = 'order-panel-leverage-confirm';
  leverageCard.append(leverageHead, leverageSection, leverageStepper, leverageRange, leverageTicks, leverageNotes, leverageMarginRow, leverageErrorEl, leverageConfirm);
  leverageOverlay.append(leverageCard);
  leverageCard.addEventListener('pointerdown', (event) => { event.stopPropagation(); });
  leverageOverlay.addEventListener('pointerdown', (event) => {
    if (event.target === leverageOverlay) closeLeverage();
  });

  root.append(scroll, accountsFooter, advancedMenu, leverageOverlay);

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

  /** 当前账户的执行器声明。 */
  function executorOf(): ExecutorInfo | undefined {
    const account = accountOf();
    return account === undefined ? undefined : executors.find((item) => item.id === account.executorId);
  }

  /** 当前账户是不是衍生品；旧 host 不带 market 时按现货处理。 */
  function isPerp(): boolean {
    return executorOf()?.market === 'perp';
  }

  /** 当前标的的持仓行（没有持仓时为 undefined）。 */
  function positionOf(): HoldingView | undefined {
    return positions.find((position) => position.instrumentId === instrumentId);
  }

  /** 杠杆倍数：账户设置优先，其次交易所给的持仓倍数，最后 1x。 */
  function effectiveLeverage(): number {
    const configured = accountOf()?.leverage;
    if (typeof configured === 'number' && configured >= 1) return configured;
    const held = positionOf()?.leverage;
    if (typeof held === 'number' && held >= 1) return held;
    return 1;
  }

  /** 当前方向对应的报价币可用购买力；永续按杠杆放大。读不到余额时是 NaN，不是 0。 */
  function buyingPower(): number {
    const cash = summary?.cash;
    if (typeof cash !== 'number' || !Number.isFinite(cash)) return Number.NaN;
    return cash * (isPerp() ? effectiveLeverage() : 1);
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
        /*
         * 候选 provider 全部来自**运行期**的注册面:当前标的的源、`/sources` 的
         * venue、插件注册的图表 provider。客户端不认识任何具体交易所 —— 写死
         * 名单会在源缺席时打空请求,也会在新源出现时永远漏掉它。
         */
        const providerNames = [...new Set([
          venueOfSymbol(currentSymbol),
          ...hostVenueIds(),
          ...clientChartProviders().map((provider) => provider.id),
        ])].filter((name) => name !== '');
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
    tpSlRow.setAttribute('aria-checked', String(tpSlOpen));
    syncBottomSticky();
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
    const knownExecutorSession = executorSession;
    try {
      if (knownExecutorSession !== undefined && knownExecutorSession.execution.kind === 'live') {
        error = text('保护单只支持 paper/testnet 的执行会话。', 'Protection only supports paper/testnet executor sessions.');
        return;
      }
      const executorSession = await ensureExecutorSession();
      /* v8 ignore start -- knownExecutorSession 已挡住 live,这里只是兜底。 */
      if (executorSession.execution.kind === 'live') {
        error = text('保护单只支持 paper/testnet 的执行会话。', 'Protection only supports paper/testnet executor sessions.');
        return;
      }
      /* v8 ignore stop */
      const qty = positionQtyOf();
      if (qty <= 0) throw new Error('protective-position-required');
      const group = `oco_${executorSession.id}_${Date.now().toString(36)}`;
      let firstId: string | undefined;
      if (hasTp) {
        const order = await api.addProtectiveOrder({
          executorSessionId: executorSession.id, instrumentId, side: 'sell', qty, triggerPrice: tp,
          direction: 'above', ocoGroup: group,
        });
        firstId = order.id;
      }
      if (hasSl) {
        try {
          await api.addProtectiveOrder({
            executorSessionId: executorSession.id, instrumentId, side: 'sell', qty, triggerPrice: sl,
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
      tpSlRow.setAttribute('aria-checked', 'false');
    } catch (caught) {
      error = describeError(caught, locale);
    } finally {
      tpSlBusy = false;
      paint();
    }
  }

  /** 下单/风控使用的价格:市价用最新价,限价用输入价。 */
  function limitLikeType(type: string): boolean {
    return type === 'limit' || type === 'stop-limit' || type === 'take-profit-limit';
  }

  function marketLikeType(type: string): boolean {
    return type === 'market' || type === 'stop-market' || type === 'take-profit-market' || type === 'trailing-stop';
  }

  function conditionalType(type: string): boolean {
    return type === 'stop-limit' || type === 'stop-market' || type === 'take-profit-limit' || type === 'take-profit-market';
  }

  function entryTypesOf(): readonly string[] {
    return executorOf()?.orderEntryTypes ?? executorOf()?.orderTypes ?? ['limit'];
  }

  function effectivePrice(): number {
    return limitLikeType(orderType) ? Number(price) : (lastPrice ?? Number.NaN);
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
    unitTouched = true;
    const qtyValue = baseQtyOf();
    const priceValue = effectivePrice();
    amountUnit = amountUnit === 'base' ? 'quote' : 'base';
    if (Number.isFinite(qtyValue) && qtyValue > 0 && priceValue > 0) {
      amount = amountUnit === 'quote' ? formatAmount(qtyValue * priceValue) : formatAmount(qtyValue);
    }
    slider.value = '0';
    sliderLabel.textContent = '0%';
    confirmingSide = undefined;
    error = undefined;
    paint();
  }

  /** 订单选项抽屉。 */
  function toggleOptions(): void {
    const open = optionsPanel.hidden;
    optionsPanel.hidden = !open;
    optionsRow.setAttribute('aria-expanded', String(open));
    optionsRow.dataset['open'] = String(open);
    syncBottomSticky();
  }

  /** 收起订单选项并清掉只减仓。 */
  function resetOptions(): void {
    reduceInput.checked = false;
    // 永续的只减仓由「开仓 / 平仓」决定；清掉抽屉不代表清掉平仓意图。
    reduceOnly = isPerp() && intent === 'close';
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
    confirmingSide = undefined;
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
    /*
     * 平仓（以及现货卖出）按持仓算；开仓（以及现货买入）按可用购买力算。
     * 永续开空的购买力同样被杠杆放大，所以不能只看 side。
     */
    const fromPosition = intent === 'close' || (!isPerp() && side === 'sell');
    if (fromPosition) {
      setAmountForBase((Math.abs(positionQtyOf()) * percent) / 100);
    } else {
      const power = buyingPower();
      if (!Number.isFinite(power)) {
        error = text('还没有读到可用资金。', 'No available balance yet.');
        paint();
        return;
      }
      setAmountForBase((power * percent) / 100 / priceValue);
    }
    error = undefined;
    notice = undefined;
    confirmingSide = undefined;
    paint();
  }

  /** 顶部「开仓/平仓」或「买入/卖出」被点。 */
  function chooseIntent(next: 'buy' | 'sell'): void {
    confirmingSide = undefined;
    error = undefined;
    if (isPerp()) {
      intent = next === 'buy' ? 'open' : 'close';
      // 平仓默认从「平多」开始；想平空点底部的「平空」。
      side = intent === 'close' ? 'sell' : 'buy';
      resetOptions();
    } else {
      side = next;
    }
    paint();
  }

  /**
   * 底部动作按钮被点：它既选方向又提交。
   *
   * 永续的按钮方向就是交易方向（买/卖），文案再按 intent 说「开多/平空」——
   * 这样 reduceOnly 与 side 不会各自漂移。
   */
  function chooseAction(buttonSide: 'buy' | 'sell'): void {
    side = buttonSide;
    // 永续的只减仓跟着「开仓/平仓」走；现货保留用户自己勾的只减仓。
    if (isPerp()) reduceOnly = intent === 'close';
    error = undefined;
    void submitOrder();
  }

  /** 杠杆收进 1–125 的整数。 */
  function clampLeverage(value: number): number {
    if (!Number.isFinite(value)) return 1;
    return Math.min(125, Math.max(1, Math.round(value)));
  }

  function stepLeverage(delta: number): void {
    leverageDraft = clampLeverage(leverageDraft + delta);
    leverageError = undefined;
    paintLeverage();
  }

  /** Escape 只关杠杆弹层，不顺手关掉整个侧栏面板。 */
  function onLeverageKey(event: KeyboardEvent): void {
    if (event.key === 'Escape' && !leverageBusy) closeLeverage();
  }

  function openLeverage(): void {
    const account = accountOf();
    if (api === undefined || account === undefined || !isPerp()) return;
    leverageDraft = clampLeverage(account.leverage ?? positionOf()?.leverage ?? 1);
    leverageMargin = account.marginMode === 'isolated' ? 'isolated' : 'cross';
    leverageError = undefined;
    leverageBusy = false;
    leverageOpen = true;
    leverageOverlay.hidden = false;
    document.addEventListener('keydown', onLeverageKey, true);
    paintLeverage();
  }

  function closeLeverage(): void {
    if (!leverageOpen && leverageOverlay.hidden) return;
    leverageOpen = false;
    leverageOverlay.hidden = true;
    leverageError = undefined;
    document.removeEventListener('keydown', onLeverageKey, true);
  }

  /** 杠杆弹层；金额按当前可用资金×杠杆估算。 */
  function paintLeverage(): void {
    if (!leverageOpen) return;
    const { quote } = partsOf(instrumentId);
    const cash = summary?.cash;
    const maxNotional = typeof cash === 'number' && Number.isFinite(cash) ? cash * leverageDraft : Number.NaN;
    leverageValue.textContent = `${leverageDraft}x`;
    leverageRange.value = String(leverageDraft);
    leverageRange.style.setProperty('--dsh-lev-fill', `${((leverageDraft - 1) / 124) * 100}%`);
    leverageMinus.disabled = leverageBusy || leverageDraft <= 1;
    leveragePlus.disabled = leverageBusy || leverageDraft >= 125;
    marginCross.dataset['active'] = String(leverageMargin === 'cross');
    marginIsolated.dataset['active'] = String(leverageMargin === 'isolated');
    marginCross.disabled = leverageBusy;
    marginIsolated.disabled = leverageBusy;
    leverageMaxNote.textContent = Number.isFinite(maxNotional)
      ? text(
        `当前杠杆倍数最高可持有头寸：${formatTotal(maxNotional)} ${quote}`,
        `Max position at this leverage: ${formatTotal(maxNotional)} ${quote}`,
      )
      : text('当前杠杆倍数最高可持有头寸：—', 'Max position at this leverage: —');
    leverageRiskNote.textContent = leverageDraft > 10
      ? text(
        '超过 10x 的杠杆会增加强行平仓风险，请注意保证金与强平价。',
        'Above 10x increases liquidation risk; watch your margin and liquidation price.',
      )
      : text(
        '杠杆越高，可开仓位越大，强平价格也越近。',
        'Higher leverage opens more size and moves the liquidation price closer.',
      );
    leverageRiskNote.dataset['risk'] = String(leverageDraft > 10);
    leverageErrorEl.textContent = leverageError ?? '';
    leverageErrorEl.hidden = leverageError === undefined;
    leverageConfirm.disabled = leverageBusy;
    leverageConfirm.textContent = leverageBusy ? text('保存中…', 'Saving…') : text('确认', 'Confirm');
  }

  /** 确认杠杆：写回账户，再让执行器在下一笔订单前对齐交易所。 */
  async function saveLeverage(): Promise<void> {
    const account = accountOf();
    if (leverageBusy || api === undefined || account === undefined) return;
    leverageBusy = true;
    leverageError = undefined;
    paintLeverage();
    try {
      await api.updateAccount(account.id, {
        label: account.label,
        baseRevision: state?.accounts.revision ?? 0,
        leverage: leverageDraft,
        marginMode: leverageMargin,
      });
      notice = text(`杠杆已调整为 ${leverageDraft}x。`, `Leverage set to ${leverageDraft}x.`);
      await load();
      /* v8 ignore next -- 卸载后落地的一次保存不再关弹层。 */
      if (!destroyed) closeLeverage();
    } catch (caught) {
      leverageError = describeError(caught, locale);
    } finally {
      leverageBusy = false;
      paintLeverage();
    }
  }

  /** 停掉审批倒计时。 */
  function stopTimer(): void {    if (timer !== undefined) clearInterval(timer);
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
      const placeholder = document.createElement('option');
      placeholder.value = '';
      placeholder.textContent = text('选择账户', 'Select account');
      // 只有「没有安全默认值」时 display 才会停在它上面；disabled 防止用户把它当账户。
      placeholder.disabled = true;
      accountSelect.replaceChildren(placeholder, ...accounts.map((item) => {
        const option = document.createElement('option');
        option.value = item.id;
        // 模式必须一直可见（实盘/测试/模拟），但标签本身要能塞进一颗胶囊。
        const mode = item.mode === 'paper' ? text('模拟', 'Paper') : item.mode === 'testnet' ? text('测试', 'Test') : text('实盘', 'Live');
        option.textContent = `${mode} · ${item.label}`;
        option.title = `${item.label} · ${item.mode}`;
        return option;
      }));
    }
    accountSelect.value = accountId ?? '';
    accountRow.hidden = accounts.length === 0;
    accountSelect.disabled = accounts.length === 0;
    const account = accountOf();
    const venue = venueOfSymbol(currentSymbol).toUpperCase();
    // 用户自己选过账户时不再念「没有 X 账户」：那是自动回落时的解释，不是选择后的噪音。
    const mismatched = !accountTouched && account !== undefined && venue !== ''
      && executorVenueOf(account.executorId) !== venue.toLowerCase();
    const unselected = !accountTouched && account === undefined && accounts.length > 0 && venue !== '';
    accountHint.textContent = mismatched
      ? (account.mode === 'paper'
        ? text(`没有 ${venue} 账户，先用 Paper 模拟。`, `No ${venue} account; using Paper.`)
        : text(`没有 ${venue} 账户，先用 ${account.label}。`, `No ${venue} account; using ${account.label}.`))
      : unselected
        ? text(`没有可自动选择的 ${venue} 账户（不会默认用实盘），请手动选择。`, `No ${venue} account to select automatically (live is never defaulted); choose one.`)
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
    // 永续的「平空」就是 reduceOnly 的买入；只有现货的买入+只减仓才是无意义的。
    if (reduceOnly && side === 'buy' && !isPerp()) {
      return text('只减仓只能用于卖出。', 'Reduce-only only applies to sells.');
    }
    if (intent === 'close') {
      if (qtyValue > Math.abs(positionQtyOf())) {
        return text('持仓不足。', 'Not enough position.');
      }
    } else if (side === 'buy' || isPerp()) {
      // 永续开空同样要占用保证金；现货卖出卖的是持仓，不是购买力。
      const power = buyingPower();
      if (Number.isFinite(power) && notional > power) {
        return text('可用资金不足。', 'Not enough cash.');
      }
    } else if (qtyValue > positionQtyOf()) {
      return text('持仓不足。', 'Not enough position.');
    }
    /*
     * 硬上限只存在于 Executor Session 的规则配置里。没有 Executor Session（还没选账户/还没建 Manual Executor Session）
     * 时这里没有可依据的上限：资金检查仍然做，限额/白名单提示留给 host 的规则。
     */
    const limits = executorSession?.riskRuleConfigSnapshot?.limits;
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
    if (side === 'buy' && (positionQtyOf() + qtyValue) * Number(price) > limits.maxPositionNotional) {
      return text('预计超过账户持仓上限。', 'Projected position is above the account limit.');
    }
    return undefined;
  }

  /** 一个动作按钮的文案。永续分「开多/开空」与「平多/平空」。 */
  function actionLabel(forSide: 'buy' | 'sell'): string {
    if (isPerp()) {
      if (intent === 'close') return forSide === 'buy' ? text('平空', 'Close short') : text('平多', 'Close long');
      return forSide === 'buy' ? text('开多', 'Long') : text('开空', 'Short');
    }
    return forSide === 'buy' ? text('买入', 'Buy') : text('卖出', 'Sell');
  }

  /** 顶部「开仓/平仓」或「买入/卖出」的文案。 */
  function intentLabel(forSide: 'buy' | 'sell'): string {
    if (isPerp()) {
      return forSide === 'buy'
        ? text('开仓', 'Open')
        : text('平仓', 'Close');
    }
    return forSide === 'buy' ? text('买入', 'Buy') : text('卖出', 'Sell');
  }

  /** 提交按钮、卡片数字与页脚统计。 */
  function paintComputed(): void {
    const { base, quote } = partsOf(instrumentId);
    if (orderType === 'market' && !marketSupportedNow()) orderType = 'limit';
    const perp = isPerp();
    const account = accountOf();
    const executor = executorOf();
    const disabled = account === undefined;
    const priceValue = effectivePrice();
    const qtyValue = baseQtyOf();
    const notional = priceValue > 0 && qtyValue > 0 ? priceValue * qtyValue : Number.NaN;
    const held = positionQtyOf();
    const position = positionOf();
    const leverage = effectiveLeverage();
    const displayUnit = amountUnit === 'base' ? base : quote;

    /* 顶部胶囊：现货只有「现货」，永续才有保证金模式与杠杆。 */
    marketChip.hidden = perp;
    marginChip.hidden = !perp;
    leverageChip.hidden = !perp;
    marketChip.textContent = text('现货', 'Spot');
    marginChip.textContent = account?.marginMode === 'isolated' ? text('逐仓', 'Isolated') : text('全仓', 'Cross');
    marginChip.dataset['active'] = String(account?.marginMode === 'isolated');
    const shownLeverage = account?.leverage ?? position?.leverage;
    leverageChip.textContent = typeof shownLeverage === 'number' ? `${formatAmount(shownLeverage)}x` : text('杠杆', 'Lev');
    leverageChip.dataset['active'] = String(account?.leverage !== undefined);
    marginChip.disabled = disabled;
    leverageChip.disabled = disabled || api === undefined;

    /* 数量卡片与副行。 */
    if (amountUnit === 'base') {
      amountSub.textContent = Number.isFinite(notional)
        ? `≈ ${formatTotal(notional)} ${quote}`
        : '≈ —';
    } else {
      amountSub.textContent = qtyValue > 0
        ? `≈ ${formatAmount(qtyValue)} ${base}`
        : '≈ —';
    }

    /* 可用余额：读失败时留在这一行下面，不占用整块状态行。 */
    availableValue.textContent = summary === undefined ? '—' : formatAmount(summary.cash);
    availableUnit.textContent = summary === undefined || quote === '' ? '' : quote;
    accountNote.hidden = accountError === undefined;
    accountNoteText.textContent = accountError === undefined
      ? ''
      : text(`余额读取失败：${accountError}`, `Balance read failed: ${accountError}`);
    accountRetry.hidden = api === undefined;

    /* 页脚两列：强平价 / 保证金 / 可开。现货没有前两项，画 -- 而不是编 0。 */
    const markPrice = lastPrice ?? position?.markPrice ?? priceValue;
    const shortQty = Math.abs(Math.min(held, 0));
    const liquidation = position?.liquidationPrice;
    const marginValue = perp && Number.isFinite(notional) && leverage >= 1 ? notional / leverage : Number.NaN;
    const power = buyingPower();
    const longMax = perp ? power : (summary?.cash ?? Number.NaN);
    const shortMax = intent === 'close'
      ? shortQty * markPrice
      : perp ? power : shortQty * markPrice;
    const amountWithUnit = (value: number): string =>
      `${formatTotal(value)}${quote === '' ? '' : ` ${quote}`}`;
    // 参考图连未知值都带计价币（`-- USDT`），这样两列的占位宽度一致。
    const dash = quote === '' ? '--' : `-- ${quote}`;
    longStats.liq.textContent = perp && held > 0 && liquidation !== undefined ? amountWithUnit(liquidation) : dash;
    shortStats.liq.textContent = perp && held < 0 && liquidation !== undefined ? amountWithUnit(liquidation) : dash;
    longStats.margin.textContent = perp && Number.isFinite(marginValue) ? amountWithUnit(marginValue) : dash;
    shortStats.margin.textContent = perp && Number.isFinite(marginValue) ? amountWithUnit(marginValue) : dash;
    longStats.max.textContent = Number.isFinite(longMax) ? amountWithUnit(longMax) : dash;
    shortStats.max.textContent = Number.isFinite(shortMax) ? amountWithUnit(shortMax) : dash;

    priceLabel.textContent = text('委托价格', 'Order price');
    qtyLabel.textContent = text('数量', 'Quantity');
    const supportedEntries = entryTypesOf();
    const selectedLimit = limitLikeType(orderType);
    const selectedConditional = conditionalType(orderType);
    priceField.hidden = !(selectedLimit || (marketLikeType(orderType) && orderType !== 'market'));
    priceCard.hidden = priceField.hidden;
    triggerField.hidden = !selectedConditional;
    trailingField.hidden = orderType !== 'trailing-stop';
    tifRow.hidden = !selectedLimit || (executorOf()?.timeInForces?.length ?? 1) <= 1;
    tifSelect.disabled = disabled || !selectedLimit;
    limitType.dataset['active'] = String(orderType === 'limit');
    marketType.dataset['active'] = String(orderType === 'market');
    advancedType.dataset['active'] = String(!selectedLimit && orderType !== 'market');
    advancedType.textContent = !selectedLimit && orderType !== 'market'
      ? text(
        orderType === 'stop-limit' ? '止损限价' : orderType === 'stop-market' ? '止损市价' : orderType === 'take-profit-limit' ? '止盈限价' : orderType === 'take-profit-market' ? '止盈市价' : '追踪止损',
        orderType === 'stop-limit' ? 'Stop-Limit' : orderType === 'stop-market' ? 'Stop-Market' : orderType === 'take-profit-limit' ? 'Take-Profit Limit' : orderType === 'take-profit-market' ? 'Take-Profit Market' : 'Trailing stop',
      )
      : text('条件委托', 'Conditional');
    marketType.disabled = disabled || !marketSupportedNow();
    limitType.disabled = disabled;
    for (const [type, item] of advancedItems) item.disabled = disabled || !supportedEntries.includes(type);
    const hasAdvanced = supportedEntries.some((entry) => entry !== 'limit' && entry !== 'market');
    advancedNote.textContent = hasAdvanced
      ? text('条件委托按执行器能力开放；保护单请在「止盈 / 止损」里挂。', 'Conditional types follow executor capability; arm protection under TP / SL.')
      : text('当前执行器只支持限价与市价入场；保护单请在「止盈 / 止损」里挂。', 'This executor only supports limit and market entries; arm protection under TP / SL.');
    postOnlyInput.disabled = disabled || orderType !== 'limit' || executorOf()?.postOnly !== true;
    postOnlyInput.parentElement!.hidden = orderType !== 'limit' || executorOf()?.postOnly !== true;
    postOnlyInput.checked = postOnly;
    triggerInput.disabled = disabled || triggerField.hidden;
    tpSlRow.disabled = disabled || !protectiveEligible();
    tpSlRow.title = held <= 0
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
      tpSlRow.setAttribute('aria-checked', 'false');
    }
    const accountMode = account?.mode;
    marketType.title = accountMode === 'live'
      ? text('实盘只支持限价单', 'Live accounts only support limit orders')
      : lastPrice === undefined
        ? text('等待最新价后可用', 'Waiting for a last price')
        : (executor?.orderTypes ?? ['limit']).includes('market')
          ? ''
          : text('当前执行器不支持市价', 'This executor does not support market orders');
    currencyText.textContent = displayUnit;
    priceUnit.textContent = quote;
    const warning = preflightWarning(account, qtyValue, notional, quote);
    warningEl.textContent = warning ?? '';
    warningEl.hidden = warning === undefined;
    reduceInput.checked = reduceOnly;
    // 永续的只减仓由顶部「开仓/平仓」表达，参考界面没有这一行；现货保留它。
    optionsRow.hidden = perp;
    if (perp) {
      optionsPanel.hidden = true;
      optionsRow.setAttribute('aria-expanded', 'false');
    }
    optionsMetaText.textContent = perp && intent === 'close'
      ? text('平仓', 'Close')
      : reduceOnly ? text('只减仓', 'Reduce only') : text('可选', 'Optional');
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

    const referenceValue = marketLikeType(orderType) ? (lastPrice ?? Number.NaN) : Number(price);
    const triggerValue = Number(triggerPrice);
    const trailingValue = Number(trailingPercent);
    const valid = (limitLikeType(orderType) ? priceValue > 0 : referenceValue > 0)
      && qtyValue > 0
      && (!conditionalType(orderType) || triggerValue > 0)
      && (orderType !== 'trailing-stop' || (trailingValue > 0 && trailingValue <= 20));
    const invalidReduceOnly = reduceOnly && side === 'buy' && !perp;
    const actionsDisabled = api === undefined || account === undefined || busy
      || replayActive || pending !== undefined || !valid || invalidReduceOnly;
    const confirming = account?.mode === 'live' && confirmingSide === side;
    longAction.textContent = confirming && side === 'buy' ? `确认${actionLabel('buy')}` : actionLabel('buy');
    shortAction.textContent = confirming && side === 'sell' ? `确认${actionLabel('sell')}` : actionLabel('sell');
    longAction.disabled = actionsDisabled;
    shortAction.disabled = actionsDisabled;
    longAction.dataset['active'] = String(side === 'buy');
    shortAction.dataset['active'] = String(side === 'sell');
    longAction.dataset['testid'] = side === 'buy' ? 'order-panel-submit' : 'order-panel-submit-alt';
    shortAction.dataset['testid'] = side === 'sell' ? 'order-panel-submit' : 'order-panel-submit-alt';
    for (const action of [longAction, shortAction]) {
      action.dataset['orderType'] = orderType;
      action.dataset['intent'] = perp ? intent : 'spot';
    }

    const actionsHidden = accounts.length === 0 || api === undefined;
    actions.hidden = actionsHidden;
    connectButton.hidden = accounts.length > 0 || api === undefined;
    footer.hidden = actionsHidden && connectButton.hidden;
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
    // 首帧就要解析一次：`refreshSymbol()` 在同一条标的上会提前返回。
    resolveInstrument(currentSymbol);
    if (lastPrice === undefined) lastPrice = readChartLastPrice();
    if (lastPrice === undefined) void ensureLastPrice();
    symbolEl.textContent = instrumentId === '' ? currentSymbol : instrumentId;
    const venue = venueOfSymbol(currentSymbol).toUpperCase();
    const perp = isPerp();
    venueEl.textContent = venue === ''
      ? (perp ? text('永续', 'Perpetual') : text('现货', 'Spot'))
      : `${venue} · ${perp ? text('永续', 'Perpetual') : text('现货', 'Spot')}`;
    if (executorSession === undefined) {
      sessionNote.hidden = true;
      sessionNote.textContent = '';
    } else if (sessionKind === 'session') {
      sessionNote.hidden = false;
      sessionNote.textContent = text(
        `当前会话绑定的执行会话 · ${executorSession.name}${executorSession.status === 'running' ? '' : ` (${executorSession.status})`}`,
        `Current session's executor session · ${executorSession.name}${executorSession.status === 'running' ? '' : ` (${executorSession.status})`}`,
      );
    } else {
      sessionNote.hidden = false;
      sessionNote.textContent = text(`执行会话「${executorSession.name}」`, `Executor session "${executorSession.name}"`);
    }
    buyButton.textContent = intentLabel('buy');
    sellButton.textContent = intentLabel('sell');
    const buyActive = perp ? intent === 'open' : side === 'buy';
    const sellActive = perp ? intent === 'close' : side === 'sell';
    buyButton.dataset['active'] = String(buyActive);
    sellButton.dataset['active'] = String(sellActive);
    paintAccounts();
    paintComputed();
    paintStatus();
    paintApproval();
    if (leverageOpen) paintLeverage();
    syncBottomSticky();
  }

  /**
   * 内容装得下时让动作区跟着表单走，装不下时才 sticky 到底部。
   *
   * 参考界面是一张长图：按钮紧跟在「生效时间」后面。固定 sticky 会在高面板里
   * 留出一大段空白；而短面板又需要按钮一直可见，所以按实际溢出切换。
   */
  function syncBottomSticky(): void {
    const snug = scroll.scrollHeight <= scroll.clientHeight + 1;
    root.classList.toggle('is-snug', snug);
  }

  /** 读账户汇总与持仓。 */
  async function loadAccount(): Promise<void> {
    const account = accountOf();
    if (api === undefined || account === undefined) {
      summary = undefined;
      positions = [];
      accountError = undefined;
      return;
    }
    // 切账户时先丢掉旧账户的余额，避免把上一个账户的现金画在新账户名下。
    summary = undefined;
    positions = [];
    accountError = undefined;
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
      /* v8 ignore next -- 卸载后落地的一次读取不再画。 */
      if (!destroyed) accountError = describeError(caught, locale);
    }
  }

  /** 账户切换后重读汇总/持仓,并重新挑 Executor Session。 */
  async function refreshAccount(): Promise<void> {
    await loadAccount();
    if (destroyed) return;
    resolveExecutorSession();
    paint();
  }

  /** 从 state 里挑出这次下单要挂的 Executor Session:会话 Executor Session 优先,其次账户的 Manual Executor Session。 */
  function resolveExecutorSession(): void {
    executorSession = undefined;
    sessionKind = 'none';
    const account = accountOf();
    if (state === undefined || account === undefined) return;
    const sessionExecutorSession = sessionId === undefined
      ? undefined
      : state.executorSessions.find((item) => item.sessionId === sessionId && accountIdOfExecutorSession(item) === account.id);
    if (sessionExecutorSession !== undefined) {
      executorSession = sessionExecutorSession;
      sessionKind = 'session';
      return;
    }
    const strategy = state.strategies.items.find((item) => item.slug === manualStrategySlug(account.id));
    const manual = strategy === undefined
      ? undefined
      : state.executorSessions.find((item) => item.strategyId === strategy.id && accountIdOfExecutorSession(item) === account.id);
    if (manual !== undefined) {
      executorSession = manual;
      sessionKind = 'manual';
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
      accounts = accountItemsOf(next);
      accountId = accountTouched && accounts.some((item) => item.id === accountId)
        ? accountId
        : defaultAccountFor(accounts, currentSymbol)?.id;
      try {
        executors = await api.listExecutors();
      } catch {
        // 能力读不到时 fail closed 到限价,不挡住已有的限额下单。
        executors = [];
      }
      // 永续默认按报价币（USDT）下单，与参考界面一致；用户切过就尊重用户。
      if (!unitTouched) amountUnit = isPerp() ? 'quote' : 'base';
      await loadAccount();
      /* v8 ignore next -- 卸载后落地的一次读取不再画。 */
      if (destroyed) return;
      resolveExecutorSession();
    } catch (caught) {
      if (!destroyed) error = describeError(caught, locale);
    }
    paint();
  }

  /** 把一条 Executor Session 拉起来。 */
  async function activate(target: ExecutorSession): Promise<ExecutorSession> {
    /* v8 ignore next -- 调用方已经确认客户端存在。 */
    if (api === undefined) throw new Error('trading-unavailable');
    if (target.status === 'running') return target;
    if (target.status === 'created') return await api.startExecutorSession(target.id);
    /* v8 ignore next -- 调用方只把非 stopped 的 Executor Session 交给它。 */
    throw new Error('session-not-running');
  }

  /**
   * 确保有一笔单能挂的 Executor Session:会话 Executor Session 不在时才维护 Manual strategy/executorSession。
   * 这里**只在下单时**调用,打开面板本身不会留下任何 Executor Session。
   */
  async function ensureExecutorSession(): Promise<ExecutorSession> {
    /* v8 ignore next -- submitOrder 已经确认客户端存在。 */
    if (api === undefined) throw new Error('trading-unavailable');
    const account = accountOf();
    /* v8 ignore next -- submitOrder 已经确认账户存在。 */
    if (account === undefined) throw new Error('account-not-found');
    let next = await api.readState();
    state = next;
    accounts = accountItemsOf(next);
    const sessionExecutorSession = sessionId === undefined
      ? undefined
      : next.executorSessions.find((item) => item.sessionId === sessionId && accountIdOfExecutorSession(item) === account.id);
    if (sessionExecutorSession !== undefined && sessionExecutorSession.status !== 'stopped') return await activate(sessionExecutorSession);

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
      accounts = accountItemsOf(next);
      strategy = next.strategies.items.find((item) => item.slug === slug);
      if (strategy === undefined) throw new Error('strategy-not-found');
    }

    const existing = next.executorSessions.find((item) => item.strategyId === strategy!.id && accountIdOfExecutorSession(item) === account.id);
    if (existing !== undefined && existing.status !== 'stopped') return await activate(existing);

    const taken = new Set(next.executorSessions.filter((item) => item.strategyId === strategy!.id).map((item) => item.slug));
    let executorSessionSlug = 'manual';
    let index = 2;
    while (taken.has(executorSessionSlug)) {
      executorSessionSlug = `manual-${index}`;
      index += 1;
    }
    const created = await api.createExecutorSession({
      strategyId: strategy.id,
      name: 'Manual',
      slug: executorSessionSlug,
      execution: executionForAccount(account),
      riskRuleId: account.mode === 'live' ? 'human-approval' : account.defaultRiskRuleId,
    });
    next = await api.readState();
    state = next;
    accounts = accountItemsOf(next);
    return await api.startExecutorSession(created.id);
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
    if (account.mode === 'live' && confirmingSide !== side) {
      confirmingSide = side;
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
      const target = await ensureExecutorSession();
      const common = {
        executorSessionId: target.id,
        instrumentId,
        side,
        qty: qtyValue,
        ...(reduceOnly ? { reduceOnly: true } : {}),
      };
      const entryType = orderType as PlaceOrderInput['type'];
      const order: PlaceOrderInput = limitLikeType(orderType)
        ? {
          ...common,
          type: entryType,
          limitPrice: priceValue,
          ...(conditionalType(orderType) ? { stopPrice: Number(triggerPrice) } : {}),
          ...(timeInForce === 'GTC' ? {} : { timeInForce }),
          ...(postOnly ? { postOnly: true } : {}),
        }
        : {
          ...common,
          type: entryType,
          referencePrice: lastPrice ?? priceValue,
          ...(conditionalType(orderType) ? { stopPrice: Number(triggerPrice) } : {}),
          ...(orderType === 'trailing-stop' ? { trailingStop: { percent: Number(trailingPercent) } } : {}),
        };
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
      confirmingSide = undefined;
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

  function toggleTypeInfo(): void {
    typeInfoNote.hidden = !typeInfoNote.hidden;
    typeInfo.dataset['open'] = String(!typeInfoNote.hidden);
    typeInfo.setAttribute('aria-expanded', String(!typeInfoNote.hidden));
    syncBottomSticky();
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
   * 图表 ticker → 交易面 instrumentId 的宿主解析（按 ticker 缓存、按 ticker 去重）。
   *
   * 行情面与交易面是两个命名空间（`BTCUSD_PERP` vs `BTC/USD:BTC`），这条映射是
   * **交易所知识**，只能由 provider 回答。宿主没有这条路由、或答不出来时保持
   * `instrumentOfSymbol()` 的启发式 —— 一次映射失败绝不能挡住下单面板。
   */
  const instrumentLookups = new Map<string, Promise<string | undefined>>();

  function resolveInstrument(symbol: string): void {
    if (symbol === '' || api?.instrumentIdOf === undefined) return;
    const lookup = instrumentLookups.get(symbol)
      ?? Promise.resolve()
        .then(() => api!.instrumentIdOf!({ instrument: symbol }))
        .catch(() => undefined);
    instrumentLookups.set(symbol, lookup);
    void lookup.then((resolved) => {
      // 异步回来时用户可能已经换了标的：只认「还是同一条」的那一次。
      if (destroyed || currentSymbol !== symbol) return;
      const next = resolved ?? instrumentOfSymbol(symbol);
      if (next === instrumentId) return;
      instrumentId = next;
      paint();
    });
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
    resolveInstrument(next);
    price = '';
    amount = '';
    priceDirty = false;
    if (!sameInstrument) lastPrice = undefined;
    pending = undefined;
    confirmingSide = undefined;
    intent = 'open';
    resetOptions();
    stopTimer();
    if (!accountTouched && accounts.length > 0) {
      const nextAccount = defaultAccountFor(accounts, next)?.id;
      if (nextAccount !== accountId) {
        accountId = nextAccount;
        void load();
      }
    }
    if (!destroyed) mountTicket();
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
      resolveInstrument(marketSymbol);
      price = '';
      amount = '';
      priceDirty = false;
      if (!sameInstrument) lastPrice = undefined;
      intent = 'open';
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
      resolveInstrument(symbol);
      price = '';
      amount = '';
      priceDirty = false;
      if (!sameInstrument) lastPrice = undefined;
      pending = undefined;
      confirmingSide = undefined;
      notice = undefined;
      error = undefined;
      intent = 'open';
      resetOptions();
      stopTimer();
      void load();
      mountTicket();
    }));
    chartDisposers.push(source.on('replay:start', () => { replayActive = true; paint(); }));
    chartDisposers.push(source.on('replay:end', () => { replayActive = false; paint(); }));
  }

  let ticketRoot: Root | undefined;
  /**
   * 执行器 ticket 接管时把旧表单/底部动作区藏起来；没匹配到执行器就保留旧表单。
   * 用稳定的回调，避免 React 每次渲染都看到新的 onActive 而反复挂载。
   */
  const onTicketActive = (active: boolean): void => {
    ticketHost.hidden = !active;
    legacyForm.hidden = active;
    bottom.hidden = active;
    accountsFooter.hidden = !active;
  };
  function mountTicket(): void {
    if (api === undefined || destroyed) return;
    ticketRoot ??= createRoot(ticketHost);
    ticketRoot.render(createElement(ChartExecutorTicket, {
      text,
      api,
      locale,
      symbol: currentSymbol,
      accountsHost: accountsFooter,
      onActive: onTicketActive,
    }));
  }

  /*
   * 面板可能先于 Vela 的活动 cell 挂载:这时 `ctx.chart` 的 getter 会抛
   * `VelaWorkspace has no active cell yet`。不能让它把整个 mount 打断 ——
   * 先把空态/表单画出来,等 `onChart` 再来绑事件。
   */
  try { bindChart(ctx.chart); } catch { /* 等 onChart */ }
  paint();
  void load();
  mountTicket();
  if (typeof ResizeObserver !== 'undefined') {
    layoutObserver = new ResizeObserver(() => { syncBottomSticky(); });
    layoutObserver.observe(scroll);
  }

  return {
    onChart(chart?: unknown) {
      try { bindChart(chart ?? ctx.chart); } catch { /* 仍然没有活动 cell */ }
      paint();
      void load();
      mountTicket();
    },
    onOpen() {
      void load();
      mountTicket();
    },
    destroy() {
      destroyed = true;
      for (const dispose of chartDisposers) dispose();
      chartDisposers = [];
      stopTimer();
      closeAdvanced();
      closeLeverage();
      layoutObserver?.disconnect();
      layoutObserver = undefined;
      ticketRoot?.unmount();
      ticketRoot = undefined;
      root.remove();
      panelShell?.classList.remove('dsh-invest-order-panel');
    },
  };
}
