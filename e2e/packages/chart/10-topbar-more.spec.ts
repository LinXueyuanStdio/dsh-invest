/**
 * 用户故事：窄档顶栏把次要按钮收进「更多」菜单。
 *
 * 轨迹：打开图表 → 全屏（宽档：面板开关都在顶栏）→ 收到 900（面板开关收进
 * 「更多」，没有任何按钮超出画布）→ 打开菜单点「订单」→ 面板从底部抽屉打开
 * → 收到 660（截图 / 画线工具 / 回放 / 布局也收进去）→ 点「布局」打开布局弹层
 * → 回到 1440（按钮全部回来）。
 *
 * 这条钉的是**溢出**这件事本身：只看可见性不够，还得量最右一个按钮有没有越过
 * 画布右边界（Vela 的顶栏在装不下时是裁剪，不会报错）。
 *
 * @module e2e/packages/chart/topbar-more
 */

import { expect, test, type Page } from '@playwright/test';
import { openChartTabs } from '../../support/chart.ts';

interface BarFacts {
  readonly canvasRight: number;
  readonly overflow: readonly string[];
  readonly panelsVisible: boolean;
  readonly moreVisible: boolean;
}

async function barFacts(page: Page): Promise<BarFacts> {
  return page.evaluate(() => {
    const canvas = document.querySelector<HTMLElement>('.dsh-invest-chart-canvas')!;
    const bar = canvas.querySelector<HTMLElement>('.vela-widget-topbar')!;
    const canvasBox = canvas.getBoundingClientRect();
    const overflow = [...bar.querySelectorAll<HTMLElement>('button')]
      .filter((el) => el.getBoundingClientRect().width > 0 && !el.hidden)
      .filter((el) => el.getBoundingClientRect().right > canvasBox.right + 1)
      .map((el) => el.dataset['actionId'] ?? String(el.className).split(' ')[1] ?? '?');
    return {
      canvasRight: Math.round(canvasBox.right),
      overflow,
      panelsVisible: [...bar.querySelectorAll<HTMLElement>('.vela-widget-panels')]
        .some((el) => el.getBoundingClientRect().width > 0),
      moreVisible: [...bar.querySelectorAll<HTMLElement>('[data-action-id^="dsh-invest.chart-more-"]')]
        .some((el) => el.getBoundingClientRect().width > 0),
    };
  });
}

async function moreButton(page: Page) {
  return page.locator('.dsh-invest-chart-canvas [data-action-id^="dsh-invest.chart-more-"]').first();
}

async function openMoreMenu(page: Page) {
  await (await moreButton(page)).click();
  const menu = page.locator('.vela-menu').last();
  await expect(menu).toBeVisible({ timeout: 15_000 });
  return menu;
}

test.describe('US 图表顶栏窄档折叠', () => {
  test('宽档按钮全在；窄档收进更多菜单且不越界，菜单项真能开面板/弹层', async ({ page }, testInfo) => {
    test.setTimeout(240_000);
    await openChartTabs(page);
    await page.waitForTimeout(2_000);
    const fullscreen = page.getByRole('button', { name: /^(Fullscreen|全屏)$/ }).first();
    await expect(fullscreen).toBeVisible({ timeout: 10_000 });
    await fullscreen.click();
    await page.waitForTimeout(800);

    // 宽档：面板开关在顶栏，「更多」不上场。
    await page.setViewportSize({ width: 1200, height: 800 });
    await page.waitForTimeout(500);
    const wide = await barFacts(page);
    expect(wide.panelsVisible).toBe(true);
    expect(wide.moreVisible).toBe(false);
    expect(wide.overflow).toEqual([]);
    await page.screenshot({ path: testInfo.outputPath('topbar-wide.png'), clip: { x: 0, y: 0, width: 1200, height: 120 } });

    // 窄档第一级：面板开关收进「更多」，按钮不再越过画布右边界。
    await page.setViewportSize({ width: 900, height: 800 });
    await page.waitForTimeout(500);
    const narrow = await barFacts(page);
    expect(narrow.panelsVisible).toBe(false);
    expect(narrow.moreVisible).toBe(true);
    expect(narrow.overflow).toEqual([]);

    const menu = await openMoreMenu(page);
    const rows = menu.locator('.vela-menu-item');
    await expect(rows.filter({ hasText: /Trade|订单/ })).toHaveCount(1);
    await expect(menu.locator('.vela-menu-item')).not.toHaveCount(0);
    const menuBox = await menu.boundingBox();
    expect(menuBox).not.toBeNull();
    expect(menuBox!.x).toBeGreaterThanOrEqual(0);
    expect(menuBox!.x + menuBox!.width).toBeLessThanOrEqual(901);
    await page.screenshot({ path: testInfo.outputPath('topbar-more-open.png') });

    // 菜单项真能开面板：订单面板从底部抽屉出现（窄档几何由 US-17 钉住）。
    await rows.filter({ hasText: /Trade|订单/ }).click();
    const orders = page.locator('.dsh-invest-chart-canvas .vela-panel.vela-panel-dsh-invest-orders');
    await expect(orders).toBeVisible({ timeout: 15_000 });
    await page.screenshot({ path: testInfo.outputPath('topbar-more-orders.png') });

    // 再收到 660：截图 / 画线工具 / 回放 / 布局也让位给「更多」，顶栏仍不越界。
    await page.setViewportSize({ width: 660, height: 800 });
    await page.waitForTimeout(600);
    const tight = await barFacts(page);
    expect(tight.overflow).toEqual([]);
    const tightMenu = await openMoreMenu(page);
    await expect(tightMenu.locator('.vela-menu-item').filter({ hasText: /Replay|回放/ })).toHaveCount(1);
    await expect(tightMenu.locator('.vela-menu-item').filter({ hasText: /Layout|布局/ })).toHaveCount(1);
    await page.screenshot({ path: testInfo.outputPath('topbar-more-tight.png') });

    // 布局项接到页面自己的布局弹层上。
    await tightMenu.locator('.vela-menu-item').filter({ hasText: /Layout|布局/ }).click();
    await expect(page.locator('.dsh-invest-layout-popover')).toBeVisible({ timeout: 10_000 });
    await page.keyboard.press('Escape');

    // 手机档（Vela 切 mobile chrome）→ 回到桌面档：动作要重新投影出来。
    await page.setViewportSize({ width: 390, height: 844 });
    await page.waitForTimeout(700);
    await page.setViewportSize({ width: 900, height: 800 });
    await page.waitForTimeout(700);
    const revived = await barFacts(page);
    expect(revived.moreVisible).toBe(true);
    expect(revived.overflow).toEqual([]);

    // 回到宽档：面板开关回来，「更多」退场。
    await page.setViewportSize({ width: 1440, height: 900 });
    await page.waitForTimeout(600);
    const back = await barFacts(page);
    expect(back.panelsVisible).toBe(true);
    expect(back.moreVisible).toBe(false);
    expect(back.overflow).toEqual([]);

    const exit = page.getByRole('button', { name: /^(Exit fullscreen|退出全屏)$/ }).first();
    if (await exit.isVisible().catch(() => false)) {
      await exit.click();
      await page.waitForTimeout(400);
    }
  });
});
