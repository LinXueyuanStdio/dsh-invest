/**
 * 用户故事 2：管理自选 —— 重复添加有反馈，删除必须确认。
 *
 * 行为轨迹：加 BTCUSDT → 再加一次（搜索框）→ 看到“加入失败” → 选中 →
 * Delete → 取消 → 再 Delete → 确认移除 → 回到空态。
 */

import { expect, test } from '@playwright/test';
import { addSymbol, clickRow, grid, gridRows, openWatchlist, resetWatchlist, surface } from '../../support/watchlist.ts';

test.describe('US-2 管理自选', () => {
  test.beforeEach(async ({ page }) => {
    await openWatchlist(page);
    await resetWatchlist(page);
  });

  test('窄屏搜索框可直接添加指定来源的标的', async ({ page }, testInfo) => {
    await page.setViewportSize({ width: 390, height: 844 });
    await surface(page).getByTestId('batch-add-button').click();
    const panel = page.getByTestId('batch-dialog');
    const input = panel.getByTestId('batch-input');
    await expect(panel.getByRole('textbox')).toHaveCount(1);
    await input.fill('tencent:600519');
    const add = panel.getByTestId('batch-manual-add');
    await expect(add).toBeInViewport({ ratio: 1 });
    await panel.screenshot({ path: testInfo.outputPath('us2-search-390.png'), animations: 'disabled' });
    await add.click();
    await expect(input).toHaveValue('');
    await expect(add).toHaveCount(0);
  });

  test('重复添加不产生第二行；删除取消/确认都走同一条路', async ({ page }, testInfo) => {
    const panel = surface(page);
    await addSymbol(page, 'BTCUSDT');
    await expect(gridRows(page)).toHaveCount(1);

    // 再次从搜索框加同一只：写入被拒绝，弹窗给出反馈，表格不变。
    await panel.getByTestId('batch-add-button').click();
    const batch = page.getByTestId('batch-dialog');
    await expect(batch).toBeVisible();
    const input = batch.getByTestId('batch-input');
    await expect(input).toBeVisible({ timeout: 20_000 });
    await expect(batch.getByRole('textbox')).toHaveCount(1);
    await expect(batch.getByTestId('batch-manual-add')).toHaveCount(0);
    await batch.screenshot({ path: testInfo.outputPath('us2-search.png'), animations: 'disabled' });
    await input.fill('binance:BTCUSDT');
    await input.press('Enter');
    await expect(batch).toContainText(/加入失败|Could not add/, { timeout: 15_000 });
    await batch.screenshot({ path: testInfo.outputPath('us2-duplicate.png'), animations: 'disabled' });
    await page.keyboard.press('Escape');
    await expect(batch).toBeHidden();
    await expect(gridRows(page)).toHaveCount(1);

    await clickRow(page, 'BTCUSDT');
    // 点行会打开标的详情，焦点跟着详情走；键盘删除前先把焦点放回网格。
    await grid(page).focus();
    await page.keyboard.press('Delete');
    const confirm = page.getByTestId('confirm-overlay');
    await expect(confirm).toBeVisible();
    await expect(confirm).toContainText('BTCUSDT');
    await expect(page.getByRole('dialog').filter({ has: confirm })).toHaveAttribute('aria-modal', 'true');
    await expect(confirm.getByTestId('confirm-cancel')).toBeFocused();
    await page.keyboard.press('Shift+Tab');
    await expect(confirm.getByTestId('confirm-accept')).toBeFocused();
    await page.keyboard.press('Tab');
    await expect(confirm.getByTestId('confirm-cancel')).toBeFocused();
    await confirm.getByTestId('confirm-cancel').click();
    await expect(gridRows(page)).toHaveCount(1);

    await grid(page).focus();
    await page.keyboard.press('Delete');
    await expect(confirm).toBeVisible();
    await page.screenshot({ path: testInfo.outputPath('us2-remove-confirm.png'), animations: 'disabled' });
    await confirm.getByTestId('confirm-accept').click();
    await expect(gridRows(page)).toHaveCount(0);
    await expect(panel).toContainText(/自选为空|watchlist is empty/i);
  });
});
