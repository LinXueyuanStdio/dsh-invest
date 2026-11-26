/**
 * 用户故事 8:宽屏下的热榜 —— 榜单定宽、快讯分栏,整页 50 行按 2/3 栏排。
 *
 * 判据是**容器宽度**(`@container`),所以这里点右栏的全屏键把面板拉到整页宽,
 * 再量网格的实际轨道数;右栏 620 那套窄版仍由 `04-trending` 守着。
 */

import { expect, test, type Locator } from '@playwright/test';
import { openHome } from './helpers.ts';

/** 一个网格实际用了几列(computed 轨道按空白切)。 */
function trackCount(locator: Locator): Promise<number> {
  return locator.evaluate((element) => getComputedStyle(element).gridTemplateColumns
    .split(/\s+/)
    .filter((one) => one !== '')
    .length);
}

test.describe('US-8 宽屏热榜', () => {
  test('榜单定宽、快讯 2/3 栏,整页 2/3 栏且不横向溢出', async ({ page }, testInfo) => {
    await page.setViewportSize({ width: 1440, height: 1000 });
    const root = await openHome(page);
    const fullscreen = page.locator('[data-sidebar-right-mode="fullscreen"]').first();
    await expect(fullscreen).toBeVisible({ timeout: 15_000 });
    await fullscreen.click();

    const tabs = root.getByRole('tab');
    await tabs.nth(3).click();
    const panel = root.locator('[data-testid="trending"]');
    await expect(panel).toBeVisible({ timeout: 20_000 });
    await expect(panel.locator('.dsh-invest-viben-trending-row')).toHaveCount(10, { timeout: 40_000 });
    await expect(panel.locator('.dsh-invest-viben-trending-wire-row').first()).toBeVisible({ timeout: 30_000 });

    // ── 1440 全屏:两块并排、榜单定宽、快讯两栏 ─────────────────────
    await expect.poll(() => trackCount(panel), { timeout: 15_000 }).toBe(2);
    const hotWidth = await panel.locator('.dsh-invest-viben-trending-section').first()
      .evaluate((element) => element.getBoundingClientRect().width);
    expect(hotWidth).toBeLessThan(480);
    await expect.poll(() => trackCount(panel.locator('.dsh-invest-viben-trending-wire'))).toBe(2);
    expect(await panel.evaluate((element) => element.scrollWidth - element.clientWidth))
      .toBeLessThanOrEqual(1);
    await page.screenshot({ path: testInfo.outputPath('us8-trending-1440.png'), fullPage: true });

    // ── 整页 50 行在 1440 是两栏 ───────────────────────────────────
    await panel.getByTestId('trending-more').click();
    const hotPage = page.locator('[data-testid="hot-page"]');
    await expect(hotPage).toBeVisible({ timeout: 15_000 });
    await expect(hotPage.locator('.dsh-invest-viben-page-row')).toHaveCount(50, { timeout: 40_000 });
    await expect.poll(() => trackCount(hotPage.locator('.dsh-invest-viben-page-list')))
      .toBe(2);
    await page.screenshot({ path: testInfo.outputPath('us8-hot-page-1440.png'), fullPage: true });

    // ── 1960:整页三栏;返回后快讯三栏 ─────────────────────────────
    await page.setViewportSize({ width: 1960, height: 1200 });
    await expect.poll(() => trackCount(hotPage.locator('.dsh-invest-viben-page-list')), { timeout: 15_000 })
      .toBe(3);
    await page.screenshot({ path: testInfo.outputPath('us8-hot-page-1960.png'), fullPage: true });

    await hotPage.getByRole('button', { name: /返回|Back/ }).click();
    await expect(hotPage).toHaveCount(0);
    await expect.poll(() => trackCount(panel.locator('.dsh-invest-viben-trending-wire')), { timeout: 15_000 })
      .toBe(3);
    await page.screenshot({ path: testInfo.outputPath('us8-trending-1960.png'), fullPage: true });
  });
});
