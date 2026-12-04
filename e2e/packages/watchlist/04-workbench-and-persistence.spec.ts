/**
 * 用户故事 4：刷新还在，并能在工作台里打开同一份自选。
 *
 * 行为轨迹：加两只 → 刷新页面 → 再看自选仍在 → 更多 → 在投资工作台打开
 * → 屏幕上同时出现 tab 和窗口两个自选面。
 */

import { expect, test } from '@playwright/test';
import { addSymbol, gridRows, openWatchlist, resetWatchlist, surface } from '../../support/watchlist.ts';

test.describe('US-4 持久化与工作台', () => {
  test.beforeEach(async ({ page }) => {
    await openWatchlist(page);
    await resetWatchlist(page);
  });

  test('刷新后数据还在；工作台打开第二个自选面', async ({ page }, testInfo) => {
    await addSymbol(page, 'BTCUSDT');
    await addSymbol(page, 'ETHUSDT');
    await page.reload({ waitUntil: 'domcontentloaded' });
    await openWatchlist(page);
    await expect(gridRows(page)).toHaveCount(2);
    await expect(gridRows(page).filter({ hasText: 'BTCUSDT' })).toHaveCount(1);

    await surface(page).getByRole('button', { name: /更多|More/ }).click();
    await page.getByRole('menuitem', { name: /在投资工作台打开|Open in invest workbench/ }).click();
    await expect(page.getByTestId('watchlist-surface')).toHaveCount(2, { timeout: 15_000 });

    await page.screenshot({ path: testInfo.outputPath('us4-workbench.png') });
  });
});
