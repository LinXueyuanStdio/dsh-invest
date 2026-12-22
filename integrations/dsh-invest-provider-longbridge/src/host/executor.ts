/**
 * 长桥交易执行器(港股/美股真实账户)。
 *
 * 直接走 HTTP(不引入 `longbridge` 原生 SDK):签名、限速、错误映射都在本包,
 * 执行器本身仍走 HTTP;`longbridge` SDK 只用于行情推送。用户在下单前看到的仍是核心的风控/审批链 —— 执行器只
 * 负责「把一张单翻译成长桥的 body,再把结果翻译回核心的形状」。
 *
 * 两个关键取舍:
 *
 * 1. **订单 id 从原文提取**。`POST /v1/trade/order` 的 `order_id` 是 int64
 *    (官方 docs 的响应示例 `683615454870679600`),`JSON.parse` 会静默截断;
 *    这里用正则从原文取字符串,再交给后续查询。
 * 2. **本地 clientOrderId 写进 `remark`**。核心的撤单只给本地 id,而长桥撤单
 *    要的是 `order_id`;`remark` 是唯一能双向核对又不伪造字段的位置。
 *
 * @module dsh-invest-provider-longbridge/host/executor
 */

import type {
  CredentialTarget,
  HoldingView,
  OrderForm,
  OrderIntent,
  OrderModification,
  OrderStatusView,
  RestingOrder,
  ProviderCredentials,
  TradingAccount,
  TradingExecutor,
} from 'dsh-invest';
import {
  ACCOUNT_MARKET,
  CREDENTIAL_FIELDS,
  EXCHANGE_ID,
  EXECUTOR_ID,
  REMARK_PREFIX,
} from '../shared/descriptor.ts';
import {
  asRecord,
  baseUrlOf,
  buildSignedRequest,
  decimalText,
  isUnauthorized,
  LongbridgeApiError,
  MISSING_CREDENTIALS_MESSAGE,
  numberOf,
  parseEnvelopeText,
  resolveCredentials,
  textOf,
  type EnvLike,
  type LongbridgeCredentials,
  type LongbridgeFetch,
  type RequestSpec,
} from './rest.ts';
import { executionError, type ExecutionErrorCode } from './execution-error.ts';
import { normalizeLongbridgeSymbol } from './symbol.ts';
import { createTradeThrottle, type TradeThrottle } from './throttle.ts';

/** 构造参数。 */
export interface LongbridgeExecutorOptions {
  /** 执行器自己的凭据存储；核心不读密钥，只把读写委托回来。 */
  readonly credentials?: ProviderCredentials;
  /** 按账户取一次出站面(代理设置随时可改)。 */
  readonly fetchOf?: (account: TradingAccount) => Promise<LongbridgeFetch>;
  /** 注入的固定出站面(测试;与 `fetchOf` 二选一)。 */
  readonly fetch?: LongbridgeFetch;
  readonly env?: EnvLike;
  readonly now?: () => number;
  readonly baseUrl?: string;
  /** 交易节流;测试传 `throttle.ts` 的 `NOOP_THROTTLE`。 */
  readonly throttle?: TradeThrottle;
  /** 快照里最多回多少条持仓。 */
  readonly maxPositions?: number;
  /**
   * 测试注入：构造长桥 SDK 的 `TradeContext` 形状。
   * 缺省时动态加载官方 `longbridge` 包（只用于私有推送；HTTP 交易仍走本包的 REST）。
   */
  readonly watchContextOf?: (input: LongbridgeWatchContextInput) => Promise<LongbridgeWatchContext>;
}

/** 推送里的订单变更（长桥 SDK 事件里我们用得到的字段）。 */
export interface LongbridgeOrderPush {
  readonly orderId?: string;
  readonly remark?: string;
  readonly updatedAt?: Date;
}

/** `TradeContext` 里 watch 用到的子集。 */
export interface LongbridgeWatchContext {
  setOnOrderChanged(callback: (error: Error | null, event: LongbridgeOrderPush) => void): void;
  subscribe(topics: readonly number[]): Promise<void>;
  unsubscribe?(topics: readonly number[]): Promise<void>;
  close?(): void;
}

export interface LongbridgeWatchContextInput {
  readonly account: TradingAccount;
  readonly credentials: LongbridgeCredentials;
  readonly paper: boolean;
}

/** SDK 的 TopicType.Private（const enum，运行时值是 0）。 */
const TOPIC_PRIVATE = 0;

