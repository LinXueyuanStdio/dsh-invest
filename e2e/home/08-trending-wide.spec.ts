/**
 * 用户故事 8:宽屏下的热榜 —— 与发现页同一个 masonry,卡片按跨度并排;整页 50 行
 * 按 2/3 栏排。
 *
 * 判据是**容器宽度**(`@container`),所以这里点右栏的全屏键把面板拉到整页宽,
 * 再量几何:两张卡同一行、不重叠;整页网格的实际轨道数;面板不横向溢出。
 */

import { expect, test, type Locator, type Page } from '@playwright/test';
import { openHome } from './helpers.ts';

/** 一个网格实际用了几列(computed 轨道按空白切)。 */
function trackCount(locator: Locator): Promise<number> {
  return locator.evaluate((element) => getComputedStyle(element).gridTemplateColumns
    .split(/\s+/)
    .filter((one) => one !== '')
    .length);
}

/**
 * 热榜布局回到默认:两张卡都在、快讯没被关掉。
 *
 * 同一轮 e2e 里前面的故事会改布局并保存;几何断言不能假设起点是干净的。
 * @param page - Playwright 页面。
 * @param panel - 热榜面板。
 */
async function ensureDefaultHotboard(page: Page, panel: Locator): Promise<void> {
  const wire = panel.locator('.dsh-invest-home-masonry-item[data-card-id="dsh-invest-home:wire"]');
  if (await wire.count() > 0) return;
  // 点击按**按钮名字**定位:fullscreen 重挂后同页可能有两个 home 实例,
  // 按类名取第一个会点开发现页的「自定义首页」。
  await page.getByRole('button', { name: /自定义热榜|Customize hot board/ }).last().click();
  const dialog = page.getByRole('dialog', { name: /自定义热榜|Customize hot board/ });
  await expect(dialog).toBeVisible({ timeout: 15_000 });
  // 布局可能刚落在「同步不可用」的一帧上(宿主重载换 store);等按钮可用再点。
  const reset = dialog.getByRole('button', { name: /恢复默认|Restore defaults/ });
  await expect(reset).toBeEnabled({ timeout: 30_000 });
  await reset.click();
  await expect(dialog).toBeHidden({ timeout: 15_000 });
  await expect(wire).toHaveCount(1, { timeout: 15_000 });
}

/** 一张卡在页面上的矩形。 */
interface Rect {
  readonly left: number;
  readonly top: number;
  readonly width: number;
}

test.describe('US-8 宽屏热榜', () => {
  test('卡片并排、整页 2/3 栏且不横向溢出', async ({ page }, testInfo) => {
    await page.setViewportSize({ width: 1440, height: 1000 });
    const root = await openHome(page);
    const fullscreen = page.locator('[data-sidebar-right-mode="fullscreen"]').first();
    await expect(fullscreen).toBeVisible({ timeout: 15_000 });
    await fullscreen.click();

    const tabs = root.getByRole('tab');
    await tabs.nth(3).click();
    const panel = root.locator('[role="tabpanel"]:not([aria-hidden="true"])');
    const masonry = panel.locator('.dsh-invest-home-masonry');
    await expect(masonry).toBeVisible({ timeout: 20_000 });
    // 前面的故事可能改过热榜布局(关掉某张卡);这里先恢复默认,几何断言才有对象。
    await ensureDefaultHotboard(page, panel);
    const hot = panel.locator('.dsh-invest-home-masonry-item[data-card-id="dsh-invest-home:hot"]');
    await expect(hot.locator('.dsh-invest-home-hotrank-row')).toHaveCount(10, { timeout: 90_000 });
    await expect(panel.locator('.dsh-invest-home-hotwire-row').first()).toBeVisible({ timeout: 60_000 });

    // ── 1440 全屏:两张卡同一行、左右分列,网格是 masonry ────────────
    const rects = await panel.locator('.dsh-invest-home-masonry-item').evaluateAll((elements): Rect[] =>
      elements.map((element) => {
        const box = element.getBoundingClientRect();
        return { left: box.left, top: box.top, width: box.width };
      }));
    expect(rects.length).toBeGreaterThanOrEqual(2);
    const [first, second] = rects as [Rect, Rect];
    expect(Math.abs(first.top - second.top)).toBeLessThanOrEqual(2);
    expect(first.left + first.width).toBeLessThanOrEqual(second.left + 1);
    await expect.poll(() => trackCount(masonry), { timeout: 15_000 }).toBeGreaterThan(1);
    expect(await masonry.evaluate((element) => element.scrollWidth - element.clientWidth))
      .toBeLessThanOrEqual(1);
    await page.screenshot({ path: testInfo.outputPath('us8-trending-1440.png'), fullPage: true });

    // ── 整页 50 行在 1440 是两栏 ───────────────────────────────────
    await hot.locator('.dsh-invest-home-hotrank-more').click();
    const hotPage = page.locator('[data-testid="hot-page"]');
    await expect(hotPage).toBeVisible({ timeout: 15_000 });
    await expect(hotPage.locator('.dsh-invest-home-hotpage-row')).toHaveCount(50, { timeout: 90_000 });
    await expect.poll(() => trackCount(hotPage.locator('.dsh-invest-home-hotpage-list')))
      .toBe(2);
    await page.screenshot({ path: testInfo.outputPath('us8-hot-page-1440.png'), fullPage: true });

    // ── 1960:整页三栏 ──────────────────────────────────────────────
    await page.setViewportSize({ width: 1960, height: 1200 });
    await expect.poll(() => trackCount(hotPage.locator('.dsh-invest-home-hotpage-list')), { timeout: 15_000 })
      .toBe(3);
    await page.screenshot({ path: testInfo.outputPath('us8-hot-page-1960.png'), fullPage: true });

    await hotPage.getByRole('button', { name: /返回|Back/ }).click();
    await expect(hotPage).toHaveCount(0);
    await expect(masonry).toBeVisible();
    await page.screenshot({ path: testInfo.outputPath('us8-trending-1960.png'), fullPage: true });
  });
});
