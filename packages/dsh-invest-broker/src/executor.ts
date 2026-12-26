import type { ExecutorScope, ProviderCredentials, RestingOrder, TradingAccount, TradingExecutor } from 'dsh-invest';
import { executorIdOf } from 'dsh-invest/identity';
import type { Broker, Mode } from './driver.ts';
import { context, hasWriteAccess, probe, readAccount } from './account.ts';
import { identifier } from './data.ts';
import { executionError, guarded } from './execution-error.ts';
import { orderRef, statusView, stockTicker, ticket } from './orders.ts';

export function executor(
  driver: Broker,
  mode: Mode,
  scope: ExecutorScope,
  credentialFields: Broker['fields'],
  store?: ProviderCredentials,
): TradingExecutor {
  const id = executorIdOf(mode, driver.id, 'stock');
  const lot = driver.lotSize ?? 1;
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
    orderTypes: driver.readOnly ? [] : ['limit'],
    orderEntryTypes: driver.readOnly ? [] : ['limit'],
    timeInForces: [],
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
      const position = snapshot.positions.find((p) => p.instrument.ticker === order.ticker);
      if (
        order.side === 'buy'
          ? order.qty * order.price > Math.min(snapshot.cash, snapshot.availableCash ?? snapshot.cash)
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
  };

  const status = driver.status?.bind(driver);
  if (status) {
    base.orderStatus = async (account, order) => {
      if (
        order.accountId !== account.id ||
        order.instrument.venue !== driver.id ||
        (order.instrument.market ?? 'stock') !== 'stock'
      ) {
        throw executionError('unauthorized', 'Order owner mismatch.');
      }
      const ref = orderRef(order.clientOrderId, order.venueOrderId);
      const ctx = await connect(account);
      return guarded('read', async () => statusView(order, await status(ctx, ref)));
    };
  }
  if (driver.readOnly) return base;
  return {
    ...base,
    async orderForm({ ticker, account }) {
      checkAccount(account);
      stockTicker(driver, ticker);
      return {
        currency: driver.currency,
        entries: [{ type: 'limit', fields: ['price'], label: { zh: '当日限价', en: 'Day limit' } }],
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
