/**
 * 用户故事：图表页在手机上的 chrome。
 *
 * 轨迹：390×844（触屏）打开图表 → Vela 从 desktop topbar 切成 mobile 底栏 →
 * 打开布局弹层 / 更多抽屉 → 展开底部交易面板 → 再压到 320、横屏 844×390。
 *
 * 断言的是「手机版是不是重新排布」而不是「缩小后还能看」：topbar 必须退场、
 * 底栏入口（布局/回放/更多）必须都在、可点目标 ≥40px、整页没有横向溢出。
 * 桌面回归单独一条：1440 下仍是 topbar + 文字标签。
 *
 * @module e2e/charts/mobile
 */

import { expect, test, type Page } from '@playwright/test';
import { openChartTabs } from './helpers.ts';

interface Rect {
  readonly x: number;
  readonly y: number;
  readonly w: number;
  readonly h: number;
  readonly right: number;
  readonly bottom: number;
}

interface MobileFacts {
  readonly layout: string | null;
  readonly topbar: string | null;
  readonly mobilebar: Rect | null;
  readonly bodyOverflowX: number;
  readonly pageOverflowX: number;
  readonly rootOverflowX: number;
  readonly labelDisplay: string;
  readonly actions: readonly { w: number; h: number }[];
  readonly tabClose: Rect | null;
  readonly mobileItems: readonly { label: string | null; h: number; hidden: boolean }[];
}

/** 读一次手机版布局事实。 */
async function factsOf(page: Page): Promise<MobileFacts> {
  return page.evaluate(() => {
    const rect = (selector: string): Rect | null => {
      const el = document.querySelector(selector);
      if (el === null) return null;
      const box = el.getBoundingClientRect();
      return { x: box.x, y: box.y, w: box.width, h: box.height, right: box.right, bottom: box.bottom };
    };
    const root = document.querySelector('.dsh-invest-chart-root') as HTMLElement | null;
    const vela = document.querySelector('.dsh-invest-chart-canvas .vela-workspace') as HTMLElement | null;
    const topbar = document.querySelector('.vela-widget-topbar') as HTMLElement | null;
    const label = document.querySelector('.dsh-invest-chart-action-label') as HTMLElement | null;
    return {
      layout: vela?.dataset['layout'] ?? null,
      topbar: topbar === null ? null : getComputedStyle(topbar).display,
      mobilebar: rect('.vela-mobilebar'),
      bodyOverflowX: document.body.scrollWidth - document.body.clientWidth,
      pageOverflowX: document.documentElement.scrollWidth - innerWidth,
      rootOverflowX: root === null ? 0 : root.scrollWidth - root.clientWidth,
      labelDisplay: label === null ? '' : getComputedStyle(label).display,
      actions: [...document.querySelectorAll<HTMLElement>(
        '.dsh-invest-chart-watchlist, .dsh-invest-chart-trade, .dsh-invest-chart-settings',
      )].map((el) => {
        const box = el.getBoundingClientRect();
        return { w: box.width, h: box.height };
      }),
      tabClose: rect('.dsh-invest-chart-tab-close'),
      mobileItems: [...document.querySelectorAll<HTMLElement>('.vela-mobilebar .vela-mb-item')].map((el) => {
        const box = el.getBoundingClientRect();
        return { label: el.getAttribute('aria-label'), h: box.height, hidden: el.hidden };
      }),
    };
  });
}

