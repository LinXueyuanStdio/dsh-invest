/**
 * 用户故事：在真实图表页打开 Pine 面板，写策略、运行、看历史、打开结果视图。
 */
import { expect, test, type Locator, type Page } from '@playwright/test';
import { isBarsUrl, openChartTabs } from '../../support/chart.ts';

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

async function replaceSource(page: Page, panel: Locator, source: string): Promise<void> {
  const content = panel.locator('.cm-content');
  await content.click();
  await page.keyboard.press('ControlOrMeta+a');
  await page.keyboard.type(source, { delay: 1 });
}

const STRATEGY = [
  '//@version=6',
  'strategy("E2E Panel", overlay=true, initial_capital=100000)',
  'if bar_index % 40 == 0',
  '    strategy.entry("L", strategy.long)',
  'if bar_index % 40 == 20',
  '    strategy.close("L")',
].join('\n');

test.describe('US-15 Pine 面板', () => {
  test('写策略、运行、历史、结果视图、新建与关闭标签', async ({ page }, testInfo) => {
    test.setTimeout(240_000);
    await page.setViewportSize({ width: 1440, height: 900 });
    const bars = page.waitForResponse((response) => isBarsUrl(response.url()), { timeout: 45_000 }).catch(() => undefined);
    await openChartTabs(page);
    await bars;

    const panel = await openPinePanel(page);
    await expect(panel.getByTestId('pine-editor')).toBeVisible();
    await expect(panel.getByTestId('pine-tabs')).toBeVisible();
    await expect(panel.getByTestId('pine-status')).toContainText(/Ln|行/);
    await expect(panel.locator('.dsh-invest-pine-tab')).toHaveCount(1);

    await replaceSource(page, panel, STRATEGY);
    await expect(panel.getByTestId('pine-run-top')).toBeEnabled({ timeout: 20_000 });
    await page.screenshot({ path: testInfo.outputPath('pine-panel-ready.png'), fullPage: true });
    await panel.getByTestId('pine-run-top').click();

    const history = panel.getByTestId('pine-history-row');
    await expect(history.first()).toBeVisible({ timeout: 120_000 });
    await expect(panel.getByTestId('pine-status')).toContainText(/Run complete|运行完成/);
    await expect(history.first()).toContainText(/%/);
    await page.screenshot({ path: testInfo.outputPath('pine-panel-history.png'), fullPage: true });

    await history.first().click();
    await expect(panel.getByTestId('pine-result')).toBeVisible({ timeout: 30_000 });
    await expect(panel).toContainText(/Overview|概览/);
    await expect(panel).toContainText(/Trades|成交/);
    await page.screenshot({ path: testInfo.outputPath('pine-result-overview.png'), fullPage: true });

    await panel.locator('.dsh-invest-pine-rtab').filter({ hasText: /Trades|成交/ }).click();
    await expect(panel.locator('.dsh-invest-pine-trade th').first()).toBeVisible();
    await page.screenshot({ path: testInfo.outputPath('pine-result-trades.png'), fullPage: true });

    await panel.locator('[data-pp="back"]').click();
    await expect(panel.getByTestId('pine-run')).toBeVisible();

    await panel.locator('[data-pp="new"]').click();
    await expect(panel.locator('.dsh-invest-pine-tab')).toHaveCount(2);
    await panel.locator('.dsh-invest-pine-tab .close').last().click();
    await expect(panel.locator('.dsh-invest-pine-tab')).toHaveCount(1);

    await page.setViewportSize({ width: 390, height: 844 });
    await expect(panel).toBeVisible();
    await page.screenshot({ path: testInfo.outputPath('pine-panel-narrow.png'), fullPage: true });
  });
});
