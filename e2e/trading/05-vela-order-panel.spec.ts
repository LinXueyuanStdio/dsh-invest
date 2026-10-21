import { expect, test } from '@playwright/test';
import { closeSettings, createPaperAccount, openChart, unique } from './helpers.ts';

/**
 * 用户故事 6：Vela 侧栏的下单面板。
 *
 * 行为轨迹：图表 → 顶部面板组的「订单」→ 空态给出连接入口 → 设置里建 paper 账户
 * → 回图表刷新面板 → 填限价/数量 → 提交 → 状态行说订单已提交。
 *
 * 这是唯一一条走「没有会话 Run 时自动维护 Manual Run」的端到端故事：面板不要求
 * 用户先去交易页建 Run，但订单仍然落在真实的风控/审计/journal 链上。
 */
test('Vela 侧栏下单面板:空态、连账户、随手单提交', async ({ page }, testInfo) => {
  await openChart(page);
  const toggle = page.locator('.vela-widget-panel-dsh-invest-orders');
  await expect(toggle).toBeVisible({ timeout: 20_000 });
  const panel = page.locator('.dsh-invest-order');
  if (!(await panel.isVisible().catch(() => false))) await toggle.click();
  await expect(panel).toBeVisible({ timeout: 20_000 });
  await page.waitForTimeout(1_500);
  await page.screenshot({ path: testInfo.outputPath('order-panel-empty.png'), fullPage: true });
  const accountSelect = panel.getByTestId('order-panel-account');
  const connect = panel.getByTestId('order-panel-connect');
  if (await connect.isVisible().catch(() => false)) {
    await expect(panel).toContainText(/连接 Binance|Connect Binance/);
  } else {
    // 全量 E2E 会在同一个工作区里先后跑其它故事，账户可能已经存在。
    await expect(accountSelect).toBeVisible({ timeout: 20_000 });
  }

  // 参考图 2:高级订单类型菜单。当前执行器只支持限价,所以项都置灰。
  await panel.getByTestId('order-panel-advanced').click();
  await expect(panel.getByTestId('order-panel-advanced-menu')).toBeVisible();
  await expect(panel.getByTestId('order-panel-advanced-menu')).toContainText(/止损限价|Stop-Limit/);
  await page.screenshot({ path: testInfo.outputPath('order-panel-advanced.png'), fullPage: true });
  await page.keyboard.press('Escape');
  await expect(panel.getByTestId('order-panel-advanced-menu')).toBeHidden();

  const accountId = await createPaperAccount(page, unique('E2E Vela Order'));
  await closeSettings(page);
  if (!(await panel.isVisible().catch(() => false))) await toggle.click();
  await panel.getByTestId('order-panel-refresh').click();
  // 只有一个账户时,面板把它显示在副标题里,没有下拉可切;多账户才出现下拉。
  if (await accountSelect.isVisible().catch(() => false)) {
    await accountSelect.selectOption(accountId);
  }
  await panel.getByTestId('order-panel-price').fill('100');
  await panel.getByTestId('order-panel-qty').fill('1');
  await expect(panel.getByTestId('order-panel-submit')).toBeEnabled({ timeout: 15_000 });
  await panel.getByTestId('order-panel-submit').click();
  await expect(panel.getByTestId('order-panel-status')).toContainText(/订单已成交|订单已挂出|Order filled|Order is resting/, { timeout: 20_000 });
  await page.waitForTimeout(1_000);
  await panel.locator('.dsh-invest-order-scroll').evaluate((el) => { el.scrollTop = 0; });
  await page.waitForTimeout(200);
  await page.screenshot({ path: testInfo.outputPath('order-panel-submitted.png'), fullPage: true });
  // 面板比图表区高:再截一张滚到底部的摘要/提交区。
  await panel.locator('.dsh-invest-order-scroll').evaluate((el) => { el.scrollTop = el.scrollHeight; });
  await page.waitForTimeout(300);
  await page.screenshot({ path: testInfo.outputPath('order-panel-summary.png'), fullPage: true });
});
