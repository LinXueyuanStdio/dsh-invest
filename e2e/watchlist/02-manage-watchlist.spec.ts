/**
 * 用户故事 2：管理自选 —— 重复添加有反馈，删除必须确认。
 *
 * 行为轨迹：加 BTCUSDT → 再加一次 → 看到“已经存在” → 选中 → Delete → 取消
 * → 再 Delete → 确认移除 → 回到空态。
 */

import { expect, test } from '@playwright/test';
import { addSymbol, openWatchlist, resetWatchlist, surface } from './helpers.ts';

test.describe('US-2 管理自选', () => {
  test.beforeEach(async ({ page }) => {
    await openWatchlist(page);
    await resetWatchlist(page);
  });

  test('重复添加不产生第二行；删除取消/确认都走同一条路', async ({ page }, testInfo) => {
    const panel = surface(page);
    const row = await addSymbol(page, 'BTCUSDT');

    const input = panel.locator('input[aria-label*="输入代码"], input[aria-label*="Enter a symbol"]');
    await input.fill('BTCUSDT');
    await panel.getByRole('button', { name: /^添加$|^Add$/ }).click();
    await expect(panel).toContainText(/已经在|已存在|already/i);
    await expect(page.locator('tbody tr')).toHaveCount(1);

    await row.click();
    await page.keyboard.press('Delete');
    const dialog = page.getByRole('dialog');
    await expect(dialog).toBeVisible();
    await expect(dialog).toContainText('BTCUSDT');
    await dialog.getByRole('button', { name: /取消|Cancel/ }).click();
    await expect(page.locator('tbody tr')).toHaveCount(1);

    await page.keyboard.press('Delete');
    await expect(page.getByRole('dialog')).toBeVisible();
    await page.screenshot({ path: testInfo.outputPath('us2-remove-confirm.png') });
    await page.getByRole('dialog').getByRole('button', { name: /移除|Remove/ }).click();
    await expect(page.locator('tbody tr')).toHaveCount(0);
    await expect(panel).toContainText(/自选为空|watchlist is empty/i);
  });
});
