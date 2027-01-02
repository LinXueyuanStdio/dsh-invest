import { chooseSource, openSourceMenu } from '../../support/source-menu.ts';
import { fullscreen, phone, revealSubscription } from '../../support/viewport.ts';
import { expect, test } from '@playwright/test';
import { routeDataset } from '../../support/dataset-fixture.ts';
import { openMarket, openMarketTab } from '../../support/market.ts';

test.use({ hasTouch: true });

test('卡片选源支持点击、右键、触摸长按及直达缺 Key 的提供方', { tag: '@ui' }, async ({ page }, info) => {
  test.setTimeout(100_000);
  // 本地带 Token 时仅模拟这一项缺 Key。隔离运行直接验证宿主的缺凭据判断。
  if (process.env.TUSHARE_TOKEN) {
    await page.route('**/scenes/*limit-pools/choices', async route => {
      const response = await route.fetch();
      const json = await response.json();
      const row = json.data.candidates.find((item: { source: string }) => item.source === 'tushare:limit-pools');
      Object.assign(row, { status: 'unconfigured', providerId: 'tushare' });
      await route.fulfill({ response, json });
    });
  }
  await routeDataset(page, id => id === 'market:index-closes' ? {
    series: [{ ticker: '000001', points: [{ date: '2026-12-30', close: 3500 }] }],
  } : id === 'market:limit-pools' ? {
    date: '2026-12-30', limitUp: { count: 6 }, limitDown: { count: 1, rows: [] },
    broken: { count: 0 }, yesterday: { count: 0, promoted: 0 }, sentiment: { maxStreak: 1, ladder: { 1: 6 } },
  } : undefined, { 'market:limit-pools': 'eastmoney:limit-pools', 'market:index-closes': 'tencent:index-closes' });
  await openMarket(page);
  await fullscreen(page);
  const panel = await openMarketTab(page, 'a-share');
  const card = panel.locator('[data-section="sentiment"]');
  const source = card.locator('button[data-source="eastmoney:limit-pools"]');
  const title = card.locator('h3');
  const scene = 'market:limit-pools';
  const eastmoney = { name: /东方财富|East ?money/i, source: 'eastmoney:limit-pools' };
  const key = page.getByRole('menuitem', { name: /TuShare.*Key/i });
  const mood = panel.locator('[data-section="mood"]');
  const moodSource = mood.locator('button[data-source="tencent:index-closes"]');
  await revealSubscription(mood, moodSource);
  expect(await openSourceMenu(moodSource, 'market:index-closes')).toEqual({ queries: [{ tickers: ['000001'] }] });
  await expect(page.getByRole('menuitem', { name: /腾讯财经|Tencent Finance/ })).toBeVisible();
  await page.keyboard.press('Escape');
  await expect(page.getByRole('menuitem', { name: /自动选择|Automatic/ })).toBeHidden();
  await revealSubscription(card, source);
  await openSourceMenu(source, scene);
  await expect(key).toBeVisible();
  await page.screenshot({ path: info.outputPath('source-menu.png') });
  await chooseSource(page, scene, eastmoney);
  await openSourceMenu(title, scene, 'right');
  await chooseSource(page, scene, null);

  await page.setViewportSize(phone);
  await revealSubscription(card, source);
  await openSourceMenu(title, scene, 'hold');
  await expect(key).toBeVisible();
  await page.screenshot({ path: info.outputPath('source-menu-mobile.png') });
  await key.tap();
  await expect(page.getByTestId('provider-config-picker-trigger')).toContainText(/TuShare/i);
  await expect(page.getByTestId('provider-config-form-token')).toBeVisible();
  await page.screenshot({ path: info.outputPath('source-provider.png') });
});
