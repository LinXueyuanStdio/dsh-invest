/**
 * 用户故事 8：自选「+」打开多选器，一次加入多个市场。
 *
 * 行为轨迹：打开自选 → 点「+」→ 搜索 BTC/ETH/SOL → 逐个勾选 → 添加。
 */

import { expect, test } from '@playwright/test';
import { openWatchlist, resetWatchlist } from '../../support/watchlist.ts';

test.describe('US-8 批量加入自选', () => {
  test.beforeEach(async ({ page }) => {
    await openWatchlist(page);
    await resetWatchlist(page);
  });

  test('搜索并勾选多个标的后一次加入', async ({ page }, testInfo) => {
    const surface = page.getByTestId('watchlist-surface').last();
    await surface.getByTestId('batch-add-button').click();
    const dialog = page.getByTestId('batch-dialog');
    await expect(dialog).toBeVisible();
    const search = dialog.getByTestId('batch-input');
    for (const ticker of ['BTCUSDT', 'ETHUSDT', 'SOLUSDT']) {
      await search.fill(ticker);
      const row = dialog.locator('.dsh-invest-watchlist-add-row').filter({ hasText: ticker.slice(0, 3) }).first();
      await expect(row).toBeVisible({ timeout: 15_000 });
      await row.locator('input[type="checkbox"]').check();
    }
    await expect(dialog.getByTestId('batch-submit')).toBeEnabled();
    await dialog.getByTestId('batch-submit').click();
    await expect(page.locator('tbody tr')).toHaveCount(3, { timeout: 20_000 });
    await page.screenshot({ path: testInfo.outputPath('us8-batch-add.png') });
  });
});
