import type { ExecutorScope, ProviderCredentials, RestingOrder, TradingAccount, TradingExecutor } from 'dsh-invest';
import { executorIdOf } from 'dsh-invest/identity';
import type { Broker, BrokerWatch, Mode } from './driver.ts';
import { context, hasWriteAccess, probe, readAccount } from './account.ts';
import { identifier } from './data.ts';
import { executionError, guarded } from './execution-error.ts';
import { openOrderViews, orderRef, statusView, stockTicker, ticket, validatePrice } from './orders.ts';

export function executor(
  driver: Broker,
  mode: Mode,
  scope: ExecutorScope,
  credentialFields: Broker['fields'],
  store?: ProviderCredentials,
  watch?: BrokerWatch,
): TradingExecutor {
  const id = executorIdOf(mode, driver.id, 'stock');
  const lot = driver.lotSize ?? 1;
  const timeInForces = driver.readOnly ? [] : ['DAY' as const, ...(driver.timeInForces ?? [])];
  function checkAccount(account: TradingAccount) {
    if (account.executorId !== id || account.mode !== mode || (account.market ?? 'stock') !== 'stock') {
      throw executionError('unauthorized', 'Broker account or environment mismatch.');
    }
  }

  function connect(account: TradingAccount, write = false) {
    return guarded('read', async () => {
      checkAccount(account);
      if (!store) throw executionError('unauthorized', 'Broker credentials unavailable.');
      const { id, connectionId } = account;
      const values = await store.read({ id, connectionId, mode });
      const ctx = context(driver, mode, values, scope.now, await scope.egress(connectionId));
      if (write && ((account.state !== undefined && account.state !== 'connected') || !hasWriteAccess(ctx))) {
        throw executionError('unauthorized', 'Broker connection is read-only.');
      }
      return ctx;
    });
  }

  const market = !driver.readOnly && driver.marketOrders;
  const stops = !driver.readOnly && driver.stopOrders;
  const types = driver.readOnly ? [] : market ? (['limit', 'market'] as const) : (['limit'] as const);
  const base: TradingExecutor = {
    id,
    mode,
    modes: [mode],
    venue: driver.id,
    market: 'spot',
    marketType: 'stock',
    accountKind: 'cash',
    credentialFields,
    credentials: store,
    settleCurrency: driver.currency,
    supportsLeverage: false,
    supportsShort: false,
    supportsTpSl: false,
    lotSize: lot,
    selectable: !driver.readOnly,
    orderTypes: types,
    orderEntryTypes: [
      ...types,
      ...(stops ? (['stop-limit'] as const) : []),
      ...(stops && market ? (['stop-market'] as const) : []),
    ],
    timeInForces,
    description: { zh: driver.label + ' 股票', en: driver.label + ' equities' },
    probe: (account) => probe(driver, () => connect(account)),
    async snapshot(account) {
      return (await readAccount(driver, await connect(account))).snapshot;
    },
    async place(intent, account): Promise<RestingOrder> {
      if (driver.readOnly) throw executionError('unauthorized', 'Broker connection is read-only.');
      const order = ticket(driver, intent, account);
      const ctx = await connect(account, true);
      const { balance, snapshot } = await readAccount(driver, ctx);
      if (balance.readOnly) throw executionError('unauthorized', 'Broker account is read-only.');
      const cost = order.type === 'market' ? Math.max(order.price, order.stopPrice ?? 0) : order.price;
      const position = snapshot.positions.find((p) => p.instrument.ticker === order.ticker);
      if (
        order.side === 'buy'
          ? order.qty * cost > Math.min(snapshot.cash, snapshot.availableCash ?? snapshot.cash)
          : order.qty > (position?.sellableQty ?? position?.qty ?? 0)
      ) {
        throw executionError('rejected', 'Insufficient cash or sellable shares.');
      }
      const venueOrderId = await guarded('write', async () =>
        identifier(await driver.place(ctx, order, { context: ctx, balance })),
      );
      return {
        resting: true,
        accountId: account.id,
        instrument: intent.instrument,
        type: order.type ?? 'limit',
        ...(order.stopPrice === undefined ? {} : { triggerPrice: order.stopPrice }),
        side: order.side,
        clientOrderId: order.clientOrderId,
        qty: order.qty,
        price: order.price,
        timeInForce: order.timeInForce ?? 'DAY',
        venueOrderId,
        filledQty: 0,
        createdAt: scope.now(),
      };
    },
  };

  const list = driver.openOrders?.bind(driver);
  if (list) {
    base.openOrders = async (account) => {
      const ctx = await connect(account);
      return guarded('read', async () => openOrderViews(driver, await list(ctx)));
    };
  }

  function ownedRef(account: TradingAccount, order: RestingOrder) {
    if (
      order.accountId !== account.id ||
      order.instrument.venue !== driver.id ||
      (order.instrument.market ?? 'stock') !== 'stock'
    ) {
      throw executionError('unauthorized', 'Order owner mismatch.');
    }
    return orderRef(order.clientOrderId, order.venueOrderId);
  }

  const status = driver.status?.bind(driver);
  if (status) {
    base.orderStatus = async (account, order) => {
      const ref = ownedRef(account, order);
      const ctx = await connect(account);
      return guarded('read', async () => statusView(order, await status(ctx, ref)));
    };
  }
  if (driver.readOnly) return base;
  const socket = scope.connect?.bind(scope);
  if (watch && socket) {
    base.watch = (account, notify) =>
      watch({
        key: JSON.stringify([scope.root, mode, account.connectionId ?? account.id]),
        context: () => connect(account),
        connect: socket,
        notify,
      });
  }
  const modify = driver.modifyPrice?.bind(driver);
  if (modify && list) {
    base.modify = async (account, order, change) => {
      const ref = ownedRef(account, order);
      const { price } = change;
      if (
        order.type !== 'limit' ||
        order.triggerPrice !== undefined ||
        price === undefined ||
        change.qty !== undefined ||
        change.triggerPrice !== undefined ||
        change.timeInForce !== undefined ||
        change.postOnly !== undefined ||
        price === order.price ||
        !Number.isSafeInteger(order.filledQty) ||
        order.filledQty < 0 ||
        !Number.isFinite(order.price) ||
        order.price <= 0 ||
        !Number.isSafeInteger(order.qty) ||
        order.qty <= order.filledQty ||
        !Number.isFinite(price * order.qty)
      ) {
        throw executionError('not-covered', 'Only an open limit order price can be changed.');
      }
      validatePrice(driver, price);
      const ticker = stockTicker(driver, order.instrument.ticker);
      const ctx = await connect(account, true);
      const { balance, snapshot } = await readAccount(driver, ctx);
      if (balance.readOnly) throw executionError('unauthorized', 'Broker account is read-only.');
      const extra = (price - order.price) * (order.qty - order.filledQty);
      if (
        order.side === 'buy' &&
        extra > 0 &&
        extra > Math.min(snapshot.cash, snapshot.availableCash ?? snapshot.cash)
      ) {
        throw executionError('rejected', 'Insufficient cash for the price increase.');
      }
      const current = {
        ticker,
        side: order.side,
        price: order.price,
        qty: order.qty,
        clientOrderId: ref.clientOrderId,
      };
      return guarded('write', async () => statusView(order, await modify(ctx, ref, current, price)));
    };
  }
  return {
    ...base,
    async orderForm({ ticker, account }) {
      checkAccount(account);
      stockTicker(driver, ticker);
      return {
        currency: driver.currency,
        entries: [
          {
            type: 'limit',
            ...(timeInForces.length > 1
              ? { fields: ['price', 'timeInForce'] as const, timeInForces }
              : { fields: ['price'] as const, label: { zh: '当日限价', en: 'Day limit' } }),
          },
          ...(market ? [{ type: 'market', fields: [], reference: 'last' as const }] : []),
          ...(stops ? [{ type: 'stop-limit', fields: ['price', 'triggerPrice'] as const }] : []),
          ...(stops && market
            ? [{ type: 'stop-market', fields: ['triggerPrice'] as const, reference: 'last' as const }]
            : []),
        ],
        ...(market ? { feeds: ['ticker'] as const } : {}),
        quantity: { unit: 'share', minQty: lot, step: lot },
        price: { tick: driver.priceStep },
      };
    },
    async previewOrder(intent, account) {
      checkAccount(account);
      const { qty, price } = ticket(driver, intent, account);
      return { qty, price, notional: qty * price, stepSize: lot, minQty: lot };
    },
    async cancel(account, clientOrderId, venueOrderId) {
      const ref = orderRef(clientOrderId, venueOrderId);
      const ctx = await connect(account, true);
      return guarded('write', () => driver.cancel(ctx, ref));
    },
  };
}
