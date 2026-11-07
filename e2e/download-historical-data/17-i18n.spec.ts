/**
 * 用户故事 S10：中文界面（下载页所有 key 有中文，不露 raw key）。
 *
 * @module e2e/download-historical-data/i18n
 */

import { expect, test } from '@playwright/test';
import { openDownloads, shot } from './helpers.ts';

test.describe('US 历史数据下载 · 中文界面', () => {
  test('设置切中文后，入口/标题/四 tab 都是中文', async ({ page }, testInfo) => {
    test.slow();
    await openDownloads(page);
    await page.getByRole('button', { name: /^Settings$|设置/ }).first().click();
    const settings = page.getByRole('dialog');
    await settings.getByRole('button', { name: 'English' }).click();
    await page.getByRole('menuitem', { name: '中文' }).click();
    await page.waitForTimeout(800);
    await settings.getByRole('button', { name: /^Close$|^关闭$/ }).click();

    await expect(page.getByTestId('downloads-page')).toBeVisible();
    await expect(page.getByText('本地模拟盘安装').first()).toBeVisible({ timeout: 20_000 });
    const tabs = page.getByTestId('downloads-page').getByRole('tab');
    await expect(tabs.nth(0)).toContainText('安装');
    await expect(tabs.nth(1)).toContainText('覆盖');
    await expect(tabs.nth(2)).toContainText('市场');
    await expect(tabs.nth(3)).toContainText('存储');
    await expect(page.getByText(/downloads\./)).toHaveCount(0);
    await shot(page, testInfo, 's10-zh');

    // 后面的故事按英文断言；切回英文，避免语言状态泄漏到同一次全量运行。
    await page.getByRole('button', { name: /^设置$|^Settings$/ }).first().click();
    const again = page.getByRole('dialog');
    await again.getByRole('button', { name: '中文' }).click();
    await page.getByRole('menuitem', { name: 'English' }).click();
    await page.waitForTimeout(800);
    await again.getByRole('button', { name: /^关闭$|^Close$/ }).click();
    await expect(page.getByText('Local paper installation').first()).toBeVisible({ timeout: 20_000 });
  });
});
