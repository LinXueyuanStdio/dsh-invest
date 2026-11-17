/**
 * US-7：窄面板（560px 宽）无横向滚动。
 */
import { expect, test } from '@playwright/test';
import { envelope, mockDetail, openDetail, seedTencentSymbol, shot } from './helpers.ts';

test.describe('US 标的详情 · 窄面板', () => {
  test('560px 下仍可读、无横向滚动', async ({ page }, testInfo) => {
    test.setTimeout(240_000);
    await page.setViewportSize({ width: 560, height: 900 });
    await mockDetail(page, 'news', envelope('news', { items: [{ id: 'n1', title: '窄面板资讯', source: '东财', publishedAt: Date.now() }] }));
    await seedTencentSymbol(page, '600519');
    await openDetail(page);
    await expect(page.locator('[data-testid="stock-detail-panel"]')).toBeVisible();
    const overflow = await page.evaluate(() => {
      const panel = document.querySelector('[data-testid="stock-detail-panel"]') as HTMLElement | null;
      const scroll = panel?.querySelector('.dsh-invest-instrument-dock-body, .dsh-invest-detail-scroll') as HTMLElement | null;
      return document.documentElement.scrollWidth > window.innerWidth
        || (panel !== null && panel.scrollWidth > panel.clientWidth + 1)
        || (scroll !== null && scroll.scrollWidth > scroll.clientWidth + 1);
    });
    expect(overflow).toBe(false);
    await shot(page, testInfo, 's7-narrow');
  });
});
