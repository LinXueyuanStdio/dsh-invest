/**
 * 用户故事：在真实图表页打开 Pine 面板，新建脚本、添加到图表、编辑后自动保存。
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
  await page.keyboard.type(source, { delay: 2 });
}

test.describe('US-15 Pine 编辑器', () => {
  test('新建脚本、添加到图表、编辑自动保存', async ({ page }, testInfo) => {
    test.setTimeout(180_000);
    await page.setViewportSize({ width: 1440, height: 900 });
    const bars = page.waitForResponse((response) => isBarsUrl(response.url()), { timeout: 45_000 }).catch(() => undefined);
    await openChartTabs(page);
    await bars;

    const panel = await openPinePanel(page);
    const editor = panel.getByTestId('pine-editor');
    await expect(editor).toContainText('//@version=5', { timeout: 20_000 });
    const picker = panel.getByTestId('pine-picker');
    await expect(picker).toHaveValue('');

    const created = '//@version=5\nindicator("E2E Pine", overlay=true)\nplot(close, "Close1", color=color.blue)';
    await replaceSource(page, panel, created);
    await panel.getByTestId('pine-add').click();
    // 草稿自动保存也会写同一行状态,以选择器里出现的脚本身份为准。
    await expect(picker).toContainText('E2E Pine', { timeout: 20_000 });

    await picker.selectOption({ index: 1 });
    await expect(panel.getByTestId('pine-status')).toContainText(/已载入指标源码|Loaded indicator source/);
    await expect(panel.getByTestId('pine-add')).toBeHidden();
    await page.screenshot({ path: testInfo.outputPath('pine-created.png'), fullPage: true });

    const edited = '//@version=5\nindicator("E2E Pine", overlay=true)\nplot(close, "Close2", color=color.green)';
    await replaceSource(page, panel, edited);
    await expect(panel.getByTestId('pine-status')).toContainText(/已保存|Saved/, { timeout: 20_000 });
    await expect(editor).toContainText('Close2');
    await page.screenshot({ path: testInfo.outputPath('pine-saved.png'), fullPage: true });
  });
});
