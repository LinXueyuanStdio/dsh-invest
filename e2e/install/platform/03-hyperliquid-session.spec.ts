import { expect, test } from '@playwright/test';
import { existsSync } from 'node:fs';
import { join } from 'node:path';
import { appUrl, workspaceDir } from '../../support/env.ts';
import { createStrategy, openTrading, readCliToken, unique } from '../../support/trading.ts';

test('Issue #15 Hyperliquid USDC 模拟会话通过 executor.create 在工作区落盘', async ({ page }) => {
  test.setTimeout(180_000);
  const cwd = workspaceDir();
  if (process.platform === 'win32') expect(cwd).toMatch(/^[A-Za-z]:\\/u);
  await openTrading(page);
  const venue = 'ccxt.hyperliquid';
  const strategyId = await createStrategy(page, unique('e2e-hyperliquid'), 'Hyperliquid Paper', 'BTC/USDC:USDC', '1000', venue);
  const token = await readCliToken();
  if (!token) throw new Error('缺少 CLI token');
  const executorId = 'paper:ccxt.hyperliquid:linear-usdc';
  const account = {
    accountId: `paper:${strategyId}:hyperliquid`, accountRef: executorId,
    executorId, pluginId: 'ccxt', venue, kind: 'perp', mode: 'paper',
    initialCash: 1000, leverage: 2, marginMode: 'cross', positionMode: 'one-way',
  };
  const response = await page.request.post(new URL('/dsh-invest/actions/executor.create', appUrl()).href, {
    headers: { 'x-dsh-invest-token': token },
    data: { cwd, args: { strategyId, purpose: 'strategy', riskMode: 'full-access', accounts: [account] } },
  });
  const receipt = await response.json();
  expect(receipt.ok, receipt.message).toBe(true);
  expect(receipt.result.accounts).toMatchObject([{
    executorId, venue, mode: 'paper', currency: 'USDC', initialCash: 1000,
    leverage: 2, marginMode: 'cross', positionMode: 'one-way',
  }]);
  const id = receipt.result.executorSessionId;
  expect(id).toMatch(/^es_.+/u);
  const database = join(cwd, '.dsh', 'invest', 'executor-sessions', id, 'session.sqlite');
  await expect.poll(() => existsSync(database), { timeout: 20_000 }).toBe(true);
});
