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
  'length = input.int(20, "Length", minval=1, group="均线")',
  'if bar_index % length == 0',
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

    const drawer = panel.getByTestId('pine-drawer');
    const panelHandle = panel.locator('.dsh-invest-pine-panel-resizer');
    await expect(panelHandle).toBeVisible({ timeout: 20_000 });
    const panelBefore = await panel.boundingBox();
    const title = panel.locator('.vela-panel-title');
    const titleBox = await title.boundingBox();
    expect(panelBefore).not.toBeNull();
    expect(titleBox).not.toBeNull();
    await page.mouse.move(titleBox!.x + titleBox!.width / 2, titleBox!.y + titleBox!.height / 2);
    await page.mouse.down();
    await page.mouse.move(titleBox!.x + titleBox!.width / 2, titleBox!.y + titleBox!.height / 2 - 70, { steps: 6 });
    await page.mouse.up();
    await expect.poll(async () => (await panel.boundingBox())?.height ?? 0)
      .toBeGreaterThan(panelBefore!.height + 30);

    const drawerBefore = await drawer.boundingBox();
    const drawerHandle = panel.locator('.dsh-invest-pine-resizer');
    const drawerHandleBox = await drawerHandle.boundingBox();
    expect(drawerBefore).not.toBeNull();
    expect(drawerHandleBox).not.toBeNull();
    await page.mouse.move(drawerHandleBox!.x + drawerHandleBox!.width / 2, drawerHandleBox!.y + 2);
    await page.mouse.down();
    await page.mouse.move(drawerHandleBox!.x + drawerHandleBox!.width / 2, drawerHandleBox!.y - 40, { steps: 6 });
    await page.mouse.up();
    await expect.poll(async () => (await drawer.boundingBox())?.height ?? 0)
      .toBeGreaterThan(drawerBefore!.height + 12);

    await panel.locator('[data-pp="toggle-drawer"]').click();
    await expect(drawer).toHaveClass(/is-closed/);
    await panel.locator('[data-pp="toggle-drawer"]').click();
    await expect(drawer).not.toHaveClass(/is-closed/);

    // 默认指标脚本:运行后只有运行记录,结果视图给概览与设置。
    await panel.getByTestId('pine-run-top').click();
    await expect(panel.getByTestId('pine-history-row').first()).toBeVisible({ timeout: 60_000 });
    await expect(panel.getByTestId('pine-history-row').first()).toContainText(/条线|plot/);
    await panel.getByTestId('pine-history-row').first().click();
    await expect(panel.getByTestId('pine-result')).toBeVisible({ timeout: 30_000 });
    await expect(panel.locator('.dsh-invest-pine-rtab')).toHaveCount(2);
    await panel.locator('[data-pp="back"]').click();
    await expect(panel.getByTestId('pine-run')).toBeVisible();

    await replaceSource(page, panel, STRATEGY);
    const lengthField = panel.locator('.dsh-invest-pine-field').filter({ hasText: 'Length' }).locator('input');
    await expect(lengthField).toBeVisible({ timeout: 20_000 });
    await lengthField.fill('30');
    await lengthField.press('Enter');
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

    await page.emulateMedia({ colorScheme: 'dark' });
    await expect.poll(() => page.evaluate(() => document.body.hasAttribute('data-ds-dark-theme'))).toBe(true);
    const darkBackground = await panel.evaluate((element) => getComputedStyle(element).backgroundColor);
    expect(darkBackground).not.toBe('rgb(255, 255, 255)');
    await page.screenshot({ path: testInfo.outputPath('pine-panel-dark.png'), fullPage: true });
    await page.emulateMedia({ colorScheme: 'light' });

    await panel.locator('.dsh-invest-pine-rtab').filter({ hasText: /Settings|设置/ }).click();
    await expect(panel).toContainText('30');
    await panel.locator('.dsh-invest-pine-rtab').filter({ hasText: /Trades|成交/ }).click();
    await expect(panel.locator('.dsh-invest-pine-trade th').first()).toBeVisible();
    await expect(panel.locator('.dsh-invest-pine-trade tbody tr')).not.toHaveCount(0);
    await page.screenshot({ path: testInfo.outputPath('pine-result-trades.png'), fullPage: true });

    await panel.locator('[data-pp="back"]').click();
    await expect(panel.getByTestId('pine-run')).toBeVisible();

    await panel.locator('[data-pp="new"]').click();
    await expect(panel.locator('.dsh-invest-pine-tab')).toHaveCount(2);
    await panel.locator('.dsh-invest-pine-tab .close').last().click();
    await expect(panel.locator('.dsh-invest-pine-tab')).toHaveCount(1);

    await page.waitForTimeout(800);
    await page.reload();
    await openChartTabs(page);
    const reopened = await openPinePanel(page);
    await expect(reopened.locator('.dsh-invest-pine-tab')).toHaveCount(1, { timeout: 20_000 });
    await expect.poll(async () => (await reopened.boundingBox())?.height ?? 0)
      .toBeGreaterThan(panelBefore!.height + 30);
  });
});

test.describe('US-15 Pine 面板 · 手机', () => {
  test.use({ viewport: { width: 390, height: 844 }, hasTouch: true });

  test('390 下打开面板,页面不横向溢出', async ({ page }, testInfo) => {
    test.setTimeout(120_000);
    await openChartTabs(page);
    const panel = await openPinePanel(page);
    await expect(panel.getByTestId('pine-tabs')).toBeVisible({ timeout: 20_000 });
    await expect(panel.getByTestId('pine-status')).toBeVisible();
    await page.keyboard.press('Escape');
    const overflow = await page.evaluate(() => document.documentElement.scrollWidth - innerWidth);
    expect(overflow).toBeLessThanOrEqual(0);
    await page.screenshot({ path: testInfo.outputPath('pine-panel-narrow.png'), fullPage: true });
  });

  test('320 下不横向溢出', async ({ page }, testInfo) => {
    test.setTimeout(120_000);
    await page.setViewportSize({ width: 320, height: 844 });
    await openChartTabs(page);
    const panel = await openPinePanel(page);
    await expect(panel.getByTestId('pine-tabs')).toBeVisible({ timeout: 20_000 });
    await page.keyboard.press('Escape');
    const overflow = await page.evaluate(() => document.documentElement.scrollWidth - innerWidth);
    expect(overflow).toBeLessThanOrEqual(0);
    await page.screenshot({ path: testInfo.outputPath('pine-panel-320.png'), fullPage: true });
  });
});
