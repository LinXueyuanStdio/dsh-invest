/**
 * 用户故事 8：自选的「+」批量加入，以及点行联动图表。
 *
 * 行为轨迹：打开自选 → 点工具栏「+」→ 一次输入三只 → 加入 → 点 ETH 行
 * → 打开/切到投资 tab，图表已经是 ETHUSDT。
 */

import { expect, test } from '@playwright/test';
import { openWatchlist, resetWatchlist, rowOf } from './helpers.ts';

test.describe('US-8 批量加入自选', () => {
  test.beforeEach(async ({ page }) => {
    await openWatchlist(page);
    await resetWatchlist(page);
  });

  test('一次输入多个标的并全部加入', async ({ page }, testInfo) => {
    const surface = page.getByTestId('watchlist-surface').last();
    await surface.getByTestId('batch-add-button').click();
    const dialog = page.getByTestId('batch-dialog');
    await expect(dialog).toBeVisible();
    await dialog.getByTestId('batch-input').fill('BTCUSDT\nETHUSDT\nSOLUSDT');
    await expect(dialog.getByTestId('batch-submit')).toBeEnabled();
    await dialog.getByTestId('batch-submit').click();
    await expect(page.locator('tbody tr')).toHaveCount(3, { timeout: 20_000 });

    await expect(rowOf(page, 'ETHUSDT')).toBeVisible();

    await page.screenshot({ path: testInfo.outputPath('us8-batch-link.png') });
  });
});
