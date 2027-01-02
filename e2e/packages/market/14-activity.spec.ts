import { expect, test, type Page, type TestInfo } from '@playwright/test';
import { touchDrag } from '../../support/touch.ts';
import { routeDataset } from '../../support/dataset-fixture.ts';
import { restorePreferences, useChinese } from '../../support/watchlist.ts';
import { openMarket, openMarketTab } from '../../support/market.ts';

test('A 股大盘按交易时段标注题材，切换资金和板块', async ({ page }, info) => {
  test.setTimeout(105_000);
  const date = '2026-12-30';
  const points = Array.from({ length: 241 }, (_, i) => {
    const m = i + (i <= 120 ? 570 : 660);
    const time = [Math.floor(m / 60), m % 60].map(v => String(v).padStart(2, '0')).join(':');
    const price = 3500 + 0.16 * i + 18 * Math.sin(i / 25) + 3 * Math.sin(i / 2);
    return { time, price, open: price - 1, high: price + 2, low: price - 2, averagePrice: 3500 + 0.08 * i };
  });
  const names = ['电子身份证', '一体化压铸', '软件开发概念', '金属铜', '减速器', '网络安全'];
  const rows = ['09:35', '10:21', '11:10', '13:15', '13:58', '14:56'].map((time, i) => ({
    ticker: '60000' + i, name: ['浦发银行', '示例股份', '示例科技', '示例铜业', '示例精密', '示例安全'][i],
    price: 13.78, changePct: 9.99, time: time + ':16', reason: names[i],
  }));
  const fixtures: Record<string, unknown> = {
    'market:intraday-trends': { series: [{ id: 'sse', date, previousClose: 3500, points }], unavailable: [] },
    'market:limit-timeline': { date, rows },
    'market:limit-pools': { date, limitUp: { count: 6 }, limitDown: { count: 1, rows: [
      { ticker: '600012', name: '示例新材', price: 11.8, changePct: -9.98, lastSeal: '13:58:29', industry: '基础化工' },
    ] }, broken: { count: 0 }, yesterday: { count: 0, promoted: 0 }, sentiment: { maxStreak: 1, ladder: { 1: 6 } } },
    'instrument:constituent-quotes': { quotes: [{ symbol: 'sh600000', price: 10.9, changePct: 9,
      limitUp: 11, marketTime: date + ' 14:05:32' }], unavailable: [] },
    'market:a-share-movers': { gainers: [rows[0]], losers: [], netInflow: [{ ...rows[0], netInflow: 30000000 }],
      netOutflow: [{ ...rows[1], netInflow: -50000000 }], unavailable: [] },
    'market:hotspots': { unavailable: [], industry: [{ name: '银行', code: 'BK0475', changePct: 1.3 }],
      concept: names.map((name, i) => ({ code: 'BK081' + i, name, changePct: 10.51 - i, leader: rows[i]!.name, leaderPct: 9.99 })) },
  };
  await routeDataset(page, id => fixtures[id], { 'market:hotspots': 'sina:hotspots' });
  await openMarket(page);
  await useChinese(page);
  try {
    await checkCards(page, info);
  } finally {
    await page.setViewportSize({ width: 1440, height: 940 });
    await restorePreferences(page, { languageOnly: true });
  }

});

