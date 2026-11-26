/**
 * CCXT 交易所 Key：在真实设置页里选 gate → 填 mock Key → 探针 → 派生卡片。
 *
 * mock ccxt 的 fetchBalance 只认非空 apiKey,所以这条故事同时证明了凭据从设置页
 * 进到 probe 的完整链路;真实交易所的同一路径由 US-15 用本机 Binance Key 覆盖。
 */

import { expect, test } from '@playwright/test';
import { closeSettings, openExchangeTab, openTradingAccounts } from '../../trading/helpers.ts';

test.describe('CCXT 交易所 Key', () => {
  test('gate 探针成功并派生账户/数据源卡', async ({ page }, testInfo) => {
    test.setTimeout(120_000);
    const panel = await openExchangeTab(page);
    await expect(panel.getByTestId('exchange-id')).toBeVisible({ timeout: 20_000 });
    const options = await panel.getByTestId('exchange-id').locator('option').allTextContents();
    expect(options.join(' ')).toMatch(/Gate/i);

    await panel.getByTestId('exchange-id').selectOption('gate');
    await panel.getByTestId('exchange-label').fill(`E2E Gate ${Date.now().toString(36)}`);
    await panel.getByTestId('exchange-api-key').fill('mock-key');
    await panel.getByTestId('exchange-credential-secret').fill('mock-secret');
    await panel.getByTestId('exchange-probe').click();

    const probe = panel.locator('.dsh-invest-exchange-probe');
    await expect(probe).toHaveAttribute('data-kind', 'done', { timeout: 30_000 });
    const capabilities = probe.locator('.dsh-invest-exchange-capability');
    await expect(capabilities).toHaveCount(4, { timeout: 20_000 });
    for (let index = 0; index < 4; index += 1) {
      await expect(capabilities.nth(index)).toHaveAttribute('data-available', 'true');
    }
    await page.screenshot({ path: testInfo.outputPath('ccxt-gate-probe.png'), fullPage: true });

    const card = panel.locator('.dsh-invest-exchange-card').first();
    await expect(card).toBeVisible({ timeout: 20_000 });
    await expect(card.locator('.dsh-invest-exchange-derived-group')).toHaveCount(2, { timeout: 20_000 });
    await card.scrollIntoViewIfNeeded();
    await page.screenshot({ path: testInfo.outputPath('ccxt-gate-connected.png'), fullPage: true });

    // 数据源页:两条派生源卡,标为只读。
    const dialog = page.locator('.dsh-invest-dialog');
    await dialog.getByRole('tab', { name: /金融数据|Data/i }).first().click();
    await expect(dialog.locator('.dsh-invest-dialog-provider[data-managed="true"]')).toHaveCount(2, { timeout: 20_000 });
    await page.screenshot({ path: testInfo.outputPath('ccxt-gate-sources.png'), fullPage: true });

    // 交易账户页:两张「由交易所 Key 管理」的账户卡。
    const accounts = await openTradingAccounts(page);
    await expect(accounts.locator('.dsh-invest-account-managed')).toHaveCount(2, { timeout: 20_000 });
    await page.screenshot({ path: testInfo.outputPath('ccxt-gate-accounts.png'), fullPage: true });

    await closeSettings(page);
  });
});