test.describe('图表的手机 chrome', () => {
  test.use({ viewport: { width: 390, height: 844 }, hasTouch: true });

  test('390 下切 Vela mobile 底栏；布局/更多/交易面板都能操作', async ({ page }, testInfo) => {
    test.slow();
    await openChartTabs(page);
    await expect(page.locator('.dsh-invest-chart-canvas .vela-workspace')).toBeVisible({ timeout: 20_000 });
    await expect(page.locator('.vela-mobilebar')).toBeVisible({ timeout: 20_000 });
    await page.waitForTimeout(500);

    const phone = await factsOf(page);
    expect(phone.layout).toBe('mobile');
    expect(phone.topbar).toBe('none');
    expect(phone.mobilebar).not.toBeNull();
    expect(phone.mobilebar!.w).toBeGreaterThan(300);
    expect(phone.bodyOverflowX).toBe(0);
    expect(phone.pageOverflowX).toBe(0);
    expect(phone.rootOverflowX).toBe(0);
    expect(phone.labelDisplay).toBe('none');
    expect(phone.actions).toHaveLength(3);
    for (const action of phone.actions) {
      expect(action.w).toBeGreaterThanOrEqual(40);
      expect(action.h).toBeGreaterThanOrEqual(40);
    }
    expect(phone.tabClose).not.toBeNull();
    expect(phone.tabClose!.w).toBeGreaterThanOrEqual(40);
    expect(phone.tabClose!.h).toBeGreaterThanOrEqual(40);

    // 底栏入口：布局、回放、更多都在；可见项一律 44px 高。
    const bar = page.locator('.vela-mobilebar');
    await expect(bar.getByRole('button', { name: /布局|Layout/ })).toBeVisible();
    await expect(bar.getByRole('button', { name: /回放|Replay/ })).toBeVisible();
    await expect(bar.getByRole('button', { name: /更多|More/ })).toBeVisible();
    for (const item of phone.mobileItems.filter((one) => !one.hidden)) {
      expect(item.h, item.label ?? 'item').toBeGreaterThanOrEqual(44);
    }

    await page.screenshot({ path: testInfo.outputPath('chart-mobile-390.png') });

    // 标签菜单也是图表页的一部分：320 宽也装得下，行高 44 才点得中。
    await page.locator('.dsh-invest-chart-tabs-menu').click();
    const menu = page.locator('.dsh-invest-workspace-popover');
    await expect(menu).toBeVisible({ timeout: 10_000 });
    const menuBox = await menu.boundingBox();
    expect(menuBox).not.toBeNull();
    expect(menuBox!.x).toBeGreaterThanOrEqual(0);
    expect(menuBox!.x + menuBox!.width).toBeLessThanOrEqual(391);
    const menuItemHeights = await menu.locator('.dsh-invest-workspace-item').evaluateAll(
      (nodes) => nodes.map((node) => node.getBoundingClientRect().height),
    );
    expect(menuItemHeights.length).toBeGreaterThan(0);
    for (const height of menuItemHeights) expect(height).toBeGreaterThanOrEqual(44);
    await page.screenshot({ path: testInfo.outputPath('chart-mobile-menu.png') });
    await page.keyboard.press('Escape');
    await expect(menu).toHaveCount(0, { timeout: 10_000 });

    // 布局弹层：手机上没有 topbar 触发点，要贴边且不出视口；再点一次要能关掉。
    const layoutTrigger = bar.getByRole('button', { name: /布局|Layout/ });
    await layoutTrigger.click();
    const popover = page.locator('.dsh-invest-layout-popover');
    await expect(popover).toBeVisible({ timeout: 10_000 });
    const popoverBox = await popover.boundingBox();
    expect(popoverBox).not.toBeNull();
    expect(popoverBox!.x).toBeGreaterThanOrEqual(0);
    expect(popoverBox!.x + popoverBox!.width).toBeLessThanOrEqual(391);
    expect(popoverBox!.y + popoverBox!.height).toBeLessThanOrEqual(845);
    await page.screenshot({ path: testInfo.outputPath('chart-mobile-layout.png') });
    await layoutTrigger.click();
    await expect(popover).toHaveCount(0, { timeout: 10_000 });

    // 更多抽屉：桌面 topbar 的截图/面板/样式入口都搬到这里。
    await bar.getByRole('button', { name: /更多|More/ }).click();
    await expect(page.locator('.vela-md-actions')).toBeVisible({ timeout: 10_000 });
    await expect(page.locator('.vela-md-list')).toBeVisible();
    await page.screenshot({ path: testInfo.outputPath('chart-mobile-more.png') });
    await page.keyboard.press('Escape');

    // 底部交易面板：折叠态给 40px 的页签/按钮让出高度。
    const collapse = page.getByTestId('chart-trading-collapse');
    await collapse.click();
    await expect(page.locator('.dsh-invest-chart-trading')).not.toHaveClass(/is-collapsed/, { timeout: 10_000 });
    const tabHeights = await page.locator('.dsh-invest-chart-trading-tabs button').evaluateAll(
      (nodes) => nodes.map((node) => node.getBoundingClientRect().height),
    );
    expect(tabHeights.length).toBeGreaterThan(0);
    for (const height of tabHeights) expect(height).toBeGreaterThanOrEqual(40);
    await page.screenshot({ path: testInfo.outputPath('chart-mobile-trading.png') });
    await collapse.click();
    await expect(page.locator('.dsh-invest-chart-trading')).toHaveClass(/is-collapsed/, { timeout: 10_000 });

    // 320 回归档：仍不横向溢出，标签仍然让位。
    await page.setViewportSize({ width: 320, height: 568 });
    await page.waitForTimeout(400);
    const small = await factsOf(page);
    expect(small.layout).toBe('mobile');
    expect(small.bodyOverflowX).toBe(0);
    expect(small.pageOverflowX).toBe(0);
    expect(small.rootOverflowX).toBe(0);
    expect(small.labelDisplay).toBe('none');
    await page.screenshot({ path: testInfo.outputPath('chart-mobile-320.png') });

    // 横屏 844×390：底栏还在，但高度不能再被顶部 chrome 吃掉。
    await page.setViewportSize({ width: 844, height: 390 });
    await page.waitForTimeout(400);
    const landscape = await factsOf(page);
    expect(landscape.layout).toBe('mobile');
    expect(landscape.pageOverflowX).toBe(0);
    expect(landscape.mobilebar).not.toBeNull();
    await page.screenshot({ path: testInfo.outputPath('chart-mobile-landscape.png') });

    // 平板 768×1024：仍是 mobile(粗指针 <920)，不能因为变宽就退回溢出 topbar。
    await page.setViewportSize({ width: 768, height: 1024 });
    await page.waitForTimeout(400);
    const tablet = await factsOf(page);
    expect(tablet.layout).toBe('mobile');
    expect(tablet.pageOverflowX).toBe(0);
    expect(tablet.rootOverflowX).toBe(0);
    await page.screenshot({ path: testInfo.outputPath('chart-mobile-tablet.png') });
  });
});

test.describe('图表的桌面回归', () => {
  test.use({ viewport: { width: 1440, height: 900 }, hasTouch: false });

  test('1440 下仍是 topbar + 文字标签，没有被手机档波及', async ({ page }, testInfo) => {
    test.slow();
    await openChartTabs(page);
    await expect(page.locator('.dsh-invest-chart-canvas .vela-workspace')).toBeVisible({ timeout: 20_000 });
    await page.waitForTimeout(500);

    const desktop = await factsOf(page);
    expect(desktop.layout).toBe('desktop');
    expect(desktop.topbar).not.toBe('none');
    expect(desktop.mobilebar).not.toBeNull();
    expect(desktop.mobilebar!.w).toBe(0);
    expect(desktop.labelDisplay).not.toBe('none');
    expect(desktop.bodyOverflowX).toBe(0);
    expect(desktop.pageOverflowX).toBe(0);
    for (const action of desktop.actions) {
      expect(action.h).toBeLessThan(40);
    }

    await page.screenshot({ path: testInfo.outputPath('chart-desktop.png') });
  });
});
