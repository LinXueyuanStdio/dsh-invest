/**
 * Pine 回测面板的多条真实用例：无输入策略、参数两次运行、指标运行记录、语法错误。
 */
import { expect, test, type Locator, type Page } from '@playwright/test';
import { openChartSlug, seedPlainChart } from '../../support/chart.ts';

let caseSeq = 0;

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

async function openCase(page: Page): Promise<Locator> {
  // 每个用例、每次重跑都换 slug：上一条测试卸载时写回的旧文档不能盖掉新种的数据。
  const slug = `pine-backtest-e2e-${process.pid}-${caseSeq}`;
  caseSeq += 1;
  await seedPlainChart(slug);
  await openChartSlug(page, slug);
  await expect(page.locator('.dsh-invest-chart-root[data-chart-state="ready"]')).toHaveCount(1, { timeout: 60_000 });
  const panel = await openPinePanel(page);
  await expect(panel.getByTestId('pine-editor')).toBeVisible({ timeout: 20_000 });
  await expect(panel.getByTestId('pine-tabs')).toBeVisible();
  // 每条用例用一张新的脚本标签，避免复用上一条用例的历史。
  await panel.locator('[data-pp="new"]').click();
  await expect(panel.getByTestId('pine-editor')).toBeVisible();
  await expect(panel.getByTestId('pine-status')).toContainText(/Ready|就绪/, { timeout: 240_000 });
  return panel;
}

async function replaceSource(page: Page, panel: Locator, source: string): Promise<void> {
  const content = panel.locator('.cm-content');
  // 用脚本的显示名校验「整段替换真的发生了」：默认脚本也含 strategy(，只查关键字会被
  // 选择/替换失败骗过去，随后 run 用半截脚本跑不出历史。
  const marker = source.match(/"([^"]+)"/)?.[1] ?? 'plot(';
  const defaultMarker = '双均线示例';
  for (let attempt = 0; attempt < 2; attempt += 1) {
    await content.click();
    await page.keyboard.press('ControlOrMeta+a');
    await page.keyboard.type(source, { delay: 1 });
    await page.waitForTimeout(300);
    const text = (await content.textContent()) ?? '';
    if (text.includes(marker) && !text.includes(defaultMarker)) break;
  }
  await expect(content).toContainText(marker);
  await expect(content).not.toContainText(defaultMarker);
  // 输入会防抖 400ms 再校验；等校验停下（就绪或报错）再继续，别在 preparing 里丢一次点击。
  await expect(panel.getByTestId('pine-status')).toContainText(/Ready|就绪|Errors|错误/, { timeout: 240_000 });
}

async function runTop(page: Page, panel: Locator): Promise<void> {
  await expect(panel.getByTestId('pine-run-top')).toBeEnabled({ timeout: 240_000 });
  await panel.getByTestId('pine-run-top').click();
}

const SIMPLE_STRATEGY = [
  '//@version=6',
  'strategy("Simple Case", overlay=true, initial_capital=100000)',
  'if bar_index % 40 == 0',
  '    strategy.entry("L", strategy.long)',
  'if bar_index % 40 == 20',
  '    strategy.close("L")',
].join('\n');

const INDICATOR_SOURCE = [
  '//@version=6',
  'indicator("Case Indicator", overlay=true)',
  'plot(close, "Close", color=color.blue)',
].join('\n');

const INPUT_STRATEGY = [
  '//@version=6',
  'strategy("Input Case", overlay=true, initial_capital=100000)',
  'length = input.int(20, "Length", minval=1, group="均线")',
  'if bar_index % length == 0',
  '    strategy.entry("L", strategy.long)',
  'if bar_index % length == 10',
  '    strategy.close("L")',
].join('\n');

