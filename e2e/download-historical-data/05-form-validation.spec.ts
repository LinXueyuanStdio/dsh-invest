/**
 * 用户故事 S2/S3：新建表单的校验、日期弹窗与 latest/follow 差异。
 *
 * 这条不写数据，只点表单；下载主链由 S1 证明。
 *
 * @module e2e/download-historical-data/form-validation
 */

import { expect, test } from '@playwright/test';
import { openDownloads, shot } from './helpers.ts';

test.describe('US 历史数据下载 · 表单校验与日期', () => {
  test('缺结束/缺周期/rank 非法/日期取消保留/动作切换', async ({ page }, testInfo) => {
    test.slow();
    await openDownloads(page);
    await page.locator('button[data-action="new-download"]').click();
    const dialog = page.getByTestId('downloads-new-dialog');
    await dialog.getByTestId('downloads-new-market').selectOption({ label: 'binance · usdm' });

    // 静态缺结束日期。
    await expect(dialog.getByTestId('downloads-new-submit')).toBeVisible();
    await dialog.getByTestId('downloads-new-submit').click();
    await expect(dialog.getByTestId('downloads-new-error')).toContainText(/结束日期|end date/i);
    await shot(page, testInfo, 's2-validation');

    // 清空周期。
    await dialog.locator('button[data-action="tf-none"]').click();
    await dialog.locator('button[data-action="submit-new"]').click();
    await expect(dialog.getByTestId('downloads-new-error')).toContainText(/周期|timeframe/i);

    // 自定义起点：打开后取消，原预设保留。
    await dialog.getByRole('button', { name: /近 30 天|Last 30 days/ }).click();
    await dialog.locator('button[data-action="from-custom"]').click();
    const date = page.getByTestId('downloads-date-dialog');
    await expect(date).toBeVisible();
    await shot(page, testInfo, 's2-date');
    await date.locator('button[data-action="date-cancel"]').click();
    await expect(date).toBeHidden();
    await expect(dialog.getByRole('button', { name: /近 30 天|Last 30 days/ })).toHaveAttribute('aria-pressed', 'true');

    // latest/follow：隐藏结束日期。
    await dialog.locator('button[data-action="action-latest"]').click();
    await expect(dialog.locator('button[data-action="pick-to"]')).toHaveCount(0);
    await dialog.locator('button[data-action="action-follow"]').click();
    await expect(dialog.locator('button[data-action="pick-to"]')).toHaveCount(0);

    // 指定标的但没选 -> 报错。
    await dialog.locator('button[data-action="tf-all"]').click();
    await dialog.locator('button[data-action="selector-list"]').click();
    await dialog.locator('button[data-action="submit-new"]').click();
    await expect(dialog.getByTestId('downloads-new-error')).toContainText(/标的|symbol/i);

    // rank 0：报错（先恢复周期，否则先命中的是周期校验）。
    await dialog.locator('button[data-action="selector-rank"]').click();
    await dialog.getByTestId('downloads-new-rank').fill('0');
    await dialog.locator('button[data-action="submit-new"]').click();
    await expect(dialog.getByTestId('downloads-new-error')).toContainText(/Count|数量/i);
    await shot(page, testInfo, 's2-rank');

    await dialog.locator('button[data-action="cancel-new"]').click();
    await expect(dialog).toBeHidden();
  });
});
