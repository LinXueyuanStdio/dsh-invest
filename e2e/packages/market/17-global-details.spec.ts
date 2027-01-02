import { expect, test } from '@playwright/test';
import { readSceneSnapshot, routeDataset } from '../../support/dataset-fixture.ts';
import { marketPanel, openMarket } from '../../support/market.ts';

test('全球行情补充源返回真实报价，汇率进入同一标的的详情', async ({ page }, info) => {
  test.setTimeout(150_000);
  const live = process.env.DSH_E2E_GLOBAL_LIVE === '1';
  const frames = new Map<string, { source: string; values: Record<string, number> }>();
  if (!live) {
    await routeDataset(page, id => id === 'market:world-fx' ? {
      quotes: ['eur', 'cnh'].map((id, i) => ({
        id, price: i ? 6.7135 : 1.0875, previousClose: i ? 6.7125 : 1.0865,
        change: 0.001, changePct: i ? 0.015 : 0.092, low: null, high: null, open: null,
      })), unavailable: [],
    } : undefined);
  }
  if (live) page.on('websocket', socket => {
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
      if (!scene || !['market:asia-futures', 'market:regional-indices', 'market:russell-future', 'market:crypto-global'].includes(scene)) return;
      if (f.ch !== 'frame' || f.stale) return;
      const data = f.payload;
      const values = scene === 'market:crypto-global'
        ? { cap: data.totalMarketCapUsd, volume: data.totalVolumeUsd, btc: data.btcDominancePct }
        : Object.fromEntries(data.quotes.map((q: {id: string; price: number}) => [q.id, q.price]));
      frames.set(scene, { source: f.source, values });
    });
  });
  await openMarket(page);
  const global = marketPanel(page, 'global');
  if (live) {
    for (const [slot, scene] of [['indices', 'market:regional-indices'], ['futures', 'market:russell-future'], ['cryptoStats', 'market:crypto-global']] as const) {
      await global.locator('[data-module-slot="global.' + slot + '"]').evaluate(el => el.scrollIntoView({ block: 'center' }));
      await expect.poll(() => frames.has(scene), { timeout: 40000 }).toBe(true);
    }
    await expect.poll(() => [frames.get('market:asia-futures'), frames.get('market:regional-indices'), frames.get('market:russell-future'), frames.get('market:crypto-global')]
      .map(frame => frame?.source), { timeout: 40000 }).toEqual(['sina:futures', 'yahoo:world-extra', 'yahoo:world-contracts', 'coingecko:global-stats']);
    for (const [scene, keys] of Object.entries({
      'market:asia-futures': ['a50', 'hsiF', 'nkF', 'if', 'ic', 'ih', 'im'],
      'market:regional-indices': ['taiex', 'nifty', 'mib', 'smi', 'rut', 'tsx', 'tasi'],
      'market:russell-future': ['rty'],
      'market:crypto-global': ['cap', 'volume', 'btc'],
    })) for (const key of keys) expect(frames.get(scene)?.values[key], key).toBeGreaterThan(0);
    await expect(global.locator('[data-section="global-indices"] button[data-quote-id]')).toHaveCount(26);
    await expect(global.locator('[data-section="index-futures"] button[data-quote-id]')).toHaveCount(11);
    for (const [scene, frame] of frames) {
      await expect.poll(async () => (await readSceneSnapshot(page, scene))?.source).toBe(frame.source);
    }
    await info.attach('global-frames', { body: JSON.stringify(Object.fromEntries(frames)), contentType: 'application/json' });
    await global.locator('[data-module-slot="global.cryptoStats"]').screenshot({ path: info.outputPath('crypto.png') });
  }
  for (const [card, pair] of [['fx', 'EUR/USD'], ['cny', 'USD/CNH']] as const) {
    const panel = global.locator('[data-module-slot="global.' + card + '"]');
    const quote = panel.locator('button.dsh-invest-market-world-row').filter({ hasText: pair });
    // 其它卡片还在落位，这块可能被挤出去错过可见性订阅；每次重试都滚回中间再等行。
    await expect(async () => {
      await panel.evaluate(el => el.scrollIntoView({ block: 'center' }));
      await expect(quote).toBeVisible({ timeout: 2_500 });
    }).toPass({ timeout: 45_000 });
    await page.mouse.move(1, 1);
    const color = await quote.evaluate(el => getComputedStyle(el).backgroundColor);
    await expect(async () => {
      await quote.hover();
      await expect.poll(() => quote.evaluate(el => getComputedStyle(el).backgroundColor), { timeout: 2_000 })
        .not.toBe(color);
    }).toPass({ timeout: 15_000 });
    await expect(quote).toHaveAttribute('title', /[0-9]/);
    await panel.screenshot({ path: info.outputPath(card + '-hover.png') });
    await quote.click();
    const detail = page.getByTestId('instrument-detail-page').last();
    await expect(detail).toContainText(pair);
    await expect(detail).toContainText(pair.replace('/', '') + '=X');
    const last = detail.getByTestId('market-world-quote').locator('dd').first();
    await expect(last).toHaveText(/^\d+[.]\d{4}$/, { timeout: 20_000 });
    await expect(detail.getByTestId('instrument-detail-price')).toContainText(await last.innerText());
    if (live) {
      const chart = detail.getByTestId('instrument-detail-chart');
      await expect(chart).toHaveAttribute('data-status', 'ready', { timeout: 45_000 });
      await expect(chart).toHaveAttribute('data-period', '60');
    }
    await detail.screenshot({ path: info.outputPath(card + '-detail.png') });
    await page.getByTestId('instrument-detail-back').last().click();
    await expect(page.getByTestId('instrument-detail-page')).toHaveCount(0);
  }
});
