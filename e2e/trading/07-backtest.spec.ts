/**
 * 用户故事 7:策略详情里跑一次真实回测。
 *
 * 行情用 Playwright route 替身(测试环境不保证能出网),但引擎发现、回测执行和
 * 结果渲染都走真实 HTTP/后端。
 */

import { expect, test } from '@playwright/test';
import {
  addAccountAndAttach, closeSettings, createPaperAccount, createPortfolio, createRun,
  enterTrading, openTrading, unique,
} from './helpers.ts';

test.describe('US-7 策略回测', () => {
  test('发现引擎、取 K 线并显示回测结果', async ({ page }, testInfo) => {
    await openTrading(page, { accounts: true });
    const account = await createPaperAccount(page);
    await closeSettings(page);
    await enterTrading(page);

    const portfolio = await createPortfolio(page, unique('e2e-backtest'), 'Backtest Strategy');
    await addAccountAndAttach(page, portfolio, account);
    await createRun(page, 'Backtest Run', 'autonomous');

    await page.route('**/dsh-invest/data/binance/bars**', async (route) => {
      await route.fulfill({
        status: 200,
        contentType: 'application/json',
        body: JSON.stringify({
          asOf: 1,
          bars: [
            { time: 1, open: 100, high: 110, low: 90, close: 105 },
            { time: 2, open: 105, high: 115, low: 100, close: 110 },
          ],
        }),
      });
    });

    await page.locator('.dsh-invest-workspace-legacy-bar button').click();
    const list = page.locator('.dsh-invest-strategy-list');
    await expect(list).toBeVisible({ timeout: 15_000 });
    await list.locator(`[data-testid="strategy-open-${portfolio}"]`).click();
    await expect(page.locator('.dsh-invest-strategy-detail')).toBeVisible();
    await page.getByTestId('trading-run-strategy').click();
    // 弹窗是双模式的;默认停在历史回测,所以这个入口不需要先切模式。
    const dialog = page.getByRole('dialog', { name: /运行|Run|回测|Backtest/i });
    await expect(dialog).toBeVisible();
    await expect(dialog.locator('[data-mode="backtest"]')).toHaveAttribute('aria-pressed', 'true');
    await dialog.locator('[data-mode="live"]').click();
    await expect(dialog.locator('.dsh-invest-run-account')).toHaveCount(1);
    await dialog.locator('[data-mode="backtest"]').click();

    const source = dialog.getByLabel(/数据源|Sources/i);
    if (await source.isVisible().catch(() => false)) await source.selectOption('BINANCE');
    await dialog.locator('.dsh-invest-backtest-form button').click();
    await expect(dialog).toContainText(/Final equity|期末权益/i, { timeout: 15_000 });
    await expect(dialog).toContainText(/967\.05|10,?967\.05/);
    await page.screenshot({ path: testInfo.outputPath('us7-backtest.png'), fullPage: true });
  });
});