async function defaultWatchContext(input: LongbridgeWatchContextInput): Promise<LongbridgeWatchContext> {
  const sdk = await import('longbridge');
  const config = input.paper
    ? sdk.Config.fromApikey(input.credentials.appKey, input.credentials.appSecret, input.credentials.accessToken, {
      enablePapertrading: true,
    })
    : sdk.Config.fromApikey(input.credentials.appKey, input.credentials.appSecret, input.credentials.accessToken);
  return sdk.TradeContext.new(config) as unknown as LongbridgeWatchContext;
}

/** 一次请求的上下文(已解析好凭据与出站面)。 */
interface Client {
  readonly request: (method: RequestSpec['method'], path: string, spec?: Omit<RequestSpec, 'method' | 'path'>) => Promise<{ data: unknown; text: string; status: number }>;
  readonly credentials: LongbridgeCredentials;
}

/** 订单状态映射:认不出来的标 `unknown`,绝不猜成成交。 */
export function orderStatusOf(raw: unknown): OrderStatusView['status'] {
  if (typeof raw !== 'string') return 'unknown';
  switch (raw.trim().toLowerCase()) {
    case 'filledstatus':
      return 'filled';
    case 'partialfilledstatus':
    case 'partialwithdrawal':
      return 'partial';
    case 'notreported':
    case 'replacednotreported':
    case 'protectednotreported':
    case 'varietiesnotreported':
    case 'waittonew':
    case 'newstatus':
    case 'waittoreplace':
    case 'pendingreplacestatus':
    case 'replacedstatus':
    case 'waittocancel':
    case 'pendingcancelstatus':
      return 'open';
    case 'canceledstatus':
      return 'canceled';
    case 'expiredstatus':
      return 'expired';
    case 'rejectedstatus':
      return 'rejected';
    default:
      return 'unknown';
  }
}

/** 本地 clientOrderId → `remark`(≤255;两端用同一个函数,截断也一致)。 */
export function remarkOf(clientOrderId: string): string {
  return `${REMARK_PREFIX}${clientOrderId}`.slice(0, 255);
}

/** `remark` → 本地 clientOrderId;不是我们写的返回 undefined。 */
export function clientOrderIdOfRemark(remark: unknown): string | undefined {
  const text = textOf(remark);
  if (text === undefined || !text.startsWith(REMARK_PREFIX)) return undefined;
  const id = text.slice(REMARK_PREFIX.length);
  return id === '' ? undefined : id;
}

/**
 * 从下单响应的**原文**取 order_id。
 *
 * 响应是 `{"code":0,"data":{"order_id":683615454870679600}}`;先按 JSON 解析
 * 会把 64 位整数截成 683615454870679600 的近似值,撤单/查单就对不上了。
 * @param text - 响应原文。
 * @returns 十进制字符串。
 */
export function orderIdOf(text: string): string {
  const match = /"order_id"\s*:\s*"?(\d+)"?/.exec(text);
  if (match === null || match[1] === undefined) throw executionError('venue-error', '长桥下单响应里没有 order_id');
  return match[1];
}

/** 一个账户快照。 */
interface AccountSnapshot {
  readonly cash: number;
  readonly positions: readonly HoldingView[];
  readonly equity?: number;
}

/**
 * 多币种账户里选一个「主币种」。
 *
 * 核心的 `cash` 是**一个数**,而长桥的账户按币种分列(HKD/USD/CNH/…)。把
 * 不同币种相加是错的(没有汇率),所以取主币种并把这一点写进 README:
 * **先在有余额的币种里**按 HKD → USD → CNH → SGD 选,全为零时再退回列表第一项。
 * 少了「有余额」这一层,只有美元余额的账户会因为 HKD 行存在而报出 0 现金。
 * @param list - `GET /v1/asset/account` 的 `data.list`。
 * @returns 现金、净资产与币种。
 */
export function primaryBalanceOf(list: readonly Record<string, unknown>[]): {
  cash: number;
  equity?: number;
  currency?: string;
  availableCash?: number;
  buyingPower?: number;
  frozenCash?: number;
} {
  if (list.length === 0) return { cash: 0 };
  const funded = list.filter((row) => (numberOf(row['total_cash']) ?? 0) > 0
    || (numberOf(row['net_assets']) ?? 0) > 0);
  const pool = funded.length > 0 ? funded : list;
  const preferred = ['HKD', 'USD', 'CNH', 'SGD'];
  const chosen = preferred
    .map((currency) => pool.find((row) => textOf(row['currency'])?.toUpperCase() === currency))
    .find((row) => row !== undefined) ?? pool[0]!;
  const cash = numberOf(chosen['total_cash']) ?? 0;
  const equity = numberOf(chosen['net_assets']);
  const currency = textOf(chosen['currency']);
  const infos = Array.isArray(chosen['cash_infos'])
    ? chosen['cash_infos'].filter((row): row is Record<string, unknown> => typeof row === 'object' && row !== null)
    : [];
  const cashInfo = infos.find((row) => textOf(row['currency'])?.toUpperCase() === currency?.toUpperCase()) ?? infos[0];
  const availableCash = cashInfo === undefined ? undefined : numberOf(cashInfo['available_cash']);
  const frozenCash = cashInfo === undefined ? undefined : numberOf(cashInfo['frozen_cash']);
  const buyingPower = numberOf(chosen['buy_power']);
  return {
    cash,
    ...(equity === undefined ? {} : { equity }),
    ...(currency === undefined ? {} : { currency }),
    ...(availableCash === undefined ? {} : { availableCash }),
    ...(buyingPower === undefined ? {} : { buyingPower }),
    ...(frozenCash === undefined ? {} : { frozenCash }),
  };
}

