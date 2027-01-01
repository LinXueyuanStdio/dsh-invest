import { expect, test } from '@playwright/test';
import { routeDataset } from '../../support/dataset-fixture.ts';
import { openMarket, openMarketTab } from '../../support/market.ts';

test.use({ hasTouch: true });

test('卡片选源支持点击、右键、触摸长按及直达缺 Key 的提供方', async ({ page }, info) => {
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
  await page.locator('[data-sidebar-right-mode="fullscreen"]').first().click();
  const panel = await openMarketTab(page, 'a-share');
  const card = panel.locator('[data-section="sentiment"]');
  const source = card.locator('button[data-source="eastmoney:limit-pools"]');
  const title = card.locator('h3');
  const auto = page.getByRole('menuitem', { name: /自动选择|Automatic/ });
  const key = page.getByRole('menuitem', { name: /TuShare.*Key/i });
  const mood = panel.locator('[data-section="mood"]');
  // 上方行情逐块到达时布局会位移，确保情绪卡进入订阅视野。
  await expect(async () => {
    await mood.evaluate(node => node.scrollIntoView({ block: 'center' }));
    await expect(mood.locator('button[data-source="tencent:index-closes"]')).toBeVisible({ timeout: 1200 });
  }).toPass({ timeout: 20_000 });
  const request = page.waitForRequest(req => req.url().endsWith('index-closes/choices'));
  await mood.locator('button[data-source="tencent:index-closes"]').click();
  expect((await request).postDataJSON()).toEqual({ queries: [{ tickers: ['000001'] }] });
  await expect(page.getByRole('menuitem', { name: /腾讯财经|Tencent Finance/ })).toBeVisible();
  await page.keyboard.press('Escape');
  await expect(auto).toBeHidden();
  await card.evaluate(node => node.scrollIntoView({ block: 'center' }));
  await source.click();
  await expect(key).toBeVisible();
  await page.screenshot({ path: info.outputPath('source-menu.png') });
  const pin = () => page.waitForResponse(res => res.url().endsWith('/pin') && res.ok(), { timeout: 10_000 });
  const [saved] = await Promise.all([pin(), page.getByRole('menuitem', { name: /东方财富|East ?money/i }).click()]);
  expect(saved.request().postDataJSON()).toEqual({ source: 'eastmoney:limit-pools' });
  await expect(auto).toBeHidden();
  await title.click({ button: 'right' });
  const [cleared] = await Promise.all([pin(), auto.click()]);
  expect(cleared.request().postDataJSON()).toEqual({ source: null });
  await expect(auto).toBeHidden();
  await page.setViewportSize({ width: 390, height: 844 });
  await card.evaluate(node => node.scrollIntoView({ block: 'center' }));
  await title.scrollIntoViewIfNeeded();
  const box = (await title.boundingBox())!;
  const client = await page.context().newCDPSession(page);
  await client.send('Input.dispatchTouchEvent', { type: 'touchStart',
    touchPoints: [{ x: box.x + 8, y: box.y + box.height / 2 }] });
  await page.waitForTimeout(650);
  await client.send('Input.dispatchTouchEvent', { type: 'touchEnd', touchPoints: [] });
  await expect(key).toBeVisible();
  await page.screenshot({ path: info.outputPath('source-menu-mobile.png') });
  await key.tap();
  await expect(page.getByTestId('provider-config-picker-trigger')).toContainText(/TuShare/i);
  await expect(page.getByTestId('provider-config-form-token')).toBeVisible();
  await page.screenshot({ path: info.outputPath('source-provider.png') });
});