async function checkCards(page: Page, info: TestInfo) {
  await page.locator('[data-sidebar-right-mode="fullscreen"]').first().click();
  const panel = await openMarketTab(page, 'a-share');
  const chart = panel.locator('[data-section="timeline"]');
  const activity = panel.locator('[data-section="activity"]');
  const leaders = panel.locator('[data-section="leaders"]');
  await expect(chart.locator('.dsh-invest-market-activity-plot button')).toHaveCount(6);
  await chart.getByRole('button', { name: /电子身份证/ }).click();
  await expect(chart.locator('time')).toHaveText('09:35:16');
  const line = chart.getByRole('slider');
  await expect(line).toHaveAttribute('aria-valuetext', /^09:35 .*分钟最高.*均价/);
  await line.press('Home');
  await expect(chart).toContainText('该分钟及之前暂无停板记录');
  await line.press('End');
  await expect(line).toHaveAttribute('aria-valuetext', /^15:00 /);
  await line.press('ArrowLeft');
  await expect(line).toHaveAttribute('aria-valuetext', /^14:59 /);
  await line.press('Escape');
  await expect(line).toHaveAttribute('aria-valuetext', /^15:00 /);
  // 上方卡片还在陆续落位时时间轴会被挤动：滚到中间、按当前坐标拖动，落空就再试一次。
  await line.evaluate(el => el.scrollIntoView({ block: 'center', behavior: 'instant' }));
  await expect(async () => {
    // 悬浮导航晚一步揭示会把面板挤窄，按旧坐标拖动会落错分钟；先确认它已收回。
    await expect(page.locator('[data-nav-autohide="true"][data-nav-revealed="true"]')).toHaveCount(0, { timeout: 3_000 });
    // 上一次拖动可能留下 15:00 的 pin；pinned 时悬停预览不再响应，先清掉再拖。
    await line.press('Escape');
    const box = (await line.boundingBox())!;
    await page.mouse.move(box.x + box.width * .25, box.y + box.height / 2);
    await expect(line).toHaveAttribute('aria-valuetext', /^10:30 /);
    await page.mouse.down();
    try {
      await page.mouse.move(box.x + box.width * .75, box.y + box.height / 2, { steps: 6 });
    } finally {
      await page.mouse.up();
    }
    // 移出图表清掉悬停预览；不跳视口角落，滚动后那里也可能还压着时间轴。
    await page.mouse.move(box.x + box.width / 2, Math.max(2, box.y - 24));
    await expect(line).toHaveAttribute('aria-valuetext', /^14:00 /, { timeout: 5_000 });
  }).toPass({ timeout: 30_000 });
  await chart.getByRole('button', { name: '最新', exact: true }).click();
  await expect(line).toHaveAttribute('aria-valuetext', /^15:00 /);
  await chart.getByRole('button', { name: /电子身份证/ }).click();
  await expect(activity.locator('time')).toHaveCount(3);
  await expect(leaders).toContainText('10.51%');
  const actions = leaders.locator('.dsh-invest-market-card-meta');
  const source = actions.locator('[data-source]');
  const more = actions.getByRole('button', { name: '更多', exact: true });
  await expect(source).toHaveText('新浪财经');
  for (const [width, height] of [[1440, 940], [768, 1024], [844, 390], [320, 568], [390, 844]] as const) {
    await page.emulateMedia({ colorScheme: width === 768 ? 'dark' : 'light' });
    await page.setViewportSize({ width, height });
    await page.mouse.move(width - 24, 96);
    await expect(page.locator('[data-nav-autohide="true"][data-nav-revealed="true"]')).toHaveCount(0);
    await expect.poll(() => chart.evaluate(el => el.getBoundingClientRect().width)).toBeLessThanOrEqual(width);
    const button = (await more.boundingBox())!;
    const label = (await source.boundingBox())!;
    expect(button.x - label.x - label.width).toBeCloseTo(8, 0);
    expect(button.height).toBeLessThanOrEqual(24);
    expect(Math.abs(button.y + button.height / 2 - label.y - label.height / 2)).toBeLessThan(1);
    const size = await chart.boundingBox();
    const list = await activity.boundingBox();
    expect(Math.abs(size!.width - list!.width)).toBeLessThanOrEqual(1);
    // 中文字体行高随平台略有差异（macOS 实测 318）；330 仍能在多折一行时失败。
    if (width === 390 || width === 1440) expect(size!.height).toBeLessThan(330);
    for (const card of [chart, activity, leaders]) {
      await expect(card).toBeVisible();
      expect(await card.evaluate(el => el.scrollWidth - el.clientWidth)).toBeLessThanOrEqual(1);
      await card.evaluate(el => el.scrollIntoView({ block: 'center', inline: 'nearest' }));
      await expect(card).toBeInViewport();
      if (card === activity && (width === 768 || width === 390)) {
        await page.screenshot({ path: info.outputPath('overview-' + width + '.png') });
      }
      if ([390, 768, 1440].includes(width)) await card.screenshot({ path: info.outputPath(await card.getAttribute('data-section') + '-' + width + '.png') });
    }
  }
  await line.evaluate(el => el.scrollIntoView({ block: 'center' }));
  await touchDrag(page, (await line.boundingBox())!, { from: .25, to: .75 });
  await expect(line).toHaveAttribute('aria-valuetext', /^14:00 /);
  await expect(panel).toBeVisible();
  await expect(chart.locator('time')).toHaveText('13:58:29');
  await activity.locator('[aria-expanded]').click();
  await expect(activity.locator('time')).toHaveCount(7);
  await activity.getByRole('button', { name: /临近涨跌停|Near limit/ }).click();
  await expect(activity).toContainText('0.91%');
  await activity.screenshot({ path: info.outputPath('near-limits.png') });
  await activity.getByRole('button', { name: /资金|Flows/ }).click();
  await expect(activity).toContainText(/净流出|Net outflow/);
  await activity.screenshot({ path: info.outputPath('flows.png') });
  await leaders.getByRole('button', { name: /行业|Industr/ }).click();
  await expect(leaders).toContainText('银行');
  await more.click();
  await expect(panel.locator('[data-segment="sectors"]')).toHaveAttribute('aria-pressed', 'true');
}

