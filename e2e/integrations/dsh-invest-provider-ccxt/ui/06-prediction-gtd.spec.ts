import { expect, test } from '@playwright/test';
import {
  closeSettings, openChart, openExchangeTab, openManualOrder,
} from '../../../support/trading.ts';

import { restorePreferences, useChinese } from '../../../support/watchlist.ts';

test.afterEach(async ({ page }) => { await restorePreferences(page, { languageOnly: true }); });

test('CCXT 预测市场按限价单能力开放 GTD 到期时间', async ({ page }, testInfo) => {
  test.setTimeout(120_000);
  expect(process.env.DSH_INVEST_CCXT_MODULE).toMatch(/mock-ccxt\.mjs$/);
  await page.setViewportSize({ width: 1440, height: 1040 });
  const panel = await openExchangeTab(page);
  await panel.getByTestId('exchange-id').selectOption('ccxt-prediction-kalshi');
  await panel.getByTestId('exchange-label').fill('GTD Demo');
  await panel.getByTestId('exchange-api-key').fill('mock-prediction');
  await panel.getByTestId('exchange-probe').click();
  await expect(panel.locator('.dsh-invest-exchange-probe')).toHaveAttribute('data-kind', 'done', { timeout: 20_000 });
  const accountId = await page.evaluate(async () => {
    const state = await (await fetch('/dsh-invest/trading/state')).json();
    return state.accounts.items.find((a: { executorId: string }) => a.executorId === 'live:ccxt.prediction.kalshi:prediction')?.id;
  });
  expect(accountId).toBeTruthy();
  // CI 恢复的是跨运行共用的目录缓存；预测场馆不在缓存里时票据只查一次目录，会永远没有标的。
  const catalog = await page.evaluate(async () => {
    const refresh = await fetch('/dsh-invest/catalog/refresh?venue=ccxt.prediction.kalshi&force=true', { method: 'POST' });
    if (!refresh.ok) return '';
    for (let attempt = 0; attempt < 60; attempt += 1) {
      const response = await fetch('/dsh-invest/catalog/search?q=CPI&venues=ccxt.prediction.kalshi&market=prediction&limit=20');
      if (response.ok) {
        const body = await response.json() as { rows?: Array<{ venue?: unknown; ticker?: unknown }> };
        const row = (body.rows ?? []).find(entry => entry.venue === 'ccxt.prediction.kalshi' && /^CPI:/u.test(String(entry.ticker)));
        if (row !== undefined) return String(row.ticker);
      }
      await new Promise((resolve) => { setTimeout(resolve, 1_000); });
    }
    return '';
  });
  expect(catalog).toMatch(/^CPI:/u);
  await closeSettings(page);
  await useChinese(page);
  await openChart(page);
  await page.locator('.dsh-invest-nav-item[data-nav-id="assets"]').click();
  await page.getByTestId('asset-live-button').click();
  const session = page.locator('[data-executor-session-id="live"]');
  await session.getByRole('tab', { name: /Trading|交易/ }).first().click();
  const ticket = await openManualOrder(page);
  await session.locator(`[data-dock-account="${accountId}"]`).click();
  const year = new Date().getFullYear() + 1;
  const deadline = `${year}-09-18T15:30`;
  const tif = ticket.locator('[data-ticket-tif]');
  const expiry = ticket.locator('[data-ticket-expiry]');
  const submit = ticket.locator('[data-ticket-submit]');
  await ticket.locator('[data-ticket-qty]').fill('10');
  await ticket.locator('[data-ticket-price]').fill('0.45');
  await expect(expiry).toHaveCount(0);
  await tif.selectOption('GTD');
  await expect(submit).toBeDisabled();
  await expiry.fill('2020-01-01T12:00');
  await expect(ticket.locator('[data-ticket-error]')).toContainText(/未来时间|future expiry/);
  await expect(submit).toBeDisabled();
  await expiry.blur();
  await ticket.screenshot({ path: testInfo.outputPath('gtd-expired.png') });
  const preview = page.waitForResponse(response => response.url().endsWith('/order-preview')
    && response.request().postData()?.includes('GTD') === true);
  await expiry.fill(deadline);
  await expiry.blur();
  const response = await preview;
  expect(response.ok()).toBeTruthy();
  const expiresAt = await page.evaluate(value => Date.parse(value), deadline);
  expect(response.request().postDataJSON()).toMatchObject({ timeInForce: 'GTD', expiresAt });
  await expect(submit).toBeEnabled();
  await ticket.screenshot({ path: testInfo.outputPath('gtd-ticket.png') });
  await page.screenshot({ path: testInfo.outputPath('gtd-limit.png') });
  await ticket.locator('[data-ticket-type-option="market"]').click();
  await expect(expiry).toHaveCount(0);
  await expect(tif.locator('option[value="GTD"]')).toHaveCount(0);
  await ticket.locator('[data-ticket-type-option="limit"]').click();
  await tif.selectOption('GTD');
  await expiry.fill(deadline);
  await submit.click();
  const approval = session.locator('[data-approval-action="allow"]');
  const orders = session.locator('[data-dock-tab="orders"]');
  await expect.poll(async () => {
    if (await approval.isVisible()) await approval.click();
    return page.evaluate(async deadlineMs => {
      const view = await (await fetch('/dsh-invest/executor-sessions/live')).json();
      return view.orders?.find((order: { expiresAt?: number }) => order.expiresAt === deadlineMs)?.status;
    }, expiresAt);
  }, { timeout: 15_000 }).toBe('ack');
  await orders.click();
  const row = session.locator('[data-dock-order-row]').first();
  await expect(row).toContainText('CPI');
  await expect(row.locator('[data-order-expiry]')).toContainText(new RegExp(`GTD.*${year}.*15:30`));
  await row.screenshot({ path: testInfo.outputPath('gtd-order.png'), animations: 'disabled' });
  await page.screenshot({ path: testInfo.outputPath('gtd-placed.png'), animations: 'disabled' });
});
