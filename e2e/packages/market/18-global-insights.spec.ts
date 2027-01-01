import { expect, test } from '@playwright/test';
import { readSceneSnapshot } from '../../support/dataset-fixture.ts';
import { marketPanel, openMarket, openMarketTab } from '../../support/market.ts';
import { useChinese, restorePreferences } from '../../support/watchlist.ts';

test('全球分析卡片真实供数、周期切换、详情和财经日历', async ({ page }, info) => {
  test.skip(process.env.DSH_E2E_MARKET_LIVE !== '1', '需要 DSH_E2E_MARKET_LIVE=1');
  test.setTimeout(150000);
  const frames = new Map<string, string>();
  const failed: string[] = [];
  const expected = [
    'market:world-sectors', 'market:breadth', 'market:world-macro', 'market:metal-stock', 'market:metal-positions', 'market:company-earnings',
    'market:world-returns', 'market:us-quotes', 'market:policy-rates', 'market:us-overnight',
    'market:shibor', 'market:gold-positions', 'market:cross-border', 'market:csi-valuation',
    'market:index-valuation', 'instrument:constituent-quotes', 'calendar:macro',
  ];
  page.on('websocket', socket => {
    if (!socket.url().includes('/dsh-invest/mux')) return;
    const scenes = new Map<string, string>();
    socket.on('framesent', ({ payload }) => {
      if (typeof payload !== 'string') return;
      const f = JSON.parse(payload);
      if (f.ch === 'sub' && f.kind === 'dataset' && f.key.scene) scenes.set(f.id, f.key.dataset);
    });
    socket.on('framereceived', ({ payload }) => {
      if (typeof payload !== 'string') return;
      const f = JSON.parse(payload);
      const scene = scenes.get(f.id);
      if (!scene || !expected.includes(scene)) return;
      if (f.ch === 'err' && f.code === 'rate-limited') failed.push(scene);
      if (f.ch === 'frame' && !f.stale && f.source) frames.set(scene, f.source);
    });
  });
  await openMarket(page);
  const global = marketPanel(page, 'global');
  const panel = (id: string) => global.locator('[data-module-slot="global.' + id + '"]');
  const focus = async (id: string) => {
    const card = panel(id);
    await expect(async () => {
      await card.evaluate(el => el.scrollIntoView({ block: 'center' }));
      await expect(card).toBeInViewport({ ratio: 0.3, timeout: 800 });
    }).toPass({ timeout: 10000 });
    return card;
  };
  const rows = (id: string) => panel(id).locator('button.dsh-invest-market-world-row');
  const shot = async (id: string, name = id) => {
    const card = await focus(id);
    await expect.poll(async () => card.evaluate(el => Math.round(el.getBoundingClientRect().x))).toBeGreaterThanOrEqual(0);
    await card.screenshot({ path: info.outputPath(name + '.png') });
  };

  const wait = { timeout: 22000 };
  const filtersOf = (id: string) => panel(id).locator('.dsh-invest-market-filters button');
  for (const id of ['sectors', 'breadth', 'economies', 'correlation', 'ratios', 'metalPositions', 'metalStocks', 'holidays', 'earnings']) {
    const card = await focus(id);
    const filters = filtersOf(id);
    if (id === 'sectors') await expect(async () => {
      await focus(id);
      await expect(card.locator('.dsh-invest-market-sector-map button')).toHaveCount(11, { timeout: 1500 });
    }).toPass(wait);
    if (id === 'breadth') await expect(card.locator('.dsh-invest-market-advance')).toHaveCount(3, wait);
    if (id === 'economies') {
      for (const i of [0, 1, 2]) {
        await filters.nth(i).click();
        await expect(rows(id)).toHaveCount(8, wait);
        await rows(id).first().click();
        await expect(card).toContainText('Previous');
      }
    }
    if (id === 'correlation') {
      const cells = card.locator('.dsh-invest-market-correlation button');
      await expect(cells).toHaveCount(36, wait);
      await filters.last().click();
      await expect(cells).toHaveCount(36);
      await cells.nth(3).hover();
      await cells.nth(3).click();
      await expect(cells.nth(3)).toHaveAttribute('aria-pressed', 'true');
    }
    if (id === 'ratios') {
      await filters.last().click();
      const ratios = card.locator('.dsh-invest-market-metal-ratio');
      await expect(ratios.filter({ hasText: '%' })).toHaveCount(3, wait);
      await ratios.first().click();
      await expect(card).toContainText('→');
    }
    if (id === 'metalPositions') {
      await expect(rows(id)).toHaveCount(1, wait);
      for (const i of [1, 2]) {
        await filters.nth(i).click();
        await expect(rows(id)).toHaveCount(1, wait);
      }
    }
    if (id === 'metalStocks') {
      await expect(rows(id)).toHaveCount(5, wait);
      await rows(id).last().click();
      await expect(card).toContainText('Previous');
    }
    if (id === 'holidays' || id === 'earnings') {
      const row = card.locator('button.dsh-invest-market-schedule').first();
      await expect(row).toBeVisible(wait);
      await row.click();
      await expect(row).toHaveAttribute('aria-expanded', 'true');
      await filters.nth(id === 'holidays' ? 5 : 1).click();
      await expect(row).toBeVisible(wait);
      if (id === 'holidays') await expect(row).toContainText('New York');
      else {
        await row.click();
        await expect(card).toContainText('Est. revenue');
      }
    }
    await shot(id);
  }
  const rank = await focus('rank');
  await expect(rank).toContainText('26/26', { timeout: 30000 });
  for (const period of ['7D', '30D', 'YTD']) {
    await rank.getByRole('button', { name: period, exact: true }).click();
    await expect(rank).toContainText('26/26', { timeout: 20000 });
    await expect(rows('rank')).toHaveCount(5);
  }
  await rank.getByRole('button', { name: 'All', exact: true }).click();
  await expect(rows('rank')).toHaveCount(26);
  await expect(rows('rank').filter({ hasText: 'TASI' })).toContainText('%');
  await rank.getByRole('button', { name: 'Less', exact: true }).click();
  await shot('rank');
  for (const id of ['compare', 'risk', 'policy', 'overnight', 'shibor', 'bondSpread', 'tech', 'chinaStocks', 'valuation', 'etfs', 'goldPositions', 'etfFlows']) {
    const card = await focus(id);
    const wait = { timeout: 25000 };
    if (id === 'compare') await expect(card.locator('button.dsh-invest-market-matrix')).toHaveCount(6, wait);
    if (id === 'risk') {
      await card.getByRole('button', { name: '7D' }).click();
      await expect(card.locator('.dsh-invest-market-risk-bar')).toHaveCount(5, wait);
    }
    if (id === 'policy') {
      await expect(rows(id)).toHaveCount(5, wait);
      await rows(id).first().click();
      await expect(card).toContainText('Previous');
    }
    if (id === 'overnight') await expect(card).toContainText(/SOFR.*EFFR/s, wait);
    if (id === 'shibor') {
      await card.getByRole('button', { name: /More tenors/ }).click();
      await expect(rows(id).filter({ hasText: 'SHIBOR' })).toHaveCount(8);
    }
    if (id === 'bondSpread') await expect(card).toContainText(/10Y.*bp/s, wait);
    if (id === 'tech' || id === 'chinaStocks') await expect(rows(id)).toHaveCount(id === 'tech' ? 7 : 5, wait);
    if (id === 'valuation') {
      await expect(card.locator('button.is-valuation strong').filter({ hasText: /\d/ })).toHaveCount(4, wait);
      for (const index of ['000300', '000001']) {
        const row = card.locator('[data-index="' + index + '"]');
        await expect(row).toHaveAttribute('title', /cnindex:index-valuation/, wait);
        await expect(row.locator('strong + span')).toHaveText(/^\d+\.\d{2}$/);
        await expect(row.locator('span:last-child')).toContainText('%10Y');
      }
    }
    if (id === 'etfs') await expect(card.locator('button.is-fund > span:last-child').filter({ hasText: '%' })).toHaveCount(5, wait);
    if (id === 'goldPositions') {
      await expect(rows(id)).toHaveCount(1, wait);
      await rows(id).first().click();
      await expect(card).toContainText('Long / short');
    }
    if (id === 'etfFlows') {
      await expect(rows(id)).toHaveCount(5, wait);
      await card.getByRole('button', { name: 'Sample weights' }).click();
      await expect(rows(id).filter({ hasText: 'pp' })).toHaveCount(5);
      await shot(id, 'weights');
      await card.getByRole('button', { name: 'Net flow' }).click();
    }
    await shot(id);
  }
  const calendar = await focus('events');
  const event = calendar.locator('.dsh-invest-market-agenda-row').first();
  await expect(event).toBeVisible({ timeout: 15000 });
  await shot('events');
  const filters = calendar.locator('.dsh-invest-market-filters button');
  if (await filters.count() > 1) {
    await filters.nth(1).click();
    await expect(filters.nth(1)).toHaveAttribute('aria-pressed', 'true');
    await filters.first().click();
  }
  await page.mouse.move(1, 1);
  const background = () => event.evaluate(el => getComputedStyle(el).backgroundColor);
  const before = await background();
  await event.hover();
  await expect.poll(background).not.toBe(before);
  await event.click();
  await expect(event).toHaveAttribute('aria-expanded', 'true');
  await event.press('Enter');
  await expect(event).toHaveAttribute('aria-expanded', 'false');
  expect(failed).toEqual([]);
  for (const scene of expected) {
    expect(frames.has(scene), scene).toBe(true);
    await expect.poll(async () => !!(await readSceneSnapshot(page, scene))?.source, { message: scene }).toBe(true);
  }
  const funds = await readSceneSnapshot<{ rows: { nav: number; flow: number }[] }>(page, 'market:cross-border');
  expect(funds?.data.rows.filter(r => r.nav > 0 && Number.isFinite(r.flow))).toHaveLength(5);
  await info.attach('scene-sources', { body: JSON.stringify(Object.fromEntries(frames)), contentType: 'application/json' });
  for (const [id, symbol] of [['sectors', 'IXN'], ['tech', 'AAPL'], ['chinaStocks', 'BABA'], ['etfs', '513100']] as const) {
    const card = await focus(id);
    const button = card.locator('button').filter({ hasText: symbol }).first();
    await button.hover();
    await expect(button).toHaveAttribute('title', /[0-9]/);
    await button.click();
    const detail = page.getByTestId('instrument-detail-page').last();
    await expect(detail).toContainText(symbol);
    await page.getByTestId('instrument-detail-back').last().click();
    await expect(detail).toHaveCount(0);
  }
  await focus('rank');
  await rank.getByRole('button', { name: 'All', exact: true }).click();
  const tasi = rows('rank').filter({ hasText: 'TASI' });
  await tasi.hover();
  await tasi.click();
  const detail = page.getByTestId('instrument-detail-page').last();
  await expect(detail).toContainText('^TASI.SR');
  await expect(detail.getByTestId('market-world-quote')).toContainText('Riyadh');
  await expect(detail.getByTestId('instrument-detail-chart')).toHaveAttribute('data-status', 'ready', { timeout: 45000 });
  await detail.screenshot({ path: info.outputPath('tasi-detail.png') });
  await page.getByTestId('instrument-detail-back').last().click();
  await page.setViewportSize({ width: 390, height: 844 });
  await page.mouse.move(380, 15);
  await expect(panel('events')).toBeVisible();
  for (const id of ['events', 'etfs', 'compare', 'sectors', 'correlation', 'ratios', 'earnings']) {
    const card = await focus(id);
    if (id === 'events') await event.click();
    await shot(id, id + '-mobile');
    expect(await card.evaluate(el => el.scrollWidth - el.clientWidth)).toBeLessThanOrEqual(1);
  }
});

