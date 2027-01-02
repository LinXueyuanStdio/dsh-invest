import { expect, test } from '@playwright/test';
import { routeDataset } from '../../support/dataset-fixture.ts';
import { openMarket, openMarketTab } from '../../support/market.ts';

test('行情详情选源随帧更新，窄屏悬停重试不改变首行布局', async ({ page }, info) => {
  test.setTimeout(65_000);
  const heat = {
    rows: [{ ticker: '000001', name: '平安银行', price: 9, changePct: 1, amount: 80000, industry: 'Banks' }],
    total: 1,
  };
  // 此处由测试推送东财帧，隔离其他实网测试造成的暂时熔断，读写选源仍用真实宿主。
  await page.route('**/scenes/*a-share-heat/choices', async route => {
    const response = await route.fetch();
    const json = await response.json();
    const eastmoney = json.data.candidates.find((row: { source: string }) => row.source === 'eastmoney:a-share-heat');
    if (eastmoney?.status === 'blocked') eastmoney.status = 'available';
    await route.fulfill({ response, json });
  });
  let send: (source: string, stale?: true) => void;
  await routeDataset(page, (id, _params, push) => {
    // 让相邻卡片先稳定下来，实网卡片异步展开会把鼠标下的标题推走。
    if (id !== 'market:a-share-heat') return id.startsWith('market:') ? null : undefined;
    send = (source, stale) => push(heat, source, stale);
    return heat;
  }, { 'market:a-share-heat': 'eastmoney:a-share-heat' });
  await openMarket(page);
  await page.locator('[data-sidebar-right-mode="fullscreen"]').first().click();
  await page.setViewportSize({ width: 390, height: 844 });
  const panel = await openMarketTab(page, 'a-share');
  const card = panel.locator('[data-section="market-heat"]');
  await card.evaluate(el => el.scrollIntoView({ block: 'center' }));
  const head = card.locator('.dsh-invest-market-section-head');
  const source = head.locator('button[data-source]');
  const status = head.locator('.dsh-invest-market-chips');
  const more = head.locator('.dsh-invest-market-card-meta > button.is-action');
  await expect(source).toHaveText(/东方财富|Eastmoney/i);
  await page.mouse.move(2, 3);
  const layout = () => head.evaluate(el => {
    const box = el.getBoundingClientRect();
    return [box.height, ...['h3', '[data-source]', '.dsh-invest-market-card-meta > button.is-action', '.dsh-invest-market-module-handle'].map(sel =>
      el.querySelector(sel)!.getBoundingClientRect().x - box.x)];
  });
  const before = await layout();
  send!('eastmoney:a-share-heat', true);
  await expect(status).toHaveCSS('opacity', '0');
  await expect(source).toHaveCSS('opacity', '1');
  await head.evaluate(el => el.scrollIntoView({ block: 'center' }));
  await head.screenshot({ path: info.outputPath('market-quiet.png'), animations: 'disabled' });
  await expect(async () => {
    await head.evaluate(el => el.scrollIntoView({ block: 'center' }));
    await head.locator('h3').hover({ position: { x: 8, y: 6 }, timeout: 1500 });
    await expect(status).toHaveCSS('opacity', '1', { timeout: 500 });
    await expect(source).toHaveCSS('opacity', '1', { timeout: 500 });
  }).toPass({ timeout: 10_000 });
  await expect(more).toHaveCSS('opacity', '1');
  const edge = await head.evaluate(el => {
    const left = (selector: string) => el.querySelector(selector)!.getBoundingClientRect().left;
    return left('.dsh-invest-market-chips') - left('h3');
  });
  expect(Math.abs(edge)).toBeLessThan(1);
  expect(await layout()).toEqual(before);
  await head.screenshot({ path: info.outputPath('market-hover.png') });
  // 滚动会把悬停移走；重试入口只在标题悬停时接事件，先重新悬停再点，被拦就再试一轮。
  await expect(async () => {
    await head.evaluate(el => el.scrollIntoView({ block: 'center' }));
    await head.locator('h3').hover({ position: { x: 8, y: 6 }, timeout: 1500 });
    await expect(status).toHaveCSS('opacity', '1', { timeout: 500 });
    await status.locator('button').click({ timeout: 3000 });
  }).toPass({ timeout: 20_000 });
  await expect(status).toHaveCount(0);
  expect(await layout()).toEqual(before);
  send!('eastmoney:a-share-heat', true);
  await expect(status).toHaveCount(1);
  await page.mouse.move(2, 3);
  await source.click();
  await expect(source).toHaveAttribute('aria-expanded', 'true');
  await page.keyboard.press('Escape');
  await source.focus();
  await page.keyboard.press('Tab');
  await expect(more).toBeFocused();
  await expect(more).toHaveCSS('opacity', '1');
  await more.hover();
  await expect(more).toHaveCSS('opacity', '1');
  await more.click();
  const detail = page.locator('.dsh-invest-market-root:has(.dsh-invest-market-heat-page)');
  const label = detail.locator('.dsh-invest-page-actions button[data-source]');
  await expect(label).toHaveText(/东方财富|Eastmoney/i);
  const request = page.waitForRequest(req => req.url().endsWith('a-share-heat/choices'));
  await label.click();
  expect((await request).postDataJSON()).toEqual({ queries: [{}] });
  await expect(page.getByRole('menuitem', { name: /自动选择|Automatic/ })).toBeVisible();
  await page.screenshot({ path: info.outputPath('market-detail-menu.png') });
  const pin = page.waitForResponse(res => res.url().endsWith('a-share-heat/pin') && res.ok(), { timeout: 8000 });
  await page.getByRole('menuitem', { name: /东方财富|Eastmoney/i }).click();
  expect((await pin).request().postDataJSON()).toEqual({ source: 'eastmoney:a-share-heat' });
  await label.click();
  const reset = page.waitForResponse(res => res.url().endsWith('a-share-heat/pin') && res.ok(), { timeout: 8000 });
  await page.getByRole('menuitem', { name: /自动选择|Automatic/ }).click();
  expect((await reset).request().postDataJSON()).toEqual({ source: null });
  send!('tushare:a-share-heat', true);
  await expect(label).toHaveText(/TuShare/i);
  await expect(detail.locator('.is-stale + button.is-action + [data-source]')).toBeVisible();
  send!('eastmoney:a-share-heat');
  await expect(label).toHaveText(/东方财富|Eastmoney/i);
  await expect(detail.locator('.dsh-invest-page-actions .dsh-invest-market-chip')).toHaveCount(0);
});

