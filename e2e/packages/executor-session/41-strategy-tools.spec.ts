import { expect, test } from '@playwright/test';
import { openStrategyList } from '../../support/trading.ts';
import { shot } from '../../support/shot.ts';

test.describe('US-94 策略表工具栏', () => {
  test.use({ hasTouch: true });

  test('筛选单选、列设置多选，缩窄后保留搜索与焦点', async ({ page }, testInfo) => {
    await openStrategyList(page);
    const list = page.locator('.dsh-invest-strategy-list');
    const search = list.getByRole('textbox');
    await search.fill('portfolio');
    await page.setViewportSize({ width: 390, height: 844 });
    await expect(search).toBeFocused();
    await expect(search).toHaveCSS('font-size', '16px');
    const range = page.getByTestId('trading-range');
    await range.click();
    await page.getByRole('menuitem', { name: /7/ }).click();
    await expect(range).toContainText('7');
    await expect(range).toHaveAttribute('aria-expanded', 'false');
    const columns = page.getByTestId('trading-columns');
    await columns.click();
    const sources = page.getByTestId('trading-column-sources');
    await sources.click();
    await expect(columns).toHaveAttribute('aria-expanded', 'true');
    await expect(list.locator('th[data-col="sources"]')).toHaveCount(0);
    await sources.click();
    await expect(list.locator('th[data-col="sources"]')).toHaveCount(1);
    await page.keyboard.press('Escape');
    await expect(columns).toBeFocused();
    await expect(columns).toHaveAttribute('aria-expanded', 'false');
    await page.setViewportSize({ width: 320, height: 568 });
    await expect(search).toHaveValue('portfolio');
    const filter = page.getByTestId('trading-filter');
    await filter.click();
    const option = page.getByRole('menuitem', { name: /Running|运行中/i });
    await expect(option).toBeInViewport();
    await shot(page, testInfo, 'strategy-filter-320');
    await search.click();
    await expect(filter).toHaveAttribute('aria-expanded', 'false');
  });
});
