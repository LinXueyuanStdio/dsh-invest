/**
 * 用户故事 114：会话面板里的「盯盘」与「交易」。
 *
 * 轨迹：在一个新会话里先生成自选与一条绑定到当前会话的 paper 执行会话 →
 * 收起右侧栏让会话面板停靠 → 面板里出现自选行情和这条执行会话的权益/浮亏/
 * 持仓/待审批 → hover 自选行看标的 header 与只读 K 线（币 24h 1m / A 股分时）→
 * 点执行会话行进入执行会话整页；再收起右侧栏、点自选行进标的页。
 *
 * 会话先用脚本化模型的一轮文本回复变成非空白（面板开关只在非空白 Chat View 里
 * 出现），自选与执行会话再通过 e2e 的 seed 接口创建（与其它故事同一条路）。
 * 报价与 K 线用固定替身，保证两条不同时钟/周期的图都能稳定断言。
 */

import { expect, test, type Page } from '@playwright/test';
import { appUrl, unique } from '../../support/env.ts';
import { dismissStartupGates } from '../../support/gates.ts';
import { openTrading, seedJsonlSession } from '../../support/trading.ts';
import { quoteKeyOf, seedWatchlist } from '../../support/watchlist.ts';
import { shot } from '../../support/shot.ts';

/** 在会话输入框里发一句话（Lexical contenteditable，`fill` 不进编辑器状态）。 */
async function sendMessage(page: Page, text: string): Promise<void> {
  const composer = page.locator('[data-input-scroll] [contenteditable="true"]').first();
  await expect(composer).toBeVisible({ timeout: 30_000 });
  await composer.click();
  await page.keyboard.insertText(text);
  await expect(composer).toContainText(text.slice(0, 6), { timeout: 10_000 });
  await composer.press('Enter');
}

/** 收起右侧栏：它占着右边时，会话面板没有停靠空间。 */
async function collapseRightSidebar(page: Page): Promise<void> {
  await page.getByRole('button', { name: /收起右侧边栏|Collapse right sidebar/i }).first().click();
  await expect(page.locator('[data-rightbar-collapsed]')).toHaveCount(1, { timeout: 10_000 });
  await page.waitForTimeout(800);
}

/** 会话面板在收起右侧栏后自动停靠；已经关了才点开关。 */
async function openSessionPanel(page: Page): Promise<void> {
  const panel = page.locator('[data-session-panel]').first();
  if ((await panel.count()) === 0 || !(await panel.isVisible().catch(() => false))) {
    await page.locator('[data-session-panel-toggle]').first().click();
  }
  await expect(panel).toBeVisible({ timeout: 10_000 });
}

/** A 股最近一场在 15:00 收盘之后的同一日期，保证分时图覆盖完整上午/下午与午休。 */
function todayAfterClose(): number {
  const parts = new Intl.DateTimeFormat('en-US', {
    timeZone: 'Asia/Shanghai',
    year: 'numeric',
    month: '2-digit',
    day: '2-digit',
  }).formatToParts(new Date());
  const value = (type: string): string => parts.find((part) => part.type === type)?.value ?? '';
  return Date.parse(`${value('year')}-${value('month')}-${value('day')}T16:00:00+08:00`);
}

function historyInterval(timeframe: string): number {
  const match = /^(\d+)([smhd])$/.exec(timeframe);
  if (match === null) return 60_000;
  const unit = { s: 1_000, m: 60_000, h: 3_600_000, d: 86_400_000 }[match[2] as 's' | 'm' | 'h' | 'd'];
  return Number(match[1]) * (unit ?? 60_000);
}

interface E2eBar {
  readonly time: number;
  readonly open: number;
  readonly high: number;
  readonly low: number;
  readonly close: number;
  readonly volume: number;
}

interface E2eFacts {
  readonly open: number;
  readonly high: number;
  readonly low: number;
  readonly close: number;
}

function factsOfBars(bars: readonly E2eBar[]): E2eFacts {
  const first = bars[0]!;
  const last = bars[bars.length - 1]!;
  return {
    open: first.open,
    high: Math.max(...bars.map((bar) => bar.high)),
    low: Math.min(...bars.map((bar) => bar.low)),
    close: last.close,
  };
}

