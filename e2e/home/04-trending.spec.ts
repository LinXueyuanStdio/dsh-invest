/**
 * 用户故事:热榜 tab —— 与发现页同一个卡片面:两张默认卡(人气榜 / 7×24 快讯)进
 * masonry、可自定义,「查看更多」把完整榜单压进页面栈。
 *
 * 上游是真实公开端点(ths:hot-list / eastmoney:flash),所以断言只落到形状/计数/
 * 可读文案,不绑定某一刻的名次或涨跌幅。
 */

import { expect, test } from '@playwright/test';
import { openHome } from './helpers.ts';

const CARD = (id: string) => `.dsh-invest-home-masonry-item[data-card-id="${id}"]`;

test.describe('US-4 热榜', () => {
  test('卡片网格、查看更多进整页、自定义、返回、深色与窄屏', async ({ page }, testInfo) => {
    const root = await openHome(page);
    const tabs = root.getByRole('tab');
    await tabs.nth(3).click();
    await expect(tabs.nth(3)).toHaveAttribute('aria-selected', 'true');

    const panel = root.locator('[role="tabpanel"]:not([aria-hidden="true"])');
    const masonry = panel.locator('.dsh-invest-home-masonry');
    await expect(masonry).toBeVisible({ timeout: 20_000 });
    expect(await masonry.evaluate((element) => getComputedStyle(element).display)).toBe('grid');

    // ── 两张默认卡都在网格里,来源标注来自宿主注册的元数据 ─────────────
    const hot = panel.locator(CARD('dsh-invest-home:hot'));
    const wire = panel.locator(CARD('dsh-invest-home:wire'));
    await expect(hot).toHaveCount(1);
    await expect(wire).toHaveCount(1);
    await expect(hot.locator('.dsh-invest-home-card')).toHaveAttribute('data-available', 'true');
    await expect(hot.locator('.dsh-invest-home-card-source')).toHaveText(/同花顺|THS/);
    await expect(wire.locator('.dsh-invest-home-card-source')).toHaveText(/东方财富|Eastmoney/);

    // ── 同花顺人气榜:前 10 名、代码与涨跌幅形状,底部「查看更多」──────
    await expect(hot.locator('.dsh-invest-home-hotrank-row')).toHaveCount(10, { timeout: 40_000 });
    await expect(hot.locator('.dsh-invest-home-hotrank-pct').first()).toHaveText(/^[-+]?\d+(\.\d+)?%$|^—$/);
    const more = hot.locator('.dsh-invest-home-hotrank-more');
    await expect(more).toBeVisible();

    // ── 7×24 快讯:有时间与标题,标题是链接 ──────────────────────────
    const firstWire = wire.locator('.dsh-invest-home-hotwire-row').first();
    await expect(firstWire).toBeVisible({ timeout: 30_000 });
    await expect(firstWire).toContainText(/\d{2}:\d{2}/);

    await page.screenshot({ path: testInfo.outputPath('hot-tab.png') });

    // ── 查看更多:整页榜单覆盖整个投资面板,back 回原页 ────────────────
    await more.click();
    const stack = page.locator('[data-dsh-invest-page-stack]');
    await expect(stack).toBeVisible({ timeout: 15_000 });
    await expect(page.locator('.dsh-invest-page-shell')).toHaveAttribute('inert', '');
    await expect(stack).toContainText(/同花顺热榜|THS hot list/);
    await expect(stack.locator('.dsh-invest-home-hotpage-row')).toHaveCount(50, { timeout: 40_000 });
    await page.screenshot({ path: testInfo.outputPath('hot-page.png') });

    const pageBody = stack.locator('.dsh-invest-home-hotpage-body');
    await pageBody.evaluate((element) => { element.scrollTop = element.scrollHeight; });
    await expect(stack.locator('.dsh-invest-home-hotpage-row').last()).toBeInViewport({ timeout: 10_000 });
    await page.screenshot({ path: testInfo.outputPath('hot-page-end.png') });

    await stack.getByRole('button', { name: /返回|Back/ }).click();
    await expect(stack).toHaveCount(0);
    await expect(masonry).toBeVisible();

    // ── 自定义热榜:关掉快讯 → 保存 → 网格立刻少一张 ──────────────────
    await root.getByRole('button', { name: /自定义热榜|Customize hot board/ }).last().click();
    const dialog = page.getByRole('dialog', { name: /自定义热榜|Customize hot board/ });
    await expect(dialog).toBeVisible({ timeout: 15_000 });
    const wireSwitch = dialog.getByRole('switch', { name: /7×24|7×24 news/ });
    await expect(wireSwitch).toHaveAttribute('aria-checked', 'true');
    await wireSwitch.click();
    await expect(wireSwitch).toHaveAttribute('aria-checked', 'false');
    await page.waitForTimeout(450);
    await page.screenshot({ path: testInfo.outputPath('hot-customize.png') });
    await dialog.getByRole('button', { name: /保存|Save/ }).click();
    await expect(dialog).toBeHidden({ timeout: 15_000 });
    await expect(panel.locator(CARD('dsh-invest-home:wire'))).toHaveCount(0);
    await expect(hot).toBeVisible();

    // 收尾:恢复默认布局,后面的故事不该继承「快讯被关掉」的状态。
    await root.getByRole('button', { name: /自定义热榜|Customize hot board/ }).last().click();
    const again = page.getByRole('dialog', { name: /自定义热榜|Customize hot board/ });
    await expect(again).toBeVisible({ timeout: 15_000 });
    const reset = again.getByRole('button', { name: /恢复默认|Restore defaults/ });
    await expect(reset).toBeEnabled({ timeout: 30_000 });
    await reset.click();
    await expect(again).toBeHidden({ timeout: 15_000 });
    await expect(panel.locator(CARD('dsh-invest-home:wire'))).toHaveCount(1, { timeout: 15_000 });

    // ── 深色与窄屏:颜色仍成对,横向不溢出 ──────────────────────────
    await page.evaluate(() => { document.body.setAttribute('data-ds-dark-theme', ''); });
    await page.waitForTimeout(500);
    await page.screenshot({ path: testInfo.outputPath('hot-dark.png') });
    await page.evaluate(() => { document.body.removeAttribute('data-ds-dark-theme'); });

    await page.setViewportSize({ width: 1024, height: 900 });
    await page.waitForTimeout(600);
    const overflow = await masonry.evaluate((element) => element.scrollWidth - element.clientWidth);
    expect(overflow).toBeLessThanOrEqual(1);
    await page.screenshot({ path: testInfo.outputPath('hot-narrow.png') });
    await page.setViewportSize({ width: 1440, height: 900 });
  });
});
