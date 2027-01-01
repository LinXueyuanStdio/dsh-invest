import { expect, test, type Locator } from '@playwright/test';
import { routeDataset } from '../../support/dataset-fixture.ts';
import { marketPanel, openMarket, openMarketTab } from '../../support/market.ts';
import { restorePreferences, useChinese } from '../../support/watchlist.ts';

async function captureCard(card: Locator, path: string) {
  // 窄屏底部有固定导航，贴着视口下边缘截图会遮住末行。
  await card.evaluate(node => node.scrollIntoView({ block: 'center' }));
  await card.screenshot({ path, animations: 'disabled' });
}

async function expectSingleFrame(bodies: Locator) {
  await expect(bodies.first()).toBeVisible();
  const issues = await bodies.evaluateAll(nodes => nodes.flatMap(node => {
    const style = getComputedStyle(node);
    const section = node.closest('[data-section]')!;
    const header = section.querySelector('.dsh-invest-market-section-head')!;
    const aligned = Math.abs(header.getBoundingClientRect().left - node.getBoundingClientRect().left) <= 1;
    const overflow = node.scrollWidth - node.clientWidth;
    const flat = style.borderWidth === '0px' && style.padding === '0px' && style.backgroundColor === 'rgba(0, 0, 0, 0)';
    const framed = getComputedStyle(section).borderTopWidth !== '0px';
    return aligned && overflow <= 1 && flat && framed ? []
      : [{ section: section.getAttribute('data-section'), aligned, overflow, flat, framed }];
  }));
  expect(issues).toEqual([]);
}

test('全球与 ETF 卡片只保留分区外框，正文与标题对齐', async ({ page }, info) => {
  const date = new Date(Date.now() + 8 * 3_600_000).toISOString().slice(0, 10);
  const quotes = (ids: string[]) => ({
    quotes: ids.map((id, i) => ({ id, price: 12345 + i, changePct: 2.5 - i })), unavailable: [],
  });
  const funds = [
    { code: '510300', name: '沪深300ETF华泰柏瑞', price: 4.018, changePct: -1.03, amount: 1200000000, market: 1 },
    { code: '159919', name: '沪深300ETF嘉实', price: 4.191, changePct: 0.24, amount: 860000000, market: 0 },
  ];
  await routeDataset(page, (id, params) => {
    if (id === 'market:world-indices') return quotes(['hsi', 'nikkei', 'dji', 'dax', 'sp500', 'nasdaq']);
    if (id === 'market:world-extra' || id === 'market:regional-indices') return quotes([]);
    if (id === 'market:hk-quotes') return quotes(['00700', '09988', '00939', '01810']);
    if (id === 'market:us-quotes') return quotes(['aapl', 'msft', 'nvda', 'tsla']);
    if (id === 'market:breadth') return { rising: 2671, falling: 2140, flat: 85 };
    if (id === 'calendar:macro') return { rows: [
      { date, time: '10:00', country: '中国', event: '全国居民消费价格指数同比变化', actual: '1.3%', previous: '1.2%' },
    ] };
    if (id === 'market:etf-ranking') return { rows: params.sort === 'gainers' ? [...funds].reverse() : funds };
    if (id === 'instrument:fund-profile') return { ticker: params.ticker, inceptionDate: '2020-01-01' };
    if (id === 'instrument:fund-net-value') return { rows: [{ date, netValue: 4.018 }] };
    return undefined;
  });
  await openMarket(page);
  await useChinese(page);
  try {
    await page.getByRole('button', { name: /^(Fullscreen|全屏)$/u }).first().click();
    const global = marketPanel(page, 'global');
    for (const width of [1440, 390]) {
      await page.setViewportSize({ width, height: 940 });
      await page.emulateMedia({ colorScheme: width === 390 ? 'dark' : 'light' });
      await openMarketTab(page, 'global');
      await page.mouse.move(width / 2, 90);
      if (width === 1440) await expect(page.locator('[data-nav-autohide="true"]:visible')).toHaveAttribute('data-nav-revealed', 'false');
      for (const [id, selector] of [['rank', '.dsh-invest-market-world-row'], ['events', '.dsh-invest-market-agenda-row'],
        ['breadth', '.dsh-invest-market-advance']] as const) {
        const card = global.locator('[data-section="' + id + '"]');
        await card.scrollIntoViewIfNeeded();
        const row = card.locator(selector).first();
        await expect(row).toBeVisible();
        if (id === 'events') {
          await row.click();
          await expect(row).toHaveAttribute('aria-expanded', 'true');
          await expect(row).toContainText('全国居民消费价格指数');
        }
        await captureCard(card, info.outputPath(id + '-' + width + '.png'));
        if (id === 'events') await row.click();
      }
      await expectSingleFrame(global.locator('.dsh-invest-market-world-panel'));
      const etf = await openMarketTab(page, 'etf');
      await page.mouse.move(width / 2, 90);
      const bodies = etf.locator('.dsh-invest-market-etf-board, .dsh-invest-market-etf-profiles');
      await expect(bodies).toHaveCount(2);
      await expect(etf.locator('.dsh-invest-market-etf-row').first()).toContainText('沪深300');
      await expectSingleFrame(bodies);
      for (const id of ['etf', 'etf-profiles']) {
        await captureCard(etf.locator('[data-section="' + id + '"]'), info.outputPath(id + '-' + width + '.png'));
      }
    }
  } finally {
    await page.setViewportSize({ width: 1440, height: 940 });
    await restorePreferences(page, { languageOnly: true });
  }
});
