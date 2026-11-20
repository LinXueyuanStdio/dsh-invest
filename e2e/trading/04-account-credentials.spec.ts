/**
 * 用户故事 4：只看行情的 Key 也能连接（不要求账户权限）。
 *
 * 行情端点公开、账户端点签名。用户可能只想用一把 Key 看行情，所以探针不应因为
 * 「账户无权」整体失败：数据能力可用就落连接，只生成数据源卡、不生成账户卡。
 *
 * 这里用一把没有账户权限的假 Key 走真实 Binance 公开行情端点，断言：
 *  - 四项能力逐项显示，账户能力不可用；
 *  - 连接仍被保存，状态是「仅行情」；
 *  - 只有数据源卡，没有账户卡；
 *  - 移除连接时因为没有账户，可以干净地回收。
 */

import { expect, test } from '@playwright/test';
import { openExchangeTab } from './helpers.ts';

test.describe('US-4 只看行情的 Key', () => {
  test('账户无权仍可连接，只生成数据源卡', async ({ page }, testInfo) => {
    test.setTimeout(120_000);
    const panel = await openExchangeTab(page);
    await panel.getByTestId('exchange-id').selectOption('binance');
    await panel.getByTestId('exchange-label').fill('E2E Data Only');
    await panel.getByTestId('exchange-api-key').fill('invalid-api-key');
    await panel.getByTestId('exchange-api-secret').fill('invalid-api-secret');
    await panel.getByTestId('exchange-proxy-mode').selectOption('global');
    await panel.getByTestId('exchange-probe').click();

    const probe = panel.locator('.dsh-invest-exchange-probe');
    await expect(probe).toHaveAttribute('data-kind', 'done', { timeout: 60_000 });
    await expect(probe.locator('.dsh-invest-exchange-capability')).toHaveCount(4);
    // 公开行情可用。
    await expect(probe.locator('.dsh-invest-exchange-capability').filter({ hasText: /现货行情|Spot market data/ }))
      .toHaveAttribute('data-available', 'true');
    // 账户无权,但不再因此拒绝整把 Key。
    await expect(probe.locator('.dsh-invest-exchange-capability').filter({ hasText: /现货账户|Spot account/ }))
      .toHaveAttribute('data-available', 'false');
    await expect(probe.locator('.dsh-invest-exchange-capability').filter({ hasText: /合约账户|Futures account/ }))
      .toHaveAttribute('data-available', 'false');

    const card = panel.locator('.dsh-invest-exchange-card').first();
    await expect(card).toBeVisible({ timeout: 20_000 });
    await expect(card.locator('.dsh-invest-exchange-status')).toContainText(/仅行情|Data only/i);
    await expect(card.locator('.dsh-invest-exchange-derived[data-kind="account"]')).toHaveCount(0);
    await expect(card.locator('.dsh-invest-exchange-derived[data-kind="source"]')).toHaveCount(2);
    await expect(page.locator('.dsh-invest-trade-error')).toHaveCount(0);
    await card.scrollIntoViewIfNeeded();
    await page.screenshot({ path: testInfo.outputPath('us4-data-only.png'), fullPage: true });

    // 数据源页能看到两张只读派生卡;交易账户页不会多出受管账户。
    const dialog = page.locator('.dsh-invest-dialog');
    await dialog.getByRole('tab', { name: /金融数据|Data/i }).first().click();
    await expect(dialog.locator('.dsh-invest-dialog-provider[data-managed="true"]')).toHaveCount(2);
    await dialog.getByRole('tab', { name: /交易账户|Trading accounts/i }).first().click();
    await expect(page.locator('.dsh-invest-trading-accounts .dsh-invest-account-managed')).toHaveCount(0);

    // 没有账户 = 移除不会被持仓/运行中的 Executor Session 拦住。
    await dialog.getByRole('tab', { name: /提供商配置|Provider settings|Providers/i }).first().click();
    const cardAgain = page.locator('.dsh-invest-exchange-card').first();
    await cardAgain.getByRole('button', { name: /移除连接|Remove connection/i }).click();
    await cardAgain.getByRole('button', { name: /确认移除连接|Confirm removal/i }).click();
    await expect(page.locator('.dsh-invest-exchange-card')).toHaveCount(0, { timeout: 30_000 });
    await expect(page.locator('.dsh-invest-trade-notice')).toContainText(/已移除|Removed/i, { timeout: 20_000 });
  });
});
