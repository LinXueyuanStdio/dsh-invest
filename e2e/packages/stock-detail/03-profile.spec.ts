/**
 * US-3：简况 15 段、默认展开前 3 段、全部展开/收起、warning + 重试。
 */
import { expect, test } from '@playwright/test';
import { clickTab, envelope, mockDetail, openDetail, seedTencentSymbol, shot } from '../../support/detail.ts';

test.describe('US 标的详情 · 简况', () => {
  test('15 段、折叠、全部展开、warning', async ({ page }, testInfo) => {
    test.setTimeout(240_000);
    const board = { text: '白酒', venue: 'eastmoney.board', ticker: 'BK0896', name: '白酒', template: 'market:board' };
    const sections: Record<string, unknown>[] = Array.from({ length: 15 }, (_, index) => ({
      id: `s${index + 1}`,
      title: `第${index + 1}段`,
      kind: 'facts',
      facts: [{ label: '字段', value: `值${index + 1}` }],
    }));
    sections[0] = {
      id: 'overview', title: '公司概况', kind: 'facts',
      facts: [
        { label: '公司全称', value: '贵州茅台酒股份有限公司' },
        { label: '所属行业', value: '食品饮料-白酒', links: [board] },
        { label: '上市市场', value: '上海证券交易所' },
      ],
    };
    sections[1] = {
      id: 'financials',
      title: '主要财务指标',
      kind: 'table',
      columns: ['报告期', '营业收入', '营收同比', '归母净利润', '净利同比', '扣非净利', 'EPS', 'ROE', '毛利率', '净利率', '资产负债率', '每股经营现金流'],
      rows: [
        ['2026三季报', '1000.00亿', '10%', '500.00亿', '12%', '490.00亿', '10', '20%', '90%', '50%', '10%', '5'],
        ['2026半年报', '670.00亿', '8%', '350.00亿', '9%', '340.00亿', '8', '17%', '86%', '52%', '12%', '4'],
        ['2026一季报', '320.00亿', '7%', '155.00亿', '6%', '144.00亿', '4', '10%', '81%', '48%', '11%', '2'],
        ['2025年报', '800.00亿', '8%', '400.00亿', '9%', '390.00亿', '8', '18%', '89%', '49%', '11%', '4'],
      ],
    };
    sections[2] = {
      id: 'business',
      title: '主营构成',
      kind: 'table',
      columns: ['类型', '项目', '收入', '占比', '毛利率'],
      rows: [['产品', '茅台酒', '900.00亿', '90.00%', '94.00%'], ['产品', '其他', '100.00亿', '10.00%', '80.00%']],
    };
    const fund = '华泰柏瑞沪深300交易型开放式指数证券投资基金';
    sections[4] = {
      id: 'shareholders', title: '股东结构', kind: 'table', columns: ['项目', '值'],
      rows: [[`1 托管行-${fund}`, '123456 / 0.01%']],
      rowLinks: [{ text: fund, venue: 'eastmoney.sh.etf', ticker: '510300', name: fund, template: 'market:etf' }],
    };
    await mockDetail(page, 'news', envelope('news', { items: [] }));
    await mockDetail(page, 'profile', envelope('profile', {
      title: '贵州茅台',
      subtitle: '600519 · 食品饮料-白酒',
      sections,
      warnings: ['财务暂时读取失败'],
    }));
    await seedTencentSymbol(page, '600519');
    await openDetail(page);
    await clickTab(page, 'profile');
    await expect(page.locator('[data-testid="stock-detail-profile"]')).toBeVisible({ timeout: 20_000 });
    await expect(page.locator('section[data-testid^="stock-detail-section-"]')).toHaveCount(15);
    await expect(page.locator('[data-testid="stock-detail-profile-kpis"]')).toBeVisible();
    await expect(page.locator('[data-testid="stock-detail-financial-chart"]')).toBeVisible();
    await expect(page.locator('[data-testid="stock-detail-business-chart"]')).toBeVisible();
    await expect(page.locator('[data-testid="stock-detail-section-overview"]')).toHaveAttribute('data-open', '1');
    await expect(page.locator('[data-testid="stock-detail-section-s4"]')).toHaveAttribute('data-open', '0');
    await expect(page.locator('[data-testid="stock-detail-warning"]')).toContainText('财务暂时读取失败');
    await shot(page, testInfo, 's3-profile');
    const chart = page.getByTestId('stock-detail-financial-chart');
    await chart.getByRole('button', { name: /2025年报/ }).click();
    await expect(page.getByTestId('stock-detail-profile-kpis')).toContainText('800.00亿');
    await chart.getByRole('button', { name: /2026三季报/ }).click();
    await expect(page.getByTestId('stock-detail-profile-kpis')).toContainText('1000.00亿');
    await page.getByRole('button', { name: /^(Fullscreen|全屏)$/ }).first().click();
    const profile = page.getByTestId('stock-detail-profile');
    await expect.poll(async () => (await profile.boundingBox())?.width).toBeLessThan(400);
    await profile.evaluate((el) => el.scrollIntoView({ block: 'start' }));
    await shot(page, testInfo, 's3-profile-column');
    await page.evaluate(() => document.body.setAttribute('data-ds-dark-theme', ''));
    await page.getByTestId('stock-detail-business-chart').scrollIntoViewIfNeeded();
    await shot(page, testInfo, 's3-profile-business-dark');
    await page.setViewportSize({ width: 390, height: 844 });
    await page.waitForTimeout(800); // 宿主从桌面分栏过渡到手机抽屉。
    await page.getByTestId('stock-detail-profile-kpis').scrollIntoViewIfNeeded();
    await expect.poll(async () => profile.evaluate((el) => el.scrollWidth - el.clientWidth)).toBe(0);
    await shot(page, testInfo, 's3-profile-mobile-dark');
    await page.getByTestId('stock-detail-section-shareholders').getByTestId('stock-detail-section-toggle').click();
    const holder = page.getByRole('button', { name: fund });
    await holder.scrollIntoViewIfNeeded();
    await shot(page, testInfo, 's3-profile-holder');
    await holder.click();
    const fundPage = page.locator('[data-testid="instrument-detail-page"][data-variant="page"]').last();
    await expect(fundPage.getByTestId('instrument-detail-identity').first()).toContainText('510300');
    await fundPage.getByTestId('instrument-detail-back').first().click();
    await expect(profile).toBeVisible();
    await page.evaluate(() => document.body.removeAttribute('data-ds-dark-theme'));
    await page.setViewportSize({ width: 1440, height: 900 });
    await page.getByRole('button', { name: /^(Exit fullscreen|退出全屏)$/ }).first().click();
    await page.locator('[data-testid="stock-detail-expand-all"]').click();
    await expect(page.locator('[data-testid="stock-detail-section-s15"]')).toHaveAttribute('data-open', '1');
    await shot(page, testInfo, 's3-profile-expanded');
    await page.locator('[data-testid="stock-detail-warning"] [data-testid="stock-detail-retry"]').click();
    await expect(page.locator('[data-testid="stock-detail-profile"]')).toBeVisible({ timeout: 20_000 });
    await shot(page, testInfo, 's3-profile-warning');
    const industry = page.getByTestId('stock-detail-section-overview').getByRole('button', { name: '白酒' });
    await industry.focus();
    await page.keyboard.press('Enter');
    const detail = page.locator('[data-testid="instrument-detail-page"][data-variant="page"]').last();
    await expect(detail.getByTestId('instrument-detail-identity').first()).toContainText('BK0896');
    await expect(detail).toHaveAttribute('data-template', 'market:board');
    await detail.getByTestId('instrument-detail-back').first().click();
    await expect(industry).toBeVisible();
  });
});
