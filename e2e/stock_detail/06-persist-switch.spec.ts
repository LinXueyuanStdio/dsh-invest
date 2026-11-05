/**
 * US-6：tab 持久化到 chart.json；切标的后仍是简况。
 */
import { expect, test } from '@playwright/test';
import { clickTab, envelope, mockDetail, openDetail, readChartState, seedTencentSymbol, shot } from './helpers.ts';

test.describe('US 标的详情 · 持久化与切标的', () => {
  test('简况 → reload 仍简况；切 000001 后仍简况', async ({ page }, testInfo) => {
    test.setTimeout(300_000);
    const profile = envelope('profile', {
      title: '贵州茅台',
      sections: [{ id: 'overview', title: '公司概况', kind: 'facts', facts: [{ label: '公司全称', value: '贵州茅台酒股份有限公司' }] }],
    });
    await mockDetail(page, 'news', envelope('news', { items: [] }));
    await mockDetail(page, 'profile', profile);
    await seedTencentSymbol(page, '600519');
    await openDetail(page);
    await clickTab(page, 'profile');
    await page.waitForTimeout(1_000);
    const state = await readChartState(page);
    expect(state.activeTab).toBe('profile');
    await shot(page, testInfo, 's6-persist');

    await page.reload({ waitUntil: 'domcontentloaded' });
    await openDetail(page);
    await expect(page.locator('[data-testid="stock-detail-panel"]')).toHaveAttribute('data-tab', 'profile', { timeout: 20_000 });
    await shot(page, testInfo, 's6-reload');

    await seedTencentSymbol(page, '000001');
    await openDetail(page);
    await expect(page.locator('[data-testid="stock-detail-panel"]')).toHaveAttribute('data-ticker', '000001', { timeout: 20_000 });
    await expect(page.locator('[data-testid="stock-detail-panel"]')).toHaveAttribute('data-tab', 'profile');
    await shot(page, testInfo, 's6-switch');
  });
});
