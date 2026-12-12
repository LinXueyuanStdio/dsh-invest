/**
 * 用户故事：在真实图表页把一段 `strategy()` 脚本当成指标加到图上，打开回测对话框，
 * 跑一次，看到指标、净值曲线与历史运行。
 *
 * 这条故事回答单元测试回答不了的问题：宿主路由真的注册了、行情真的取到了、
 * Pine 引擎真的按策略账本结算了、结果真的回到页面上。
 *
 * @module e2e/packages/chart/backtest
 */

import { expect, test, type Locator, type Page } from '@playwright/test';
import { isBarsUrl, openChartTabs } from '../../support/chart.ts';

/** 打开 Pine 面板（与 14-pine-editor 同一条路径）。 */
async function openPinePanel(page: Page): Promise<Locator> {
  const panel = page.locator('.vela-panel.vela-panel-dsh-invest-pine');
  if (await panel.isVisible().catch(() => false)) return panel;

  const more = page.locator('.dsh-invest-chart-canvas [data-action-id^="dsh-invest.chart-more-"]').first();
  if (await more.isVisible().catch(() => false)) await more.click();
  else await page.locator('.dsh-invest-chart-canvas .vela-widget-panels').first().click();
  const menu = page.locator('.vela-menu').last();
  await expect(menu).toBeVisible({ timeout: 10_000 });
  await menu.locator('.vela-menu-item').filter({ hasText: /Pine/ }).click();
  await expect(panel).toBeVisible({ timeout: 20_000 });
  return panel;
}

/** 一条在真实行情上会开出若干笔的策略。 */
const STRATEGY = [
  '//@version=5',
  'strategy("E2E Backtest", overlay=true, initial_capital=100000)',
  'fast = ta.sma(close, 10)',
  'slow = ta.sma(close, 30)',
  'if ta.crossover(fast, slow)',
  '    strategy.entry("L", strategy.long)',
  'if ta.crossunder(fast, slow)',
  '    strategy.close("L")',
].join('\n');

test.describe('US 图表页回测', () => {
  test('加一条策略指标，跑一次回测并看到结果', async ({ page }, testInfo) => {
    test.setTimeout(240_000);
    await page.setViewportSize({ width: 1440, height: 900 });
    const bars = page.waitForResponse((response) => isBarsUrl(response.url()), { timeout: 45_000 }).catch(() => undefined);
    await openChartTabs(page);
    await bars;

    const panel = await openPinePanel(page);
    const editor = panel.locator('.cm-content');
    await editor.click();
    await page.keyboard.press('ControlOrMeta+a');
    await page.keyboard.type(STRATEGY, { delay: 2 });
    await panel.getByTestId('pine-add').click();
    await expect(panel.getByTestId('pine-picker')).toContainText('E2E Backtest', { timeout: 20_000 });

    await page.locator('[data-action-id="dsh-invest.backtest"]').first().click();
    const dialog = page.locator('[role="dialog"][aria-label="回测"], [role="dialog"][aria-label="Backtest"]');
    await expect(dialog).toBeVisible({ timeout: 15_000 });

    // 清空日期 = 取最近 1000 根，避开测试数据只覆盖一段时间的情况。
    const dates = dialog.locator('input[type="date"]');
    await dates.nth(0).fill('');
    await dates.nth(1).fill('');
    const run = dialog.getByRole('button', { name: /运行回测|Run backtest/ });
    await expect(run).toBeEnabled({ timeout: 10_000 });
    await run.click();

    await expect(dialog.getByTestId('backtest-metrics')).toBeVisible({ timeout: 90_000 });
    await expect(dialog.getByTestId('backtest-equity')).toBeVisible();
    await expect(dialog.locator('.dsh-invest-backtest-run').first()).toBeVisible({ timeout: 20_000 });
    await page.screenshot({ path: testInfo.outputPath('backtest-result.png'), fullPage: true });
  });
});