/** 持仓行 → HoldingView(没有行情时 mark = cost)。 */
function holdingOf(row: Record<string, unknown>, marks: ReadonlyMap<string, number>): HoldingView | undefined {
  const symbol = textOf(row['symbol']);
  if (symbol === undefined) return undefined;
  const qty = numberOf(row['quantity']) ?? 0;
  if (qty === 0) return undefined;
  const cost = numberOf(row['cost_price']) ?? 0;
  const mark = marks.get(symbol) ?? cost;
  return {
    instrument: { venue: EXCHANGE_ID, ticker: symbol, market: ACCOUNT_MARKET },
    qty,
    avgPrice: cost,
    markPrice: mark,
    notional: qty * mark,
  };
}

/** 把今天的挂单行折成核心的挂单视图(字段名是核心的约定)。 */
function openOrderRowOf(row: Record<string, unknown>): Record<string, unknown> | undefined {
  const orderId = textOf(row['order_id']);
  if (orderId === undefined) return undefined;
  const symbol = textOf(row['symbol']);
  const side = textOf(row['side'])?.toLowerCase();
  const status = orderStatusOf(row['status']);
  // 已终结的单不该出现在「挂单」里;核心再同步一次也只是多看一行。
  if (status === 'filled' || status === 'canceled' || status === 'expired' || status === 'rejected') return undefined;
  return {
    // 优先用我们写进 remark 的本地 id;不是本插件下的单就退回交易所 id。
    clientOrderId: clientOrderIdOfRemark(row['remark']) ?? orderId,
    id: orderId,
    ...(symbol === undefined ? {} : { instrument: { venue: EXCHANGE_ID, ticker: symbol, market: ACCOUNT_MARKET } }),
    ...(side === 'buy' || side === 'sell' ? { side } : {}),
    ...(numberOf(row['quantity']) === undefined ? {} : { qty: numberOf(row['quantity']) }),
    ...(numberOf(row['price']) === undefined ? {} : { price: numberOf(row['price']) }),
    filledQty: numberOf(row['executed_quantity']) ?? 0,
    status,
    orderId,
    venueOrderId: orderId,
    ...(textOf(row['order_type']) === 'MO' ? { type: 'market' } : { type: 'limit' }),
  };
}

/**
 * 造长桥交易执行器。
 * @param options - 出站面、时钟与节流。
 * @returns 执行器。
 */
/**
 * 长桥 HTTP 状态 → 执行面封闭码。
 * @param status - 上游 HTTP 状态。
 * @returns 封闭执行错误码。
 */
function executionCodeOfStatus(status: number): ExecutionErrorCode {
  if (status === 401 || status === 403) return 'unauthorized';
  if (status === 404) return 'not-covered';
  return 'venue-error';
}

