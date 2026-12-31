import { expect, test } from '@playwright/test';
import { routeDataset } from '../../support/dataset-fixture.ts';
import { openMarket, openMarketTab } from '../../support/market.ts';
import { useChinese, restorePreferences } from '../../support/watchlist.ts';

test('全球页跨资产展开与全球指数报价详情', async ({ page }, info) => {
  const quote = (id: string, price: number, previousClose: number) => ({
    id, price, previousClose, change: price - previousClose, changePct: (price / previousClose - 1) * 100,
    marketTime: '2026-12-30',
  });
  const fixtures: Record<string, unknown> = {
    'market:cross-asset:vix': quote('vix', 18.23, 17.80),
    'market:cross-asset:us10y': quote('us10y', 4.12, 4.09),
    'market:cross-asset:dxy': quote('dxy', 99.12, 98.90),
    'market:cross-asset:wti': quote('wti', 68.40, 69.10),
    'market:cross-asset:brent': quote('brent', 72.30, 72.90),
    'market:cross-asset:gold': quote('gold', 3795.42, 3796.60),
    'market:world-indices': { quotes: [], unavailable: [] },
    'market:world-extra': { quotes: [{ ...quote('kospi', 3071.80, 3000),
      open: 3005, high: 3080, low: 2999 }], unavailable: [] },
    'market:hk-quotes': { quotes: [], unavailable: [] },
  };
  await routeDataset(page, id => fixtures[id]);
  await openMarket(page);
  await useChinese(page);
  try {
    const panel = await openMarketTab(page, 'global');
    const strip = panel.locator('[data-section="cross-asset"]');
    for (const width of [1440, 390]) {
      await page.emulateMedia({ colorScheme: width === 390 ? 'dark' : 'light' });
      await page.setViewportSize({ width, height: 900 });
      await page.mouse.move(1, 1);
      await expect(strip.locator('[data-asset=us10y]')).toContainText('+3 基点');
      await expect(strip.locator('[data-asset=gold]')).toContainText('3,795.42');
      await expect(strip.locator('button[data-asset]:enabled')).toHaveCount(6);
      expect(await strip.locator('[data-asset]').evaluateAll(cells =>
        cells.every(el => el.scrollWidth <= el.clientWidth + 1))).toBe(true);
      await strip.screenshot({ path: info.outputPath('assets-' + width + '.png') });
      const gold = strip.locator('[data-asset=gold]');
      await gold.press('Enter');
      await expect(strip).toContainText('3,796.60');
      await expect(strip).toContainText('2026-12-30');
      await strip.screenshot({ path: info.outputPath('expanded-' + width + '.png') });
      await gold.click();
      await expect(strip).not.toContainText('3,796.60');
    }
    await panel.locator('[data-quote-id="kospi"]').click();
    const detail = page.getByTestId('market-world-quote').last();
    await expect(detail).toContainText('3,071.8');
    await expect(detail).toContainText('3,080');
    await page.getByTestId('instrument-detail-back').last().click();
    await panel.locator('[data-section="world-heat"]').getByRole('button', { name: /韩国综合/ }).click();
    await expect(detail).toContainText('3,071.8');
    await page.getByTestId('instrument-detail-back').last().click();
  } finally {
    await page.setViewportSize({ width: 1440, height: 900 });
    await restorePreferences(page, { languageOnly: true });
  }
});
