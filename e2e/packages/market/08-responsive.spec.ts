import { expect, test } from '@playwright/test';
import { openMarket, openMarketTab } from '../../support/market.ts';

test('切换行情分类和容器宽度，报价与榜单保持可读和可操作', async ({ page }, testInfo) => {
  test.setTimeout(210_000);
  const root = await openMarket(page);
  await page.getByRole('button', { name: /^(Fullscreen|全屏)$/u }).first().click();
  const categories = await root.locator('[role="tab"][data-category]').evaluateAll(tabs =>
    tabs.map(tab => tab.getAttribute('data-category')!));
  expect(categories).toContain('global');
  for (const category of categories) {
    await page.setViewportSize({ width: 1440, height: 940 });
    const panel = await openMarketTab(page, category);
    await expect(panel.locator('.dsh-invest-market-page').first()).toBeVisible();
    await page.mouse.move(240, 100);
    if (category === 'options') {
      await panel.locator('[data-segment="chain"]').click();
      await expect(panel.locator('[data-section="option-chain"]')).toBeVisible();
    }
    // 只等到本轮布局有可见内容。未配置和上游错误也需要验证窄栏几何。
    await expect(panel.locator('.dsh-invest-market-section, .dsh-invest-market-categories, .dsh-invest-market-empty-card').first()).toBeVisible();
    if (category === 'options') {
      await expect(panel.locator('[data-section="option-chain"] .dsh-invest-market-loading')).toHaveCount(0, { timeout: 45000 });
    } else if (['hk', 'us', 'gold', 'futures'].includes(category)) {
      await expect(panel.locator('[data-section="quotes"] .dsh-invest-market-loading')).toHaveCount(0, { timeout: 30000 });
    }
    const details = panel.locator('.dsh-invest-market-board-info button').first();
    if (await details.isVisible()) {
      await details.click();
      await expect(details).toHaveAttribute('aria-pressed', 'true');
    }
    const sides = panel.locator('.dsh-invest-market-chain summary');
    if (await sides.count() > 0) {
      await sides.first().click();
      await expect(panel.locator('.dsh-invest-market-chain details[open]')).toHaveCount(1);
    }
    for (const width of [1440, 820, 390]) {
      await page.emulateMedia({ colorScheme: width === 820 ? 'dark' : 'light' });
      await page.setViewportSize({ width, height: 940 });
      await expect.poll(() => root.evaluate(el => el.clientWidth)).toBeLessThanOrEqual(width);
      await page.waitForTimeout(320);
      if (category === 'options' && await sides.count() > 0) {
        const axisOffset = await panel.locator('.dsh-invest-market-chain').evaluate(table => {
          const [call, , put] = table.querySelectorAll('thead th');
          return Math.abs(call!.clientWidth - put!.clientWidth);
        });
        expect(axisOffset).toBeLessThanOrEqual(1);
      }
      const overflow = await panel.evaluate(node => {
        const checks = [node, ...node.querySelectorAll('.dsh-invest-market-quote-price, .dsh-invest-market-primary, .dsh-invest-market-segment, .dsh-invest-market-stat-value')];
        return checks.filter(el => el.clientWidth > 0 && el.scrollWidth > el.clientWidth + 1)
          .map(el => [el.className, el.clientWidth, el.scrollWidth]);
      });
      await page.screenshot({ path: testInfo.outputPath(category + '-' + width + '.png') });
      expect.soft(overflow, category + ' ' + width).toEqual([]);
    }
    if (category === 'all') {
      await panel.getByRole('searchbox').fill('crypto');
      await expect(panel.locator('.dsh-invest-market-category-row')).toHaveCount(1);
      await expect(panel.locator('.dsh-invest-market-category-row')).toHaveAttribute('data-category', 'crypto');
    }
    const buttons = panel.locator('.dsh-invest-market-rankings .dsh-invest-market-segment');
    if (await buttons.count() > 1) {
      await buttons.last().click();
      await expect(buttons.last()).toHaveAttribute('aria-pressed', 'true');
      await expect(panel.locator('.dsh-invest-market-rankings > .dsh-invest-market-module:visible')).toHaveCount(1);
    }
  }
});
