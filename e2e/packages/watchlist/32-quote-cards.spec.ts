import { expect, test } from '@playwright/test';
import { requireServices } from '../../support/upstream.ts';
import { addSymbol, openSettings, openWatchlist, resetWatchlist, restorePreferences, watchlistDocument } from '../../support/watchlist.ts';

test('分组下的行情卡片可横滑、排序、隐藏和独立添加', async ({ page }, testInfo) => {
  const panel = await openWatchlist(page);
  const original = await watchlistDocument(page);
  // 冷启动的目录按源依次预热，提前排入本例要搜索的指数目录。
  expect(await page.evaluate(async () => (
    await fetch('/dsh-invest/catalog/refresh?venue=tencent.index', { method: 'POST' })
  ).ok)).toBe(true);
  const strip = panel.getByTestId('quote-cards');
  const cards = strip.getByRole('button');
  await expect(cards).toHaveCount(6);
  for (const card of await cards.all()) {
    await card.scrollIntoViewIfNeeded();
    await expect(card).toContainText(/\d+\.\d+%/);
    await expect(card.locator('svg[data-mode="intraday"]')).toBeVisible();
  }
  await cards.first().scrollIntoViewIfNeeded();
  await strip.evaluate((node) => { node.scrollLeft = 0; });
  await panel.screenshot({ path: testInfo.outputPath('cards.png') });
  await page.setViewportSize({ width: 390, height: 844 });
  await expect(strip).toBeVisible();
  await expect.poll(() => strip.evaluate((node) => node.scrollWidth > node.clientWidth)).toBe(true);
  // 窄栏里第三张卡露出多少取决于平台滚动条宽度；只要求确实有卡片进入可见区。
  await expect(cards.nth(2)).toBeInViewport();
  await strip.hover();
  await page.mouse.wheel(0, 340);
  await expect.poll(() => strip.evaluate((node) => node.scrollLeft)).toBeGreaterThan(0);
  await panel.getByTestId('table-settings-button').click();
  await page.getByTestId('settings-tab-cards').click();
  const pane = page.getByTestId('settings-pane-cards');
  const rows = pane.getByRole('listitem');
  await rows.first().getByRole('button').nth(1).click();
  await rows.nth(1).getByRole('checkbox').uncheck();
  await expect(cards).toHaveCount(5);
  await expect(cards.first()).toHaveAttribute('data-ticker', 'sz399001');
  await page.screenshot({ path: testInfo.outputPath('settings.png'), animations: 'disabled' });
  await pane.getByTestId('cards-add').click();
  await expect(page.getByTestId('add-tab-index')).toHaveClass(/is-active/);
  await expect(page.getByTestId('add-tab-index')).toBeInViewport({ ratio: 0.95 });
  await expect(page.getByTestId('batch-submit')).toBeInViewport({ ratio: 1 });
  await page.getByTestId('batch-input').fill('sh000016');
  const index = page.locator('.dsh-invest-watchlist-add-row input[aria-label="sh000016"]');
  await expect(index).toBeVisible();
  await index.check();
  await page.screenshot({ path: testInfo.outputPath('picker.png') });
  await page.getByTestId('batch-submit').click();
  await expect(cards.last()).toHaveAttribute('data-ticker', 'sh000016');
  await pane.getByTestId('cards-add').click();
  await page.getByTestId('add-tab-all').click();
  await page.keyboard.press('Escape');
  await expect(pane).toBeVisible();
  await page.getByTestId('settings-close').click();
  await expect(strip).toBeVisible();
  expect((await watchlistDocument(page)).items).toEqual(original.items);
  await page.screenshot({ path: testInfo.outputPath('narrow.png') });
  await page.setViewportSize({ width: 1440, height: 900 });
  try {
    await openSettings(page);
    await page.getByRole('button', { name: /深色|Dark/ }).click();
    await page.keyboard.press('Escape');
    await expect(page.getByRole('dialog')).toHaveCount(0);
    await panel.screenshot({ path: testInfo.outputPath('dark.png') });
  } finally {
    await restorePreferences(page);
  }
});

test('从自选添加加密货币，背景显示连续市场的 24 小时走势', async ({ page }, testInfo) => {
    if (!(await requireServices('spotData'))) return;
  const panel = await openWatchlist(page);
  await resetWatchlist(page);
  await addSymbol(page, 'BTCUSDT');
  await panel.getByTestId('table-settings-button').click();
  await page.getByTestId('settings-tab-cards').click();
  await page.getByTestId('cards-add').click();
  await page.getByTestId('add-tab-watchlist').click();
  const spot = page.locator('.dsh-invest-watchlist-add-row input[aria-label="BTCUSDT"]').first();
  await expect(spot).toBeVisible();
  await spot.check();
  await page.getByTestId('batch-submit').click();
  await page.getByTestId('settings-close').click();
  const card = panel.getByTestId('quote-cards').locator('[data-ticker="BTCUSDT"]');
  await card.scrollIntoViewIfNeeded();
  await expect(card.locator('svg[data-mode="window"] path[fill="none"]')).toBeVisible();
  await panel.screenshot({ path: testInfo.outputPath('crypto.png') });
});
