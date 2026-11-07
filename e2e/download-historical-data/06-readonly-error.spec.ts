/**
 * 用户故事 S9：只读实例与任务读失败的可恢复性。
 *
 * 用 page.route 注入 envelope/错误，不依赖网络；截图证明用户看到的是「只读」
 * 与「可重试的错误」，而不是假空。
 *
 * @module e2e/download-historical-data/readonly-error
 */

import { expect, test } from '@playwright/test';
import { openDownloads, shot } from './helpers.ts';

const envelope = { writerPid: 1, revision: 1, generatedAt: Date.now() };

test.describe('US 历史数据下载 · 只读与错误', () => {
  test('readOnly：只读条与写入口禁用', async ({ page }, testInfo) => {
    await page.route('**/dsh-invest/lake/intents**', (route) => route.fulfill({
      status: 200,
      contentType: 'application/json',
      body: JSON.stringify({ ...envelope, readOnly: true, intents: [] }),
    }));
    await openDownloads(page);
    await expect(page.getByTestId('downloads-readonly')).toBeVisible({ timeout: 20_000 });
    await expect(page.locator('button[data-action="new-download"]')).toBeDisabled();
    await shot(page, testInfo, 's9-readonly');
  });

  test('任务读失败：错误 + 重试后恢复', async ({ page }, testInfo) => {
    let fail = true;
    await page.route('**/dsh-invest/lake/intents**', (route) => {
      if (!fail) return route.continue();
      return route.fulfill({
        status: 500,
        contentType: 'application/json',
        body: JSON.stringify({ code: 'boom', message: 'e2e injected failure' }),
      });
    });
    await openDownloads(page);
    const error = page.getByTestId('downloads-task-error');
    await expect(error).toBeVisible({ timeout: 20_000 });
    // 其它面板没有可画的事实：给可重试的占位，而不是假的空表。
    await page.getByTestId('downloads-page').getByRole('tab', { name: /覆盖|Coverage/ }).click();
    await expect(page.getByTestId('downloads-panel-unavailable').first()).toBeVisible();
    await expect(page.locator('button[data-action="retry-panels"]').first()).toBeVisible();
    await shot(page, testInfo, 's9-error');
    fail = false;
    await page.getByTestId('downloads-page').getByRole('tab', { name: /安装|Install/ }).click();
    await page.locator('button[data-action="retry-load"]').click();
    await expect(error).toBeHidden({ timeout: 20_000 });
    await expect(page.getByTestId('downloads-page')).toBeVisible();
  });
});
