/**
 * 用户故事：5 日分时用现有 5m 历史拼最近 5 场，并在分时里接入已有的副图指标。
 *
 * route 替身喂最近 5 场的 5m/1m 与 1d 历史（按真实 venue 时钟生成，不依赖上游）：
 * 点顶栏「5日」→ 5m 请求带窗口覆盖 5 场、画布记 5 个交易日分段 → 截图；
 * 再从已有「指标」入口添加 MACD → 出现独立副图 pane 与 MACD 图例 → 截图；
 * 切回「分时」再点「K线」退出，原周期恢复。
 */
import { mkdir, readFile, writeFile } from 'node:fs/promises';
import { join } from 'node:path';
import { expect, test, type Page } from '@playwright/test';
import { openChartSlug } from '../../support/chart.ts';
import { recentSessions } from '../../../packages/dsh-invest/src/shared/venue-session.ts';
import { SINA_STOCK_CLOCK } from '../../../integrations/dsh-invest-provider-sina/src/shared/stock.ts';

const SLUG = 'intraday-five-day';
const SYMBOL = 'sina.cn:sh600519';

interface FakeBar {
  readonly time: number;
  readonly open: number;
  readonly high: number;
  readonly low: number;
  readonly close: number;
  readonly volume: number;
  readonly quoteVolume: number;
}

function fakeHistory(now: number): { minute: FakeBar[]; fiveMinute: FakeBar[]; daily: FakeBar[]; span: { from: number; to: number } } {
  // 多喂一场：5 日深度请求会带一小时缓冲，真实历史里同样会多出前一日的尾巴。
  const sessions = recentSessions(SINA_STOCK_CLOCK, now, 6);
  const minute: FakeBar[] = [];
  const daily: FakeBar[] = [];
  let price = 1500;
  for (const session of sessions) {
    const dayStart = minute.length;
    const offsets: number[] = [];
    for (let index = 0; index < 120; index += 1) offsets.push(index);
    // 09:30–11:30 之后午休 90 分钟，再到 13:00–15:00。
    for (let index = 0; index < 120; index += 1) offsets.push(210 + index);
    for (const offset of offsets) {
      const open = price;
      const close = price + 0.02 + (offset % 5) * 0.01;
      const high = Math.max(open, close) + 0.03;
      const low = Math.min(open, close) - 0.03;
      minute.push({
        time: session.start + offset * 60_000,
        open,
        high,
        low,
        close,
        volume: 100 + offset,
        quoteVolume: (100 + offset) * close,
      });
      price = close;
    }
    const dayBars = minute.slice(dayStart);
    daily.push({
      time: session.start,
      open: dayBars[0]!.open,
      high: Math.max(...dayBars.map((bar) => bar.high)),
      low: Math.min(...dayBars.map((bar) => bar.low)),
      close: dayBars[dayBars.length - 1]!.close,
      volume: dayBars.reduce((sum, bar) => sum + bar.volume, 0),
      quoteVolume: 0,
    });
  }
  const fiveMinute: FakeBar[] = [];
  for (let index = 0; index < minute.length; index += 5) {
    const group = minute.slice(index, index + 5);
    const first = group[0]!;
    const last = group[group.length - 1]!;
    const volume = group.reduce((sum, bar) => sum + bar.volume, 0);
    fiveMinute.push({
      time: first.time,
      open: first.open,
      high: Math.max(...group.map((bar) => bar.high)),
      low: Math.min(...group.map((bar) => bar.low)),
      close: last.close,
      volume,
      quoteVolume: group.reduce((sum, bar) => sum + bar.quoteVolume, 0),
    });
  }
  // 开市时段内当前场的 end 是 15:00（未来），图表请求的 to 只会到 now。
  return {
    minute,
    fiveMinute,
    daily,
    span: {
      from: sessions[Math.max(0, sessions.length - 5)]!.start,
      to: Math.min(sessions[sessions.length - 1]!.end, now),
    },
  };
}