export function createLongbridgeExecutor(options: LongbridgeExecutorOptions = {}): TradingExecutor {
  const now = options.now ?? (() => Date.now());
  const env = options.env ?? process.env;
  const throttle = options.throttle ?? createTradeThrottle();
  const maxPositions = options.maxPositions ?? 50;

  const fetchFor = async (account: TradingAccount): Promise<LongbridgeFetch> => {
    if (options.fetchOf !== undefined) return await options.fetchOf(account);
    if (options.fetch !== undefined) return options.fetch;
    throw executionError('venue-error', 'longbridge-fetch-missing: 执行器没有出站面');
  };

  async function clientFor(account: TradingAccount, supplied?: Readonly<Record<string, string>>): Promise<Client> {
    const credentials = resolveCredentials(supplied, env);
    if (credentials === undefined) throw executionError('unauthorized', MISSING_CREDENTIALS_MESSAGE);
    const fetchImpl = await fetchFor(account);
    const baseUrl = options.baseUrl ?? baseUrlOf(env);
    // testnet 在执行器里就是长桥的模拟盘(paper):SDK 的 enable_papertrading
    // 就是给请求加 `x-papertrading: true`,HTTP 路径完全一样。
    const paper = account.mode === 'testnet';
    const request: Client['request'] = async (method, path, spec = {}) => {
      // 30/30s 的预算只约束交易端点;行情快照走 `/quote/*`,不该占用这张配额。
      if (path.startsWith('/v1/')) await throttle.acquire();
      const signed = buildSignedRequest({
        baseUrl,
        credentials,
        method,
        path,
        ...(spec.query === undefined ? {} : { query: spec.query }),
        ...(spec.body === undefined ? {} : { body: spec.body }),
        timestamp: Math.floor(now() / 1000),
        paper,
      });
      let response;
      try {
        response = await fetchImpl(signed.url, signed.init);
      } catch (error) {
        // 保留原文:核心按 network/timeout 之类的字样决定「unknown,不重发」。
        throw executionError('venue-error', `longbridge-request-failed: ${error instanceof Error ? error.message : String(error)}`);
      }
      const text = await response.text();
      if (response.status === 429) throw executionError('venue-error', 'longbridge-rate-limited: HTTP 429');
      let data: unknown;
      try {
        data = parseEnvelopeText(text);
      } catch (error) {
        // 网关的 401004 之类是结构化错误:保留 code,probe 才能把它归成 unauthorized。
        if (error instanceof LongbridgeApiError) throw error;
        if (response.status >= 400) {
          throw executionError(executionCodeOfStatus(response.status), `longbridge-http-${String(response.status)}: ${text.slice(0, 200)}`);
        }
        throw error;
      }
      return { data, text, status: response.status };
    };
    return { request, credentials };
  }

  async function orderDetail(client: Client, orderId: string): Promise<Record<string, unknown> | undefined> {
    const { data } = await client.request('GET', '/v1/trade/order', { query: { order_id: orderId } });
    return asRecord(data);
  }

  async function todayOrders(client: Client): Promise<Record<string, unknown>[]> {
    const { data } = await client.request('GET', '/v1/trade/order/today');
    const orders = asRecord(data)?.['orders'];
    return Array.isArray(orders)
      ? orders.map((row) => asRecord(row)).filter((row): row is Record<string, unknown> => row !== undefined)
      : [];
  }

  async function quoteMarks(client: Client, symbols: readonly string[]): Promise<Map<string, number>> {
    const marks = new Map<string, number>();
    if (symbols.length === 0) return marks;
    try {
      const { data } = await client.request('POST', '/quote/quotes', { body: { symbol: symbols } });
      const rows = asRecord(data)?.['secu_quote'];
      if (!Array.isArray(rows)) return marks;
      for (const row of rows) {
        const record = asRecord(row);
        if (record === undefined) continue;
        const symbol = textOf(record['symbol']);
        const last = numberOf(record['last_done']);
        if (symbol !== undefined && last !== undefined && last > 0) marks.set(symbol, last);
      }
    } catch {
      // 行情权限可能没开;快照仍应以成本价给出持仓,而不是整条失败。
    }
    return marks;
  }

  async function snapshotOf(account: TradingAccount, supplied?: Readonly<Record<string, string>>): Promise<AccountSnapshot> {
    const client = await clientFor(account, await readCredentials(account));
    const [balanceResponse, positionResponse] = await Promise.all([
      client.request('GET', '/v1/asset/account'),
      client.request('GET', '/v1/asset/stock'),
    ]);
    const balances = asRecord(balanceResponse.data)?.['list'];
    const balanceRows = Array.isArray(balances)
      ? balances.map((row) => asRecord(row)).filter((row): row is Record<string, unknown> => row !== undefined)
      : [];
    const primary = primaryBalanceOf(balanceRows);

    const channels = asRecord(positionResponse.data)?.['list'];
    const positions: Array<Record<string, unknown>> = [];
    if (Array.isArray(channels)) {
      for (const channel of channels) {
        const record = asRecord(channel);
        if (record === undefined) continue;
        const rows = record['stock_info'];
        if (!Array.isArray(rows)) continue;
        for (const row of rows) {
          const position = asRecord(row);
          if (position !== undefined) positions.push(position);
        }
      }
    }
    const symbols = positions
      .map((row) => textOf(row['symbol']))
      .filter((symbol): symbol is string => symbol !== undefined)
      .slice(0, maxPositions);
    const marks = await quoteMarks(client, symbols);
    const holdings = positions
      .slice(0, maxPositions)
      .map((row) => holdingOf(row, marks))
      .filter((holding): holding is HoldingView => holding !== undefined);
    return {
      cash: primary.cash,
      positions: holdings,
      ...(primary.equity === undefined ? {} : { equity: primary.equity }),
      ...(primary.availableCash === undefined ? {} : { availableCash: primary.availableCash }),
      ...(primary.buyingPower === undefined ? {} : { buyingPower: primary.buyingPower }),
      ...(primary.frozenCash === undefined ? {} : { frozenCash: primary.frozenCash }),
    };
  }

  /** 执行器自己读一次凭据（官方凭据域 / provider 记录 / 启动环境）。 */
  async function readCredentials(account: TradingAccount): Promise<Readonly<Record<string, string>> | undefined> {
    if (options.credentials === undefined) return undefined;
    const target: CredentialTarget = {
      id: account.id,
      mode: account.mode,
      ...(account.connectionId === undefined ? {} : { connectionId: account.connectionId }),
    };
    return await options.credentials.read(target);
  }

  /** 行情报价里带一手股数与最小价差；读不到时表单按未知规格处理。 */
  async function quoteSpecOf(account: TradingAccount, symbol: string): Promise<{ readonly lotSize?: number; readonly priceSpread?: number }> {
    try {
      const client = await clientFor(account, await readCredentials(account));
      const { data } = await client.request('POST', '/quote/quotes', { body: { symbol: [symbol] } });
      const rows = asRecord(data)?.['secu_quote'];
      const row = Array.isArray(rows) ? asRecord(rows[0]) : undefined;
      if (row === undefined) return {};
      const lotSize = numberOf(row['lot_size']);
      const priceSpread = numberOf(row['price_spread']);
      return {
        ...(lotSize === undefined || !(lotSize > 0) ? {} : { lotSize }),
        ...(priceSpread === undefined || !(priceSpread > 0) ? {} : { priceSpread }),
      };
    } catch {
      return {};
    }
  }

  function currencyOfSymbol(symbol: string): string {
    const suffix = symbol.slice(symbol.lastIndexOf('.') + 1);
    if (suffix === 'HK') return 'HKD';
    if (suffix === 'SG') return 'SGD';
    return 'USD';
  }

  return {
    id: EXECUTOR_ID,
    modes: ['testnet', 'live'],
    credentials: options.credentials,
    market: 'spot',
    orderTypes: ['limit', 'market'],
    orderEntryTypes: ['limit', 'market'],
    timeInForces: ['GTC'],
    postOnly: false,
    credentialFields: CREDENTIAL_FIELDS,

    async orderForm(input): Promise<OrderForm> {
      let symbol: string;
      try {
        symbol = normalizeLongbridgeSymbol(input.ticker);
      } catch {
        throw executionError('not-covered', `longbridge-instrument-invalid: ${input.ticker}`);
      }
      const spec = await quoteSpecOf(input.account, symbol);
      return {
        currency: currencyOfSymbol(symbol),
        entries: [
          { type: 'limit', fields: ['price'] },
          { type: 'market', reference: 'last', fields: [] },
        ],
        quantity: {
          unit: 'share',
          minQty: spec.lotSize ?? 0,
          step: spec.lotSize ?? 0,
        },
        price: {
          ...(spec.priceSpread === undefined ? {} : { tick: spec.priceSpread }),
        },
        settlement: { days: 0 },
        feeds: ['book', 'ticker'],
      };
    },

    async previewOrder(intent: OrderIntent) {
      const issues: string[] = [];
      try {
        normalizeLongbridgeSymbol(intent.instrument.ticker);
      } catch {
        issues.push(`longbridge: 不认识的标的 ${intent.instrument.ticker}`);
      }
      if (!Number.isFinite(intent.qty) || intent.qty <= 0) issues.push('数量必须为正');
      const price = intent.type === 'limit' ? intent.limitPrice : intent.referencePrice;
      if (!Number.isFinite(price) || price <= 0) issues.push('价格必须为正');
      if (intent.postOnly === true) issues.push('长桥不支持 post-only');
      if (intent.reduceOnly === true) issues.push('长桥不支持 reduce-only');
      if (intent.timeInForce !== undefined && intent.timeInForce !== 'GTC') {
        issues.push('长桥执行器只支持 GTC 与缺省的 Day');
      }
      if (intent.stopKind === 'take-profit' && !Number.isFinite(intent.stopPrice)) {
        issues.push('止盈单需要触发价');
      }
      const notional = Number.isFinite(intent.qty) && Number.isFinite(price) ? intent.qty * price : 0;
      return {
        qty: intent.qty,
        price: Number.isFinite(price) ? price : 0,
        notional,
        ...(issues.length === 0 ? {} : { issues }),
      };
    },

    async place(
      intent: OrderIntent,
      account: TradingAccount,
    ): Promise<unknown> {
      const client = await clientFor(account, await readCredentials(account));
      const symbol = normalizeLongbridgeSymbol(intent.instrument.ticker);
      if (intent.postOnly === true) throw executionError('not-covered', 'longbridge-post-only-unsupported');
      if (intent.reduceOnly === true) throw executionError('not-covered', 'longbridge-reduce-only-unsupported');
      if (intent.timeInForce !== undefined && intent.timeInForce !== 'GTC') {
        throw executionError('not-covered', 'longbridge-time-in-force-unsupported');
      }
      if (!Number.isFinite(intent.qty) || intent.qty <= 0) throw executionError('rejected', 'longbridge-order-qty-invalid');
      const price = intent.type === 'limit' ? intent.limitPrice : intent.referencePrice;
      if (!Number.isFinite(price) || price <= 0) throw executionError('rejected', 'longbridge-order-price-invalid');
      const limit = intent.type === 'limit';
      const conditional = (Number.isFinite(intent.stopPrice) && (intent.stopPrice ?? 0) > 0) || intent.trailingStop !== undefined;
      const orderType = intent.trailingStop !== undefined
        ? 'TSLPPCT'
        : conditional
          ? (limit ? 'LIT' : 'MIT')
          : (limit ? 'LO' : 'MO');
      const body = {
        symbol,
        order_type: orderType,
        side: intent.side === 'buy' ? 'Buy' : 'Sell',
        submitted_quantity: decimalText(intent.qty),
        ...(limit ? { submitted_price: decimalText(price) } : {}),
        ...(intent.stopPrice === undefined ? {} : { trigger_price: decimalText(intent.stopPrice) }),
        ...(intent.trailingStop === undefined ? {} : { trailing_percent: decimalText(intent.trailingStop.percent) }),
        time_in_force: intent.timeInForce === 'GTC' ? 'GTC' : 'Day',
        // 10 分钟内同 id 重放返回原响应,不会重复下单。
        client_request_id: intent.clientOrderId,
        remark: remarkOf(intent.clientOrderId),
      };
      const submitted = await client.request('POST', '/v1/trade/order', { body });
      const orderId = orderIdOf(submitted.text);

      let detail: Record<string, unknown> | undefined;
      try {
        detail = await orderDetail(client, orderId);
      } catch {
        detail = undefined;
      }

      const filledQty = numberOf(detail?.['executed_quantity']) ?? 0;
      const executedPrice = numberOf(detail?.['executed_price']);
      const status = orderStatusOf(detail?.['status']);
      const message = textOf(detail?.['msg']);

      if (status === 'rejected') {
        throw executionError('rejected', `longbridge-order-rejected${message === undefined ? '' : `: ${message}`}`);
      }
      if (filledQty >= intent.qty && executedPrice !== undefined && executedPrice > 0) {
        return {
          clientOrderId: intent.clientOrderId,
          venueOrderId: orderId,
          accountId: account.id,
          instrument: intent.instrument,
          side: intent.side,
          qty: filledQty,
          price: executedPrice,
          notional: filledQty * executedPrice,
          at: now(),
        };
      }
      if (limit || conditional) {
        /*
         * 挂单是实盘的正常状态。已终结(撤/过期)但**有部分成交**时仍返回挂单快照:
         * 成交额必须进 journal,而「已终结」由下一次同步按交易所的状态收口 ——
         * 直接抛错会把那笔真实成交丢掉。
         */
        if ((status === 'canceled' || status === 'expired') && filledQty === 0) {
          throw executionError('rejected', `longbridge-order-${status}${message === undefined ? '' : `: ${message}`}`);
        }
        return {
          resting: true,
          clientOrderId: intent.clientOrderId,
          accountId: account.id,
          instrument: intent.instrument,
          side: intent.side,
          type: intent.type,
          entryType: intent.trailingStop !== undefined
            ? 'trailing-stop'
            : conditional
              ? (intent.stopKind === 'take-profit'
                ? (limit ? 'take-profit-limit' : 'take-profit-market')
                : (limit ? 'stop-limit' : 'stop-market'))
              : (limit ? 'limit' : 'market'),
          qty: intent.qty,
          price,
          ...(intent.stopPrice === undefined ? {} : { triggerPrice: intent.stopPrice }),
          ...(intent.timeInForce === undefined ? {} : { timeInForce: intent.timeInForce }),
          ...(intent.trailingStop === undefined ? {} : { trailingStop: intent.trailingStop }),
          filledQty,
          ...(filledQty > 0 && executedPrice !== undefined
            ? { filledNotional: filledQty * executedPrice }
            : {}),
          venueOrderId: orderId,
          createdAt: now(),
        } satisfies RestingOrder;
      }
      if (status === 'canceled' || status === 'expired') {
        throw executionError('rejected', `longbridge-order-${status}${message === undefined ? '' : `: ${message}`}`);
      }
      if (filledQty > 0) {
        // 市价单只成交了一部分:能记的只有已成交部分;剩下的部分无法用
        // RestingOrder 表达(type 必须是 limit),交给后续同步/对账。
        const fillPrice = executedPrice ?? price;
        return {
          clientOrderId: intent.clientOrderId,
          venueOrderId: orderId,
          accountId: account.id,
          instrument: intent.instrument,
          side: intent.side,
          qty: filledQty,
          price: fillPrice,
          notional: filledQty * fillPrice,
          at: now(),
        };
      }
      if (detail === undefined) {
        // 单已经提交成功,只是读不到明细。用 timeout 字样让核心记 order-unknown
        // (而不是 rejected)—— 前者不会自动重发,后者会。
        throw executionError('venue-error', 'longbridge-order-unknown: timeout reading order detail');
      }
      throw executionError('rejected', 'longbridge-order-not-filled');
    },

    async orderStatus(
      account: TradingAccount,
      order: RestingOrder,
    ): Promise<OrderStatusView> {
      const client = await clientFor(account, await readCredentials(account));
      const orderId = order.venueOrderId ?? order.clientOrderId;
      const detail = await orderDetail(client, orderId);
      const filledQty = numberOf(detail?.['executed_quantity']) ?? 0;
      const executedPrice = numberOf(detail?.['executed_price']);
      const filledNotional = filledQty > 0 && executedPrice !== undefined
        ? filledQty * executedPrice
        : filledQty * order.price;
      return {
        status: orderStatusOf(detail?.['status']),
        filledQty,
        filledNotional,
        venueOrderId: orderId,
      };
    },

    async snapshot(account: TradingAccount): Promise<AccountSnapshot> {
      return await snapshotOf(account, await readCredentials(account));
    },

    async openOrders(account: TradingAccount): Promise<readonly unknown[]> {
      const client = await clientFor(account, await readCredentials(account));
      return (await todayOrders(client))
        .map((row) => openOrderRowOf(row))
        .filter((row): row is Record<string, unknown> => row !== undefined);
    },

    async cancel(
      account: TradingAccount,
      clientOrderId: string,
    ): Promise<boolean> {
      const client = await clientFor(account, await readCredentials(account));
      const orders = await todayOrders(client);
      const target = orders.find((row) => row['order_id'] === clientOrderId
        || clientOrderIdOfRemark(row['remark']) === clientOrderId);
      const orderId = textOf(target?.['order_id']) ?? (/^\d+$/.test(clientOrderId) ? clientOrderId : undefined);
      if (orderId === undefined) return false;
      try {
        await client.request('DELETE', '/v1/trade/order', { query: { order_id: orderId } });
        return true;
      } catch (error) {
        // 「找不到这张单」不是异常:核心据此把本地账本留成未撤销。
        if (error instanceof LongbridgeApiError && /not.?found|不存在|无效/i.test(error.message)) return false;
        throw error;
      }
    },

    /**
     * 长桥的私有推送（SDK 的 `TradeContext`）：订单变更立刻报一条粗粒度事件。
     *
     * HTTP 交易仍走本包的 REST；这里只借 SDK 的推送连接。事件里的 `remark` 是
     * 下单时写进去的本地 clientOrderId，`updatedAt` 是交易所时间。
     */
    watch(account, onEvent) {
      let stopped = false;
      let context: LongbridgeWatchContext | undefined;
      void (async () => {
        try {
          const values = await readCredentials(account);
          if (stopped) return;
          const credentials = resolveCredentials(values, env);
          if (credentials === undefined) return;
          const input: LongbridgeWatchContextInput = {
            account, credentials, paper: account.mode === 'testnet',
          };
          context = await (options.watchContextOf ?? defaultWatchContext)(input);
          if (stopped) return;
          context.setOnOrderChanged((error, event) => {
            if (error !== null || stopped) return;
            const clientOrderId = clientOrderIdOfRemark(event.remark);
            const at = event.updatedAt instanceof Date && Number.isFinite(event.updatedAt.getTime())
              ? event.updatedAt.getTime()
              : now();
            onEvent({
              kind: 'order',
              at,
              ...(clientOrderId === undefined ? {} : { clientOrderId }),
            });
          });
          await context.subscribe([TOPIC_PRIVATE]);
        } catch {
          // 推送连不上不影响下单/查询；下一次 attach 会再试。
        }
      })();
      return () => {
        stopped = true;
        try { void context?.unsubscribe?.([TOPIC_PRIVATE])?.catch(() => undefined); } catch { /* 已断 */ }
        try { context?.close?.(); } catch { /* 已断 */ }
        context = undefined;
      };
    },

    /**
     * 原生改单：`PUT /v1/trade/order`（长桥的 replace 保留同一张单）。
     *
     * 只改数量/价格/触发价；timeInForce 与 postOnly 不在 replace 协议里，明确拒绝，
     * 不改写原单的其他条件。`quantity` 是改单后的**总**数量（含已成交）。
     */
    async modify(
      account: TradingAccount,
      order: RestingOrder,
      change: OrderModification,
    ): Promise<OrderStatusView> {
      if (change.postOnly === true) throw executionError('not-covered', 'longbridge-modify-post-only-unsupported');
      if (change.timeInForce !== undefined) throw executionError('not-covered', 'longbridge-modify-tif-unsupported');
      const client = await clientFor(account, await readCredentials(account));
      const orders = await todayOrders(client);
      const target = orders.find((row) =>
        (order.venueOrderId !== undefined && textOf(row['order_id']) === order.venueOrderId)
        || clientOrderIdOfRemark(row['remark']) === order.clientOrderId
        || textOf(row['order_id']) === order.clientOrderId);
      const orderId = (target === undefined ? undefined : textOf(target['order_id']))
        ?? order.venueOrderId
        ?? (/^\d+$/.test(order.clientOrderId) ? order.clientOrderId : undefined);
      if (orderId === undefined) throw executionError('rejected', 'longbridge-modify-order-not-found');
      let detailRow: Record<string, unknown> | undefined;
      try {
        detailRow = await orderDetail(client, orderId);
      } catch {
        detailRow = undefined;
      }
      const current = detailRow ?? target;
      if (current === undefined) throw executionError('rejected', 'longbridge-modify-order-not-found');
      const status = orderStatusOf(current['status']);
      if (status !== 'open' && status !== 'partial') {
        throw executionError('rejected', 'longbridge-modify-order-not-open');
      }
      const quantity = change.qty ?? numberOf(current['quantity']) ?? order.qty;
      const price = change.price ?? numberOf(current['price']) ?? order.price;
      if (!Number.isFinite(quantity) || quantity <= 0) {
        throw executionError('rejected', 'longbridge-modify-quantity-invalid');
      }
      // 本地已知的已成交数也不能被改小：两个来源取大的那个。
      const filledQty = Math.max(numberOf(current['executed_quantity']) ?? 0, order.filledQty ?? 0);
      if (quantity + 1e-9 < filledQty) {
        throw executionError('rejected', 'longbridge-modify-quantity-below-filled');
      }
      if (price !== undefined && (!Number.isFinite(price) || price <= 0)) {
        throw executionError('rejected', 'longbridge-modify-price-invalid');
      }
      if (change.triggerPrice !== undefined
        && (!Number.isFinite(change.triggerPrice) || change.triggerPrice <= 0)) {
        throw executionError('rejected', 'longbridge-modify-trigger-invalid');
      }
      const body: Record<string, unknown> = {
        order_id: orderId,
        quantity: decimalText(quantity),
        ...(price === undefined ? {} : { price: decimalText(price) }),
        ...(change.triggerPrice === undefined ? {} : { trigger_price: decimalText(change.triggerPrice) }),
        // replace 可能换新单号；把本地 id 继续写进 remark，找回订单的路径不变。
        remark: remarkOf(order.clientOrderId),
      };
      try {
        await client.request('PUT', '/v1/trade/order', { body });
      } catch (error) {
        if (error instanceof LongbridgeApiError) {
          throw executionError('rejected', `longbridge-modify-rejected: ${error.message}`);
        }
        throw error;
      }
      let detail: Record<string, unknown> | undefined;
      try {
        detail = await orderDetail(client, orderId);
      } catch {
        detail = undefined;
      }
      const filled = numberOf(detail?.['executed_quantity']) ?? filledQty;
      const executedPrice = numberOf(detail?.['executed_price']);
      return {
        status: orderStatusOf(detail?.['status']),
        filledQty: filled,
        filledNotional: filled > 0 && executedPrice !== undefined
          ? filled * executedPrice
          : filled * (price ?? order.price),
        venueOrderId: orderId,
      };
    },

    async reconcile(account: TradingAccount) {
      try {
        const client = await clientFor(account, await readCredentials(account));
        await client.request('GET', '/v1/asset/account');
        return { ok: true };
      } catch (error) {
        return { ok: false, message: error instanceof Error ? error.message : 'longbridge reconcile failed' };
      }
    },

    async probe(account: TradingAccount) {
      try {
        const client = await clientFor(account, await readCredentials(account));
        await client.request('GET', '/v1/asset/account');
        return { state: 'connected' as const };
      } catch (error) {
        const message = error instanceof Error ? error.message : String(error);
        return {
          state: isUnauthorized(error) ? 'unauthorized' as const : 'unreachable' as const,
          message,
        };
      }
    },
  };
}