test('行情详情选源显示指数报价区和活动页签的场景', async ({ page }, info) => {
  test.setTimeout(60_000);
  let pushIndices: () => void;
  await routeDataset(page, (id, _params, push) => {
    if (id !== 'market:a-share-indices') return id.startsWith('market:') ? null : undefined;
    const indices = {
      marketStatus: 'closed', unavailable: [],
      quotes: [{ id: 'sse', ticker: 'sh000001', price: 3600, previousClose: 3580, open: 3590,
        high: 3620, low: 3570, change: 20, changePct: 0.56, amount: 3e11, marketTime: '15:00' }],
    };
    pushIndices = () => push(indices, 'tencent:index-quotes', true);
    return indices;
  }, { 'market:a-share-indices': 'tencent:index-quotes' });
  await openMarket(page);
  const panel = await openMarketTab(page, 'a-share');
  const head = panel.locator('[data-section="indices"] .dsh-invest-market-section-head');
  await expect(head.locator('[data-source]')).toBeVisible();
  pushIndices!();
  await head.locator('h3').hover({ position: { x: 8, y: 6 } });
  const chips = head.locator('.dsh-invest-market-chips');
  await expect(chips).toHaveCSS('opacity', '1');
  const start = await chips.evaluate(el => el.getBoundingClientRect().left);
  expect(Math.abs(start - await head.locator('h3').evaluate(el => el.getBoundingClientRect().left))).toBeLessThan(1);
  await expect(head.locator('[data-source]')).toHaveCSS('opacity', '1');
  await panel.locator('.dsh-invest-market-index.is-clickable').first().click({ timeout: 12_000 });
  const header = page.getByTestId('instrument-detail-header').last();
  const source = header.locator('button[data-source~="tencent:index-quotes"]');
  await expect(source).toBeVisible({ timeout: 10_000 });
  await page.setViewportSize({ width: 390, height: 844 });
  await expect(source).toBeInViewport();
  await source.click();
  await expect(page.getByRole('menu')).toBeVisible();
  await expect(page.getByRole('menuitem', { name: /指数估值|Index valuation|Tracking funds/ })).toHaveCount(0);
  await page.screenshot({ path: info.outputPath('market-index-sources.png') });
});
