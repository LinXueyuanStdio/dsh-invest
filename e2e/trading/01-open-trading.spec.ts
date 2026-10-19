/**
 * 用户故事 1：账户管理搬进设置后，第一次从投资进入交易。
 *
 * 行为轨迹：打开 DSH → 新会话 → 右侧栏「投资」→ 图表右上角设置 → 交易账户
 * → paper 下执行器只有 paper → 切 testnet 看 binance 与 API Key/API Secret
 * → 关闭设置 → 图表右上角钱包 → 交易页，确认交易页只剩只读账户入口。
 */

import { expect, test } from '@playwright/test';
import { closeSettings, enterTrading, openTrading } from './helpers.ts';

test.describe('US-1 从投资进入交易并选择执行器', () => {
  test('设置里选择执行器，交易页只剩只读入口', async ({ page }, testInfo) => {
    const accounts = await openTrading(page, { accounts: true });

    // 用户点开的是「设置 → 交易账户」，不是交易页上的旧账户表单。
    const dialog = page.locator('.dsh-invest-dialog');
    await expect(dialog).toContainText(/交易账户|Trading accounts/);
    await expect(dialog).toContainText(/账户在这里创建与维护|Create and maintain accounts here/i);
    const tab = dialog.getByRole('tab', { name: /交易账户|Trading accounts/i }).first();
    await expect(tab).toHaveAttribute('aria-selected', 'true');

    // 两张提供商卡：Paper 与真实宿主注册的 Binance。
    await expect(accounts.getByTestId('provider-paper')).toBeVisible();
    await expect(accounts.getByTestId('provider-binance')).toBeVisible();
    await expect(accounts.getByTestId('provider-binance')).toContainText(/Binance/);
    await page.screenshot({ path: testInfo.outputPath('us1-providers.png'), fullPage: true });

    // 点 Binance「连接」：testnet 模式与它的密钥字段一起出现。
    await accounts.getByTestId('provider-binance-connect').click();
    await expect(accounts.getByTestId('account-mode')).toHaveValue('testnet');
    await expect(accounts.getByLabel('API Key', { exact: true })).toBeVisible();
    await expect(accounts.getByLabel('API Secret', { exact: true })).toBeVisible();
    await expect(accounts.getByTestId('account-create')).toBeDisabled();
    await accounts.getByTestId('account-label').fill('US-1 Binance');
    await expect(accounts.getByTestId('account-create')).toBeDisabled();
    await expect(accounts.getByTestId('account-id')).toHaveText('us-1-binance');
    await accounts.getByLabel('API Key', { exact: true }).fill('e2e-key');
    await accounts.getByLabel('API Secret', { exact: true }).fill('e2e-secret');
    await expect(accounts.getByTestId('account-create')).toBeEnabled();
    const egressIp = accounts.locator('.dsh-invest-connect-ip-row code');
    await expect(egressIp).toBeVisible({ timeout: 15_000 });
    await expect(egressIp).toHaveText(/^\d{1,3}(?:\.\d{1,3}){3}$/);
    await expect(accounts.getByLabel(/复制 IP|Copy IP/i)).toBeVisible();
    const ipText = (await egressIp.textContent() ?? '').trim();
    await page.context().grantPermissions(['clipboard-read', 'clipboard-write']);
    await accounts.getByLabel(/复制 IP|Copy IP/i).click();
    await expect(accounts.getByText(/已复制|Copied/i)).toBeVisible();
    await expect.poll(async () => page.evaluate(async () => navigator.clipboard.readText())).toBe(ipText);

    await page.screenshot({ path: testInfo.outputPath('us1-settings-testnet.png'), fullPage: true });

    // 关设置、进交易：交易页只保留只读账户选择，不再有创建账户表单。
    await closeSettings(page);
    const root = await enterTrading(page);
    await expect(root).toContainText(/账户的创建、编辑、测试连接和密钥|Create, edit, test, and store credentials/i);
    await expect(root.getByTestId('account-create')).toHaveCount(0);
    await expect(root.getByTestId('account-id')).toHaveCount(0);
    await expect(root).toContainText(/创建 Portfolio|Create portfolio/i);
    await expect(root).toContainText(/创建 Run|Create run/i);

    await page.screenshot({ path: testInfo.outputPath('us1-trading.png'), fullPage: true });
  });
});
