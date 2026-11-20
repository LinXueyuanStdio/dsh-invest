/**
 * 用户故事:热榜 tab —— 同花顺人气榜 + 东财 7×24 两段,「查看更多」把完整榜单
 * 压进页面栈,返回/深色/窄屏都回到原页。
 *
 * 上游是真实公开端点(`ths:hot-list` / `eastmoney:flash`),所以断言只落到
 * 形状/计数/可读文案,不绑定某一刻的名次或涨跌幅。
 */

import { expect, test } from '@playwright/test';
import { openHome } from './helpers.ts';

test.describe('US-4 热榜', () => {
  test('两段内容、查看更多进整页、返回、深色与窄屏', async ({ page }, testInfo) => {
    const root = await openHome(page);
    const tabs = root.getByRole('tab');
    await tabs.nth(3).click();
    await expect(tabs.nth(3)).toHaveAttribute('aria-selected', 'true');

    const panel = root.locator('[data-testid="trending"]');
    await expect(panel).toBeVisible({ timeout: 20_000 });

    // ── 同花顺人气榜:前 10 名、代码与涨跌幅形状 ─────────────────────
    const hot = panel.locator('[data-testid="trending-hot"]');
    await expect(hot).toContainText(/同花顺|THS/);
    await expect(hot.locator('.dsh-invest-viben-trending-row')).toHaveCount(10, { timeout: 40_000 });
    await expect(hot.locator('.dsh-invest-viben-trending-pct').first()).toHaveText(/^[-+]?\d+(\.\d+)?%$|^—$/);
    await expect(hot.getByTestId('trending-more')).toBeVisible();

    // ── 7×24 快讯:有时间与标题,标题是链接 ──────────────────────────
    const wire = panel.locator('[data-testid="trending-wire"]');
    await expect(wire).toContainText(/东方财富|Eastmoney/);
    const firstWire = wire.locator('.dsh-invest-viben-trending-wire-row').first();
    await expect(firstWire).toBeVisible({ timeout: 30_000 });
    await expect(firstWire).toContainText(/\d{2}:\d{2}/);

    await page.screenshot({ path: testInfo.outputPath('hot-tab.png') });

    // ── 查看更多:整页榜单覆盖整个投资面板,back 回原页 ────────────────
    await hot.getByTestId('trending-more').click();
    const stack = page.locator('[data-dsh-invest-page-stack]');
    await expect(stack).toBeVisible({ timeout: 15_000 });
    await expect(page.locator('.dsh-invest-page-shell')).toHaveAttribute('inert', '');
    await expect(stack).toContainText(/同花顺热榜|THS hot list/);
    await expect(stack.locator('.dsh-invest-viben-page-row')).toHaveCount(50, { timeout: 40_000 });
    await page.screenshot({ path: testInfo.outputPath('hot-page.png') });

    // 整页自己能滚到第 50 名,header 粘在顶部(返回仍然点得到)。
    const pageBody = stack.locator('.dsh-invest-viben-page-body');
    await pageBody.evaluate((element) => { element.scrollTop = element.scrollHeight; });
    const lastRow = stack.locator('.dsh-invest-viben-page-row').last();
    await expect(lastRow).toBeInViewport({ timeout: 10_000 });
    await page.screenshot({ path: testInfo.outputPath('hot-page-end.png') });

    await stack.getByRole('button', { name: /返回|Back/ }).click();
    await expect(stack).toHaveCount(0);
    await expect(panel).toBeVisible();

    // ── 深色与窄屏:颜色仍成对,横向不溢出 ──────────────────────────
    await page.evaluate(() => { document.body.setAttribute('data-ds-dark-theme', ''); });
    await page.waitForTimeout(500);
    await page.screenshot({ path: testInfo.outputPath('hot-dark.png') });
    await page.evaluate(() => { document.body.removeAttribute('data-ds-dark-theme'); });

    await page.setViewportSize({ width: 1024, height: 900 });
    await page.waitForTimeout(600);
    const overflow = await panel.evaluate((element) => element.scrollWidth - element.clientWidth);
    expect(overflow).toBeLessThanOrEqual(1);
    await page.screenshot({ path: testInfo.outputPath('hot-narrow.png') });
    await page.setViewportSize({ width: 1440, height: 900 });
  });
});