/** 24h / 1m 的固定走势：前 60 分钟横盘，中段给出高点与低点，最后收在报价最新价。 */
function btcBarsOf(now: number): E2eBar[] {
  const count = 1440;
  const start = 44_306.36;
  const end = 43_887.83;
  const peak = 45_239.99;
  const trough = 43_411;
  const closeAt = (index: number): number => {
    if (index < 60) return start;
    if (index < 360) return start + (peak - start) * ((index - 60) / 300);
    if (index < 840) return peak - (peak - trough) * ((index - 360) / 480);
    if (index === count - 1) return end;
    return trough + (end - trough) * ((index - 840) / (count - 1 - 840));
  };
  return Array.from({ length: count }, (_, index): E2eBar => {
    const close = closeAt(index);
    const open = index === 0 ? start : closeAt(index - 1);
    const wick = 8 + (index % 7);
    return {
      time: now - (count - index) * 60_000,
      open,
      high: Math.max(open, close) + wick,
      low: Math.min(open, close) - wick,
      close,
      volume: 100 + (index % 11),
    };
  });
}

/** A 股最近一场的固定分时：开盘 1502、最高 1520、最低 1495、收 1513。 */
function aShareBarsOf(count: number, to: number, interval: number): E2eBar[] {
  const start = 1_502;
  const peak = 1_520;
  const trough = 1_495;
  const end = 1_513;
  const flat = Math.min(20, Math.floor(count / 4));
  const peakAt = Math.max(flat + 1, Math.floor(count * 0.35));
  const troughAt = Math.max(peakAt + 1, Math.floor(count * 0.68));
  const closeAt = (index: number): number => {
    if (index < flat) return start;
    if (index < peakAt) return start + (peak - start) * ((index - flat) / (peakAt - flat));
    if (index < troughAt) return peak - (peak - trough) * ((index - peakAt) / (troughAt - peakAt));
    if (index === count - 1) return end;
    return trough + (end - trough) * ((index - troughAt) / (count - 1 - troughAt));
  };
  return Array.from({ length: count }, (_, index): E2eBar => {
    const close = closeAt(index);
    const open = index === 0 ? start : closeAt(index - 1);
    const wick = 0.6 + (index % 5) * 0.1;
    return {
      time: to - (count - 1 - index) * interval,
      open,
      high: Math.min(peak, Math.max(open, close) + wick),
      low: Math.max(trough, Math.min(open, close) - wick),
      close,
      volume: 100 + (index % 11),
    };
  });
}

/** 两条可断言的行情：一条 24h 的币，一条 A 股；spark 走 store 的慢字段路径。 */
function quotesFor(now: number, btcBars?: readonly E2eBar[]) {
  const sparkOf = (base: number, amplitude: number, count: number) => {
    const sparkTimes = Array.from({ length: count }, (_, index) => now - (count - 1 - index) * 60_000);
    const spark = Array.from({ length: count }, (_, index) =>
      base + Math.sin(index / 3) * amplitude + (index / count) * amplitude * 0.4);
    return { spark, sparkTimes, sparkAxis: { windows: [[sparkTimes[0]!, now + 60_000]] } };
  };
  const btcFacts = btcBars === undefined
    ? { open: 44_306.36, high: 45_239.99, low: 43_411, close: 43_887.83 }
    : factsOfBars(btcBars);
  const btcPrice = btcFacts.close;
  const btcPct = ((btcPrice - btcFacts.open) / btcFacts.open) * 100;
  const btcPrev = btcFacts.open;
  const btcSpark = btcBars === undefined
    ? sparkOf(btcPrice, 210, 36)
    : {
      spark: btcBars.slice(-36).map((bar) => bar.close),
      sparkTimes: btcBars.slice(-36).map((bar) => bar.time),
    };
  const aPrice = 1_513;
  const aPrev = 1_500;
  return [
    {
      key: quoteKeyOf('binance', 'BTC/USDT', 'spot'),
      venue: 'binance',
      market: 'spot',
      ticker: 'BTC/USDT',
      code: 'BTC/USDT',
      name: 'Bitcoin',
      price: btcPrice,
      prevClose: btcPrev,
      pct: btcPct,
      chg: btcPrice - btcPrev,
      open: btcFacts.open,
      high: btcFacts.high,
      low: btcFacts.low,
      volume: 1_200,
      amount: 52_000_000,
      ...btcSpark,
      providerId: 'e2e',
      asOf: now,
      fetchedAt: now,
      stale: false,
    },
    {
      key: quoteKeyOf('tencent', '600519', 'stock'),
      venue: 'tencent',
      market: 'stock',
      ticker: '600519',
      code: '600519',
      name: '贵州茅台',
      price: aPrice,
      prevClose: aPrev,
      pct: ((aPrice - aPrev) / aPrev) * 100,
      chg: aPrice - aPrev,
      open: 1_502,
      high: 1_520,
      low: 1_495,
      volume: 1_200,
      amount: 1_800_000,
      ...sparkOf(aPrice, 6, 48),
      providerId: 'e2e',
      asOf: now,
      fetchedAt: now,
      stale: false,
    },
  ];
}

