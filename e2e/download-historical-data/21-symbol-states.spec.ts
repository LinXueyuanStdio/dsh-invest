/**
 * 用户故事 S4：标的弹窗的 error/empty/加载更多/移除/全部 tab。
 *
 * @module e2e/download-historical-data/symbol-states
 */

import { expect, test } from '@playwright/test';
import { openDownloads, shot } from './helpers.ts';

test.describe('US 历史数据下载 · 标的弹窗状态', () => {
  test('error → retry → empty → 搜索有结果 → 加载更多 → 移除', async ({ page }, testInfo) => {
    test.slow();
    let phase: 'error' | 'empty' | 'data' = 'error';
    let pageNo = 0;
    await page.route('**/dsh-invest/lake/markets/*/*/symbols?**', (route) => {
      if (phase === 'error') {
        return route.fulfill({ status: 500, contentType: 'application/json', body: JSON.stringify({ code: 'boom', message: 'symbols failed' }) });
      }
      if (phase === 'empty') {
        return route.fulfill({
          status: 200, contentType: 'application/json',
          body: JSON.stringify({ readOnly: false, writerPid: 1, revision: 1, generatedAt: Date.now(), symbols: [], nextCursor: null, total: 0, order: 'symbol' }),
        });
      }
      pageNo += 1;
      const symbols = pageNo === 1 ? ['BTCUSDT', 'BCHUSDT'] : ['BTGUSDT'];
      return route.fulfill({
        status: 200, contentType: 'application/json',
        body: JSON.stringify({ readOnly: false, writerPid: 1, revision: 1, generatedAt: Date.now(), symbols, nextCursor: pageNo === 1 ? 'next' : null, total: 3, order: 'symbol' }),
      });
    });

    await openDownloads(page);
    await page.locator('button[data-action="new-download"]').click();
    const dialog = page.getByTestId('downloads-new-dialog');
    await dialog.getByTestId('downloads-new-market').selectOption({ label: 'binance · usdm' });
    await dialog.locator('button[data-action="selector-list"]').click();
    await dialog.locator('button[data-action="pick-symbols"]').click();
    const picker = page.getByTestId('downloads-symbol-dialog');
    await expect(picker.getByTestId('downloads-symbol-error')).toBeVisible({ timeout: 20_000 });
    await shot(page, testInfo, 's4-error');

    phase = 'empty';
    await picker.locator('button[data-action="symbol-retry"]').click();
    await expect(picker.getByTestId('downloads-symbol-empty')).toBeVisible({ timeout: 20_000 });
    await shot(page, testInfo, 's4-empty');

    phase = 'data';
    pageNo = 0;
    await picker.getByTestId('downloads-symbol-search').fill('B');
    await expect(picker.getByTestId('downloads-symbol-list')).toBeVisible({ timeout: 20_000 });
    await expect(picker.locator('[data-action="symbol-row"]')).toHaveCount(2);
    await expect(picker.getByTestId('downloads-symbol-total')).toContainText('3');
    await shot(page, testInfo, 's4-list');

    await picker.locator('[data-action="symbol-row"]').filter({ hasText: 'BTCUSDT' }).click();
    await expect(picker.getByTestId('downloads-symbol-selected')).toContainText('BTCUSDT');
    await picker.locator('button[data-action="symbol-remove"]').first().click();
    await expect(picker.getByTestId('downloads-symbol-selected')).toContainText(/No symbols|还没有/);

    pageNo = 1;
    await picker.locator('button[data-action="symbol-more"]').click();
    await expect(picker.locator('[data-action="symbol-row"]')).toHaveCount(3);
    await picker.locator('button[data-action="symbol-tab-all"]').click();
    await expect(picker.getByTestId('downloads-symbol-list')).toBeVisible();
    await shot(page, testInfo, 's4-more');
  });

  test('加载中：symbol-loading 先于列表', async ({ page }, testInfo) => {
    await page.route('**/dsh-invest/lake/markets/*/*/symbols?**', async (route) => {
      await new Promise((resolve) => { setTimeout(resolve, 1_200); });
      return route.fulfill({
        status: 200, contentType: 'application/json',
        body: JSON.stringify({ readOnly: false, writerPid: 1, revision: 1, generatedAt: Date.now(), symbols: ['BTCUSDT'], nextCursor: null, total: 1, order: 'symbol' }),
      });
    });
    await openDownloads(page);
    await page.locator('button[data-action="new-download"]').click();
    const dialog = page.getByTestId('downloads-new-dialog');
    await dialog.getByTestId('downloads-new-market').selectOption({ label: 'binance · usdm' });
    await dialog.locator('button[data-action="selector-list"]').click();
    await dialog.locator('button[data-action="pick-symbols"]').click();
    const picker = page.getByTestId('downloads-symbol-dialog');
    await expect(picker.getByTestId('downloads-symbol-loading')).toBeVisible();
    await expect(picker.getByTestId('downloads-symbol-list')).toBeVisible({ timeout: 20_000 });
  });
});
