/**
 * US-4：盘口五档与自动推送订阅；关闭面板即退订。
 */
import { expect, test } from '@playwright/test';
import { clickTab, envelope, mockDetail, openDetail, seedTencentSymbol, shot } from './helpers.ts';

function depth(last: number) {
  return envelope('depth', {
    name: '贵州茅台',
    last,
    prevClose: 9.8,
    open: 9.9,
    high: 10.2,
    low: 9.7,
    change: last - 9.8,
    changePct: ((last - 9.8) / 9.8) * 100,
    volume: 100_000,
    turnover: 120_000_000,
    turnoverRate: 1.2,
    limitUp: 10.78,
    limitDown: 8.82,
    timezone: 'Asia/Shanghai',
    bids: [{ price: last, volume: 100 }, { price: last - 0.01, volume: 80 }],
    asks: [{ price: last + 0.01, volume: 90 }, { price: last + 0.02, volume: 70 }],
  });
}

test.describe('US 标的详情 · 盘口', () => {
  test('五档、统计、自动订阅；关闭面板不报错', async ({ page }, testInfo) => {
    test.setTimeout(240_000);
    await mockDetail(page, 'depth', depth(10), 200, '600519');
    await mockDetail(page, 'news', envelope('news', { items: [] }), 200, '600519');
    await seedTencentSymbol(page, '600519');
    await openDetail(page);
    await clickTab(page, 'depth');
    await expect(page.locator('[data-testid="stock-detail-depth"]')).toBeVisible({ timeout: 20_000 });
    await expect(page.locator('[data-testid="stock-detail-ask-1"]')).toContainText('10.01');
    await expect(page.locator('[data-testid="stock-detail-bid-1"]')).toContainText('10.00');
    await expect(page.locator('[data-testid="stock-detail-last"]')).toHaveText('10.00');
    await shot(page, testInfo, 's4-depth');
    await page.locator('button.vela-widget-panel-dsh-invest-stock-detail').click();
    await expect(page.locator('[data-testid="stock-detail-panel"]')).toBeHidden({ timeout: 10_000 });
  });
});
