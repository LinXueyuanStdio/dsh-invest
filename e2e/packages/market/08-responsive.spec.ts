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
    await expect(panel).toBeVisible();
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
    if (category === 'a-share') {
      await expect(panel.locator('[data-section="indices"] .dsh-invest-market-loading')).toHaveCount(0, { timeout: 30000 });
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
      if (category === 'a-share' && width === 390) {
        const indices = panel.locator('.dsh-invest-market-indices');
        if (await indices.isVisible()) {
          expect(await indices.evaluate(node => getComputedStyle(node).gridTemplateColumns.split(' ').length)).toBe(2);
        }
      }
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
      // 只填 Crypto 分类独有的摘要词：全球分类的摘要里也提到 crypto。
      await panel.getByRole('searchbox').fill('market cap');
      await expect(panel.locator('.dsh-invest-market-category-row')).toHaveCount(1);
      await expect(panel.locator('.dsh-invest-market-category-row')).toHaveAttribute('data-category', 'crypto');
    }
    const buttons = panel.locator('.dsh-invest-market-rankings .dsh-invest-market-segment');
    if (await buttons.count() > 1) {
      await buttons.last().click();
      await expect(buttons.last()).toHaveAttribute('aria-pressed', 'true');
      const visible = panel.locator('.dsh-invest-market-rankings > .dsh-invest-market-module-grid > .dsh-invest-market-module:visible');
      await expect(visible).toHaveCount(1);
      await expect(visible).toHaveAttribute('data-current', 'true');
    }
  }
});

test('A 股分段卡片按容器宽度重排，加载和切换后各卡不重叠', async ({ page }, testInfo) => {
  test.setTimeout(150_000);
  await openMarket(page);
  await page.getByRole('button', { name: /^(Fullscreen|全屏)$/u }).first().click();
  const panel = await openMarketTab(page, 'a-share');
  for (const segment of ['market', 'stocks', 'sectors', 'lhb', 'review', 'ipo']) {
    const button = panel.locator('[data-segment="' + segment + '"]').first();
    await button.click();
    await expect(button).toHaveAttribute('aria-pressed', 'true');
    const grid = panel.locator('.dsh-invest-market-page > .dsh-invest-market-module-grid[data-measured="true"]');
    const tiled = ['market', 'stocks', 'sectors'].includes(segment);
    if (tiled) await expect(grid).toBeVisible();
    for (const [width, columns] of [[390, 1], [820, 2], [1080, 3], [1440, 4], [1920, 5]] as const) {
      await page.setViewportSize({ width, height: 1000 });
      if (tiled) {
        await expect.poll(() => grid.evaluate(node => {
          const boxes = [...node.querySelectorAll(':scope > .dsh-invest-market-module > .dsh-invest-market-section')].map(el => el.getBoundingClientRect());
          const gridBox = node.getBoundingClientRect();
          const collisions = boxes.length === 0 || boxes.some((a, i) => a.bottom > gridBox.bottom + 1 || boxes.slice(i + 1).some(b =>
            a.left < b.right && b.left < a.right && a.top < b.bottom && b.top < a.bottom));
          // 热点双榜在五列下跨两格，单榜和单指标仍各占一格。
          const smallCards = [...node.querySelectorAll(
            '[data-section="sentiment"], [data-section="limit-review"], [data-section="valuation"], ' +
            '[data-section="margin"], [data-section="hot-sectors"], [data-section="lhb"], [data-section="limit-up"]',
          )];
          return {
            columns: getComputedStyle(node).gridTemplateColumns.split(' ').length,
            collisions,
            compact: smallCards.length > 0 && smallCards.every(el => el.clientWidth < 450),
          };
        })).toEqual({ columns, collisions: false, compact: true });
      }
      await expect.poll(() => panel.evaluate(node => node.scrollWidth - node.clientWidth)).toBeLessThanOrEqual(1);
      if (width === 1440) await page.screenshot({ path: testInfo.outputPath('a-share-' + segment + '.png') });
    }
  }
});