for (const mobile of [false, true]) {
  test.describe(mobile ? '触屏' : '桌面', () => {
    test.use({ hasTouch: mobile, viewport: { width: 1440, height: 960 } });
    test('全球默认布局按方案 A 排列，首屏与日历不溢出', async ({ page }, info) => {
      test.skip(process.env.DSH_E2E_MARKET_LIVE !== '1', '需要 DSH_E2E_MARKET_LIVE=1');
      test.setTimeout(100000);
      const root = await openMarket(page);
      await useChinese(page);
      try {
        await page.getByRole('button', { name: /^(Fullscreen|全屏)$/u }).first().click();
        const panel = await openMarketTab(page, 'global');
        const tile = (id: string) => panel.locator('[data-module-slot="global.' + id + '"]');
        const cards = panel.locator('.dsh-invest-market-page > .dsh-invest-market-module-grid > [data-module-slot]');
        const width = mobile ? 390 : 1440;
        if (mobile) await page.setViewportSize({ width, height: 844 });
        await page.mouse.move(width / 2, 100);
        if (!mobile) await expect(page.locator('[data-nav-autohide="true"]:visible')).toHaveAttribute('data-nav-revealed', 'false');
        await expect(cards).toHaveCount(39);
        const scroll = (id: string) => tile(id).evaluate(el => el.scrollIntoView({ block: 'start' }));
        const wait = { timeout: 30000 };
        await scroll('cross-asset');
        await expect(tile('heat').locator('.dsh-invest-market-heat-cell')).toHaveCount(26, wait);
        await expect(tile('cross-asset').locator('button[data-asset]:enabled')).toHaveCount(6, wait);
        if (mobile) await scroll('futures');
        await expect(tile('futures').locator('[data-quote-id]')).toHaveCount(11, wait);
        if (mobile) await scroll('rank');
        await expect(tile('rank')).toContainText('26/26', wait);
        await tile('events').evaluate(el => el.scrollIntoView({ block: 'center' }));
        await expect(tile('events').locator('.dsh-invest-market-agenda-row').first()).toBeVisible(wait);
        await expect(tile('breadth').locator('.dsh-invest-market-advance')).toHaveCount(3, wait);
        const visibleOrder = () => cards.evaluateAll(nodes => nodes.map(node => {
          const rect = node.getBoundingClientRect();
          return { id: node.getAttribute('data-module-slot')!.slice(7), x: rect.x, y: rect.y,
            width: rect.width, height: rect.height, order: Number(getComputedStyle(node).order) };
        }).sort((a,b) => a.y - b.y || a.x - b.x));
        await page.screenshot({ path: info.outputPath('agenda-' + width + '.png'), animations: 'disabled' });
        await root.evaluate(el => { el.scrollTop = 0; });
        await expect(root).toHaveAttribute('data-scrolled', 'false');
        await expect.poll(() => root.evaluate(el => el.scrollWidth - el.clientWidth)).toBeLessThanOrEqual(1);
        await page.screenshot({ path: info.outputPath('overview-' + width + '.png'), animations: 'disabled' });
        const layout = await visibleOrder();
        await info.attach('positions', { body: JSON.stringify(layout), contentType: 'application/json' });
        expect(layout.slice(0,5).map(row => row.id)).toEqual(['cross-asset','heat','futures','rank','events']);
        expect(layout.map(row => row.order)).toEqual(layout.map((_,i) => i));
        if (mobile) expect(layout[1]!.y).toBeLessThan(layout[2]!.y);
        else expect(layout[1]!.y).toBe(layout[2]!.y);
        for (const [i, a] of layout.entries()) {
          expect(a.x, a.id).toBeGreaterThanOrEqual(0);
          expect(a.x + a.width, a.id).toBeLessThanOrEqual(width + 1);
          for (const b of layout.slice(i + 1)) {
            expect(a.y + a.height <= b.y + 1 || a.x + a.width <= b.x + 1 || b.x + b.width <= a.x + 1,
              a.id + ' / ' + b.id).toBe(true);
          }
        }
      } finally {
        await restorePreferences(page, { languageOnly: true });
      }
    });
  });
}