async function seed(mode: 'kline' | 'fiveDay' = 'kline'): Promise<void> {
  const fiveDay = mode === 'fiveDay';
  const root = process.env.DSH_E2E_WORKSPACE;
  if (root === undefined || root === '') throw new Error('DSH_E2E_WORKSPACE 未设置');
  const charts = join(root, '.dsh', 'invest', 'charts');
  const document = {
    schemaVersion: 1,
    revision: 0,
    instrument: { venue: 'sina.cn', ticker: 'sh600519' },
    symbol: SYMBOL,
    timeframe: fiveDay ? '5' : '60',
    ...(fiveDay ? {
      priceStyle: 'dsh-intraday-5d',
      intradayPrevious: { priceStyle: 'line', timeframe: '15' },
    } : {}),
    view: { from: 0, to: 0 },
    studies: [],
    drawings: [],
    reports: [],
    name: 'Intraday Five Day',
    workspace: {
      version: 1,
      layout: '1',
      timezone: 'Asia/Shanghai',
      sync: {},
      charts: [{
        id: 'c1',
        symbol: SYMBOL,
        provider: 'sina.cn',
        timeframe: fiveDay ? '5' : '60',
        priceStyle: fiveDay ? 'dsh-intraday-5d' : 'candles',
        bars: 300,
        watermark: true,
        replayWatermark: true,
        indicatorTitles: true,
        indicatorValues: true,
        statuslineParts: { logo: true, name: true, market: true, ohlc: true, change: true },
        drawings: { version: 1, drawings: [] },
        indicators: { manifest: [], natives: [] },
      }],
      activeCellId: 'c1',
      timeframeFavorites: ['1', '15', '60', '240', 'D', 'W'],
      panels: { open: '' },
    },
  };
  await mkdir(join(charts, SLUG), { recursive: true });
  await writeFile(join(charts, SLUG, 'chart.json'), JSON.stringify(document, null, 2));
}

async function mockHistory(page: Page): Promise<{ limits: number[]; urls: string[]; span: { from: number; to: number } }> {
  const { minute, fiveMinute, daily, span } = fakeHistory(Date.now());
  const limits: number[] = [];
  const urls: string[] = [];
  await page.route('**/dsh-invest/router/history*', (route) => {
    const url = new URL(route.request().url());
    const timeframe = url.searchParams.get('timeframe') ?? '1m';
    if (timeframe === '1d') {
      return route.fulfill({
        status: 200,
        contentType: 'application/json',
        body: JSON.stringify({ ok: true, asOf: Date.now(), data: { bars: daily } }),
      });
    }
    const limit = Number(url.searchParams.get('limit') ?? '300');
    limits.push(limit);
    urls.push(url.toString());
    const from = url.searchParams.get('from');
    const to = url.searchParams.get('to');
    let bars = timeframe === '5m' ? fiveMinute : minute;
    if (from !== null) bars = bars.filter((bar) => bar.time >= Number(from));
    if (to !== null) bars = bars.filter((bar) => bar.time <= Number(to));
    if (bars.length > limit) bars = bars.slice(-limit);
    return route.fulfill({
      status: 200,
      contentType: 'application/json',
      body: JSON.stringify({ ok: true, asOf: Date.now(), data: { bars } }),
    });
  });
  await page.route('**/dsh-invest/data/sina.cn/symbol*', (route) => route.fulfill({
    status: 200,
    contentType: 'application/json',
    body: JSON.stringify({
      ticker: 'sh600519',
      description: '贵州茅台',
      type: 'equity',
      market: 'stock',
      clock: SINA_STOCK_CLOCK,
    }),
  }));
  return { limits, urls, span };
}

async function closeDetailPanel(page: Page): Promise<void> {
  const close = page.locator('.vela-panel.vela-panel-dsh-invest-stock-detail .vela-panel-close').first();
  if (await close.isVisible().catch(() => false)) await close.click();
  await page.waitForTimeout(300);
}

