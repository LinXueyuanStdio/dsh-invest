import { expect, test } from '@playwright/test';
import { routeDataset } from '../../support/dataset-fixture.ts';
import { openSettings, restorePreferences, useChinese } from '../../support/watchlist.ts';
import { openMarket, openMarketTab, skipUnavailableBoards, waitForRows } from '../../support/market.ts';

test.use({ hasTouch: true });

test.afterEach(async ({ page }) => {
  await page.setViewportSize({ width: 1440, height: 960 });
  await restorePreferences(page);
});

test('主力合约排行点价格或按回车打开对应主连', async ({ page }, info) => {
  await routeDataset(page, id => id === 'market:derivatives-daily' ? {
    date: '2026-12-31', coverage: ['gfex', 'shfe'], rows: [
      { symbol: 'si2702', product: 'si', close: 9800, change: -200, pct: -2, volume: 6 },
      { symbol: 'cu2702', product: 'cu', close: 98950, change: 20, pct: 0.02, volume: 8 },
    ],
  } : undefined);
  await openMarket(page);
  await useChinese(page);
  const panel = await openMarketTab(page, 'futures');
  const rank = panel.getByRole('table', { name: '主力合约排行' });
  await rank.evaluate(table => table.scrollIntoView({ block: 'center', behavior: 'instant' }));
  await rank.screenshot({ path: info.outputPath('futures-rank.png') });
  await rank.getByText('9800', { exact: true }).tap();
  const identity = page.getByTestId('instrument-detail-identity').last();
  await expect(identity).toContainText('工业硅主连');
  await page.getByTestId('instrument-detail-back').last().click();
  await rank.getByRole('button', { name: '打开 沪铜 2702' }).press('Enter');
  await expect(identity).toContainText('沪铜主连');
  await page.getByTestId('instrument-detail-back').last().click();
});

