import { expect, test } from '@playwright/test';
import { readSceneSnapshot } from '../../support/dataset-fixture.ts';
import { marketPanel, openMarket } from '../../support/market.ts';

test('全球分析卡片真实供数、周期切换、详情和财经日历', async ({ page }, info) => {
  test.skip(process.env.DSH_E2E_MARKET_LIVE !== '1');
  test.setTimeout(150000);
  const frames = new Map<string, string>();
  const failed: string[] = [];
  const expected = [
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
    await card.evaluate(el => el.scrollIntoView({ block: 'center' }));
    return card;
  };
  const rows = (id: string) => panel(id).locator('button.dsh-invest-market-world-row');
  const shot = async (id: string, name = id) => {
    const card = await focus(id);
    await expect.poll(async () => card.evaluate(el => Math.round(el.getBoundingClientRect().x))).toBeGreaterThanOrEqual(0);
    await card.screenshot({ path: info.outputPath(name + '.png') });
  };

  const rank = await focus('rank');
  await expect(rank).toContainText('26/26', { timeout: 30000 });
  for (const period of ['7D', '30D', 'YTD']) {
    await rank.getByRole('button', { name: period, exact: true }).click();
    await expect(rank).toContainText(/2[56]\/26/, { timeout: 20000 });
    await expect(rows('rank')).toHaveCount(5);
  }
  await rank.getByRole('button', { name: 'All', exact: true }).click();
  expect(await rows('rank').count()).toBeGreaterThanOrEqual(20);
  await rank.getByRole('button', { name: 'Less', exact: true }).click();
  await shot('rank');
  for (const id of ['compare', 'risk', 'policy', 'liquidity', 'tech', 'chinaStocks', 'valuation', 'etfs', 'flows']) {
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
    if (id === 'liquidity') {
      await expect(card).toContainText(/SOFR.*EFFR.*SHIBOR/s, wait);
      await card.getByRole('button', { name: /More tenors/ }).click();
      await expect(rows(id).filter({ hasText: 'SHIBOR' })).toHaveCount(8);
      await expect(card).toContainText(/10Y.*bp/s, wait);
    }
    if (id === 'tech' || id === 'chinaStocks') await expect(rows(id)).toHaveCount(id === 'tech' ? 7 : 5, wait);
    if (id === 'valuation') {
      await expect(card.locator('button.is-valuation strong').filter({ hasText: /\d/ })).toHaveCount(4, wait);
      await expect(card).toContainText('%', wait);
    }
    if (id === 'etfs') await expect(card.locator('button.is-fund > span:last-child').filter({ hasText: '%' })).toHaveCount(5, wait);
    if (id === 'flows') {
      await expect(rows(id)).toHaveCount(6, wait);
      await rows(id).first().click();
      await expect(card).toContainText('Long / short');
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
  for (const [id, symbol] of [['tech', 'AAPL'], ['chinaStocks', 'BABA'], ['etfs', '513100']] as const) {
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
  await page.setViewportSize({ width: 390, height: 844 });
  await page.mouse.move(380, 15);
  await expect(panel('events')).toBeVisible();
  for (const id of ['events', 'etfs', 'compare']) {
    const card = await focus(id);
    if (id === 'events') await event.click();
    await shot(id, id + '-mobile');
    expect(await card.evaluate(el => el.scrollWidth - el.clientWidth)).toBeLessThanOrEqual(1);
  }
});
