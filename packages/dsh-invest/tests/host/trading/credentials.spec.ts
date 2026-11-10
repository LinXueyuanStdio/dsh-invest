import { mkdtemp, readFile, rm, stat } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { createTradingRuntime, type TradingRuntime } from '../../../src/host/trading/runtime.ts';
import { createTestRuntime } from './test-runtime.ts';
import { createFileStore } from '../../../src/host/trading/file-store.ts';
import { createSecretStore } from '../../../src/host/trading/secret-store.ts';
import { DEFAULT_RISK_LIMITS, orderPrice, parseAccount, parseStrategy } from '../../../src/shared/trading/index.ts';

let root = '';
let runtime: TradingRuntime;

beforeEach(async () => {
  root = await mkdtemp(join(tmpdir(), 'dsh-invest-credentials-'));
  runtime = createTestRuntime({ root, now: () => 1000 });
});

afterEach(async () => {
  await rm(root, { recursive: true, force: true });
});

describe('account credentials', () => {
  it('treats a null secret file as empty', async () => {
    await import('node:fs/promises').then((fs) => fs.writeFile(join(root, 'credentials.json'), 'null', 'utf8'));
    const store = createSecretStore(createFileStore({ root }), root);
    await expect(store.get('a1', 'testnet')).resolves.toBeUndefined();
  });

  it('treats a malformed secret file as empty and still writes 0600', async () => {
    await import('node:fs/promises').then((fs) => fs.writeFile(join(root, 'credentials.json'), '{"accounts":null}', 'utf8'));
    const store = createSecretStore(createFileStore({ root }), root);
    await expect(store.get('a1', 'testnet')).resolves.toBeUndefined();
    await store.set('a1', 'testnet', { apiKey: 'k' });
    expect((await stat(join(root, 'credentials.json'))).mode & 0o777).toBe(0o600);
  });

  it('reads a valid secret file written by another store', async () => {
    await import('node:fs/promises').then((fs) => fs.writeFile(join(root, 'credentials.json'), JSON.stringify({ accounts: { a1: { testnet: { apiKey: 'k' } } } }), 'utf8'));
    const store = createSecretStore(createFileStore({ root }), root);
    await expect(store.get('a1', 'testnet')).resolves.toEqual({ apiKey: 'k' });
  });

  it('passes secrets to executors, keeps them out of account state, and removes them', async () => {
    const seen: Array<Record<string, string> | undefined> = [];
    runtime.executors.register({
      id: 'simcred', modes: ['testnet'],
      credentialFields: [{ key: 'apiKey', label: 'API Key' }, { key: 'apiSecret', label: 'API Secret', secret: true }],
      async place(intent, account, credentials) {
        seen.push(credentials);
        return { clientOrderId: intent.clientOrderId, accountId: account.id, instrumentId: intent.instrumentId, side: intent.side, qty: intent.qty, price: orderPrice(intent), notional: intent.qty * orderPrice(intent), at: 1 };
      },
      async snapshot(_account, credentials) { seen.push(credentials); return { cash: 100, positions: [] }; },
      async probe(_account, credentials) { seen.push(credentials); return { state: 'connected' }; },
    });
    const parsed = parseAccount({
      id: 'secure', label: 'Secure', executorId: 'simcred', mode: 'testnet',
      state: 'connected',
    });
    if (!parsed.ok) throw new Error(parsed.message);
    await runtime.createAccount(parsed.value, 0, { apiKey: 'key-value', apiSecret: 'super-secret' });
    expect((await runtime.readAudit()).some((entry) => entry.type === 'account.credentials-updated' && JSON.stringify(entry).includes('apiKey') && !JSON.stringify(entry).includes('key-value'))).toBe(true);
    const snapshot = await runtime.accounts.read();
    expect(JSON.stringify(snapshot)).not.toContain('super-secret');
    expect(JSON.stringify(snapshot)).not.toContain('key-value');

    await expect(runtime.testAccount('secure')).resolves.toMatchObject({ ok: true, state: 'connected' });
    expect(seen.at(-1)).toEqual({ apiKey: 'key-value', apiSecret: 'super-secret' });

    await expect(runtime.accountSummary('secure')).resolves.toMatchObject({ cash: 100 });
    expect(seen.at(-1)).toEqual({ apiKey: 'key-value', apiSecret: 'super-secret' });

    const strategy = parseStrategy({ id: 'pf', name: 'P', slug: 'secure', riskRuleConfig: { limits: { ...DEFAULT_RISK_LIMITS, maxOrderNotional: 100000, maxDailyNotional: 100000, maxPositionNotional: 100000, symbolAllowlist: ['BTC/USDT'] } } });
    if (!strategy.ok) throw new Error(strategy.message);
    await runtime.strategies.create(strategy.value, 0);
    const run = await runtime.createRun({ strategyId: 'pf', execution: { kind: 'testnet', accountId: 'secure' }, name: 'Secure', slug: 'secure' });
    await runtime.startRun(run.id);
    const placed = await runtime.placeOrder({
      runId: run.id, approval: 'allowed-once',
      intent: { clientOrderId: 'c1', runId: run.id, accountId: 'secure', instrumentId: 'BTC/USDT', side: 'buy', type: 'limit', qty: 0.01, limitPrice: 100, basis: '' },
    });
    expect(placed).toMatchObject({ ok: true });
    expect(seen.at(-1)).toEqual({ apiKey: 'key-value', apiSecret: 'super-secret' });

    const file = join(root, 'credentials.json');
    expect((await stat(file)).mode & 0o777).toBe(0o600);
    expect(await readFile(file, 'utf8')).toContain('super-secret');

    await runtime.stopRun(run.id);
    await runtime.removeAccount('secure');
    expect(await readFile(file, 'utf8')).not.toContain('secure');
  });
});
