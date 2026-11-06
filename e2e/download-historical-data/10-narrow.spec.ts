/**
 * 用户故事 S10：560px 窄侧栏不横向溢出、弹窗不出视口。
 *
 * @module e2e/download-historical-data/narrow
 */

import { expect, test } from '@playwright/test';
import { openDownloads, shot } from './helpers.ts';

test.describe('US 历史数据下载 · 窄面板', () => {
  test('560px：页面不横向滚动，新建弹窗在视口内', async ({ page }, testInfo) => {
    await page.setViewportSize({ width: 560, height: 900 });
    test.slow();
    await openDownloads(page);
    await shot(page, testInfo, 's10-narrow');

    const overflow = await page.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth);
    expect(overflow).toBeLessThanOrEqual(1);

    await page.locator('button[data-action="new-download"]').click();
    const dialog = page.getByTestId('downloads-new-dialog');
    await expect(dialog).toBeVisible();
    const box = await dialog.boundingBox();
    expect(box).not.toBeNull();
    expect(box!.x).toBeGreaterThanOrEqual(0);
    expect(box!.x + box!.width).toBeLessThanOrEqual(560 + 1);
    await shot(page, testInfo, 's10-narrow-dialog');
  });
});