test.describe('US-32 Vela 分时 · 5 日与副图指标', () => {
  test('5日 → 已有指标入口加 MACD 副图 → 分时 → K线', async ({ page }, testInfo) => {
    test.setTimeout(180_000);
    const requests = await mockHistory(page);
    await seed();
    await openChartSlug(page, SLUG);
    await expect(page.locator('.vela-widget-symbol').first()).toContainText(/600519|贵州茅台/i, { timeout: 60_000 });
    const root = page.locator('.dsh-invest-chart-root');
    await expect(root).toHaveAttribute('data-chart-state', 'ready', { timeout: 60_000 });

    const fiveDay = page.locator('[data-action-id="dsh-invest.intraday5d"]').first();
    await expect(fiveDay).toBeVisible({ timeout: 30_000 });
    await expect(fiveDay).toContainText(/5日|5D/);
    await fiveDay.click();

    await expect(page.locator('[data-action-id="dsh-invest.kline"]').first()).toBeVisible({ timeout: 15_000 });
    await expect(page.locator('[data-action-id="dsh-invest.intraday5d"]')).toHaveCount(0);
    await expect.poll(() => requests.urls.length > 0, { timeout: 30_000 }).toBe(true);
    const minuteRequests = requests.urls.map((value) => new URL(value))
      .filter((url) => url.searchParams.get('timeframe') === '5m');
    const froms = minuteRequests.map((url) => Number(url.searchParams.get('from'))).filter(Number.isFinite);
    const tos = minuteRequests.map((url) => Number(url.searchParams.get('to'))).filter(Number.isFinite);
    expect(froms.length).toBeGreaterThan(0);
    expect(Math.min(...froms)).toBeLessThanOrEqual(requests.span.from);
    expect(Math.max(...tos)).toBeGreaterThanOrEqual(requests.span.to);
    await expect(page.locator('canvas[data-intraday-mode="5d"]').first()).toBeVisible({ timeout: 30_000 });
    await expect(page.locator('canvas[data-intraday-days="5"]').first()).toBeVisible({ timeout: 30_000 });
    await closeDetailPanel(page);
    await page.waitForTimeout(300);
    await page.screenshot({ path: testInfo.outputPath('intraday-five-day.png') });

    // 副图指标走图表已有的「指标」选择器与 Vela 的独立 pane 机制。
    await expect(page.locator('[data-vela-pane^="pane-"]')).toHaveCount(0);
    const trigger = page.locator('[data-action-id="dsh-invest-indicator--picker"]:visible').first();
    await expect(trigger).toBeVisible({ timeout: 20_000 });
    await trigger.click();
    const dialog = page.locator('.dsh-invest-indicator-dialog');
    await expect(dialog).toBeVisible({ timeout: 20_000 });
    const search = dialog.getByRole('combobox', { name: /搜索指标|Search indicators/ });
    await search.fill('macd');
    const row = dialog.locator('.dsh-invest-indicator-row').filter({ hasText: /MACD/i }).first();
    await expect(row).toBeVisible({ timeout: 20_000 });
    await row.click();
    await row.locator('.dsh-invest-indicator-add').click();
    await expect(row.locator('[data-action="remove"]')).toBeVisible({ timeout: 15_000 });
    await page.keyboard.press('Escape');
    await expect(dialog).toBeHidden({ timeout: 15_000 });

    await expect(page.locator('[data-vela-pane^="pane-"]')).toHaveCount(1, { timeout: 20_000 });
    await expect(root).toContainText('MACD', { timeout: 20_000 });
    await expect(page.locator('canvas[data-intraday-mode="5d"]').first()).toBeVisible({ timeout: 20_000 });
    await page.waitForTimeout(500);
    await page.screenshot({ path: testInfo.outputPath('intraday-five-day-macd.png') });

    // 回 1 日分时再退出：K线动作两种分时都有。
    await page.locator('[data-action-id="dsh-invest.intraday"]').first().click();
    await expect(page.locator('[data-action-id="dsh-invest.intraday5d"]').first()).toBeVisible({ timeout: 20_000 });
    await expect(page.locator('canvas[data-intraday-days="1"]').first()).toBeVisible({ timeout: 20_000 });
    await page.locator('[data-action-id="dsh-invest.kline"]').first().click();
    await expect(page.locator('[data-action-id="dsh-invest.intraday5d"]').first()).toBeVisible({ timeout: 20_000 });
    await expect(page.locator('[data-action-id="dsh-invest.kline"]')).toHaveCount(0);
    await expect(root).toHaveAttribute('data-chart-state', 'ready', { timeout: 30_000 });
  });

  test('折线 → 分时 → 五日 → 15 分钟 → 分时 → K 线样式，周期与交互锁跟随最后选择', async ({ page }) => {
    await mockHistory(page);
    await seed();
    await openChartSlug(page, SLUG);
    const root = page.locator('.dsh-invest-chart-root');
    const style = root.locator('.vela-widget-style').first();
    const tf = root.locator('.vela-widget-tf[aria-current="true"]').first();
    const one = root.locator('[data-action-id="dsh-invest.intraday"]').first();
    const five = root.locator('[data-action-id="dsh-invest.intraday5d"]').first();
    const select = async (label: RegExp) => {
      await style.click();
      await page.locator('.vela-menu:visible').last().locator('.vela-menu-item').filter({ hasText: label }).click();
    };
    await expect(one).toBeVisible({ timeout: 60_000 });
    await select(/^(折线|Line)$/);
    await one.click();
    await five.click();
    await expect(tf).toHaveText(/^5(m|分)/);
    await root.locator('.vela-widget-tf').filter({ hasText: /^15(m|分)/ }).click();
    await expect(tf).toHaveText(/^15(m|分)/);
    await expect(style).toHaveAttribute('aria-label', /折线|Line/);
    await expect(root.locator('[data-dsh-intraday]')).toHaveCount(0);
    await one.click();
    await select(/^(K线|Candles)$/);
    await expect(root).toHaveAttribute('data-chart-state', 'ready');
    await expect(tf).toHaveText(/^1(m|分)/);
    await expect(style).toHaveAttribute('aria-label', /K线|Candles/);
    await expect(root.locator('[data-dsh-intraday]')).toHaveCount(0);
    await expect(root.locator('.vela-sl-ohlc').first()).toBeVisible();
    const file = join(process.env.DSH_E2E_WORKSPACE!, '.dsh', 'invest', 'charts', SLUG, 'chart.json');
    await expect.poll(async () => {
      const saved = JSON.parse(await readFile(file, 'utf8'));
      return [saved.priceStyle, saved.timeframe, saved.intradayPrevious];
    }).toEqual(['candles', '1', undefined]);
  });

  test('文档已记 5 日分时 → 重开按最近 5 场恢复', async ({ page }, testInfo) => {
    test.setTimeout(180_000);
    await mockHistory(page);
    await seed('fiveDay');
    await openChartSlug(page, SLUG);
    const root = page.locator('.dsh-invest-chart-root');
    await expect(root).toHaveAttribute('data-chart-state', 'ready', { timeout: 60_000 });
    await expect(page.locator('[data-action-id="dsh-invest.kline"]').first()).toBeVisible({ timeout: 30_000 });
    await expect(page.locator('canvas[data-intraday-mode="5d"]').first()).toBeVisible({ timeout: 30_000 });
    await expect(page.locator('canvas[data-intraday-days="5"]').first()).toBeVisible({ timeout: 30_000 });
    await page.screenshot({ path: testInfo.outputPath('intraday-five-day-restored.png') });
    await root.locator('[data-action-id="dsh-invest.kline"]').first().click();
    await expect(root.locator('.vela-widget-style').first()).toHaveAttribute('aria-label', /折线|Line/);
    await expect(root.locator('.vela-widget-tf[aria-current="true"]').first()).toHaveText(/^15(m|分)/);
  });
});