test.describe('US-114 会话面板的盯盘与交易组件', () => {
  test.skip(process.env.DSH_E2E_SCRIPTED_MODEL !== '1', '需要脚本化模型（DSH_E2E_SCRIPTED_MODEL=1）');

  test('自选行情与当前会话绑定的执行会话出现在会话面板，并且可以点进对应页面', async ({ page }, testInfo) => {
    test.setTimeout(300_000);
    await page.goto(appUrl(), { waitUntil: 'domcontentloaded' });
    await expect(page.locator('body')).toContainText(/探索|DeepSeek|Harness/, { timeout: 20_000 });
    await dismissStartupGates(page);

    const newSession = page.getByRole('button', { name: /^(new session|新建会话|新会话)$/i }).first();
    if (await newSession.isVisible().catch(() => false)) {
      await newSession.click({ timeout: 8_000 }).catch(() => {});
      await page.waitForTimeout(1_500);
      await dismissStartupGates(page);
    }

    const fixtureNow = Date.now();
    const btcBars = btcBarsOf(fixtureNow);
    const btcHistoryLimits: number[] = [];
    await page.route('**/watchlist/quotes*', async (route) => {
      await route.fulfill({
        status: 200,
        contentType: 'application/json',
        body: JSON.stringify({ ok: true, quotes: quotesFor(Date.now(), btcBars) }),
      });
    });

    await seedWatchlist(page, {
      groups: [{ id: 'g-session-panel', name: 'Watchlist', parentId: null, order: 0 }],
      items: [
        {
          id: 'm-session-panel',
          venue: 'binance',
          market: 'spot',
          ticker: 'BTC/USDT',
          name: 'Bitcoin',
          groupId: 'g-session-panel',
          order: 0,
          addedAt: Date.now(),
          pinned: true,
        },
        {
          id: 'm-session-panel-600519',
          venue: 'tencent',
          market: 'stock',
          ticker: '600519',
          name: '贵州茅台',
          family: 'stock',
          groupId: 'g-session-panel',
          order: 1,
          addedAt: Date.now(),
          pinned: false,
        },
      ],
    });

    /*
     * 先让会话有一轮对话：会话面板开关只在非空白的 Chat View 的 header 里出现。
     * `e2e-pine` 是脚本化模型的收尾标记，不触发工具，只回一句话。
     */
    await sendMessage(page, 'e2e-pine 会话面板');
    await expect(page.locator('body')).toContainText(/收到 Pine 信号/, { timeout: 60_000 });

    // 打开投资 tab 让 seed 拿到当前 agent session 的工作区，再建一条绑定到它的执行会话。
    await openTrading(page);
    const seeded = await seedJsonlSession(page, unique('E2E Session Panel'), 'e2e-session-panel');

    await collapseRightSidebar(page);
    await openSessionPanel(page);

    const watchSection = page.locator('[data-session-panel-section="dsh-invest-watchlist.watch"]');
    const watchRow = watchSection.getByTestId('watchlist-panel-row').filter({ hasText: 'Bitcoin' });
    const aShareRow = watchSection.getByTestId('watchlist-panel-row').filter({ hasText: '贵州茅台' });
    await expect(watchRow).toBeVisible({ timeout: 20_000 });
    await expect(watchRow).toContainText('Bitcoin');
    await expect(aShareRow).toBeVisible({ timeout: 20_000 });
    // 行情由订阅/慢字段快照填充：等到数字出现，而不是只看到名字和占位符。
    await expect(watchRow).toContainText(/\d/, { timeout: 30_000 });
    await expect(watchRow.getByTestId('watchlist-panel-spark'))
      .toHaveAttribute('data-spark', 'ready', { timeout: 45_000 });
    await expect(aShareRow.getByTestId('watchlist-panel-spark'))
      .toHaveAttribute('data-spark', 'ready', { timeout: 45_000 });

    /*
     * hover 图的历史用固定 K 线，避免测试依赖交易所当天的分钟数据；价格仍是页面
     * 自己的真实订阅。图会用 1m 周期请求 24 小时窗口。
     */
    await page.route('**/dsh-invest/router/history*', async (route) => {
      const url = new URL(route.request().url());
      const venue = url.searchParams.get('venue') ?? '';
      const timeframe = url.searchParams.get('timeframe') ?? '1m';
      const to = Number(url.searchParams.get('to') ?? Date.now());
      const requested = Number(url.searchParams.get('limit') ?? 120);
      if (venue === 'binance' && timeframe === '1m') {
        btcHistoryLimits.push(Number.isFinite(requested) ? requested : 0);
        // 模拟交易所单页上限：客户端要 24h 的 1440 根，这里只回 1000 根。
        const limit = Math.max(2, Math.min(Number.isFinite(requested) ? requested : 120, 1000));
        const bars = btcBars.filter((bar) => bar.time <= to).slice(-limit);
        await route.fulfill({
          status: 200,
          contentType: 'application/json',
          body: JSON.stringify({ ok: true, asOf: Date.now(), data: { bars } }),
        });
        return;
      }
      const interval = historyInterval(timeframe);
      const limit = Math.max(2, Math.min(Number.isFinite(requested) ? requested : 120, 1500));
      if (venue === 'tencent' && timeframe === '1m') {
        const bars = aShareBarsOf(limit, to, interval);
        await route.fulfill({
          status: 200,
          contentType: 'application/json',
          body: JSON.stringify({ ok: true, asOf: Date.now(), data: { bars } }),
        });
        return;
      }
      const aShare = venue === 'tencent';
      const base = aShare ? 1_510 : 43_700;
      const amplitude = aShare ? 8 : 260;
      const step = aShare ? 0.005 : 0.2;
      const spread = aShare ? 0.6 : 15;
      const bars = Array.from({ length: limit }, (_, index) => {
        const time = to - (limit - 1 - index) * interval;
        const close = base + Math.sin(index / 18) * amplitude + index * step;
        const open = close - spread;
        return {
          time,
          open,
          high: Math.max(open, close) + spread,
          low: Math.min(open, close) - spread,
          close,
          volume: 10 + index % 7,
        };
      });
      await route.fulfill({
        status: 200,
        contentType: 'application/json',
        body: JSON.stringify({ ok: true, asOf: Date.now(), data: { bars } }),
      });
    });
    await watchRow.hover();
    const hoverCard = page.getByTestId('watchlist-panel-hover');
    await expect(hoverCard).toBeVisible({ timeout: 20_000 });
    await expect(hoverCard).toContainText(/Bitcoin|BTC/i);
    await expect(hoverCard).toContainText(/High|最高/);
    const hoverChart = page.getByTestId('quote-hover-chart');
    await expect(hoverChart).toHaveAttribute('data-mode', 'window', { timeout: 30_000 });
    await expect(hoverChart).toHaveAttribute('data-status', 'ready', { timeout: 30_000 });
    const hoverChartSvg = hoverChart.locator('svg[data-testid="quote-hover-chart-svg"]');
    await expect(hoverChartSvg).toBeVisible({ timeout: 20_000 });
    // 1440 根被单页 1000 根截断后，客户端要再向更早翻一页。
    expect(btcHistoryLimits.some((limit) => limit > 1000)).toBe(true);
    expect(btcHistoryLimits.length).toBeGreaterThanOrEqual(2);
    const canvasHost = hoverChart.locator('.dsh-invest-quote-chart-canvas');
    const sourceBars = Number(await canvasHost.getAttribute('data-source-bars'));
    const chartBars = Number(await canvasHost.getAttribute('data-chart-bars'));
    expect(sourceBars).toBeGreaterThan(1400);
    expect(chartBars).toBeLessThanOrEqual(300);
    expect(await canvasHost.getAttribute('data-interval')).toBe('6');
    await expect(hoverChartSvg).toContainText('24H');
    await expect(hoverChartSvg).toContainText(/Open|开盘/);
    await expect.poll(async () => {
      const header = await hoverCard.getByTestId('watchlist-panel-hover-price').textContent();
      const current = await hoverChart.getByTestId('quote-hover-chart-current-price').textContent();
      return current === header;
    }, { timeout: 10_000 }).toBe(true);
    await page.waitForTimeout(300);
    await shot(page, testInfo, 'us114-session-panel-hover');
    await page.mouse.move(400, 200);
    await expect(hoverCard).toBeHidden({ timeout: 10_000 });

    // 暗色下再开一次，图与卡片都不依赖浅色变量。
    await page.evaluate(() => { document.body.setAttribute('data-ds-dark-theme', ''); });
    await watchRow.hover();
    await expect(hoverCard).toBeVisible({ timeout: 20_000 });
    await expect(hoverChart).toHaveAttribute('data-status', 'ready', { timeout: 30_000 });
    await page.waitForTimeout(300);
    await shot(page, testInfo, 'us114-session-panel-hover-dark');
    await page.mouse.move(400, 200);
    await expect(hoverCard).toBeHidden({ timeout: 10_000 });
    await page.evaluate(() => { document.body.removeAttribute('data-ds-dark-theme'); });

    // A 股走最近一场的日内分时：同一条 hover 入口，图形态由 venue 的时钟决定。
    // 固定到当天收盘后，分时才覆盖完整上下午与午休。
    await page.clock.setFixedTime(todayAfterClose());
    await aShareRow.hover();
    await expect(hoverCard).toBeVisible({ timeout: 20_000 });
    await expect(hoverCard).toContainText('贵州茅台');
    await expect(hoverCard).toContainText('600519');
    await expect(hoverChart).toHaveAttribute('data-mode', 'intraday', { timeout: 30_000 });
    await expect(hoverChart).toHaveAttribute('data-status', 'ready', { timeout: 30_000 });
    await expect(hoverChartSvg).toBeVisible({ timeout: 20_000 });
    await expect(hoverChartSvg).toContainText('09:30');
    await expect(hoverChartSvg).toContainText('11:30');
    await expect(hoverChartSvg).toContainText('13:00');
    await expect(hoverChartSvg).toContainText('15:00');
    await expect(hoverChartSvg).toContainText(/午休|Lunch/);
    await expect(hoverChartSvg).toContainText(/均价|Avg/);
    await expect(hoverChartSvg).toContainText(/昨收|Prev close/);
    await expect.poll(async () => {
      const header = await hoverCard.getByTestId('watchlist-panel-hover-price').textContent();
      const current = await hoverChart.getByTestId('quote-hover-chart-current-price').textContent();
      return current === header;
    }, { timeout: 10_000 }).toBe(true);
    await page.waitForTimeout(300);
    await shot(page, testInfo, 'us114-session-panel-hover-a-share');
    await page.mouse.move(400, 200);
    await expect(hoverCard).toBeHidden({ timeout: 10_000 });
    await page.clock.setFixedTime(Date.now());

    const tradingSection = page.locator('[data-session-panel-section="dsh-invest.trading"]');
    const tradingRow = tradingSection.locator(
      `[data-testid="session-trading-row"][data-executor-session-id="${seeded.executorSessionId}"]`,
    );
    await expect(tradingRow).toBeVisible({ timeout: 20_000 });
    await expect(tradingSection.getByTestId('session-trading-metric')).toHaveCount(4, { timeout: 20_000 });
    await shot(page, testInfo, 'us114-session-panel');

    await tradingRow.locator('button').click();
    await expect(page.locator(
      `[data-executor-session-page][data-executor-session-id="${seeded.executorSessionId}"]`,
    )).toBeVisible({ timeout: 30_000 });

    await collapseRightSidebar(page);
    await openSessionPanel(page);
    await page.locator('[data-session-panel-section="dsh-invest-watchlist.watch"]')
      .getByTestId('watchlist-panel-row').filter({ hasText: 'Bitcoin' }).locator('button').click();
    await expect(page.getByTestId('instrument-detail-identity')).toContainText(/Bitcoin|BTC/i, { timeout: 30_000 });
  });
});
