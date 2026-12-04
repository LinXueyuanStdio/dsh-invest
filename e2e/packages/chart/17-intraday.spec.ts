/**
 * 用户故事：在图表页点「分时」，用东财 A 股的 1 分钟历史画出整场分时。
 *
 * 行为轨迹：磁盘上种一张贵州茅台（eastmoney.sh.stock）→ 打开真实图表 →
 * 点顶栏「分时」→ 分时视图盖住画布，价格线/事实条/时间刻度都在 → 截图。
 *
 * 东财 `push2his` 按 IP 封，`scripts/e2e.mjs` 的 `mock-eastmoney` 只换 600519 的
 * `trends2`（1 分钟历史的上游），其它请求照常。分时在收盘后显示最近一场，
 * 所以不依赖当前是否开盘。
 */
import { mkdir, writeFile } from 'node:fs/promises';
import { join } from 'node:path';
import { expect, test } from '@playwright/test';
import { openChartTabs } from '../../support/chart.ts';

const SLUG = 'intraday-e2e';
const SYMBOL = 'eastmoney.sh.stock:600519';

/** 种一张茅台图（文档 + workspace + 索引）。 */
async function seedIntradayChart(): Promise<void> {
  const root = process.env.DSH_E2E_WORKSPACE;
  if (root === undefined || root === '') throw new Error('DSH_E2E_WORKSPACE 未设置');
  const charts = join(root, '.dsh', 'invest', 'charts');
  const cell = {
    id: 'c1',
    symbol: SYMBOL,
    provider: 'eastmoney.sh.stock',
    timeframe: '60',
    priceStyle: 'candles',
    bars: 300,
    watermark: true,
    replayWatermark: true,
    indicatorTitles: true,
    indicatorValues: true,
    statuslineParts: { logo: true, name: true, market: true, ohlc: true, change: true },
    drawings: { version: 1, drawings: [] },
    indicators: { manifest: [], natives: [] },
  };
  const document = {
    schemaVersion: 1,
    revision: 0,
    instrument: { venue: 'eastmoney.sh.stock', ticker: '600519' },
    symbol: SYMBOL,
    timeframe: '60',
    view: { from: 0, to: 0 },
    studies: [],
    drawings: [],
    reports: [],
    name: 'Intraday E2E',
    workspace: {
      version: 1,
      layout: '1',
      timezone: 'Asia/Shanghai',
      sync: {},
      charts: [cell],
      activeCellId: 'c1',
      timeframeFavorites: ['1', '15', '60', '240', 'D', 'W'],
      panels: { open: '' },
    },
  };
  await mkdir(join(charts, SLUG), { recursive: true });
  await writeFile(join(charts, SLUG, 'chart.json'), JSON.stringify(document, null, 2));
  await writeFile(join(charts, 'index.json'), JSON.stringify({
    schemaVersion: 1,
    open: [SLUG],
    active: SLUG,
  }, null, 2));
}

test.describe('US-20 图表 · 分时', () => {
  test('点「分时」→ 价格线/事实条/时间刻度；休市重开 0 请求', async ({ page }, testInfo) => {
    test.setTimeout(180_000);
    await seedIntradayChart();
    const minuteRequests: string[] = [];
    await page.route('**/dsh-invest/router/history*', async (route) => {
      const url = new URL(route.request().url());
      const timeframe = url.searchParams.get('timeframe') ?? '';
      const from = Number(url.searchParams.get('from') ?? '0');
      const to = Number(url.searchParams.get('to') ?? '0');
      const routeVenue = url.searchParams.get('venue');
      const routeTicker = url.searchParams.get('ticker');
      if (timeframe === '1m') {
        minuteRequests.push(url.toString());
        expect(routeVenue).toBe('eastmoney.sh.stock');
        expect(routeTicker).toBe('600519');
        expect(url.searchParams.has('instrument')).toBe(false);
      }
      const bars = timeframe === '1d'
        ? [{ time: from - 2 * 86_400_000, open: 1490, high: 1500, low: 1480, close: 1495, volume: 1e6 }]
        : timeframe === '1m'
          ? Array.from({ length: 240 }, (_, index) => {
            const price = 1500 + Math.sin(index / 12) * 12 + index * 0.02;
            return {
              time: from + index * 60_000,
              open: price,
              high: price + 0.5,
              low: price - 0.5,
              close: price,
              volume: 100 + index,
              quoteVolume: (100 + index) * price,
            };
          })
          : Array.from({ length: 30 }, (_, index) => ({
            time: to - (30 - index) * 3_600_000,
            open: 1500, high: 1505, low: 1495, close: 1500 + index,
          }));
      await route.fulfill({
        status: 200,
        contentType: 'application/json',
        body: JSON.stringify({ ok: true, asOf: Date.now(), data: { venue: routeVenue ?? 'eastmoney.sh.stock', bars } }),
      });
    });
    await openChartTabs(page);

    const action = page.getByRole('button', { name: /^(分时|Intraday)$/u }).first();
    await expect(action).toBeVisible({ timeout: 30_000 });
    await action.click();

    const view = page.locator('[data-testid="intraday-view"]');
    await expect(view).toBeVisible({ timeout: 30_000 });
    await expect(view).toHaveAttribute('data-status', 'ready', { timeout: 30_000 });
    await expect(view).toContainText(/均价|Avg/);
    await expect(view).toContainText(/昨收|Prev/);

    const line = view.locator('.dsh-invest-intraday-price');
    await expect(line).toBeVisible();
    const points = await line.getAttribute('points');
    expect(points?.trim().split(/\s+/).length ?? 0).toBeGreaterThan(2);

    // 时间刻度按场铺；东财替身的 lastTime 是 15:00。
    const time = view.locator('.dsh-invest-intraday-time');
    await expect(time).toContainText(/\d{2}:\d{2}/);
    await expect(time).toContainText('15:00');

    for (let i = 0; i < 3; i += 1) {
      const close = page.locator('[data-slot="toast-close"]').first();
      if (!(await close.isVisible().catch(() => false))) break;
      await close.click({ timeout: 3_000 }).catch(() => undefined);
    }
    await page.screenshot({ path: testInfo.outputPath('us20-intraday.png'), fullPage: true });
    await view.screenshot({ path: testInfo.outputPath('us20-intraday-view.png') });
    expect(minuteRequests.length).toBe(1);

    // 休市（收盘后）刷新：模式随文档恢复，前端缓存命中，0 次 1m 历史请求。
    await page.reload({ waitUntil: 'domcontentloaded' });
    await openChartTabs(page);
    const view2 = page.locator('[data-testid="intraday-view"]');
    await expect(view2).toBeVisible({ timeout: 30_000 });
    await expect(view2).toHaveAttribute('data-status', 'ready', { timeout: 30_000 });
    const before = minuteRequests.length;
    await page.waitForTimeout(2_000);
    expect(minuteRequests.length).toBe(before);
    // 关掉 Vela 的「实时不可用」toast，别让它压在图上。
    for (let i = 0; i < 3; i += 1) {
      const close = page.locator('[data-slot="toast-close"]').first();
      if (!(await close.isVisible().catch(() => false))) break;
      await close.click({ timeout: 3_000 }).catch(() => undefined);
    }
    await page.screenshot({ path: testInfo.outputPath('us20-intraday-cached.png'), fullPage: true });
  });
});
