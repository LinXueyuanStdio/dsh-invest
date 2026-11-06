/**
 * 用户故事 S10：tab 键盘（roving tabindex + 方向键/Home/End）。
 *
 * @module e2e/download-historical-data/keyboard
 */

import { expect, test } from '@playwright/test';
import { openDownloads, shot } from './helpers.ts';

test.describe('US 历史数据下载 · tab 键盘', () => {
  test('方向键/End/Home 切换并移动焦点', async ({ page }, testInfo) => {
    await openDownloads(page);
    const tabs = page.getByTestId('downloads-page').getByRole('tab');
    await tabs.nth(0).focus();
    await page.keyboard.press('ArrowRight');
    await expect(tabs.nth(1)).toHaveAttribute('aria-selected', 'true');
    await expect(tabs.nth(1)).toBeFocused();
    await page.keyboard.press('End');
    await expect(tabs.nth(3)).toHaveAttribute('aria-selected', 'true');
    await expect(tabs.nth(3)).toBeFocused();
    await page.keyboard.press('Home');
    await expect(tabs.nth(0)).toHaveAttribute('aria-selected', 'true');
    await expect(tabs.nth(0)).toBeFocused();
    await shot(page, testInfo, 's10-keyboard');
  });
});
