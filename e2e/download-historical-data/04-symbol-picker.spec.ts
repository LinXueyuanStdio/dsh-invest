/**
 * 用户故事 S4：标的选择弹窗（搜索 / 多选 / 已选 / 重置 / 取消 / 确定）。
 *
 * @module e2e/download-historical-data/symbol-picker
 */

import { expect, test } from '@playwright/test';
import { openDownloads, shot } from './helpers.ts';

test.describe('US 历史数据下载 · 标的选择', () => {
  test('搜索、取消不改父表单、确定回填、重置', async ({ page }, testInfo) => {
    test.slow();
    await openDownloads(page);
    await page.locator('button[data-action="new-download"]').click();
    const dialog = page.getByTestId('downloads-new-dialog');
    await dialog.getByTestId('downloads-new-market').selectOption({ label: 'binance · usdm' });
    await dialog.locator('button[data-action="selector-list"]').click();
    await dialog.locator('button[data-action="pick-symbols"]').click();

    const picker = page.getByTestId('downloads-symbol-dialog');
    await expect(picker).toBeVisible();
    await picker.getByTestId('downloads-symbol-search').fill('BTCUSDT');
    const btc = picker.locator('[data-action="symbol-row"]').filter({ hasText: 'BTCUSDT' }).first();
    await expect(btc).toBeVisible({ timeout: 20_000 });
    await btc.click();
    await expect(picker.getByTestId('downloads-symbol-selected')).toContainText(/BTCUSDT/);
    await shot(page, testInfo, 's4-symbol');

    // 取消：已选不进入父表单。
    await picker.locator('button[data-action="symbol-cancel"]').click();
    await expect(picker).toBeHidden();
    await expect(dialog.getByTestId('downloads-new-selected-count')).toContainText(/0|还没有选标的|No symbols/);

    // 再开、选一个、切已选、确定回填。
    await dialog.locator('button[data-action="pick-symbols"]').click();
    await picker.getByTestId('downloads-symbol-search').fill('BTCUSDT');
    await picker.locator('[data-action="symbol-row"]').filter({ hasText: 'BTCUSDT' }).first().click();
    await picker.locator('button[data-action="symbol-tab-selected"]').click();
    await expect(picker.getByTestId('downloads-symbol-selected')).toContainText(/BTCUSDT/);
    await shot(page, testInfo, 's4-selected');
    await picker.locator('button[data-action="symbol-apply"]').click();
    await expect(picker).toBeHidden();
    await expect(dialog.getByTestId('downloads-new-selected-count')).toContainText(/1/);

    // 再开、重置并取消：父表单仍是 1 个。
    await dialog.locator('button[data-action="pick-symbols"]').click();
    await picker.locator('button[data-action="symbol-reset"]').click();
    await picker.locator('button[data-action="symbol-cancel"]').click();
    await expect(dialog.getByTestId('downloads-new-selected-count')).toContainText(/1/);
    await dialog.locator('button[data-action="cancel-new"]').click();
    await expect(dialog).toBeHidden();
  });
});
