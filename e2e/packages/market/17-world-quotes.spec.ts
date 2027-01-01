import { expect, test } from '@playwright/test';
import { routeDataset } from '../../support/dataset-fixture.ts';
import { openMarket, openMarketTab } from '../../support/market.ts';
import { useChinese, restorePreferences } from '../../support/watchlist.ts';

test('全球页跨资产直达图表、交易时钟与紧凑的指数热力图', async ({ page }, info) => {
  const quote = (id: string, price: number, previousClose: number) => ({
    id, price, previousClose, change: price - previousClose, changePct: (price / previousClose - 1) * 100,
    marketTime: '2026-12-30',
  });
  const indices = (ids: string[], changes: number[]) => ids.map((id, i) => quote(id, 10000 + 100 * changes[i]!, 10000));
  const hours = (timezone: string, ...ranges: string[]) => ({
    timezone, sessions: ranges.map(range => ({ open: range.slice(0, 5), close: range.slice(-5) })),
  });
  const fixtures: Record<string, unknown> = {
    'market:world-hours': [
      hours('Asia/Shanghai', '09:30-11:30', '13:00-15:00'), hours('Asia/Hong_Kong', '09:30-12:00', '13:00-16:00'),
      hours('Asia/Tokyo', '09:00-11:30', '12:30-15:30'), hours('Europe/London', '08:00-16:30'),
      hours('America/New_York', '09:30-16:00'),
    ],
    'market:cross-asset:vix': quote('vix', 18.23, 17.80),
    'market:cross-asset:us10y': quote('us10y', 4.12, 4.09),
    'market:cross-asset:dxy': quote('dxy', 99.12, 98.90),
    'market:cross-asset:wti': quote('wti', 68.40, 69.10),
    'market:cross-asset:brent': quote('brent', 72.30, 72.90),
    'market:cross-asset:gold': quote('gold', 3795.42, 3796.60),
    'market:world-indices': { quotes: indices(['hsi', 'hscei', 'nikkei', 'ftse', 'dax', 'cac', 'dji', 'nasdaq', 'sp500'],
      [.22, .28, -.90, .77, .35, -.32, .65, .44, .59]), unavailable: [] },
    'market:world-extra': { quotes: [
      ...indices(['shanghai', 'csi300', 'asx', 'sti', 'stoxx', 'ibex', 'smi', 'ndx', 'tsx', 'ibov'],
        [.76, .89, -.90, -.24, .23, -.24, .61, -1.14, .57, -.74]),
      { ...quote('kospi', 3071.80, 3000), open: 3005, high: 3080, low: 2999 },
    ], unavailable: [] },
    // 区域补充场景也并入热力图；不钉住就会漏进线上报价（TASI 等）。
    'market:regional-indices': { quotes: [], unavailable: [] },
    'market:hk-quotes': { quotes: indices(['hstech'], [.09]), unavailable: [] },
  };
  await page.clock.setFixedTime(new Date('2026-12-30T03:45:00Z'));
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
      const clocks = panel.locator('[data-section="clock"]');
      await clocks.evaluate(el => el.scrollIntoView({ block: 'center' }));
      await expect(clocks.locator('time')).toHaveCount(5);
      await expect(clocks).toContainText('15分后午休');
      await expect(clocks).toContainText('1时15分后复市');
      await expect(clocks).toContainText('2时45分后收盘');
      await clocks.screenshot({ path: info.outputPath('clocks-' + width + '.png') });
      const heat = panel.locator('[data-section="world-heat"]');
      await heat.evaluate(el => el.scrollIntoView({ block: 'center' }));
      await expect(heat.locator('.dsh-invest-market-heat-cell')).toHaveCount(26);
      await expect(heat.locator('[data-region="europe"]')).toContainText('缺 2');
      expect(await heat.locator('.dsh-invest-market-heat-world').evaluate(el => el.clientHeight))
        .toBeLessThanOrEqual(width === 1440 ? 300 : 410);
      await heat.screenshot({ path: info.outputPath('heat-' + width + '.png') });
    }
    await page.clock.setFixedTime(Date.now());
    for (const id of ['gold', 'dxy', 'vix', 'us10y', 'wti', 'brent']) {
      await strip.locator('[data-asset="' + id + '"]').click();
      await expect(page.getByTestId('instrument-detail-chart').last()).toBeVisible();
      const quoteTab = page.getByTestId('market-cross-quote').last();
      await expect(quoteTab).toContainText('2026-12-30');
      if (id === 'gold') await expect(quoteTab).toContainText('3,796.60');
      if (id === 'us10y') {
        await expect(quoteTab).toContainText('+3 基点');
        await expect(quoteTab).toContainText('Cboe TNX');
      }
      await page.getByTestId('instrument-detail-back').last().click();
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
