import { expect, test } from '@playwright/test';
import { routeDataset } from '../../support/dataset-fixture.ts';
import { restorePreferences, useChinese } from '../../support/watchlist.ts';
import { openMarket, openMarketTab } from '../../support/market.ts';

test('A 股大盘切换资金、情绪、股指期货、利率、估值与国债', async ({ page }, info) => {
  test.setTimeout(100_000);
  const points = Array.from({ length: 61 }, (_, i) => ({
    date: new Date(Date.UTC(2026, 9, 31 + i)).toISOString().slice(0, 10),
    close: 3400 + i + 21 * Math.sin(i / 3) + 6 * Math.cos(i * 3),
  }));
  await routeDataset(page, (id, { symbol, tickers, index, history }) => {
    if (id === 'market:index-closes') return { series: (tickers as string[]).map(ticker => ({ ticker, points })) };
    if (id === 'market:index-valuation') return { market: 'cn', index, peTtm: 14, pb: 1.62,
      history: history ? points.map(p => ({ date: p.date, peTtm: p.close / 210, pb: p.close / 2000 })) : undefined };
    if (id === 'market:futures-closes') return { symbol, points: points.map((p, i) => ({
      ...p, close: (symbol === 't' || symbol === 'ts' ? 108 : 13000) * (1 + Math.sin(i / 9) / 100),
    })) };
    if (id === 'market:repo-fixing') return { kind: 'FR', rows: points.map(p =>
      ({ date: p.date, r001: p.close / 2000, r007: p.close / 1800 })) };
    if (id === 'market:usd-cny-reference') return { symbol: 'USDCNY', points: points.map(p => ({ ...p, close: p.close / 500 })) };
    if (id === 'market:etf-flow') return { daily: { dates: points.map(p => p.date), total: points.map(p => p.close - 3440),
      coverage: points.map(() => 452), szCount: points.map(() => 120), prices: { sh000001: points.map(p => p.close) } } };
    if (id === 'market:northbound-turnover') return { date: '2026-12-30', markets: [
      { market: 'SSE Northbound', turnover: 12e9 }, { market: 'SZSE Northbound', turnover: 8e9 },
    ] };
  });
  await openMarket(page);
  await useChinese(page);
  try {
    await page.locator('[data-sidebar-right-mode="fullscreen"]').first().click();
    const panel = await openMarketTab(page, 'a-share');
    const card = (kind: string) => panel.locator('[data-section="' + kind + '"]');
    for (const width of [1440, 390]) {
      await page.emulateMedia({ colorScheme: width === 390 ? 'dark' : 'light' });
      await page.setViewportSize({ width, height: 880 });
      await page.mouse.move(width - 24, 96);
      await expect(page.locator('[data-nav-autohide="true"][data-nav-revealed="true"]')).toHaveCount(0);
      for (const kind of ['flows', 'mood', 'linkage', 'money', 'valuation', 'bonds']) {
        const section = card(kind);
        await section.scrollIntoViewIfNeeded();
        if (kind === 'valuation') await section.getByText('上证指数', { exact: true }).click();
        await expect(section.getByRole('slider')).toBeVisible();
        await expect.poll(() => section.evaluate(el => el.scrollWidth - el.clientWidth)).toBeLessThanOrEqual(1);
        if (kind === 'mood' || kind === 'valuation') {
          await section.screenshot({ path: info.outputPath(kind + '-' + width + '.png'), animations: 'disabled' });
        }
        if (kind === 'mood') {
          await section.evaluate(el => el.scrollIntoView({ block: 'center' }));
          await page.screenshot({ path: info.outputPath('signals-' + width + '.png'), animations: 'disabled' });
        }
      }
    }
    await card('flows').getByText('北向成交', { exact: true }).click();
    await expect(card('flows')).toContainText('200.00 亿');
    await card('mood').getByText('创成长', { exact: true }).click();
    await card('mood').getByRole('slider').press('Home');
    await expect(card('mood').locator('time')).toHaveText(points[14]!.date);
    await card('linkage').getByText('道指期货').click();
    await expect(card('linkage').getByRole('slider')).toHaveAccessibleName('道指期货');
    await card('money').getByText('美元 / 人民币').click();
    await expect(card('money').getByRole('slider')).toHaveAccessibleName('USD/CNY');
    await card('bonds').getByText('收起').click();
    await expect(card('bonds').getByRole('slider')).toHaveCount(0);
  } finally {
    await page.setViewportSize({ width: 1440, height: 940 });
    await restorePreferences(page, { languageOnly: true });
  }
});
