/**
 * 用户故事：在真实图表页把一段 `strategy()` 脚本当成指标加到图上，打开回测对话框，
 * 跑两次、切历史、切深色与窄屏，看到指标、净值曲线与历史运行。
 *
 * 第二条故事回答空状态：新图上没有策略指标时，对话框说明去哪里加，运行按钮不可点。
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
  await menu.locator('.vela-menu-item').filter({ hasText: /代码编辑器|Code editor|Pine/ }).click();
  await expect(panel).toBeVisible({ timeout: 20_000 });
  return panel;
}

/** 一条在真实行情上会开出若干笔的策略。 */
const STRATEGY = [
  '//@version=6',
  'strategy("E2E Backtest", overlay=true, initial_capital=100000)',
  'if bar_index % 40 == 0',
  '    strategy.entry("L", strategy.long)',
  'if bar_index % 40 == 20',
  '    strategy.close("L")',
].join('\n');

/** 对话框（portal 到 body）。 */
function dialogOf(page: Page): Locator {
  return page.locator('[role="dialog"][aria-label="回测"], [role="dialog"][aria-label="Backtest"]');
}

test.describe('US 图表页回测', () => {
  test('加一条策略指标，跑两次、切历史、深色与窄屏', async ({ page }, testInfo) => {
    test.setTimeout(240_000);
    await page.setViewportSize({ width: 1440, height: 900 });
    const bars = page.waitForResponse((response) => isBarsUrl(response.url()), { timeout: 45_000 }).catch(() => undefined);
    await openChartTabs(page);
    await bars;

    const panel = await openPinePanel(page);
    await expect(panel.getByTestId('pine-editor')).toBeVisible({ timeout: 20_000 });
    const editor = panel.locator('.cm-content');
    await editor.click();
    await page.keyboard.press('ControlOrMeta+a');
    await page.keyboard.type(STRATEGY, { delay: 2 });
    await expect(panel.getByTestId('pine-run-top')).toBeEnabled({ timeout: 20_000 });
    await panel.getByTestId('pine-run-top').click();
    await expect(panel.getByTestId('pine-history-row').first()).toBeVisible({ timeout: 120_000 });

    const trigger = page.locator('[data-action-id="dsh-invest.backtest"]:visible').first();
    await expect(trigger).toBeVisible({ timeout: 20_000 });
    await trigger.click();
    const dialog = dialogOf(page);
    await page.waitForTimeout(300);
    if (!(await dialog.isVisible().catch(() => false))) await trigger.click();
    await expect(dialog).toBeVisible({ timeout: 30_000 });
    await expect(dialog).toContainText(/E2E Backtest/);

    // 清空日期 = 取最近 1000 根，避开测试数据只覆盖一段时间的情况。
    await dialog.getByTestId('backtest-from').fill('');
    await dialog.getByTestId('backtest-to').fill('');
    const run = dialog.getByRole('button', { name: /运行回测|Run backtest/ });
    const historyRows = dialog.locator('.dsh-invest-backtest-run-row');
    // 同一个 e2e 工作区里前一条 Pine 故事可能已经留下报告;只断言「新增」不绑定绝对条数。
    const beforeRows = await historyRows.count();
    await expect(run).toBeEnabled({ timeout: 10_000 });
    await run.click();

    await expect(dialog.getByTestId('backtest-metrics')).toBeVisible({ timeout: 90_000 });
    await expect(dialog.getByTestId('backtest-equity')).toBeVisible();
    await expect(dialog.getByTestId('backtest-return')).toContainText(/%/);
    await expect(dialog).toContainText(/最大回撤|Max drawdown/);
    await expect(dialog).toContainText(/夏普|Sharpe/);
    await expect.poll(async () => historyRows.count(), { timeout: 90_000 }).toBeGreaterThan(beforeRows);
    const afterFirstRows = await historyRows.count();

    // 再跑一次：历史再多一条，点旧的那条仍能读回明细。
    await run.click();
    await expect.poll(async () => historyRows.count(), { timeout: 90_000 }).toBeGreaterThan(afterFirstRows);
    await historyRows.nth(1).click();
    await expect(dialog.getByTestId('backtest-return')).toContainText(/%/);
    await page.screenshot({ path: testInfo.outputPath('backtest-result.png') });

    // 深色：走宿主的系统主题（偏好是 system 时跟随 prefers-color-scheme），
    // 这样 html 的 color-scheme 与令牌一起切，原生日期控件也不会停在浅色。
    await page.emulateMedia({ colorScheme: 'dark' });
    await expect.poll(() => page.evaluate(() => document.body.hasAttribute('data-ds-dark-theme'))).toBe(true);
    const darkBackground = await dialog.evaluate((element) => getComputedStyle(element).backgroundColor);
    expect(darkBackground).not.toBe('rgb(255, 255, 255)');
    const dateBackground = await dialog.getByTestId('backtest-from')
      .evaluate((element) => getComputedStyle(element).backgroundColor);
    expect(dateBackground).not.toBe('rgb(255, 255, 255)');
    await page.screenshot({ path: testInfo.outputPath('backtest-result-dark.png') });
    await page.emulateMedia({ colorScheme: 'light' });

    // 窄屏：单列排布后运行按钮仍在视口里。
    await page.setViewportSize({ width: 390, height: 844 });
    await expect(dialog).toBeVisible();
    await expect(run).toBeInViewport();
    await page.screenshot({ path: testInfo.outputPath('backtest-result-narrow.png') });
  });

  test('新图上没有策略指标时说明去哪里加，运行不可点', async ({ page }, testInfo) => {
    test.setTimeout(120_000);
    await page.setViewportSize({ width: 1440, height: 900 });
    await openChartTabs(page);
    await page.locator('.dsh-invest-chart-tabs-new').click();
    await expect(page.locator('[data-chart-state="ready"]').first()).toBeVisible({ timeout: 45_000 });

    await page.locator('[data-action-id="dsh-invest.backtest"]').first().click();
    const dialog = dialogOf(page);
    await expect(dialog).toBeVisible({ timeout: 15_000 });
    // 宿主弹窗有淡入动画：等它稳定再截图，否则卡片是半透明的，底下的图表会透出来。
    await expect.poll(async () => Number(await dialog.evaluate((element) => getComputedStyle(element).opacity))).toBeGreaterThan(0.8);
    await expect(dialog).toContainText(/图上还没有带 strategy\(\) 声明的 Pine 脚本|No Pine script with a strategy\(\) declaration/);
    await expect(dialog.getByRole('button', { name: /运行回测|Run backtest/ })).toBeDisabled();
    await expect(dialog).toContainText(/还没有回测结果|No run yet/);
    await page.screenshot({ path: testInfo.outputPath('backtest-empty.png') });
  });
});
