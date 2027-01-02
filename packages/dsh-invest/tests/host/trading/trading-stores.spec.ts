import { mkdtemp, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { createTradingStores } from '../../../src/host/trading/trading-stores.ts';
import { parseAccount, parseStrategy, type TradingAccount } from '../../../src/shared/trading/index.ts';
import { createTestRuntime } from './test-runtime.ts';

let root = '';

beforeEach(async () => {
  root = await mkdtemp(join(tmpdir(), 'dsh-invest-stores-'));
});

afterEach(async () => {
  await rm(root, { recursive: true, force: true, maxRetries: 5, retryDelay: 50 });
});

function account(id = 'a1'): TradingAccount {
  const parsed = parseAccount({
    id, label: id, executorId: 'paper:binance:spot', mode: 'paper', balance: 1000, defaultRiskRuleId: 'full-access',
  });
  if (!parsed.ok) throw new Error(parsed.message);
  return parsed.value;
}

describe('交易集合 store', () => {
  it('runtime 写入的账户，共享 store 能立刻读到', async () => {
    const stores = createTradingStores({ root });
    const runtime = createTestRuntime({ root, now: () => 1000, stores });

    await runtime.accounts.create(account(), 0);

    await expect(stores.accounts.read()).resolves.toMatchObject({
      revision: 1,
      items: [{ id: 'a1' }],
    });
  });

  it('重开策略文件保留同一源的多个市场，去重并拒绝未选源', async () => {
    const base = { id: 's1', name: '主策略', slug: 'main' };
    const sourceMarkets = ['linear-usdt', 'inverse-btc'].map((market) => ({ sourceId: 'binance', market }));
    const parsed = parseStrategy({ ...base, sourceMarkets: [...sourceMarkets, sourceMarkets[0]] });
    if (!parsed.ok) throw new Error(parsed.message);
    await createTradingStores({ root }).strategies.create(parsed.value, 0);
    const { items } = await createTradingStores({ root }).strategies.read();
    expect(items[0]).toMatchObject({ sourceIds: ['binance'], sourceMarkets });
    expect(parseStrategy({ ...base, sourceIds: ['other'], sourceMarkets }).ok).toBe(false);
    expect(parseStrategy({ ...base, sourceMarkets: [{ sourceId: 'binance', market: '' }] }).ok).toBe(false);
  });

  it('外部 store 写入的策略，runtime 能立刻读到', async () => {
    const stores = createTradingStores({ root });
    const runtime = createTestRuntime({ root, now: () => 1000, stores });
    const parsed = parseStrategy({ id: 's1', name: '主策略', slug: 'main', riskRuleId: 'full-access' });
    if (!parsed.ok) throw new Error(parsed.message);

    await stores.strategies.create(parsed.value, 0);

    const snapshot = await runtime.strategies.read();
    expect(snapshot.items.map((strategy) => strategy.id)).toEqual(['s1']);
  });
});
