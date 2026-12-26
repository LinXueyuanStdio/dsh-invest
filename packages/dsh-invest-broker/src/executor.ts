import type {
  EgressFetch,
  ExecutorScope,
  OrderIntent,
  OrderStatusView,
  ProviderCredentials,
  RestingOrder,
  TradingAccount,
  TradingAccountSnapshot,
  TradingExecutor,
} from 'dsh-invest';
import type { Balance, BrokerContext, BrokerDriver, Mode, Progress, Ticket } from './driver.ts';
import { identifier } from './data.ts';

function fail(code: string, message: string): never {
  throw Object.assign(new Error(message), { code });
}

// SDK 错误常含授权头、账户和请求参数，不能直接进入执行日志。
async function guarded<T>(run: () => Promise<T>, write = false): Promise<T> {
  try {
    return await run();
  } catch {
    return write
      ? fail('unknown', 'Broker request unconfirmed. Check the order before retrying.')
      : fail('venue-error', 'Broker query failed or returned incomplete data.');
  }
}

export function context(
  driver: BrokerDriver,
  mode: Mode,
  credentials: BrokerContext['credentials'] | undefined,
  now: () => number,
  egress: EgressFetch,
): BrokerContext {
  if (
    !driver.modes.includes(mode) ||
    !credentials ||
    driver.fields.some((f) => f.required && !credentials[f.key]?.trim())
  ) {
    fail('unauthorized', 'Missing broker credentials or invalid environment.');
  }
  return {
    mode,
    credentials,
    now,
    async fetch(url, init) {
      const target = new URL(url);
      const local = target.hostname === '127.0.0.1' || target.hostname === 'localhost';
      if (
        target.username ||
        target.password ||
        !(target.protocol === 'https:' || (local && target.protocol === 'http:'))
      ) {
        fail('rejected', 'Invalid broker endpoint.');
      }
      const options = { ...init, redirect: 'error' as const, signal: AbortSignal.timeout(15_000) };
      // 本机终端的凭据及委托不得送到工作区 HTTP 代理。
      return local ? globalThis.fetch(target, options) : egress(target.href, options);
    },
  };
}

export async function probeState(driver: BrokerDriver, ctx: BrokerContext): Promise<'read-only' | 'connected'> {
  const balance = await driver.snapshot(ctx);
  normalize(driver, balance);
  return driver.readOnly || balance.readOnly || (ctx.mode === 'live' && ctx.credentials['confirmLive'] !== 'LIVE')
    ? 'read-only'
    : 'connected';
}

function checked(n: number, min = -Infinity): number {
  if (!Number.isFinite(n) || n < min) fail('venue-error', 'Invalid broker amount.');
  return n;
}

export function normalize(driver: BrokerDriver, balance: Balance): TradingAccountSnapshot {
  const seen = new Set<string>();
  return {
    cash: checked(balance.cash),
    ...(balance.availableCash === undefined ? {} : { availableCash: checked(balance.availableCash) }),
    ...(balance.equity === undefined ? {} : { equity: checked(balance.equity) }),
    positions: balance.positions.map((row) => {
      const ticker = identifier(driver.ticker(row.ticker));
      const qty = checked(row.qty, 0);
      const avgPrice = checked(row.avgPrice, 0);
      if (seen.has(ticker) || (row.availableQty !== undefined && checked(row.availableQty, 0) > qty)) {
        fail('venue-error', 'Inconsistent broker positions.');
      }
      seen.add(ticker);
      return {
        instrument: { venue: driver.id, market: 'stock', ticker },
        qty,
        avgPrice,
        markPrice: avgPrice,
        notional: checked(qty * avgPrice),
        ...(row.availableQty === undefined ? {} : { sellableQty: row.availableQty }),
      };
    }),
  };
}

function ticket(driver: BrokerDriver, intent: OrderIntent, account: TradingAccount): Ticket {
  const { instrument, side, qty, clientOrderId } = intent;
  if (
    intent.type !== 'limit' ||
    intent.accountId !== account.id ||
    instrument.venue !== driver.id ||
    (instrument.market ?? 'stock') !== 'stock' ||
    !['buy', 'sell'].includes(side) ||
    intent.orderClass ||
    intent.takeProfit ||
    intent.stopLoss ||
    intent.stopKind ||
    intent.stopPrice !== undefined ||
    intent.trailingStop ||
    intent.postOnly ||
    intent.reduceOnly ||
    (intent.leverage ?? 1) !== 1 ||
    intent.session !== undefined ||
    intent.timeInForce !== undefined ||
    intent.notional !== undefined ||
    !Number.isSafeInteger(qty) ||
    qty <= 0 ||
    qty % (driver.lotSize ?? 1) !== 0 ||
    !(intent.limitPrice > 0) ||
    !Number.isFinite(qty * intent.limitPrice)
  ) {
    fail('rejected', 'Expected a regular day limit order for this cash account.');
  }
  const price = intent.limitPrice;
  if (driver.priceStep) {
    const ticks = price / driver.priceStep;
    if (Math.abs(ticks - Math.round(ticks)) > 1e-7) fail('rejected', 'Invalid price increment.');
  }
  return {
    clientOrderId: identifier(clientOrderId),
    ticker: identifier(driver.ticker(instrument.ticker)),
    side,
    qty,
    price,
  };
}

