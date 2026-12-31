/**
 * 新装(npmmirror 上的已发布物)的工作台:图表页 Pine 编辑器点运行。
 *
 * 这条故事盯的是**安装形态**,不是仓库源码树:DSH 的 profile 关闭 autoInstallPeers,
 * host 半在运行时 import 的 pinets 只能由 dsh-invest-pine 的 dependencies 带进来。
 * 1.0.4 把它写成 peer:界面装得上,第一次点运行报「缺少 pinets:host 半需要它」。
 */
import { expect, test, type Locator, type Page } from '@playwright/test';
import { DOMESTIC } from '../../support/personas.ts';
import { openChartSlug, seedPlainChart } from '../../support/chart.ts';

test.use(DOMESTIC.browser);

const SLUG = 'mirror-pine-run';

const STRATEGY = [
  '//@version=6',
  'strategy("Mirror Case", overlay=true, initial_capital=100000)',
  'if bar_index % 40 == 0',
  '    strategy.entry("L", strategy.long)',
  'if bar_index % 40 == 20',
  '    strategy.close("L")',
].join('\n');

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

async function replaceSource(page: Page, panel: Locator, source: string): Promise<void> {
  await panel.locator('[data-pp="new"]').click();
  await expect(panel.getByTestId('pine-editor')).toBeVisible({ timeout: 20_000 });
  await expect(panel.getByTestId('pine-status')).toContainText(/Ready|就绪/, { timeout: 240_000 });
  const content = panel.locator('.cm-content');
  const marker = 'Mirror Case';
  for (let attempt = 0; attempt < 2; attempt += 1) {
    await content.click();
    await page.keyboard.press('ControlOrMeta+a');
    await page.keyboard.type(source, { delay: 1 });
    await page.waitForTimeout(300);
    if (((await content.textContent()) ?? '').includes(marker)) break;
  }
  await expect(content).toContainText(marker);
  await expect(panel.getByTestId('pine-status')).toContainText(/Ready|就绪|Errors|错误/, { timeout: 240_000 });
}

test('编辑器里点运行:宿主的 Pine 引擎能加载 pinets', async ({ page }, testInfo) => {
  test.setTimeout(720_000);
  await seedPlainChart(SLUG);
  await openChartSlug(page, SLUG);
  const panel = await openPinePanel(page);
  await replaceSource(page, panel, STRATEGY);

  const run = panel.getByTestId('pine-run-top');
  await expect(run).toBeEnabled({ timeout: 240_000 });
  await run.click();

  const history = panel.getByTestId('pine-history-row').first();
  let failure = '';
  const deadline = Date.now() + 420_000;
  while (Date.now() < deadline) {
    if (await history.isVisible().catch(() => false)) break;
    const text = (await panel.innerText().catch(() => '')).match(/缺少 pinets[^\n]*/u)?.[0];
    if (text !== undefined) {
      failure = text;
      break;
    }
    await page.waitForTimeout(1_000);
  }
  expect(failure, '新装的工作台点运行不该因缺少 pinets 失败').toBe('');
  await expect(history).toBeVisible({ timeout: 30_000 });
  await expect(panel.getByTestId('pine-status')).toContainText(/Run complete|运行完成/);
  await page.screenshot({ path: testInfo.outputPath('mirror-pine-editor-run.png'), fullPage: true });
});