test.describe('手机行情', () => {
  test.use({ hasTouch: true, deviceScaleFactor: 2 });
  test('休市日实盘的停板异动与上证分时对齐最近交易日', async ({ page }, info) => {
    const day = process.env.DSH_E2E_ACTIVITY_DAY;
    test.skip(!day, '设置 DSH_E2E_ACTIVITY_DAY 为预期交易日 YYYY-MM-DD');
    test.setTimeout(100_000);
    await page.emulateMedia({ colorScheme: 'dark', reducedMotion: 'reduce' });
    await openMarket(page);
    await useChinese(page);
    try {
      await page.locator('[data-sidebar-right-mode="fullscreen"]').first().click();
      await page.setViewportSize({ width: 390, height: 844 });
      const surface = page.getByTestId('market-root').last();
      const timeline = surface.locator('[data-section="timeline"]');
      await expect(async () => {
        if (!await surface.isVisible()) await page.locator('.dsh-invest-nav-item[data-nav-id="market"]:visible').last().click({ timeout: 3000 });
        await openMarketTab(page, 'a-share');
        await timeline.scrollIntoViewIfNeeded({ timeout: 3000 });
        await expect(timeline).toBeInViewport({ timeout: 3000 });
      }).toPass({ timeout: 30000 });
      await expect(timeline).toContainText(day!, { timeout: 25000 });
      await expect(timeline.locator('.dsh-invest-market-activity-plot polyline')).toBeVisible({ timeout: 25000 });
      await expect(surface.locator('[data-section="activity"]')).toContainText(day!);
      await timeline.evaluate(el => el.scrollIntoView({ block: 'center' }));
      await timeline.screenshot({ path: info.outputPath('latest-trading-day.png'), animations: 'disabled' });
      const slider = timeline.getByRole('slider');
      await slider.tap({ position: { x: 90, y: 35 } });
      await expect(timeline.getByRole('button', { name: '最新', exact: true })).toBeVisible();
      await timeline.screenshot({ path: info.outputPath('minute-inspection.png'), animations: 'disabled' });
      await timeline.getByRole('button', { name: /上证指数/ }).tap();
      await expect(page.getByTestId('instrument-detail-identity').last()).toContainText('000001');
    } finally {
      await page.setViewportSize({ width: 1440, height: 940 });
      await restorePreferences(page, { languageOnly: true });
    }
  });
});
