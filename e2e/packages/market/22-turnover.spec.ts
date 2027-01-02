import { expect, test } from '@playwright/test';
import { routeDataset } from '../../support/dataset-fixture.ts';
import { openMarket, openMarketTab } from '../../support/market.ts';
import { restorePreferences, useChinese } from '../../support/watchlist.ts';

test.use({ hasTouch: true });
test.afterEach(async ({ page }) => { await restorePreferences(page, { languageOnly: true }); });

test('两市成交额可预览、固定和触屏拖动，切区间不重订', async ({ page }, info) => {
  const points = Array.from({ length: 60 }, (_, i) => ({
    date: new Date(Date.UTC(2026, 8, 7 + i + 2 * Math.floor(i / 5))).toISOString().slice(0, 10),
    amount: (110 + i % 7 * 6) * 1e10,
  }));
  const limits: unknown[] = [];
  await routeDataset(page, (id, params) => {
    if (id !== 'market:turnover') return;
    limits.push(params.limit);
    return { points };
  }, { 'market:turnover': 'tencent:turnover' });
  await openMarket(page);
  await useChinese(page);
  await page.getByRole('button', { name: /^(Fullscreen|全屏)$/u }).first().click();
  const panel = await openMarketTab(page, 'a-share');
  const card = panel.locator('[data-section="turnover"]');
  const chart = card.getByRole('slider');
  const bars = chart.locator('.dsh-invest-market-turnover-bar');
  await expect(bars).toHaveCount(60);
  await expect(card.getByRole('button', { name: /^60/ })).toHaveAttribute('aria-pressed', 'true');
  await card.evaluate(el => el.scrollIntoView({ block: 'center' }));
  await page.screenshot({ path: info.outputPath('turnover-default.png') });
  await card.getByRole('button', { name: /^5/ }).click();
  await expect(bars).toHaveCount(5);
  await bars.first().hover();
  await expect(card).toContainText(points[55]!.date);
  await card.locator('h3').hover();
  await expect(card).toContainText(points[59]!.date);
  await bars.nth(2).click();
  await card.locator('h3').hover();
  await expect(card).toContainText(points[57]!.date);
  await page.screenshot({ path: info.outputPath('turnover-wide.png') });
  await chart.press('Escape');
  await expect(card).toContainText(points[59]!.date);
  await card.getByRole('button', { name: /^20/ }).click();
  await expect(bars).toHaveCount(20);
  await chart.press('Home');
  await expect(card).toContainText(points[40]!.date);
  await chart.press('ArrowRight');
  await expect(card).toContainText(points[41]!.date);
  await page.setViewportSize({ width: 390, height: 880 });
  await page.emulateMedia({ colorScheme: 'dark' });
  await card.getByRole('button', { name: /^60/ }).tap();
  await expect(bars).toHaveCount(60);
  await card.evaluate(el => el.scrollIntoView({ block: 'center' }));
  const box = (await chart.boundingBox())!;
  const cdp = await page.context().newCDPSession(page);
  const point = (i: number) => ({ x: box.x + box.width * (i + 0.5) / 60, y: box.y + box.height / 2 });
  await cdp.send('Input.dispatchTouchEvent', { type: 'touchStart', touchPoints: [point(50)] });
  await cdp.send('Input.dispatchTouchEvent', { type: 'touchMove', touchPoints: [point(10)] });
  await cdp.send('Input.dispatchTouchEvent', { type: 'touchEnd', touchPoints: [] });
  await expect(chart).toHaveAttribute('aria-valuenow', '11');
  await expect(card).toContainText(points[10]!.date);
  await expect(card).toBeInViewport();
  await expect.poll(() => card.evaluate(el => el.scrollWidth - el.clientWidth)).toBeLessThanOrEqual(1);
  await page.screenshot({ path: info.outputPath('turnover-narrow.png') });
  await card.getByRole('button', { name: /^(Latest|最新)$/ }).tap();
  await expect(card).toContainText(points[59]!.date);
  expect(limits).toEqual([60]);
});
