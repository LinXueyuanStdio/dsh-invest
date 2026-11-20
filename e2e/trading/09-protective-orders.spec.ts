import { expect, test } from '@playwright/test';
import { seedChartSymbol } from '../stock-detail/helpers.ts';
import { createPaperRun, openChart, unique } from './helpers.ts';

/**
 * 用户故事：paper 持仓从 Vela 面板挂止盈/止损。
 *
 * 先通过面板买 0.001 BTC，再以图表最新价为基准挂一对 OCO 保护单；本故事只
 * 验证“挂上”，触发执行由 host 的 protective-order runtime 测试覆盖。paper 账户
 * 属于 Executor Session，所以先在交易页建一条并启动，再回图表从面板选它。
 */
test('paper 持仓可以从 Vela 面板挂止盈止损', async ({ page }, testInfo) => {
  await openChart(page);
  const toggle = page.locator('.vela-widget-panel-dsh-invest-orders');
  await expect(toggle).toBeVisible({ timeout: 20_000 });
  const panel = page.locator('.dsh-invest-order');
  if (!(await panel.isVisible().catch(() => false))) await toggle.click();
  await expect(panel).toBeVisible({ timeout: 20_000 });

  const accountId = await createPaperRun(page, unique('E2E Protect'));
  await seedChartSymbol(page, 'BINANCE:BTCUSDT');
  if (!(await panel.isVisible().catch(() => false))) await toggle.click();
  await panel.getByTestId('order-panel-refresh').click();
  const accountSelect = panel.getByTestId('order-panel-account');
  if (await accountSelect.isVisible().catch(() => false)) {
    await expect(accountSelect.locator(`option[value="${accountId}"]`)).toHaveCount(1, { timeout: 20_000 });
    await accountSelect.selectOption(accountId);
  }

  await panel.getByTestId('order-panel-price').fill('100');
  await panel.getByTestId('order-panel-qty').fill('0.001');
  await expect(panel.getByTestId('order-panel-submit')).toBeEnabled({ timeout: 15_000 });
  await panel.getByTestId('order-panel-submit').click();
  await expect(panel.getByTestId('order-panel-status')).toContainText(/订单已成交|订单已挂出|Order filled|Order is resting/, { timeout: 20_000 });

  const tpsl = panel.getByTestId('order-panel-tpsl');
  await expect(tpsl).toBeEnabled({ timeout: 20_000 });
  const last = Number(await panel.getByTestId('order-panel-last').click().then(async () => panel.getByTestId('order-panel-price').inputValue()));
  expect(last).toBeGreaterThan(0);
  await tpsl.click();
  await panel.getByTestId('order-panel-take-profit').fill(String(last * 1.05));
  await panel.getByTestId('order-panel-stop-loss').fill(String(last * 0.95));
  await panel.getByTestId('order-panel-arm-protection').click();
  await expect(panel.getByTestId('order-panel-status')).toContainText(/保护单已挂|Protection armed/, { timeout: 20_000 });
  await page.waitForTimeout(500);
  await page.screenshot({ path: testInfo.outputPath('order-panel-protection.png'), fullPage: true });
});
