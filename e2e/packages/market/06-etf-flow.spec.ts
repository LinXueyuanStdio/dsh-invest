/** 走宿主场景与 provider，不依赖本地导入文件或固定交易日。 */
import { expect, test } from '@playwright/test';
import { openMarket, openMarketTab } from '../../support/market.ts';

test('ETF 资金流自动加载，趋势、下钻和导出共享披露日期', async ({ page }, testInfo) => {
  test.setTimeout(150000);
  await openMarket(page);
  const panel = await openMarketTab(page, 'etf');
  const flow = panel.locator('[data-section="etf-flow"]');
  await expect(flow).toBeVisible();
  await expect(flow.locator('.etf-metrics b').first()).toHaveText(/[0-9]/, { timeout: 55000 });
  await expect(flow.getByRole('slider')).toBeVisible({ timeout: 40000 });
  await expect(flow.getByRole('status').first()).toContainText(/(?:Shenzhen|深市) \d{4}-/, { timeout: 30000 });
  const date = (await flow.getByRole('status').first().innerText()).match(/\d{4}-\d{2}-\d{2}/g)?.[1];
  expect(date).toBeTruthy();
  await page.screenshot({ path: testInfo.outputPath('etf-market.png') });
  await flow.getByRole('button', { name: /^(20 日|20D)$/ }).click();
  const output = flow.locator('output');
  const latest = await output.innerText();
  await flow.getByRole('slider').press('ArrowLeft');
  await expect(output).not.toHaveText(latest);
  await flow.locator('.etf-trend').getByRole('button', { name: /^(5 年|5Y)$/ }).click();
  await expect(flow.locator('.etf-trend')).toContainText(/每 (5|20|60) 个交易日|(5|20|60)-session/);
  await flow.locator('.etf-heat button').first().click();
  await expect(flow.locator('.etf-heat [aria-pressed=true]')).toHaveCount(1);
  await flow.getByRole('searchbox').fill('510300');
  await expect(flow.locator('tbody tr')).toHaveCount(1);
  await expect(flow.locator('tbody')).toContainText('510300');
  const download = page.waitForEvent('download');
  await flow.getByRole('button', { name: /CSV/ }).click();
  expect((await download).suggestedFilename()).toContain(date + '-f20');
  await flow.getByRole('button', { name: /重置|Reset/ }).click();
  await expect.poll(async () => {
    const first = await flow.locator('.etf-dates span').first().textContent({ timeout: 1500 }).catch(() => null);
    return first ? Date.parse(date!) - Date.parse(first) : 0;
  }, { timeout: 80000 }).toBeGreaterThan(4 * 365 * 86400000);
  await flow.locator('.etf-trend').evaluate((node) => node.scrollIntoView({ block: 'center' }));
  await page.screenshot({ path: testInfo.outputPath('etf-flow.png') });
  await page.setViewportSize({ width: 390, height: 850 });
  await page.emulateMedia({ colorScheme: 'dark', reducedMotion: 'reduce' });
  await flow.locator('.etf-metrics').evaluate((node) => node.scrollIntoView({ block: 'center' }));
  await expect.poll(() => flow.evaluate((node) => node.scrollWidth <= node.clientWidth + 1)).toBe(true);
  await page.screenshot({ path: testInfo.outputPath('etf-compact.png') });
});