function statusView(order: RestingOrder, result: Progress): OrderStatusView {
  const { status, filledQty, avgPrice, fee } = result;
  if (
    !['open', 'canceled', 'expired', 'filled', 'rejected', 'unknown'].includes(status) ||
    checked(filledQty, order.filledQty) > order.qty ||
    (status === 'filled' && filledQty !== order.qty) ||
    (filledQty > 0 && (avgPrice === undefined || !(avgPrice > 0)))
  ) {
    fail('unknown', 'Incomplete or inconsistent broker fill.');
  }
  return {
    status: status === 'open' && filledQty > 0 ? 'partial' : status,
    filledQty,
    filledNotional: filledQty ? checked(filledQty * avgPrice!) : 0,
    ...(fee === undefined ? {} : { feeNotional: checked(fee, 0) }),
    venueOrderId: order.venueOrderId,
  };
}

export function executor(
  driver: BrokerDriver,
  mode: Mode,
  scope: ExecutorScope,
  store?: ProviderCredentials,
): TradingExecutor {
  const id = mode + ':' + driver.id + ':stock';
  const lot = driver.lotSize ?? 1;
  async function connect(account: TradingAccount, write = false) {
    if (account.executorId !== id || account.mode !== mode || !store || (account.market ?? 'stock') !== 'stock') {
      fail('unauthorized', 'Broker account or environment mismatch.');
    }
    const values = await guarded(() => store.read(account));
    if (
      write &&
      (driver.readOnly ||
        (account.state !== undefined && account.state !== 'connected') ||
        (mode === 'live' && values?.['confirmLive'] !== 'LIVE'))
    ) {
      fail('unauthorized', 'Broker connection is read-only.');
    }
    return context(driver, mode, values, scope.now, await scope.egress(account.connectionId));
  }
  return {
    id,
    mode,
    modes: [mode],
    venue: driver.id,
    marketType: 'stock',
    accountKind: 'cash',
    credentialFields: driver.fields,
    credentials: store,
    settleCurrency: driver.currency,
    supportsLeverage: false,
    supportsShort: false,
    supportsTpSl: false,
    lotSize: lot,
    selectable: !driver.readOnly,
    orderTypes: driver.readOnly ? [] : ['limit'],
    orderEntryTypes: driver.readOnly ? [] : ['limit'],
    timeInForces: [],
    description: { zh: driver.label + ' 股票', en: driver.label + ' equities' },
    async orderForm({ ticker }) {
      if (driver.readOnly) return undefined;
      identifier(driver.ticker(ticker));
      return {
        currency: driver.currency,
        entries: [{ type: 'limit', fields: ['price'], label: { zh: '当日限价', en: 'Day limit' } }],
        quantity: { unit: 'share', minQty: lot, step: lot },
        price: { tick: driver.priceStep },
      };
    },
    async previewOrder(intent, account) {
      if (driver.readOnly) fail('unauthorized', 'Broker connection is read-only.');
      const { qty, price } = ticket(driver, intent, account);
      return { qty, price, notional: qty * price, stepSize: lot, minQty: lot };
    },
    async probe(account) {
      try {
        return { state: await probeState(driver, await connect(account)) };
      } catch (error) {
        const unauthorized = error instanceof Error && 'code' in error && error.code === 'unauthorized';
        return {
          state: unauthorized ? 'unauthorized' : 'unreachable',
          message: 'Check account, permissions and environment.',
        };
      }
    },
    async snapshot(account) {
      const ctx = await connect(account);
      return guarded(async () => normalize(driver, await driver.snapshot(ctx)));
    },
    async place(intent, account): Promise<RestingOrder> {
      const order = ticket(driver, intent, account);
      const ctx = await connect(account, true);
      const balance = await guarded(() => driver.snapshot(ctx));
      if (balance.readOnly) fail('unauthorized', 'Broker account is read-only.');
      const snapshot = normalize(driver, balance);
      const position = snapshot.positions.find((p) => p.instrument.ticker === order.ticker);
      if (
        order.side === 'buy'
          ? order.qty * order.price > Math.min(snapshot.cash, snapshot.availableCash ?? snapshot.cash)
          : order.qty > (position?.sellableQty ?? position?.qty ?? 0)
      ) {
        fail('rejected', 'Insufficient cash or sellable shares.');
      }
      const venueOrderId = await guarded(async () => identifier(await driver.place(ctx, order)), true);
      return {
        resting: true,
        accountId: account.id,
        instrument: intent.instrument,
        type: 'limit',
        side: order.side,
        clientOrderId: order.clientOrderId,
        qty: order.qty,
        price: order.price,
        venueOrderId,
        filledQty: 0,
        createdAt: scope.now(),
      };
    },
    async orderStatus(account, order) {
      if (order.accountId !== account.id || order.instrument.venue !== driver.id)
        fail('unauthorized', 'Order owner mismatch.');
      const ctx = await connect(account);
      const ref = { venueOrderId: identifier(order.venueOrderId), clientOrderId: identifier(order.clientOrderId) };
      return statusView(order, await guarded(() => driver.status(ctx, ref)));
    },
    async cancel(account, clientOrderId, venueOrderId) {
      const ctx = await connect(account, true);
      const ref = { venueOrderId: identifier(venueOrderId), clientOrderId: identifier(clientOrderId) };
      return guarded(() => driver.cancel(ctx, ref), true);
    },
  };
}
