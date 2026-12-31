import { expect, test } from '@playwright/test';
import { routeDataset } from '../../support/dataset-fixture.ts';
import { openMarket, openMarketTab } from '../../support/market.ts';
import { useChinese, restorePreferences } from '../../support/watchlist.ts';

function board(ids: string[], changes: number[]) {
  return {
    unavailable: [],
    quotes: ids.map((id, i) => ({
      id, ticker: id, price: 100 + i, low: 99, high: 110, open: 100,
      previousClose: (100 + i) / (1 + changes[i]! / 100),
      change: (100 + i) * changes[i]! / (100 + changes[i]!), changePct: changes[i],
    })),
  };
}

test('行情对比卡按市场展示，分组筛选与日内区间在窄栏仍可操作', async ({ page }, info) => {
  const rows = ['09:35', '10:20', '10:55', '14:30'].map((time, i) => ({
    ticker: '60000' + i, name: ['浦发银行', '示例股份', '示例科技', '示例铜业'][i],
    time, price: 11, changePct: 10 - i * 3, mainNet: (3 - i * 2) * 1e8,
  }));
  const fixtures: Record<string, unknown> = {
    'market:world-indices': board(['hsi', 'hscei', 'nikkei', 'ftse', 'dax', 'cac', 'dji', 'nasdaq', 'sp500'],
      [.22, .28, -.9, .77, .35, -.32, .45, .65, .59]),
    'market:world-extra': board([], []),
    'market:hk-quotes': board(['hsi', 'hscei', 'hstech', '00700', '09988', '03690', '09999', '09618', '00981'],
      [.22, .28, .08, 1.33, -.56, -.43, -.34, .65, 1.07]),
    'market:us-quotes': board(['dji', 'ixic', 'spx', 'msft', 'nvda', 'tsla', 'pdd', 'baba'],
      [.45, .65, .59, .71, 1.87, -.83, .21, -.32]),
    'market:futures': board(['a50', 'hsiF', 'ym', 'nkF', 'if', 'ic', 'ih', 'im'], [.73, .28, -.4, -.46, 1.21, .58, -.19, .52]),
    'market:world-contracts': board([], []),
    'market:a-share-indices': board(['sse', 'szse', 'chinext', 'star50'], [.15, .69, -.27, 1.12]),
    'market:a-share-limit-up': { rows: rows.map(row => ({ ...row, changePct: 10 })) },
    'market:capital-flow': { rows },
    'market:a-share-movers': { gainers: rows, losers: [], netInflow: [], netOutflow: [], unavailable: [] },
    'market:hotspots': { industry: rows.map((r, i) => ({
      code: 'BK081' + i, name: ['银行', '软件开发', '工业金属', '半导体'][i], changePct: r.changePct, amount: (i + 1) * 2e9,
    })), concept: [], unavailable: [] },
    'market:metals': board(['xau', 'xag', 'gc', 'si', 'au', 'ag'], [1.46, 4.76, 1.45, 5.29, .98, 2.94]),
  };
  await routeDataset(page, id => fixtures[id]);
  await openMarket(page);
  await useChinese(page);
  try {
    for (const width of [1440, 390]) {
      await page.emulateMedia({ colorScheme: width === 390 ? 'dark' : 'light' });
      await page.setViewportSize({ width, height: 900 });
      await page.mouse.move(width - 20, 96);
      for (const [tab, market, expected] of [
        ['global', 'world', '+0.77%'], ['global', 'futures', '+1.21%'], ['hk', 'hk', '+0.22%'],
        ['us', 'us', '+1.87%'], ['gold', 'gold', '-3.30'], ['a-share', 'cn', '+1.12%'],
      ] as const) {
        const panel = await openMarketTab(page, tab);
        const card = panel.locator('[data-market="' + market + '"]');
        await expect(card.locator('.dsh-invest-market-highlight')).toContainText(expected);
        await card.evaluate(el => el.scrollIntoView({ block: 'center', inline: 'nearest' }));
        await expect(card).toBeInViewport();
        expect(await card.evaluate(el => el.scrollWidth - el.clientWidth)).toBeLessThanOrEqual(1);
        await card.screenshot({ path: info.outputPath(market + '-' + width + '.png') });
        if (market === 'hk') {
          const blocks = card.locator('.dsh-invest-market-advances > span');
          await expect(blocks).toHaveCount(9);
          await expect(blocks.first()).toBeVisible();
        }
        if (market === 'world' && width === 390) {
          await card.getByRole('button', { name: /美洲市场/ }).press('Enter');
          await expect(card.locator('.dsh-invest-market-highlight')).toContainText('+0.65%');
          const regions = panel.locator('[data-section="global-indices"] .dsh-invest-market-quote-region');
          await expect(regions).toHaveCount(1);
          await card.getByRole('button', { name: '日内位置' }).click();
          await expect(regions).toHaveCount(3);
          await expect(card).toContainText('81.8%');
          await card.screenshot({ path: info.outputPath('world-range.png') });
        }
        if (market === 'cn') {
          const capture = async (selector: string, name: string) => {
            const summary = panel.locator(selector).first();
            await expect(summary).toBeVisible();
            await summary.evaluate(el => el.scrollIntoView({ block: 'center', inline: 'nearest' }));
            await summary.screenshot({ path: info.outputPath(name + '-' + width + '.png') });
          };
          await expect(panel.locator('.dsh-invest-market-loading')).toHaveCount(0, { timeout: 90_000 });
          await capture('[data-market="flow"]', 'flow');
          await panel.locator('[data-segment="sectors"]').click();
          await capture('[data-market="sectors"]', 'sectors');
          await panel.locator('[data-segment="stocks"]').click();
          await capture('[data-market="clock"]', 'events');
          await capture('.dsh-invest-market-rank-summary', 'rank');
          await panel.locator('[data-segment="market"]').click();
        }
      }
    }
  } finally {
    await page.setViewportSize({ width: 1440, height: 900 });
    await restorePreferences(page, { languageOnly: true });
  }
});
