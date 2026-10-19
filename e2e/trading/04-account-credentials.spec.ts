/**
 * 用户故事 4：在设置里添加一个 testnet 账户，密钥不出账户文件。
 *
 * 行为轨迹：设置 → 交易账户 → 选 testnet / binance → 填 API Key / API Secret
 * → 创建 → 看到账户行 → 移除账户。
 *
 * 断言直接读临时工作区的文件：
 *  - `accounts.json` 不含密钥；
 *  - `credentials.json` 存在、权限 0600、含两份密钥；
 *  - 移除账户后 credentials.json 不再有该账户。
 */

import { readFile, stat } from 'node:fs/promises';
import { join } from 'node:path';
import { expect, test } from '@playwright/test';
import { createTestnetBinanceAccount, openTrading, unique } from './helpers.ts';

test.describe('US-4 testnet 账户与密钥', () => {
  test('创建、落盘为 0600，并在移除时清理', async ({ page }, testInfo) => {
    const id = unique('e2e-credentials');
    await openTrading(page, { accounts: true });
    await createTestnetBinanceAccount(page, id, 'e2e-api-key', 'e2e-api-secret');

    const workspace = process.env.DSH_E2E_WORKSPACE;
    if (workspace === undefined || workspace === '') throw new Error('DSH_E2E_WORKSPACE is not set');
    const root = join(workspace, '.dsh-invest');
    const accountsText = await readFile(join(root, 'accounts.json'), 'utf8');
    expect(accountsText).not.toContain('e2e-api-secret');
    const credentialsPath = join(root, 'credentials.json');
    expect((await stat(credentialsPath)).mode & 0o777).toBe(0o600);
    const credentialsText = await readFile(credentialsPath, 'utf8');
    expect(credentialsText).toContain('e2e-api-secret');
    expect(credentialsText).toContain(id);

    await page.screenshot({ path: testInfo.outputPath('us4-credentials.png'), fullPage: true });

    const accounts = page.locator('.dsh-invest-trading-accounts');
    const row = accounts.locator('.dsh-invest-trade-account').filter({ hasText: id }).first();
    await row.getByRole('button', { name: /移除账户|Remove account/i }).click();
    await expect(row).toHaveCount(0, { timeout: 15_000 });
    await expect.poll(async () => (await readFile(credentialsPath, 'utf8')).includes(id)).toBe(false);
  });
});
