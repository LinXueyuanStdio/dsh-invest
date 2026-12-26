import type { AccountState, EgressFetch, TradingAccountSnapshot } from 'dsh-invest';
import type { Balance, Broker, BrokerContext, Mode } from './driver.ts';
import { identifier } from './data.ts';
import { executionError, guarded, isExecutionError } from './execution-error.ts';

export function context(
  driver: Broker,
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
    throw executionError('unauthorized', 'Missing broker credentials or invalid environment.');
  }
  return {
    mode,
    credentials: Object.freeze({ ...credentials }),
    now,
    async fetch(url, init) {
      const target = new URL(url);
      const local = target.hostname === '127.0.0.1' || target.hostname === 'localhost';
      if (
        target.username ||
        target.password ||
        !(target.protocol === 'https:' || (local && target.protocol === 'http:'))
      ) {
        throw executionError('rejected', 'Invalid broker endpoint.');
      }
      const options = { ...init, redirect: 'error' as const, signal: AbortSignal.timeout(15_000) };
      // 本机终端的凭据及委托不得送到工作区 HTTP 代理。
      return local ? globalThis.fetch(target, options) : egress(target.href, options);
    },
  };
}

export async function readAccount(driver: Broker, ctx: BrokerContext) {
  return guarded('read', async () => {
    const balance = await driver.snapshot(ctx);
    return { balance, snapshot: normalize(driver, balance) };
  });
}

export function hasWriteAccess(ctx: BrokerContext) {
  return ctx.mode !== 'live' || ctx.credentials['confirmLive'] === 'LIVE';
}

export async function probe(
  driver: Broker,
  connect: () => BrokerContext | Promise<BrokerContext>,
): Promise<{ state: AccountState; message?: string }> {
  try {
    const ctx = await connect();
    const { balance } = await readAccount(driver, ctx);
    return { state: driver.readOnly || balance.readOnly || !hasWriteAccess(ctx) ? 'read-only' : 'connected' };
  } catch (error) {
    return {
      state: isExecutionError(error) && error.code === 'unauthorized' ? 'unauthorized' : 'unreachable',
      message: 'Check account, permissions and environment.',
    };
  }
}

function checked(n: number, min = -Infinity): number {
  if (!Number.isFinite(n) || n < min) throw executionError('venue-error', 'Invalid broker amount.');
  return n;
}

function normalize(driver: Broker, balance: Balance): TradingAccountSnapshot {
  const seen = new Set<string>();
  return {
    cash: checked(balance.cash),
    ...(balance.availableCash === undefined ? {} : { availableCash: checked(balance.availableCash) }),
    ...(balance.frozenCash === undefined ? {} : { frozenCash: checked(balance.frozenCash, 0) }),
    ...(balance.equity === undefined ? {} : { equity: checked(balance.equity) }),
    positions: balance.positions.map((row) => {
      const ticker = identifier(driver.ticker(row.ticker));
      const qty = checked(row.qty, 0);
      const avgPrice = checked(row.avgPrice, 0);
      const markPrice = row.markPrice === undefined ? avgPrice : checked(row.markPrice, 0);
      if (seen.has(ticker) || (row.availableQty !== undefined && checked(row.availableQty, 0) > qty)) {
        throw executionError('venue-error', 'Inconsistent broker positions.');
      }
      seen.add(ticker);
      return {
        instrument: { venue: driver.id, market: 'stock', ticker },
        qty,
        avgPrice,
        markPrice,
        notional: checked(qty * markPrice),
        ...(row.availableQty === undefined ? {} : { sellableQty: row.availableQty }),
      };
    }),
  };
}