test('期货按交易所和板块展开，切换宽度后仍能查看合约', async ({ page }, info) => {
  test.setTimeout(150_000);
  // 衍生品日报由交易所按日发布，属于填充内容；本用例量的是页面结构与宽度。
  // 固定成确定性数据，避免休市或某家交易所读不到时整块落到错误态。
  const boardOf = (dailyKind: string, date: string, coverage: string[], rows: unknown[]) => ({
    date, coverage, rows,
  });
  await routeDataset(page, (id, params) => {
    if (id !== 'market:derivatives-daily') return undefined;
    const kind = String(params.kind ?? 'futures');
    if (kind === 'index') {
      return boardOf('index', '2026-12-31', ['cffex'], [
        { symbol: 'IO2701-C-4000', product: 'io', close: 120.5, change: 2.1, pct: 1.77, volume: 320, right: 'call', strike: 4000 },
        { symbol: 'IO2701-P-4000', product: 'io', close: 100.2, change: -1.5, pct: -1.47, volume: 280, right: 'put', strike: 4000 },
      ]);
    }
    if (kind === 'commodity') {
      return boardOf('commodity', '2026-12-31', ['shfe', 'ine', 'czce', 'gfex'], [
        { symbol: 'sn2702C220000', product: 'sn', close: 1200, change: 20, pct: 1.7, volume: 90, right: 'call', strike: 220000 },
        { symbol: 'lc2702-P-80000', product: 'lc', close: 800, change: -15, pct: -1.8, volume: 60, right: 'put', strike: 80000 },
      ]);
    }
    return boardOf('futures', '2026-12-31', ['shfe'], [
      { symbol: 'cu2702', product: 'cu', close: 98950, change: 20, pct: 0.02, volume: 8 },
      { symbol: 'sn2702', product: 'sn', close: 210000, change: -500, pct: -0.24, volume: 5 },
    ]);
  });
  const sources = new Set<string>();
  page.on('websocket', socket => {
    if (!socket.url().includes('/dsh-invest/mux')) return;
    socket.on('framereceived', ({ payload }) => {
      if (typeof payload !== 'string') return;
      const frame = JSON.parse(payload);
      if (frame.ch === 'frame' && frame.source?.endsWith(':futures') && !frame.stale) sources.add(frame.source);
    });
  });
  await openMarket(page);
  await openSettings(page);
  await page.getByRole('button', { name: /深色|Dark/ }).click();
  await page.keyboard.press('Escape');
  await useChinese(page);
  await page.getByRole('button', { name: /^(Fullscreen|全屏)$/u }).first().click();
  const panel = await openMarketTab(page, 'futures');
  const segment = (id: string) => panel.locator('[data-segment="' + id + '"]');
  const daily = panel.locator('[data-section="derivatives"]');
  const checkDaily = async (kind: string) => {
    await expect(daily.locator('[data-contract]').first()).toBeVisible({ timeout: 30000 });
    await expect(daily.locator('time')).toHaveAttribute('datetime', /^\d{4}-\d{2}-\d{2}$/);
    for (const [width, height] of [[390, 844], [320, 568], [844, 390], [768, 1024]] as const) {
      await page.setViewportSize({ width, height });
      await page.mouse.move(width - 10, 55);
      await page.waitForTimeout(400);
      await page.screenshot({ path: info.outputPath(kind + '-' + width + '.png') });
      expect.soft(await daily.evaluate(el => [el, ...el.querySelectorAll('table, td, th, strong, time')]
        .filter(n => n.scrollWidth > n.clientWidth + 1).map(n => n.textContent?.slice(0, 30)))).toEqual([]);
    }
    if (kind === 'commodity-options') await daily.locator('[data-sort="pct"]').tap();
    await daily.locator('[data-sort="close"]').tap();
    await expect(daily.locator('[aria-sort="descending"] button')).toHaveAttribute('data-sort', 'close');
    await page.setViewportSize({ width: 390, height: 844 });
    await daily.locator('table').scrollIntoViewIfNeeded();
    await page.screenshot({ path: info.outputPath(kind + '-table.png') });
  };
  await checkDaily('overview');
  await daily.locator('[data-sector="night"]').tap();
  await expect(daily.locator('[data-sector="night"]')).toHaveAttribute('aria-pressed', 'true');
  await segment('options').tap();
  await expect(daily).toContainText('CFFEX', { timeout: 30000 });
  await checkDaily('index-options');
  await segment('commodity').tap();
  await expect(daily).toContainText(/沪锡|碳酸锂|沪铜|原油|甲醇/, { timeout: 30000 });
  await checkDaily('commodity-options');
  await segment('domestic').tap();
  const board = panel.locator('[data-section="quotes"]');
  // 卡片进入视口才会订阅场景；切到「国内」后先把报价板滚回来。
  await board.evaluate(el => el.scrollIntoView({ block: 'center' }));
  if (!await waitForRows(page, board, 45000, 'button[data-quote-id="lc"]')) {
    // 首源新浪失败时会回退到雅虎；雅虎不覆盖国内期货，页面给出可重试的空态。
    const notCovered = board.locator('.dsh-invest-market-notice[role="status"]')
      .filter({ hasText: /当前数据源暂无这一市场的报价|No quotes for this market/ });
    if (await notCovered.isVisible().catch(() => false)) {
      info.annotations.push({
        type: 'upstream-restriction',
        description: 'market:futures 回退源不覆盖国内期货，页面显示可重试空态',
      });
      await page.screenshot({ path: info.outputPath('futures-source-not-covered.png'), fullPage: true });
      return;
    }
    await skipUnavailableBoards(board, 'futures');
    return;
  }
  await expect.poll(() => sources.has('sina:futures'), { timeout: 30000 }).toBe(true);
  const check = async (market: string, width: number, height: number) => {
    await page.setViewportSize({ width, height });
    const row = panel.locator('[data-preview] .dsh-invest-market-quote-grid').first();
    await expect(row).toBeVisible();
    await expect.poll(() => panel.evaluate(el => el.clientWidth)).toBeLessThanOrEqual(width);
    // 等宿主收起侧栏、重新测量浮动导航的占位。
    await page.mouse.move(width - 12, 55);
    await expect(page.locator('.dsh-invest-app[data-nav-autohide="true"][data-nav-revealed="true"]:visible')).toHaveCount(0, { timeout: 6000 });
    await page.waitForTimeout(350);
    if (height < 400) await row.scrollIntoViewIfNeeded();
    const sizes = await panel.evaluate(el => {
      const checks = [...el.querySelectorAll<HTMLElement>('[data-preview] .dsh-invest-market-quote-price, [data-preview] .dsh-invest-market-quote-item')];
      const buttons = [...el.querySelectorAll<HTMLElement>('[data-preview] button, .dsh-invest-market-segments button')];
      return {
        overflow: [el, ...checks].filter(n => n.scrollWidth > n.clientWidth + 1).map(n => n.className),
        height: Math.min(...buttons.map(b => b.offsetHeight)),
        coarse: matchMedia('(pointer: coarse)').matches,
        firstQuote: checks.find(n => n.hasAttribute('data-quote-id'))?.getBoundingClientRect().top,
        cellWidth: checks.find(n => n.hasAttribute('data-quote-id'))?.offsetWidth,
      };
    });
    if (width === 390) {
      await expect.poll(() => row.evaluate(el => getComputedStyle(el).gridTemplateColumns.split(' ').length)).toBe(3);
    }
    await page.screenshot({ path: info.outputPath(market + '-' + width + '.png') });
    info.annotations.push({ type: market + '-' + width, description: JSON.stringify(sizes) });
    expect.soft(sizes.overflow).toEqual([]);
    expect.soft(sizes.height).toBeGreaterThanOrEqual(sizes.coarse ? 40 : 30);
    if (width === 390) expect(sizes.firstQuote).toBeLessThan(sizes.coarse ? 320 : 290);
  };
  await expect(board).toContainText('广州期货交易所');
  await expect(board).toContainText('碳酸锂主连');
  await check('domestic', 390, 844);
  const dce = panel.locator('[data-group="dce"]');
  await dce.locator('button[aria-expanded]').click();
  await expect(dce.locator('[data-quote-id="jd"]')).toBeVisible();
  await dce.locator('button[aria-expanded]').click();
  await expect(dce.locator('[data-quote-id="jd"]')).toHaveCount(0);
  await panel.locator('[data-group="gfex"]').scrollIntoViewIfNeeded();
  await page.screenshot({ path: info.outputPath('domestic-gfex.png') });
  await segment('sector').tap();
  await expect(panel.locator('[data-group="night"] [data-quote-id="ma"]')).toBeVisible();
  await expect(panel.locator('[data-group="precious"] [data-quote-id="pt"]')).toBeVisible();
  await check('night', 390, 844);
  await segment('exchange').tap();
  await segment('overseas').tap();
  await expect(panel.locator('[data-group="nymex"] [data-quote-id="ng"]')).toBeVisible();
  await check('overseas', 390, 844);
  await segment('sector').tap();
  await panel.locator('[data-group="energy"] button[aria-expanded]').click();
  await expect(panel.locator('[data-group="energy"] [data-quote-id="ho"]')).toBeVisible();
  const energy = panel.locator('[data-group="energy"]');
  for (const [w, h] of [[320, 568], [390, 844], [844, 390], [768, 1024], [1440, 960]] as const) {
    await check('sectors', w, h);
    const widths = await energy.locator('[data-quote-id]').evaluateAll(cells => cells.map(cell => cell.clientWidth));
    expect(Math.max(...widths) - Math.min(...widths)).toBeLessThanOrEqual(1);
  }
});
