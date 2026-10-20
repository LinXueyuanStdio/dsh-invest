/**
 * Binance Spot 执行器。
 *
 * 现货 REST + HMAC-SHA256 签名,不引入任何第三方依赖。API Key/Secret **不进入
 * 账户文件**:账户里的 `credentialRef` 只是一个环境变量前缀,真正的值在进程环境里
 * 按 `<prefix>_API_KEY` / `<prefix>_API_SECRET` 读取。这样 journal、审计、UI 都不会
 * 持有凭据。
 *
 * live 与 testnet 使用同一个实现,只换 base URL;`testnet` 走 Binance Spot Testnet。
 *
 * @module dsh-invest/host/trading/binance
 */

import { createHmac } from 'node:crypto';
import { orderPrice } from '../../shared/trading/index.ts';
import type { OrderIntent, PositionView, TradingAccount } from '../../shared/trading/index.ts';
import type { TradingExecutor } from './executors.ts';

/** 最小 fetch 面,便于测试注入。 */
export interface BinanceFetchResponse {
  readonly ok: boolean;
  readonly status: number;
  json(): Promise<unknown>;
}

/** fetch 形状。 */
export type BinanceFetch = (url: string, init?: { method?: string; headers?: Record<string, string> }) => Promise<BinanceFetchResponse>;

/** 构造参数。 */
export interface BinanceExecutorOptions {
  readonly env?: Record<string, string | undefined>;
  readonly fetch?: BinanceFetch;
  readonly now?: () => number;
  readonly liveBaseUrl?: string;
  readonly testnetBaseUrl?: string;
  /** 只读快照里最多取多少个资产的价格。 */
  readonly maxPositions?: number;
}

/** 一个账户的凭据。 */
interface Credentials {
  readonly key: string;
  readonly secret: string;
}

const LIVE_BASE = 'https://api.binance.com';
const TESTNET_BASE = 'https://testnet.binance.vision';
const RECV_WINDOW = 5000;

/** 把 `BTC/USDT` / `BINANCE:BTCUSDT` 折成 Binance 的 `BTCUSDT`。 */
export function binanceSymbol(instrumentId: string): string {
  return instrumentId.replace(/^[A-Za-z0-9_-]+:/, '').replace(/[/_-]/g, '').toUpperCase();
}

/** 数字转成 Binance 接受的字符串,避免科学计数法。 */
function numberText(value: number): string {
  return Number.isInteger(value) ? String(value) : value.toFixed(12).replace(/0+$/, '').replace(/\.$/, '');
}

interface SymbolFilters {
  readonly stepSize?: string;
  readonly tickSize?: string;
  readonly minQty?: number;
  readonly minNotional?: number;
}

/** 按交易所步长向下取整。 */
function formatStep(value: number, step: string | undefined): string {
  if (step === undefined) return numberText(value);
  const unit = Number(step);
  if (!Number.isFinite(unit) || unit <= 0) return numberText(value);
  const decimals = (step.split('.')[1] ?? '').length;
  const floored = Math.floor(value / unit) * unit;
  return floored.toFixed(Math.min(decimals, 12));
}

/** 从账户里找凭据前缀。 */
export function binanceCredentialPrefix(account: TradingAccount): string {
  const ref = account.credentialRef?.[account.mode === 'live' ? 'live' : 'testnet']?.trim();
  const fallback = account.mode === 'testnet' ? 'BINANCE_TESTNET' : 'BINANCE';
  return ref === undefined || ref === '' ? fallback : ref;
}

/**
 * 造一个 Binance Spot 执行器。
 * @param options - 注入点;生产环境用默认值。
 * @returns 执行器。
 */
