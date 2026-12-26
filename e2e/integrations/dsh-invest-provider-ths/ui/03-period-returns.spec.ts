import { expect, test, type Locator } from '@playwright/test';
import { openMarket, openMarketTab } from '../../../support/market.ts';
import { configured, timeout } from './support.ts';

test.skip(!configured, '需要 HITHINK_FINANCE_API_KEY');
test.setTimeout(150_000);

async function compare(panel: Locator, kind: 'index' | 'etf') {
  const block = panel.locator(`[data-period-returns="${kind}"]`);
  const toggle = block.locator('button[aria-expanded]');
  await expect(toggle).toHaveAttribute('aria-expanded', 'false', { timeout });
  await toggle.click();
  const lines = block.locator('[data-ticker]');
  const retry = block.locator('[role="alert"] button');
  await expect(lines.first().or(retry)).toBeVisible({ timeout });
  if (await retry.isVisible()) await retry.click();
  await expect(lines.locator('b').first()).toHaveText(/%$/, { timeout });
  await expect(block.locator('[data-source]')).toHaveAttribute('data-source',
    kind === 'index' ? 'ths:api-index-history-batch' : 'ths:api-fund-history-batch');
  await expect(block.locator('[data-days="20"]')).toHaveAttribute('aria-pressed', 'true');
  for (const days of [5, 60]) {
    const button = block.locator(`[data-days="${days}"]`);
    await button.click();
    await expect(button).toHaveAttribute('aria-pressed', 'true');
    await expect(lines.locator('svg').first()).toBeVisible();
  }
  await expect.poll(() => block.evaluate(el => el.scrollWidth <= el.clientWidth + 1)).toBe(true);
  return block;
}

test('指数和 ETF 阶段涨跌按需展开，可切换交易日区间', async ({ page }, info) => {
  await openMarket(page);
  const stocks = await openMarketTab(page, 'a-share');
  await page.locator('[data-sidebar-right-mode="fullscreen"]').first().click();
  const index = await compare(stocks, 'index');
  await expect(index.locator('[data-ticker]')).toHaveCount(4);
  await expect(index.locator('[data-ticker="000001"] b')).toBeVisible();
  await index.screenshot({ path: info.outputPath('index-returns.png') });
  await index.locator('button[aria-expanded]').click();
  await expect(index.locator('[data-ticker]')).toHaveCount(0);

  await page.setViewportSize({ width: 390, height: 844 });
  await page.emulateMedia({ colorScheme: 'dark' });
  const funds = await openMarketTab(page, 'etf');
  const etf = await compare(funds, 'etf');
  const codes = await etf.locator('[data-ticker]').evaluateAll(rows => rows.map(el => el.getAttribute('data-ticker')));
  expect(codes.length).toBeGreaterThan(1);
  expect(codes.length).toBeLessThanOrEqual(10);
  expect(codes).toEqual(await funds.locator('[data-lane="amount"] .dsh-invest-market-code').allTextContents());
  await page.setViewportSize({ width: 390, height: 1100 });
  await etf.evaluate(node => node.scrollIntoView({ block: 'center' }));
  await etf.screenshot({ path: info.outputPath('etf-returns.png') });
});

test('成分股年报按列表顺序展示三张报表，搜索后重新选取样本', async ({ page }, info) => {
  await openMarket(page);
  const stocks = await openMarketTab(page, 'a-share');
  await stocks.locator('button.dsh-invest-market-index').first().click({ timeout });
  await page.getByTestId('instrument-detail-tab-market:constituents').last().click({ timeout });
  const detail = page.getByTestId('market-constituents').last();
  const reports = detail.locator('[data-member-reports]');
  const open = reports.locator('button[aria-expanded]');
  await expect(open).toHaveAttribute('aria-expanded', 'false', { timeout });
  await open.click();
  for (const id of ['income', 'balance', 'cashFlow']) {
    const button = reports.locator(`[data-report="${id}"]`);
    await button.click({ timeout });
    await expect(button).toHaveAttribute('aria-pressed', 'true');
    const figures = reports.locator('dd').filter({ hasText: /\d/ }).first();
    const retry = reports.locator('[role="alert"] button');
    await expect(figures.or(retry)).toBeVisible({ timeout });
    if (await retry.isVisible()) await retry.click();
    await expect(figures).toBeVisible({ timeout });
    const suffix = id === 'cashFlow' ? 'cash-flow' : id;
    await expect(reports.locator('[data-source]')).toHaveAttribute('data-source', 'ths:api-' + suffix + '-batch');
    await expect(reports.locator('[data-member]')).toHaveCount(10);
    await expect(reports.locator('[data-member] small').filter({ hasText: /\d{4}-\d\d-\d\d/ }).first()).toBeVisible();
  }
  await page.screenshot({ path: info.outputPath('member-reports.png') });
  await page.setViewportSize({ width: 390, height: 844 });
  await page.emulateMedia({ colorScheme: 'dark' });
  await expect.poll(() => reports.evaluate(el => el.clientWidth < 390 && el.scrollWidth <= el.clientWidth + 1)).toBe(true);
  await reports.locator('[data-member]').first().evaluate(node => node.scrollIntoView({ block: 'center' }));
  await page.screenshot({ path: info.outputPath('member-reports-narrow.png') });
  const code = await reports.locator('[data-member]').first().getAttribute('data-member');
  await detail.getByTestId('market-constituent-search').fill(code!);
  await expect(open).toHaveAttribute('aria-expanded', 'false');
  await open.click();
  await expect(reports.locator('[data-member]')).toHaveCount(1, { timeout });
  await expect(reports.locator('[data-member]')).toHaveAttribute('data-member', code!);
});
