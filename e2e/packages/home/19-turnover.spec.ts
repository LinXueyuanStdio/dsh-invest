import { expect, test } from '@playwright/test';
import { routeDataset } from '../../support/dataset-fixture.ts';
import { openDiscover } from '../../support/home.ts';
import { restorePreferences, useChinese } from '../../support/watchlist.ts';

test.use({ hasTouch: true });
test.afterEach(async ({ page }) => { await restorePreferences(page, { languageOnly: true }); });

test('发现页成交趋势选日不打开详情，标题进详情后图表与列表联动', async ({ page }, info) => {
  const points = Array.from({ length: 60 }, (_, i) => ({
    date: new Date(Date.UTC(2026, 8, 7 + i + 2 * Math.floor(i / 5))).toISOString().slice(0, 10),
    amount: Math.round(13200 + 1300 * Math.sin(i / 3) + 1600 * Math.cos(i * 2)) * 1e8,
  }));
  const limits: unknown[] = [];
  await routeDataset(page, (id, params) => {
    if (id !== 'home:turnover') return;
    limits.push(params.limit);
    return { points };
  }, { 'home:turnover': 'tencent:turnover' });
  const root = await openDiscover(page);
  await useChinese(page);
  await page.locator('[data-sidebar-right-mode="fullscreen"]').first().click();
  const tile = root.locator('.dsh-invest-home-masonry-item[data-card-local="turnover"]');
  const card = tile.locator('[data-home-card="turnover"]');
  const detail = page.locator('[data-home-card-detail="turnover"]');
  const bars = card.locator('[data-turnover-bar]');
  await tile.scrollIntoViewIfNeeded();
  await expect(bars).toHaveCount(60);
  await tile.evaluate(el => el.scrollIntoView({ block: 'center' }));
  await bars.nth(12).hover();
  await expect(card.locator('time')).toHaveText(points[12]!.date);
  await tile.locator('.dsh-invest-home-card-title').hover();
  await expect(card.locator('time')).toHaveText(points[59]!.date);
  await bars.nth(22).click();
  await tile.locator('.dsh-invest-home-card-title').hover();
  await expect(card.locator('time')).toHaveText(points[22]!.date);
  await expect(detail).toHaveCount(0);
  await page.screenshot({ path: info.outputPath('home-turnover.png'), animations: 'disabled' });
  await card.getByRole('button', { name: /^20/ }).click();
  await expect(bars).toHaveCount(20);
  await page.setViewportSize({ width: 390, height: 860 });
  await page.emulateMedia({ colorScheme: 'dark' });
  await card.getByRole('button', { name: /^5/ }).tap();
  await expect(bars).toHaveCount(5);
  await tile.evaluate(el => el.scrollIntoView({ block: 'center' }));
  await bars.first().tap();
  await expect(card.locator('time')).toHaveText(points[55]!.date);
  const box = (await card.getByRole('slider').boundingBox())!;
  const cdp = await page.context().newCDPSession(page);
  const point = (x: number) => ({ x: box.x + x * box.width, y: box.y + box.height / 2 });
  await cdp.send('Input.dispatchTouchEvent', { type: 'touchStart', touchPoints: [point(0.9)] });
  await cdp.send('Input.dispatchTouchEvent', { type: 'touchMove', touchPoints: [point(0.3)] });
  await cdp.send('Input.dispatchTouchEvent', { type: 'touchEnd', touchPoints: [] });
  await expect(card.locator('time')).toHaveText(points[56]!.date);
  await expect(card).toBeInViewport();
  await expect(detail).toHaveCount(0);
  await expect.poll(() => tile.evaluate(el => el.scrollWidth - el.clientWidth)).toBeLessThanOrEqual(1);
  await page.screenshot({ path: info.outputPath('home-turnover-touch.png'), animations: 'disabled' });
  await card.getByRole('button', { name: /回到最新|Back to latest/ }).tap();
  await expect(card.locator('time')).toHaveText(points[59]!.date);
  await tile.locator('.dsh-invest-home-card-title').tap();
  await expect(detail.locator('[data-turnover-index]')).toHaveCount(60);
  await detail.getByRole('button', { name: /^5/ }).tap();
  await expect(detail.locator('[data-turnover-index]')).toHaveCount(5);
  const chart = detail.getByRole('slider');
  await chart.press('Home');
  await expect(detail.locator('[data-turnover-index][data-active=true]')).toContainText(points[55]!.date);
  await page.screenshot({ path: info.outputPath('home-turnover-detail.png'), animations: 'disabled' });
  await chart.press('Escape');
  await expect(detail.locator('time')).toHaveText(points[59]!.date);
  await page.setViewportSize({ width: 1440, height: 900 });
  await detail.getByRole('button', { name: /^60/ }).click();
  await expect(detail.locator('[data-turnover-index]')).toHaveCount(60);
  await page.screenshot({ path: info.outputPath('home-turnover-detail-wide.png'), animations: 'disabled' });
  await page.keyboard.press('Escape');
  await expect(detail).toBeHidden();
  expect(limits.length).toBeGreaterThan(0);
  expect(new Set(limits)).toEqual(new Set([60]));
});
