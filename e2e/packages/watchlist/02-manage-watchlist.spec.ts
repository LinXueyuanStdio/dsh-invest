/**
 * 用户故事 2：管理自选 —— 重复添加有反馈，删除必须确认。
 *
 * 行为轨迹：加 BTCUSDT → 再加一次 → 看到“已经存在” → 选中 → Delete → 取消
 * → 再 Delete → 确认移除 → 回到空态。
 */

import { expect, test } from '@playwright/test';
import { addSymbol, openWatchlist, resetWatchlist, surface } from '../../support/watchlist.ts';

test.describe('US-2 管理自选', () => {
  test.beforeEach(async ({ page }) => {
    await openWatchlist(page);
    await resetWatchlist(page);
  });

  test('重复添加不产生第二行；删除取消/确认都走同一条路', async ({ page }, testInfo) => {
    const panel = surface(page);
    const row = await addSymbol(page, 'BTCUSDT');

    // 再次打开多选器:已存在的标的被勾选且禁用,提交按钮保持禁用。
    await panel.getByTestId('batch-add-button').click();
    const batch = page.getByTestId('batch-dialog');
    await expect(batch).toBeVisible();
    await batch.getByTestId('batch-input').fill('BTCUSDT');
    const existing = batch.locator('.dsh-invest-watchlist-add-row').filter({ hasText: 'BTC' }).first();
    await expect(existing).toBeVisible({ timeout: 20_000 });
    await expect(existing.locator('input[type="checkbox"]')).toBeChecked();
    await expect(existing.locator('input[type="checkbox"]')).toBeDisabled();
    await expect(batch.getByTestId('batch-submit')).toBeDisabled();
    await batch.getByRole('button', { name: /取消|Cancel/ }).click();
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
