import { expect, test, type Page } from '@playwright/test';
import { routeDataset } from '../../support/dataset-fixture.ts';
import { openDiscover } from '../../support/home.ts';

async function openGlobalCard(page: Page) {
  await routeDataset(page, id => id === 'market:global' ? {
    quotes: [
      { id: 'nasdaq', price: 18000, change: -100, changePct: -0.55 },
      { id: 'brent', price: 75, change: 1, changePct: 1.35 },
    ],
    unavailable: ['kospi'],
  } : undefined, { 'market:global': 'tencent:global' });
  const root = await openDiscover(page);
  const tile = root.locator('.dsh-invest-home-masonry-item[data-card-local="global"]');
  await expect(async () => {
    if (!await root.isVisible()) await page.locator('.dsh-invest-nav-item[data-nav-id="home"]').click();
    await tile.evaluate(node => node.scrollIntoView({ block: 'center' }));
    await expect(tile.locator('[data-global-asset]')).toHaveCount(7, { timeout: 2000 });
  }).toPass({ timeout: 30_000 });
  await tile.evaluate(node => node.scrollIntoView({ block: 'center' }));
  return tile;
}

test('全球机会点资产直接进标的，点标题进汇总表后仍可打开标的', async ({ page }, info) => {
  const tile = await openGlobalCard(page);
  const summary = page.locator('[data-home-card-detail="global"]');
  const detail = page.getByTestId('instrument-detail-page').last();
  const nasdaq = tile.locator('[data-global-asset="nasdaq"]');
  await expect(async () => {
    await nasdaq.hover();
    await expect(nasdaq).not.toHaveCSS('background-color', 'rgba(0, 0, 0, 0)', { timeout: 1000 });
  }).toPass({ timeout: 10_000 });
  await tile.screenshot({ path: info.outputPath('global-hover.png') });
  await nasdaq.locator('.dsh-invest-home-tencent-global-quote-price').click();
  await expect(detail).toContainText(/纳斯达克|Nasdaq/i);
  await expect(summary).toHaveCount(0);
  await page.getByTestId('instrument-detail-back').last().click();
  await tile.locator('.dsh-invest-home-card-title').click();
  await expect(summary).toBeVisible();
  const brent = summary.locator('[data-global-asset="brent"]');
  await summary.locator('[data-global-asset="nikkei"]').press('Tab');
  await expect(brent).toBeFocused();
  const title = page.locator('.dsh-invest-home-detail').getByText(/^(全球机会|Global opportunities)$/);
  await expect.poll(async () => {
    const header = await title.boundingBox();
    const body = await summary.boundingBox();
    return header && body && header.y + header.height <= body.y;
  }).toBe(true);
  await summary.screenshot({ path: info.outputPath('global-focus.png') });
  await brent.press('Enter');
  await expect(detail).toContainText(/布伦特|Brent/i);
  await page.getByTestId('instrument-detail-back').last().click();
  await expect(summary).toBeVisible();
});

test('发现卡片同排拖动不挤开相邻卡片，取消后能用键盘定位设置行', async ({ page }, testInfo) => {
  const root = await openDiscover(page);
  await page.locator('[data-sidebar-right-mode="fullscreen"]').first().click();
  const tiles = root.locator('.dsh-invest-home-masonry-item');
  const first = tiles.first();
  const second = tiles.nth(1);
  const grip = first.locator('.dsh-invest-home-card-handle');
  const card = first.locator('article').first();
  const id = await first.getAttribute('data-card-local');
  await page.mouse.move(0, 0);
  await expect(grip).toHaveCSS('opacity', '0.45');
  const border = await card.evaluate(node => getComputedStyle(node).borderTopColor);
  await first.locator('.dsh-invest-home-card-head').hover();
  await expect(grip).toHaveCSS('opacity', '1');
  await expect(card).not.toHaveCSS('border-top-color', border);
  await page.screenshot({ path: testInfo.outputPath('hover.png'), animations: 'disabled' });
  const before = await second.boundingBox();
  await grip.hover();
  await page.mouse.down();
  await second.locator('.dsh-invest-home-card-head').hover();
  await expect(second).toHaveAttribute('data-drop', 'right');
  expect((await second.boundingBox())?.x).toBe(before?.x);
  expect((await second.boundingBox())?.y).toBe(before?.y);
  await page.screenshot({ path: testInfo.outputPath('drop.png'), animations: 'disabled' });
  await page.keyboard.press('Escape');
  await page.mouse.up();
  await expect(root.locator('[data-drop], .dsh-invest-home-masonry-item[data-dragging]')).toHaveCount(0);
  await expect(first).toHaveAttribute('data-card-local', id!);
  const initial = page.locator('.dsh-invest-home-customize-row[data-initial]');
  await expect(initial).toHaveCount(0);
  await page.mouse.move(0, 0);
  await grip.press('Tab');
  await page.keyboard.press('Shift+Tab');
  await expect(grip).toBeFocused();
  await expect(grip).toHaveCSS('opacity', '1');
  await expect(card).not.toHaveCSS('border-top-color', border);
  await grip.press('Enter');
  await expect(initial).toHaveAttribute('data-card-id', id!);
  await expect(initial).toBeInViewport();
});

test.describe('发现页触屏', () => {
  test.use({ hasTouch: true, viewport: { width: 390, height: 844 }, colorScheme: 'dark' });
  test('全球机会暂无报价的资产也能轻触打开', async ({ page }, info) => {
    const tile = await openGlobalCard(page);
    const row = tile.locator('[data-global-asset="kospi"]');
    await expect(row).toContainText(/暂无行情|No quote/);
    await expect(row).toHaveCSS('min-height', '40px');
    await tile.screenshot({ path: info.outputPath('global-touch.png') });
    await row.tap();
    const detail = page.getByTestId('instrument-detail-page').last();
    await expect(detail).toHaveAttribute('data-template', 'market:quote');
    await expect(detail).toContainText(/韩国综合|KOSPI/i);
    await expect(page.locator('[data-home-card-detail="global"]')).toHaveCount(0);
  });

  test('窄屏把手可直接轻触并定位自定义行', async ({ page }, testInfo) => {
    const root = await openDiscover(page);
    const tile = root.locator('.dsh-invest-home-masonry-item').first();
    const grip = tile.locator('.dsh-invest-home-card-handle');
    await expect(grip).toHaveCSS('width', '40px');
    await expect(grip).toHaveCSS('opacity', '1');
    expect(await root.evaluate(node => node.scrollWidth - node.clientWidth)).toBeLessThanOrEqual(1);
    await page.screenshot({ path: testInfo.outputPath('touch.png'), animations: 'disabled' });
    await grip.tap();
    const initial = page.locator('.dsh-invest-home-customize-row[data-initial]');
    await expect(initial).toHaveAttribute('data-card-id', (await tile.getAttribute('data-card-local'))!);
    await expect(initial).toBeInViewport();
    const title = initial.locator('.dsh-invest-home-customize-row-title');
    expect(await title.evaluate(node => node.scrollWidth - node.clientWidth)).toBeLessThanOrEqual(1);
    await page.screenshot({ path: testInfo.outputPath('settings.png'), animations: 'disabled' });
  });
});
