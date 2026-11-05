/**
 * US-3：简况 15 段、默认展开前 3 段、全部展开/收起、warning + 重试。
 */
import { expect, test } from '@playwright/test';
import { clickTab, envelope, mockDetail, openDetail, seedTencentSymbol, shot } from './helpers.ts';

test.describe('US 标的详情 · 简况', () => {
  test('15 段、折叠、全部展开、warning', async ({ page }, testInfo) => {
    test.setTimeout(240_000);
    await seedTencentSymbol(page, '600519');
    const sections = Array.from({ length: 15 }, (_, index) => ({
      id: `s${index + 1}`,
      title: `第${index + 1}段`,
      kind: 'facts',
      facts: [{ label: '字段', value: `值${index + 1}` }],
    }));
    await mockDetail(page, 'news', envelope('news', { items: [] }));
    await mockDetail(page, 'profile', envelope('profile', {
      title: '贵州茅台',
      subtitle: '600519 · 白酒',
      sections,
      warnings: ['财务暂时读取失败'],
    }));
    await openDetail(page);
    await clickTab(page, 'profile');
    await expect(page.locator('[data-testid="stock-detail-profile"]')).toBeVisible({ timeout: 20_000 });
    await expect(page.locator('[data-testid^="stock-detail-section-s"]')).toHaveCount(15);
    await expect(page.locator('[data-testid="stock-detail-section-s1"]')).toHaveAttribute('data-open', '1');
    await expect(page.locator('[data-testid="stock-detail-section-s4"]')).toHaveAttribute('data-open', '0');
    await expect(page.locator('[data-testid="stock-detail-warning"]')).toContainText('财务暂时读取失败');
    await shot(page, testInfo, 's3-profile');
    await page.locator('[data-testid="stock-detail-expand-all"]').click();
    await expect(page.locator('[data-testid="stock-detail-section-s15"]')).toHaveAttribute('data-open', '1');
    await shot(page, testInfo, 's3-profile-expanded');
    await page.locator('[data-testid="stock-detail-warning"] [data-testid="stock-detail-retry"]').click();
    await expect(page.locator('[data-testid="stock-detail-profile"]')).toBeVisible({ timeout: 20_000 });
    await shot(page, testInfo, 's3-profile-warning');
  });
});
