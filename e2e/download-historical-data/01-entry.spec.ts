/**
 * 用户故事 S0：从投资策略进入下载页、四个 tab、返回与焦点。
 *
 * 这条故事只证明「入口真的在真实页面里、点击真的切页、返回真的回到策略页」。
 * 下载数据本身由 02 故事创建。
 *
 * @module e2e/download-historical-data/entry
 */

import { expect, test } from '@playwright/test';
import { openDownloads, shot } from './helpers.ts';

test.describe('US 历史数据下载 · 入口', () => {
  test('策略页 → 下载页 → 返回，四 tab 与焦点都在', async ({ page }, testInfo) => {
    test.slow();
    await openDownloads(page);
    await expect(page.getByTestId('downloads-page')).toBeVisible();
    await shot(page, testInfo, 's0-entry');

    const tabs = page.getByTestId('downloads-page').getByRole('tab');
    await expect(tabs).toHaveCount(4);
    await expect(tabs.nth(0)).toContainText(/安装|Install/);
    await expect(tabs.nth(1)).toContainText(/覆盖|Coverage/);
    await expect(tabs.nth(2)).toContainText(/市场|Markets/);
    await expect(tabs.nth(3)).toContainText(/存储|Storage/);
    await expect(tabs.nth(0)).toHaveAttribute('aria-selected', 'true');

    // 切换 tab：面板跟着换，但入口/返回仍在。
    await tabs.nth(2).click();
    await expect(tabs.nth(2)).toHaveAttribute('aria-selected', 'true');
    await expect(page.getByTestId('downloads-markets')).toBeVisible();

    const back = page.locator('button[data-action="back"]');
    await back.click();
    await expect(page.getByTestId('downloads-page')).toBeHidden({ timeout: 10_000 });
    await expect(page.locator('button[data-action="downloads"]').first()).toBeVisible({ timeout: 20_000 });
    await shot(page, testInfo, 's0-back');

    // 再进一次，证明不是一次性的路由状态。
    const entry = page.locator('button[data-action="downloads"]').first();
    await expect(entry).toBeVisible({ timeout: 10_000 });
    await entry.click();
    const root = page.getByTestId('downloads-page');
    await expect(root).toBeVisible({ timeout: 20_000 });
    const advanced = root.locator('button[data-action="advanced-maintenance"]').first();
    if (await advanced.isVisible().catch(() => false)) await advanced.click();
    await expect(root.getByRole('tab', { selected: true })).toHaveAttribute('aria-selected', 'true');
    await shot(page, testInfo, 's0-reenter');
  });
});