test.describe('Pine 回测面板用例', () => {
  test.beforeEach(async ({ page }) => {
    await page.setViewportSize({ width: 1440, height: 900 });
  });

  test('无输入策略:运行、历史、结果四个标签', async ({ page }, testInfo) => {
    test.setTimeout(720_000);
    const panel = await openCase(page);
    await replaceSource(page, panel, SIMPLE_STRATEGY);
    await runTop(page, panel);

    const history = panel.getByTestId('pine-history-row');
    await expect(history.first()).toBeVisible({ timeout: 420_000 });
    await expect(panel.getByTestId('pine-status')).toContainText(/Run complete|运行完成/);
    await history.first().evaluate((node) => (node as HTMLElement).click());
    await expect(panel.getByTestId('pine-result')).toBeVisible({ timeout: 30_000 });

    await panel.locator('.dsh-invest-pine-rtab').filter({ hasText: /Performance|表现/ }).click();
    await expect(panel).toContainText(/净值曲线|Equity/);
    await panel.locator('.dsh-invest-pine-rtab').filter({ hasText: /Trades|成交/ }).click();
    await expect(panel.locator('.dsh-invest-pine-trade th').first()).toBeVisible();
    await panel.locator('.dsh-invest-pine-rtab').filter({ hasText: /Settings|设置/ }).click();
    await expect(panel).toContainText(/运行设置|Run settings/);
    await panel.locator('.dsh-invest-pine-rtab').filter({ hasText: /Overview|概览/ }).click();
    await expect(panel).toContainText(/净值曲线|Equity/);
    await page.screenshot({ path: testInfo.outputPath('pine-case-simple.png'), fullPage: true });
  });

  test('输入参数修改后两次运行:历史各留一条,结果快照区分', async ({ page }, testInfo) => {
    test.setTimeout(480_000);
    const panel = await openCase(page);
    await replaceSource(page, panel, INPUT_STRATEGY);
    await panel.locator('.dsh-invest-pine-dtab').filter({ hasText: /Run|运行/ }).click();
    const field = panel.locator('.dsh-invest-pine-field').filter({ hasText: 'Length' }).locator('input');
    await expect(field).toBeVisible({ timeout: 20_000 });

    await field.fill('40');
    await field.press('Enter');
    await runTop(page, panel);
    const history = panel.getByTestId('pine-history-row');
    await expect(history).toHaveCount(1, { timeout: 240_000 });

    await field.fill('20');
    await field.press('Enter');
    await runTop(page, panel);
    await expect(history).toHaveCount(2, { timeout: 240_000 });

    await history.first().evaluate((node) => (node as HTMLElement).click());
    await expect(panel.getByTestId('pine-result')).toBeVisible({ timeout: 30_000 });
    await panel.locator('.dsh-invest-pine-rtab').filter({ hasText: /Settings|设置/ }).click();
    const latestInputs = panel.locator('.dsh-invest-pine-card').filter({ hasText: /Input snapshot|输入快照/ });
    await expect(latestInputs).toContainText('20');
    await page.screenshot({ path: testInfo.outputPath('pine-case-input-20.png'), fullPage: true });

    await panel.locator('[data-pp="back"]').click();
    await history.last().evaluate((node) => (node as HTMLElement).click());
    await expect(panel.getByTestId('pine-result')).toBeVisible({ timeout: 30_000 });
    await panel.locator('.dsh-invest-pine-rtab').filter({ hasText: /Settings|设置/ }).click();
    const olderInputs = panel.locator('.dsh-invest-pine-card').filter({ hasText: /Input snapshot|输入快照/ });
    await expect(olderInputs).toContainText('40');
    await page.screenshot({ path: testInfo.outputPath('pine-case-input-40.png'), fullPage: true });
  });

  test('指标脚本:运行记录与无账本结果', async ({ page }, testInfo) => {
    test.setTimeout(180_000);
    const panel = await openCase(page);
    await replaceSource(page, panel, INDICATOR_SOURCE);
    await runTop(page, panel);

    const history = panel.getByTestId('pine-history-row');
    await expect(history.first()).toBeVisible({ timeout: 60_000 });
    await expect(history.first()).toContainText(/条线|plot/);
    await history.first().evaluate((node) => (node as HTMLElement).click());
    await expect(panel.getByTestId('pine-result')).toBeVisible({ timeout: 30_000 });
    await expect(panel.locator('.dsh-invest-pine-rtab')).toHaveCount(2);
    await expect(panel).toContainText(/指标脚本没有回测账本|Indicator scripts have no backtest ledger/);
    await page.screenshot({ path: testInfo.outputPath('pine-case-indicator.png'), fullPage: true });
  });

  test('Pine 图表保留布尔标记，脚本改错后保留上一次成功结果', async ({ page }, testInfo) => {
    const panel = await openCase(page);
    const source = [
      '//@version=6',
      'indicator("Event markers", overlay=true)',
      'plot(close, "Price")',
      'plotshape(barstate.islast, title="Last buy", style=shape.triangleup)',
    ].join('\n');
    await replaceSource(page, panel, source);
    await runTop(page, panel);
    const history = panel.getByTestId('pine-history-row');
    await expect(history).toHaveCount(1, { timeout: 60_000 });
    await history.first().click();
    const result = panel.getByTestId('pine-result');
    await expect(result).toContainText('Last buy');
    await expect(result.locator('.dsh-invest-pine-stat').filter({ hasText: /标记|Markers/ }).locator('.v')).toHaveText('1');
    await page.screenshot({ path: testInfo.outputPath('pine-shape-result.png'), fullPage: true });
    await panel.locator('[data-pp="back"]').click();
    await replaceSource(page, panel, '//@version=6\nindicator("Bad draft")\nplot(unknown_price(close))');
    await expect(panel.getByTestId('pine-run-top')).toBeDisabled();
    await expect(panel.getByTestId('pine-status')).toContainText(/错误|errors/i);
    await panel.locator('.dsh-invest-pine-dtab').filter({ hasText: /Run|运行/ }).click();
    await expect(history).toHaveCount(1);
    await history.first().click();
    await expect(result).toContainText('Last buy');
  });

  test('回测区间:选择预设后结果设置记录区间', async ({ page }, testInfo) => {
    test.setTimeout(240_000);
    const panel = await openCase(page);
    await panel.locator('.dsh-invest-pine-dtab').filter({ hasText: /Run|运行/ }).click();
    const range = panel.locator('.dsh-invest-pine-range');
    await expect(range).toBeVisible({ timeout: 20_000 });
    await range.locator('button').filter({ hasText: /1 年|1Y/ }).click();
    await page.screenshot({ path: testInfo.outputPath('pine-case-date-range-form.png'), fullPage: true });
    await runTop(page, panel);
    const history = panel.getByTestId('pine-history-row');
    await expect(history.first()).toBeVisible({ timeout: 120_000 });
    await history.first().evaluate((node) => (node as HTMLElement).click());
    await expect(panel.getByTestId('pine-result')).toBeVisible({ timeout: 30_000 });
    await panel.locator('.dsh-invest-pine-rtab').filter({ hasText: /Settings|设置/ }).click();
    const rangeRow = panel.locator('.dsh-invest-pine-settings .row').filter({ hasText: /区间|Range/ });
    await expect(rangeRow).toContainText(/\d{2}-\d{2}-\d{2}/);
    await expect(rangeRow).toContainText(/—|–/);
    await page.screenshot({ path: testInfo.outputPath('pine-case-date-range.png'), fullPage: true });
  });

  test('全部策略历史:切到全部后能看到其他脚本的回测', async ({ page }, testInfo) => {
    test.setTimeout(240_000);
    const panel = await openCase(page);
    await runTop(page, panel);
    const history = panel.getByTestId('pine-history-row');
    await expect(history).toHaveCount(1, { timeout: 120_000 });

    await panel.locator('[data-pp="new"]').click();
    await runTop(page, panel);
    await expect(history).toHaveCount(1, { timeout: 120_000 });

    await panel.locator('[data-pp="history-scope"][data-scope="all"]').click();
    await expect.poll(async () => history.count(), { timeout: 30_000 }).toBeGreaterThan(1);
    await page.screenshot({ path: testInfo.outputPath('pine-case-all-history-list.png'), fullPage: true });
    await history.last().evaluate((node) => (node as HTMLElement).click());
    await expect(panel.getByTestId('pine-result')).toBeVisible({ timeout: 30_000 });
    await page.screenshot({ path: testInfo.outputPath('pine-case-all-history.png'), fullPage: true });
  });

  test('语法错误:状态报错、Run 禁用、不产生历史', async ({ page }, testInfo) => {
    test.setTimeout(180_000);
    const panel = await openCase(page);
    await replaceSource(page, panel, '//@version=6\nindicator("Broken")\nplot(not_a_function(close))');
    await expect(panel.getByTestId('pine-status')).toContainText(/Errors|错误/, { timeout: 120_000 });
    await expect(panel.getByTestId('pine-run-top')).toBeDisabled();
    await panel.getByTestId('pine-drawer-head').click({ position: { x: 500, y: 18 } });
    await expect(panel.getByTestId('pine-drawer')).not.toHaveClass(/is-closed/);
    await panel.locator('.dsh-invest-pine-dtab').filter({ hasText: /Errors|错误/ }).click();
    await expect(panel).toContainText(/Errors|错误/);
    await expect(panel.getByTestId('pine-history-row')).toHaveCount(0);
    await page.screenshot({ path: testInfo.outputPath('pine-case-error.png'), fullPage: true });
  });
});
