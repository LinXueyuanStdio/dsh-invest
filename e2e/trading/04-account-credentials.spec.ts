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
import { createTestnetBinanceAccount, openTrading } from './helpers.ts';

test.describe('US-4 testnet 账户与密钥', () => {
  test('创建、落盘为 0600，并在移除时清理', async ({ page }, testInfo) => {
    await openTrading(page, { accounts: true });
    const id = await createTestnetBinanceAccount(page, 'E2E Credentials', 'e2e-api-key', 'e2e-api-secret');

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
    const row = accounts.locator('.dsh-invest-account-row').filter({ hasText: id }).first();
    await row.getByRole('button', { name: /编辑账户|Edit account/i }).click();
    const dialog = page.locator('.dsh-invest-account-dialog');
    await expect(dialog).toBeVisible();
    await expect(dialog.getByLabel(/API Secret/i)).toHaveAttribute('placeholder', /留空|leave blank/i);
    await expect(dialog.locator('.dsh-invest-connect-ip-row code')).toHaveText(/^\d{1,3}(?:\.\d{1,3}){3}$/);
    await page.screenshot({ path: testInfo.outputPath('us4-edit-credentials.png'), fullPage: true });
    await dialog.getByLabel(/Account label|账户名称/i).fill('E2E Credentials Renamed');
    await dialog.getByRole('button', { name: /保存账户|Save account/i }).click();
    await expect(dialog).toBeHidden({ timeout: 15_000 });
    await expect(row).toContainText('E2E Credentials Renamed');
    await expect(row).toContainText(id);
    await row.getByRole('button', { name: /测试连接|Test connection/i }).click();
    await expect(page.locator('.dsh-invest-trade-error')).toContainText(/not ready|unauthorized|unreachable|restricted|binance-error/i, { timeout: 15_000 });
    await row.getByRole('button', { name: /移除账户|Remove account/i }).click();
    await row.getByRole('button', { name: /确认移除|Confirm remove/i }).click();
    await expect(row).toHaveCount(0, { timeout: 15_000 });
    await expect.poll(async () => (await readFile(credentialsPath, 'utf8')).includes(id)).toBe(false);
  });
});
