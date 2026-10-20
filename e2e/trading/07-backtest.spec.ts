/**
 * 用户故事 7:策略详情里跑一次真实回测,结果落成一条 Run 并能再次打开。
 *
 * 行情用 Playwright route 替身(测试环境不保证能出网),但引擎发现、回测执行、
 * Run 持久化与结果渲染都走真实 HTTP/后端。
 */

import { expect, test } from '@playwright/test';
import {
  addAccountAndAttach, closeSettings, createPaperAccount, createPortfolio, createRun,
  enterTrading, openTrading, unique,
} from './helpers.ts';

test.describe('US-7 策略回测', () => {
  test('跑完回测后关闭弹窗,从策略详情重新打开这条 Run 仍能看到期末权益', async ({ page }, testInfo) => {
    await openTrading(page, { accounts: true });
    const account = await createPaperAccount(page);
    await closeSettings(page);
    await enterTrading(page);

    const portfolio = await createPortfolio(page, unique('e2e-backtest'), 'Backtest Strategy');
    await addAccountAndAttach(page, portfolio, account);
    await createRun(page, 'Backtest Run', 'autonomous');

    const barsUrls: string[] = [];
    await page.route('**/dsh-invest/data/binance/bars**', async (route) => {
      barsUrls.push(route.request().url());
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

    // 回测成功后弹窗关闭,页面直接打开刚建出来的 Run。
    await expect(dialog).toBeHidden({ timeout: 15_000 });
    // 回测取 K 线是历史读取:必须带 observe=0,不能把最后一根收盘价喂给实盘运行时。
    expect(barsUrls).toHaveLength(1);
    expect(new URL(barsUrls[0]!).searchParams.get('observe')).toBe('0');
    const runPage = page.locator('.dsh-invest-run-page');
    await expect(runPage).toBeVisible({ timeout: 15_000 });
    await expect(runPage).toContainText(/Final equity|期末权益/i, { timeout: 15_000 });
    // 期末权益 = 10,967.05;PnL 967.05 在同一个数字块里。
    await expect(runPage).toContainText(/10,?967\.05/);
    await expect(runPage).toContainText(/967\.05/);
    // 回测 Run 在身份条上有自己的 tag,而不是被读成一条 paper 实盘 Run。
    await expect(runPage.locator('[data-tag="backtest"]')).toBeVisible();
    await page.screenshot({ path: testInfo.outputPath('us7-backtest-run.png'), fullPage: true });

    // 回到策略详情,从 Runs 表里打开同一条 Run:结果来自 result.json,不是弹窗里的临时值。
    await page.getByTestId('trading-breadcrumb-root').click();
    await expect(list).toBeVisible({ timeout: 15_000 });
    await list.locator(`[data-testid="strategy-open-${portfolio}"]`).click();
    await expect(page.locator('.dsh-invest-strategy-detail')).toBeVisible();
    const createdRun = page.locator('.dsh-invest-strategy-row').filter({ hasText: /Backtest \d+/ }).last();
    await expect(createdRun).toBeVisible({ timeout: 15_000 });
    await createdRun.click();
    await expect(page.locator('.dsh-invest-run-page')).toBeVisible({ timeout: 15_000 });
    await expect(page.locator('.dsh-invest-run-page')).toContainText(/Final equity|期末权益/i, { timeout: 15_000 });
    await expect(page.locator('.dsh-invest-run-page')).toContainText(/10,?967\.05/);
  });
});
