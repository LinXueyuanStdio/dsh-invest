/**
 * 用户故事 S2：日期弹窗的月历、上下月、今天、选日。
 *
 * @module e2e/download-historical-data/date-picker
 */

import { expect, test } from '@playwright/test';
import { openDownloads, shot } from './helpers.ts';

test.describe('US 历史数据下载 · 日期弹窗', () => {
  test('月标题/星期/上下月/今天/选日', async ({ page }, testInfo) => {
    test.slow();
    await openDownloads(page);
    await page.locator('button[data-action="new-download"]').click();
    const dialog = page.getByTestId('downloads-new-dialog');
    await dialog.locator('button[data-action="from-custom"]').click();
    const date = page.getByTestId('downloads-date-dialog');
    await expect(date).toBeVisible();
    await expect(date.getByTestId('downloads-date-weekdays')).toContainText(/Su|日/);
    const title = date.getByTestId('downloads-date-month');
    const first = await title.innerText();
    await date.locator('button[data-action="date-prev"]').click();
    await expect(title).not.toHaveText(first);
    await date.locator('button[data-action="date-next"]').click();
    await expect(title).toHaveText(first);
    await expect(date.locator('button[data-action="date-day"][disabled]')).not.toHaveCount(0);
    await shot(page, testInfo, 's2-date-nav');

    await date.locator('button[data-action="date-today"]').click();
    await expect(date).toBeHidden();
    await expect(dialog.locator('button[data-action="from-custom"]')).toHaveAttribute('aria-pressed', 'true');

    // 再开、选一个具体日（第一个可点的日）。
    await dialog.locator('button[data-action="from-custom"]').click();
    await date.locator('button[data-action="date-day"]:not([disabled])').first().click();
    await expect(date).toBeHidden();
    await shot(page, testInfo, 's2-date-picked');
  });
});
