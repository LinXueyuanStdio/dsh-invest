import { expect, test } from '@playwright/test';
import { seedChartSymbol } from '../stock-detail/helpers.ts';
import { createPaperRun, openChart, unique } from './helpers.ts';

/**
 * 用户故事：paper 账户通过 Vela 面板下市价单。
 *
 * 市价的价格来自图表最近一根 bar；面板不要求用户再填限价，提交时把
 * referencePrice 交给 host，由 paper 执行器按参考价成交。paper 账户属于 Executor Session，
 * 所以先在交易页建一条带执行器/起始资金的 paper Executor Session，再回图表从面板选它。
 */
test('paper 账户通过 Vela 面板下市价单', async ({ page }, testInfo) => {
  await openChart(page);
  const toggle = page.locator('.vela-widget-panel-dsh-invest-orders');
  await expect(toggle).toBeVisible({ timeout: 20_000 });
  const panel = page.locator('.dsh-invest-order');
  if (!(await panel.isVisible().catch(() => false))) await toggle.click();
  await expect(panel).toBeVisible({ timeout: 20_000 });

  const accountId = await createPaperRun(page, unique('E2E Market'));
  await seedChartSymbol(page, 'BINANCE:BTCUSDT');
  if (!(await panel.isVisible().catch(() => false))) await toggle.click();
  await panel.getByTestId('order-panel-refresh').click();
  const accountSelect = panel.getByTestId('order-panel-account');
  if (await accountSelect.isVisible().catch(() => false)) {
    await expect(accountSelect.locator(`option[value="${accountId}"]`)).toHaveCount(1, { timeout: 20_000 });
    await accountSelect.selectOption(accountId);
  }

  const market = panel.getByTestId('order-panel-market');
  await expect(market).toBeEnabled({ timeout: 20_000 });
  await market.click();
  await expect(panel.getByTestId('order-panel-price')).toBeHidden();
  await panel.getByTestId('order-panel-qty').fill('0.001');
  await expect(panel.getByTestId('order-panel-submit')).toBeEnabled({ timeout: 15_000 });
  await panel.getByTestId('order-panel-submit').click();
  await expect(panel.getByTestId('order-panel-status')).toContainText(/订单已成交|订单已挂出|Order filled|Order is resting/, { timeout: 20_000 });
  await page.waitForTimeout(500);
  await page.screenshot({ path: testInfo.outputPath('order-panel-market.png'), fullPage: true });
});