export function createBinanceExecutor(options: BinanceExecutorOptions = {}): TradingExecutor {
  const env = options.env ?? process.env;
  const fetchImpl = options.fetch ?? (globalThis.fetch as unknown as BinanceFetch);
  const now = options.now ?? (() => Date.now());
  const liveBase = options.liveBaseUrl ?? LIVE_BASE;
  const testnetBase = options.testnetBaseUrl ?? TESTNET_BASE;
  const maxPositions = options.maxPositions ?? 20;

  function baseOf(account: TradingAccount): string {
    return account.mode === 'testnet' ? testnetBase : liveBase;
  }

  function credentialsOf(account: TradingAccount, supplied?: Readonly<Record<string, string>>): Credentials | undefined {
    if (supplied?.['apiKey'] !== undefined && supplied['apiSecret'] !== undefined
      && supplied['apiKey'] !== '' && supplied['apiSecret'] !== '') {
      return { key: supplied['apiKey'], secret: supplied['apiSecret'] };
    }
    const prefix = binanceCredentialPrefix(account);
    const key = env[`${prefix}_API_KEY`];
    const secret = env[`${prefix}_API_SECRET`];
    return key === undefined || key === '' || secret === undefined || secret === '' ? undefined : { key, secret };
  }

  async function request(
    account: TradingAccount,
    method: string,
    path: string,
    params: Record<string, string> = {},
    credentials?: Credentials,
  ): Promise<unknown> {
    const query = new URLSearchParams(params);
    if (credentials !== undefined) {
      query.set('timestamp', String(now()));
      query.set('recvWindow', String(RECV_WINDOW));
      const signature = createHmac('sha256', credentials.secret).update(query.toString()).digest('hex');
      query.set('signature', signature);
    }
    const url = `${baseOf(account)}${path}?${query.toString()}`;
    const headers: Record<string, string> = {};
    if (credentials !== undefined) headers['X-MBX-APIKEY'] = credentials.key;
    const response = await fetchImpl(url, { method, headers });
    const body = await response.json().catch(() => undefined);
    if (!response.ok) {
      const record = typeof body === 'object' && body !== null ? body as Record<string, unknown> : {};
      const code = typeof record['code'] === 'number' ? record['code'] : response.status;
      const message = typeof record['msg'] === 'string' ? record['msg'] : 'request failed';
      throw new Error(`binance-error-${code}: ${message}`);
    }
    return body;
  }

  function rowsOf(value: unknown, key: string): Record<string, unknown>[] {
    const record = typeof value === 'object' && value !== null ? value as Record<string, unknown> : {};
    const rows = record[key];
    return Array.isArray(rows) ? rows.filter((row): row is Record<string, unknown> => typeof row === 'object' && row !== null) : [];
  }

  function numberField(record: Record<string, unknown>, key: string): number | undefined {
    const value = record[key];
    if (typeof value === 'number') return value;
    if (typeof value === 'string' && value.trim() !== '') {
      const parsed = Number(value);
      return Number.isFinite(parsed) ? parsed : undefined;
    }
    return undefined;
  }

  const filterCache = new Map<string, SymbolFilters>();

  async function filtersFor(account: TradingAccount, symbol: string): Promise<SymbolFilters> {
    const key = `${account.mode}:${symbol}`;
    const cached = filterCache.get(key);
    if (cached !== undefined) return cached;
    let filters: SymbolFilters = {};
    try {
      const body = await request(account, 'GET', '/api/v3/exchangeInfo', { symbol });
      const record = typeof body === 'object' && body !== null ? body as Record<string, unknown> : {};
      const symbols = Array.isArray(record['symbols']) ? record['symbols'] : [];
      const first = symbols.find((row): row is Record<string, unknown> => typeof row === 'object' && row !== null);
      const rows = first !== undefined && Array.isArray(first['filters']) ? first['filters'] : [];
      for (const row of rows) {
        if (typeof row !== 'object' || row === null) continue;
        const filter = row as Record<string, unknown>;
        const type = filter['filterType'];
        if (type === 'LOT_SIZE') {
          filters = { ...filters, ...(typeof filter['stepSize'] === 'string' ? { stepSize: filter['stepSize'] } : {}), ...(typeof filter['minQty'] === 'string' ? { minQty: Number(filter['minQty']) } : {}) };
        }
        if (type === 'PRICE_FILTER' && typeof filter['tickSize'] === 'string') filters = { ...filters, tickSize: filter['tickSize'] };
        if (type === 'NOTIONAL' && typeof filter['minNotional'] === 'string') filters = { ...filters, minNotional: Number(filter['minNotional']) };
      }
    } catch {
      // 拿不到 exchangeInfo 时保留旧行为,由交易所自己校验精度。
    }
    filterCache.set(key, filters);
    return filters;
  }

  async function tickerPrice(account: TradingAccount, asset: string): Promise<number | undefined> {
    try {
      const body = await request(account, 'GET', '/api/v3/ticker/price', { symbol: `${asset}USDT` });
      const record = typeof body === 'object' && body !== null ? body as Record<string, unknown> : {};
      return numberField(record, 'price');
    } catch {
      return undefined;
    }
  }

  return {
    id: 'binance',
    modes: ['testnet', 'live'],
    orderTypes: ['limit', 'market'],
    credentialFields: [
      { key: 'apiKey', label: 'API Key', required: true },
      { key: 'apiSecret', label: 'API Secret', secret: true, required: true },
    ],

    async place(intent: OrderIntent, account: TradingAccount, supplied?: Readonly<Record<string, string>>): Promise<unknown> {
      const credentials = credentialsOf(account, supplied);
      if (credentials === undefined) throw new Error('binance-credentials-missing');
      const symbol = binanceSymbol(intent.instrumentId);
      const filters = await filtersFor(account, symbol);
      const quantity = formatStep(intent.qty, filters.stepSize);
      const referencePrice = orderPrice(intent);
      const price = formatStep(referencePrice, filters.tickSize);
      if (Number(quantity) <= 0) throw new Error('binance-order-too-small');
      if (filters.minQty !== undefined && Number(quantity) < filters.minQty) throw new Error('binance-order-too-small');
      if (filters.minNotional !== undefined && Number(quantity) * Number(price) < filters.minNotional) throw new Error('binance-order-too-small');
      if (intent.type === 'market') {
        const [baseAsset = '', quoteAsset = ''] = intent.instrumentId.split('/');
        if (quoteAsset === 'USDT') {
          const ticker = await tickerPrice(account, baseAsset);
          if (ticker !== undefined && ticker > 0) {
            const deviationBps = Math.abs(referencePrice - ticker) / ticker * 10_000;
            if (deviationBps > account.limits.maxSlippageBps) throw new Error('market-reference-out-of-band');
          }
        }
      }
      const body = await request(account, 'POST', '/api/v3/order', intent.type === 'market'
        ? {
          symbol,
          side: intent.side.toUpperCase(),
          type: 'MARKET',
          quantity,
          newClientOrderId: intent.clientOrderId,
          newOrderRespType: 'FULL',
        }
        : {
          symbol,
          side: intent.side.toUpperCase(),
          type: 'LIMIT',
          timeInForce: 'GTC',
          quantity,
          price,
          newClientOrderId: intent.clientOrderId,
          newOrderRespType: 'FULL',
        }, credentials);
      const record = typeof body === 'object' && body !== null ? body as Record<string, unknown> : {};
      const qty = numberField(record, 'executedQty') ?? 0;
      const status = typeof record['status'] === 'string' ? record['status'] : '';
      if (qty <= 0 || status !== 'FILLED') {
        /*
         * 核心只认「成交」这一种结果:未成交或只成交一部分时,把剩余挂单撤掉,
         * 否则会留下一个 journal 不知道的 resting order。部分成交仍按成交数量入账,
         * 剩余部分由交易所取消。
         */
        try {
          await request(account, 'DELETE', '/api/v3/order', { symbol, origClientOrderId: intent.clientOrderId }, credentials);
        } catch {
          // 撤单失败也只能报告未成交;下一次 reconcile 仍能看到它。
        }
      }
      if (qty <= 0) throw new Error('binance-order-not-filled');
      const quote = numberField(record, 'cummulativeQuoteQty') ?? qty * referencePrice;
      const fillPrice = quote / qty;
      const [baseAsset = '', quoteAsset = ''] = intent.instrumentId.split('/');
      let feeNotional = 0;
      const fills = Array.isArray(record['fills']) ? record['fills'] : [];
      for (const row of fills) {
        if (typeof row !== 'object' || row === null) continue;
        const fill = row as Record<string, unknown>;
        const commission = numberField(fill, 'commission') ?? 0;
        const asset = typeof fill['commissionAsset'] === 'string' ? fill['commissionAsset'] : '';
        const fillPriceValue = numberField(fill, 'price') ?? fillPrice;
        if (asset === quoteAsset) feeNotional += commission;
        else if (asset === baseAsset) feeNotional += commission * fillPriceValue;
      }
      return {
        clientOrderId: intent.clientOrderId,
        accountId: account.id,
        instrumentId: intent.instrumentId,
        side: intent.side,
        qty,
        price: fillPrice,
        notional: quote,
        feeNotional,
        at: now(),
        venueOrderId: typeof record['orderId'] === 'number' ? record['orderId'] : undefined,
      };
    },

    async snapshot(account: TradingAccount, supplied?: Readonly<Record<string, string>>): Promise<{ cash: number; positions: readonly PositionView[] }> {
      const credentials = credentialsOf(account, supplied);
      if (credentials === undefined) throw new Error('binance-credentials-missing');
      const body = await request(account, 'GET', '/api/v3/account', {}, credentials);
      const balances = rowsOf(body, 'balances');
      let cash = 0;
      const assets: string[] = [];
      for (const balance of balances) {
        const asset = typeof balance['asset'] === 'string' ? balance['asset'] : '';
        if (asset === '') continue;
        const free = numberField(balance, 'free') ?? 0;
        const locked = numberField(balance, 'locked') ?? 0;
        const total = free + locked;
        if (asset === 'USDT') cash += total;
        else if (total > 0) assets.push(asset);
      }
      const positions: PositionView[] = [];
      for (const asset of assets.slice(0, maxPositions)) {
        const markPrice = await tickerPrice(account, asset);
        if (markPrice === undefined) continue;
        const entry = balances.find((balance) => balance['asset'] === asset);
        const qty = entry === undefined ? 0 : (numberField(entry, 'free') ?? 0) + (numberField(entry, 'locked') ?? 0);
        positions.push({ instrumentId: `${asset}/USDT`, qty, avgPrice: markPrice, markPrice, notional: qty * markPrice });
      }
      return { cash, positions };
    },

    async openOrders(account: TradingAccount, supplied?: Readonly<Record<string, string>>): Promise<readonly unknown[]> {
      const credentials = credentialsOf(account, supplied);
      if (credentials === undefined) throw new Error('binance-credentials-missing');
      return rowsOf(await request(account, 'GET', '/api/v3/openOrders', {}, credentials), 'openOrders');
    },

    async cancel(account: TradingAccount, clientOrderId: string, supplied?: Readonly<Record<string, string>>): Promise<boolean> {
      const credentials = credentialsOf(account, supplied);
      if (credentials === undefined) throw new Error('binance-credentials-missing');
      const open = rowsOf(await request(account, 'GET', '/api/v3/openOrders', {}, credentials), 'openOrders');
      const order = open.find((row) => row['clientOrderId'] === clientOrderId);
      if (order === undefined || typeof order['symbol'] !== 'string') return false;
      await request(account, 'DELETE', '/api/v3/order', {
        symbol: order['symbol'],
        origClientOrderId: clientOrderId,
      }, credentials);
      return true;
    },

    async reconcile(account: TradingAccount, supplied?: Readonly<Record<string, string>>): Promise<{ ok: boolean; message?: string }> {
      const credentials = credentialsOf(account, supplied);
      if (credentials === undefined) return { ok: false, message: 'binance credentials are not configured' };
      try {
        await request(account, 'GET', '/api/v3/account', {}, credentials);
        return { ok: true };
      } catch (error) {
        return { ok: false, message: error instanceof Error ? error.message : 'binance reconcile failed' };
      }
    },

    async probe(account: TradingAccount, supplied?: Readonly<Record<string, string>>): Promise<{ state: 'connected' | 'degraded' | 'read-only' | 'unauthorized' | 'unreachable'; message?: string }> {
      const credentials = credentialsOf(account, supplied);
      if (credentials === undefined) return { state: 'unauthorized', message: 'binance credentials are not configured' };
      try {
        const accountInfo = await request(account, 'GET', '/api/v3/account', {}, credentials);
        const info = typeof accountInfo === 'object' && accountInfo !== null ? accountInfo as Record<string, unknown> : {};
        if (info['canTrade'] === false) return { state: 'read-only', message: 'trading is disabled on this API key' };
        if (info['canWithdraw'] === true) return { state: 'degraded', message: 'withdrawals are enabled on this API key' };
        try {
          const restrictions = await request(account, 'GET', '/sapi/v1/account/apiRestrictions', {}, credentials);
          const record = typeof restrictions === 'object' && restrictions !== null ? restrictions as Record<string, unknown> : {};
          if (record['enableWithdrawals'] === true) {
            return { state: 'degraded', message: 'withdrawals are enabled on this API key' };
          }
        } catch {
          // 这个 key 没有 sapi 权限时仍可交易;不要把 probe 判成失败。
        }
        return { state: 'connected' };
      } catch (error) {
        return { state: 'unreachable', message: error instanceof Error ? error.message : 'binance probe failed' };
      }
    },
  };
}
