import { API_ORIGIN_DEMO, API_ORIGIN_LIVE } from '../shared/descriptor.ts';
import { executionError } from './execution-error.ts';

// 同一镜像不能同时接收两套签名。保留本机隔离测试，其他覆盖值必须指回当前环境。
export function tradingOrigin(mode: 'testnet' | 'live', override?: string): string {
  const origin = mode === 'testnet' ? API_ORIGIN_DEMO : API_ORIGIN_LIVE;
  if (!override || override.replace(/\/+$/, '') === origin) return origin;
  if (/^http:\/\/(?:127\.0\.0\.1|localhost|\[::1\]):\d+\/?$/.test(override)) return new URL(override).origin;
  throw executionError('unauthorized', 'kalshi-origin-environment-mismatch');
}

function dollars(row: Record<string, unknown>, key: string): number | undefined {
  const fixed = row[key + '_dollars'];
  if (fixed !== undefined) {
    if (typeof fixed !== 'string' || !/^-?\d+(?:\.\d{1,8})?$/.test(fixed)) return undefined;
    const parsed = Number(fixed);
    return Number.isFinite(parsed) ? parsed : undefined;
  }
  const cents = row[key];
  return typeof cents === 'number' && Number.isSafeInteger(cents) ? cents / 100 : undefined;
}

export function balanceOfResponse(row: Record<string, unknown> | undefined) {
  if (!row) return undefined;
  const cash = dollars(row, 'balance');
  const equity = dollars(row, 'portfolio_value');
  return cash === undefined || equity === undefined ? undefined : { cash, equity };
}

export function checkAccountRow(row: Record<string, unknown> | undefined, requested: number): asserts row is Record<string, unknown> {
  const subaccount = row?.['subaccount_number'] ?? row?.['subaccount'] ?? row?.['subaccount_id'];
  if (!row || (subaccount !== undefined && subaccount !== requested)) {
    throw executionError('venue-error', 'kalshi-portfolio-row-invalid');
  }
}

export function checkTradeScope(payload: unknown, keyId: string, subaccount: number, now: number): void {
  const { api_keys: keys, api_key_region_expiration_ts: expiry } = (payload ?? {}) as {
    api_keys?: readonly { api_key_id?: string; scopes?: readonly string[]; subaccount?: number | null }[];
    api_key_region_expiration_ts?: number;
  };
  const key = Array.isArray(keys) ? keys.find((entry) => entry?.api_key_id === keyId) : undefined;
  const scopes: unknown = key?.scopes;
  if (!key || !Array.isArray(scopes) || !scopes.includes('read') ||
    (!scopes.includes('write') && !scopes.includes('write::trade')) ||
    (key.subaccount != null && key.subaccount !== subaccount) ||
    (expiry != null && (!Number.isFinite(expiry) || expiry * 1000 <= now))) {
    throw executionError('unauthorized', 'kalshi-trade-access-required');
  }
}
