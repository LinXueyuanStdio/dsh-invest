/**
 * 用户故事 S8/S9：市场列表与存储读失败都带自己的重试，不显示假空。
 *
 * @module e2e/download_historical_data/market-storage-error
 */

import { expect, test } from '@playwright/test';
import { openDownloads, shot } from './helpers.ts';

test.describe('US 历史数据下载 · 市场/存储错误', () => {
  test('市场读失败：面板错误 + 重试', async ({ page }, testInfo) => {
    let fail = true;
    await page.route('**/dsh-invest/lake/markets', (route) => {
      if (!fail) return route.continue();
      return route.fulfill({ status: 500, contentType: 'application/json', body: JSON.stringify({ code: 'boom', message: 'markets failed' }) });
    });
    await openDownloads(page);
    await page.getByTestId('downloads-page').getByRole('tab', { name: /市场|Markets/ }).click();
    await expect(page.getByTestId('downloads-markets-panel-error')).toBeVisible({ timeout: 20_000 });
    await shot(page, testInfo, 's9-market-error');
    fail = false;
    await page.locator('button[data-action="retry-markets-panel"]').click();
    await expect(page.getByTestId('downloads-market-row').first()).toBeVisible({ timeout: 20_000 });
  });

  test('存储读失败：面板错误 + 重试', async ({ page }, testInfo) => {
    let fail = true;
    await page.route('**/dsh-invest/lake/storage', (route) => {
      if (!fail) return route.continue();
      return route.fulfill({ status: 500, contentType: 'application/json', body: JSON.stringify({ code: 'boom', message: 'storage failed' }) });
    });
    await openDownloads(page);
    await page.getByTestId('downloads-page').getByRole('tab', { name: /存储|Storage/ }).click();
    await expect(page.getByTestId('downloads-storage-error')).toBeVisible({ timeout: 20_000 });
    await shot(page, testInfo, 's9-storage-error');
    fail = false;
    await page.locator('button[data-action="retry-storage"]').click();
    await expect(page.getByTestId('downloads-storage-totals')).toBeVisible({ timeout: 20_000 });
  });
});
