/**
 * 用户故事 114：会话面板里的「自选」与「交易」。
 *
 * 轨迹：在一个新会话里先生成自选与一条绑定到当前会话的 paper 执行会话 →
 * 收起右侧栏让会话面板停靠 → 面板里出现 5 条轮换的自选与展开后按涨幅排序的
 * 全部自选 → hover 自选行看标的 header 与只读 K 线（币 24h 1m / A 股分时）→
 * 交易行的内联下拉切到实盘看只读空态、切回绑定会话并点「打开交易」进执行会话
 * 整页 → 下一笔 paper 单 → 回会话面板看真实持仓行并 hover 看标的详情（上方 K 线+成交量、下方盈亏/收益率曲线）、hover 权益行
 * 看权益详情与曲线；再收起右侧栏、点自选行进标的页。
 *
 * 会话先用脚本化模型的一轮文本回复变成非空白（面板开关只在非空白 Chat View 里
 * 出现），自选与执行会话再通过 e2e 的 seed 接口创建（与其它故事同一条路）。
 * 报价与 K 线走真实数据面；BTC 的 24h 历史仍按真实分页，A 股分时直接用行情 spark，
 * 卡头开高低取自行情快照（A 股宿主补当日分钟线）。
 */

import { expect, test, type Page } from '@playwright/test';
import { appUrl, unique } from '../../support/env.ts';
import { dismissStartupGates } from '../../support/gates.ts';
import { openTrading, placePaperOrder, seedJsonlSession } from '../../support/trading.ts';
import { seedWatchlist } from '../../support/watchlist.ts';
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

/** 当天 16:00 之后；让 venue 计划落在完整交易时段，不伪造行情 spark。 */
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

test.describe('US-114 会话面板的自选与交易组件', () => {
  test.skip(process.env.DSH_E2E_SCRIPTED_MODEL !== '1', '需要脚本化模型（DSH_E2E_SCRIPTED_MODEL=1）');

  test('自选行情与当前会话绑定的执行会话出现在会话面板，并且可以点进对应页面', async ({ page }, testInfo) => {
    test.setTimeout(300_000);
    // 模拟插件热重载前已在页面里的旧版固定 id 样式；新版本必须继续注入自己的样式。
    await page.addInitScript(() => {
      const style = document.createElement('style');
      style.id = 'dsh-invest-asset-styles';
      style.textContent = '/* stale asset stylesheet */';
      const append = (): void => { (document.head ?? document.documentElement)?.appendChild(style); };
      if (document.head !== null) append();
      else document.addEventListener('DOMContentLoaded', append, { once: true });
    });
    let homeLoads = 0;
    page.on('console', (message) => {
      if (message.text().includes('[dsh-invest-home] 首页已注册到导航组')) homeLoads += 1;
    });
    await page.goto(appUrl(), { waitUntil: 'domcontentloaded' });
    await expect(page.locator('body')).toContainText(/探索|DeepSeek|Harness/, { timeout: 20_000 });
    // 新构建的客户端插件由宿主在首次加载后重建并重载一次页面；等这次重载落定再建会话。
    await expect.poll(() => homeLoads, { timeout: 20_000 }).toBeGreaterThanOrEqual(2).catch(() => undefined);
    await dismissStartupGates(page);

    const newSession = page.getByRole('button', { name: /^(new session|新建会话|新会话)$/i }).first();
    if (await newSession.isVisible().catch(() => false)) {
      await newSession.click({ timeout: 8_000 }).catch(() => {});
      await page.waitForTimeout(1_500);
      await dismissStartupGates(page);
    }

    const btcHistoryLimits: number[] = [];
    page.on('request', (request) => {
      const url = new URL(request.url());
      if (url.pathname.endsWith('/dsh-invest/router/history')
        && url.searchParams.get('venue') === 'binance'
        && url.searchParams.get('timeframe') === '1m') {
        btcHistoryLimits.push(Number(url.searchParams.get('limit') ?? 0));
      }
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
        ...([
          ['002594', '比亚迪', 2],
          ['300750', '宁德时代', 3],
          ['600036', '招商银行', 4],
          ['601318', '中国平安', 5],
          ['000858', '五粮液', 6],
        ] as const).map(([ticker, name, order]) => ({
          id: `m-session-panel-${ticker}`,
          venue: 'tencent',
          market: 'stock',
          ticker,
          name,
          family: 'stock',
          groupId: 'g-session-panel',
          order,
          addedAt: Date.now(),
          pinned: false,
        })),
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
    const watchSpark = watchRow.getByTestId('watchlist-panel-spark');
    await expect(watchSpark).toHaveAttribute('data-spark', 'ready', { timeout: 20_000 });
    await expect.poll(async () => await watchSpark.evaluate((node) => (node as HTMLElement).style.backgroundImage))
      .toContain('stroke-dasharray');
    await expect(aShareRow).toBeVisible({ timeout: 20_000 });
    // 行情由订阅/慢字段快照填充：等到数字出现，而不是只看到名字和占位符。
    await expect(watchRow).toContainText(/\d/, { timeout: 30_000 });
    await expect(watchRow.getByTestId('watchlist-panel-spark'))
      .toHaveAttribute('data-spark', 'ready', { timeout: 45_000 });
    await expect(aShareRow.getByTestId('watchlist-panel-spark'))
      .toHaveAttribute('data-spark', 'ready', { timeout: 45_000 });

    // 标题尾部是自选总数；默认只轮换 5 条，左下角是展开。
    await expect(watchSection.getByTestId('watchlist-panel-count-value')).toHaveText('7');
    const watchToggle = watchSection.getByTestId('watchlist-panel-toggle');
    const watchOpen = watchSection.getByTestId('watchlist-panel-open');
    await expect(watchToggle).toBeVisible();
    await expect(watchOpen).toBeVisible();
    await expect(watchToggle).toContainText(/展开|Expand/);
    await expect(watchOpen).toContainText(/打开自选|Open watchlist/);
    await expect(watchSection.getByTestId('watchlist-panel-row')).toHaveCount(5);
    await shot(page, testInfo, 'us114-session-panel-watch-default');

    // 展开列出全部标的，按涨幅从高到低排序，左下角变成收起；此时不再轮换。
    await watchToggle.locator('button').click();
    await expect(watchToggle).toContainText(/收起|Collapse/);
    await expect(watchSection.getByTestId('watchlist-panel-row')).toHaveCount(7);
    await expect.poll(async () => {
      const texts = await watchSection.getByTestId('watchlist-panel-row')
        .locator('[data-testid="watchlist-panel-pct"]').allTextContents();
      if (texts.length !== 7 || texts.some((text) => !/[-+]?\d/.test(text))) return false;
      const values = texts.map((text) => Number.parseFloat(text.replace(/[+%]/g, '')));
      return values.every((value, index) => index === 0 || values[index - 1]! >= value);
    }, { timeout: 30_000 }).toBe(true);
    await shot(page, testInfo, 'us114-session-panel-watch-expanded');

    await watchToggle.locator('button').click();
    await expect(watchToggle).toContainText(/展开|Expand/);
    await expect(watchSection.getByTestId('watchlist-panel-row')).toHaveCount(5);
    await expect(watchOpen).toBeVisible();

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
    expect(chartBars).toBeGreaterThan(1400);
    expect(await canvasHost.getAttribute('data-interval')).toBe('1');
    await expect(hoverChartSvg).toContainText('24H');
    await expect(hoverChartSvg).toContainText(/Open|开盘/);
    await expect(hoverChartSvg).toContainText('0.00%');
    await expect(hoverChart.locator('[data-testid="quote-hover-volume"] rect').first()).toBeVisible();
    await expect.poll(async () => {
      const header = await hoverCard.getByTestId('watchlist-panel-hover-price').textContent();
      const current = await hoverChart.getByTestId('quote-hover-chart-current-price').textContent();
      return current === header;
    }, { timeout: 10_000 }).toBe(true);
    // 当前价标签贴着左轴，不能压到最右边的最新走势。
    const pillX = Number(await hoverChart.locator('[data-testid="quote-hover-current-pill"] rect').getAttribute('x'));
    const viewWidth = await hoverChartSvg.evaluate((element) => (element as SVGSVGElement).viewBox.baseVal.width);
    expect(pillX).toBeLessThan(viewWidth / 2);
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

    // A 股走日内分时：图直接复用行情 spark 的整场横轴，不伪造全天数据。
    // 浏览器时钟固定在当天收盘后只让 venue 计划落在最终交易时段。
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
    // 腾讯分钟 K 线没有成交额字段，行情 sparkAverage 为空；迷你走势列同样不画均价线，
    // 这里不能再把历史 K 线自己算的 VWAP 硬塞进来。有成交额的数据源仍会带均价。
    await expect(hoverChartSvg).toContainText(/昨收|Prev close/);
    await expect(hoverChartSvg).toContainText('0.00%');
    await expect(hoverChart.locator('[data-testid="quote-hover-volume"] rect').first()).toBeVisible();
    const headerPrice = await hoverCard.getByTestId('watchlist-panel-hover-price').textContent();
    const factValue = async (key: string): Promise<string> => (
      await hoverCard.locator(`[data-fact="${key}"] .dsh-invest-ui-quote-hover-fact-value`).textContent() ?? ''
    );
    const numbersOf = (text: string): number[] => text.match(/-?\d+(?:,\d+)*\.?\d*/g)?.map((one) => Number(one.replace(/,/g, ''))) ?? [];
    const header = numbersOf(headerPrice ?? '')[0];
    const high = numbersOf(await factValue('high'))[0];
    const low = numbersOf(await factValue('low'))[0];
    // 现价必须落在卡头的高/低之间：慢字段与价格帧不同步时这条会直接失败。
    if (header !== undefined && high !== undefined && low !== undefined) {
      expect(low).toBeLessThanOrEqual(header);
      expect(header).toBeLessThanOrEqual(high);
    }
    await expect.poll(async () => {
      const headerNow = await hoverCard.getByTestId('watchlist-panel-hover-price').textContent();
      const current = await hoverChart.getByTestId('quote-hover-chart-current-price').textContent();
      return current === headerNow;
    }, { timeout: 10_000 }).toBe(true);
    await page.waitForTimeout(300);
    await shot(page, testInfo, 'us114-session-panel-hover-a-share');
    await page.mouse.move(400, 200);
    await expect(hoverCard).toBeHidden({ timeout: 10_000 });
    await page.clock.setFixedTime(Date.now());

    const tradingSection = page.locator('[data-session-panel-section="dsh-invest.trading"]');
    const tradingPicker = tradingSection.getByTestId('session-trading-picker');
    await expect(tradingPicker).toBeVisible({ timeout: 30_000 });
    const tradingPanel = tradingSection.getByTestId('session-trading-panel');
    await expect(tradingPanel).toBeVisible({ timeout: 20_000 });
    await expect.poll(async () => tradingPanel.evaluate((node) => getComputedStyle(node).display)).toBe('flex');
    const tradingRow = tradingSection.locator(
      `[data-testid="session-trading-row"][data-executor-session-id="${seeded.executorSessionId}"]`,
    );
    await expect(tradingRow).toBeVisible({ timeout: 25_000 });
    await expect(tradingSection.getByTestId('session-trading-metrics')).toBeVisible({ timeout: 20_000 });
    await expect(tradingSection.getByTestId('session-trading-metrics')).toContainText(/Equity|权益/);

    // 行内下拉：实盘置顶，后面是当前 agent 会话绑定的执行会话；实盘没有会话时只读空态。
    await tradingPicker.click();
    const tradingMenu = page.getByRole('menu');
    const tradingItems = tradingMenu.getByRole('menuitem');
    await expect(tradingItems.nth(0)).toContainText(/Live|实盘/);
    await expect(tradingItems.nth(1)).toContainText(/Paper|模拟盘/);
    await shot(page, testInfo, 'us114-session-panel-trading-menu');
    await tradingItems.nth(0).click();
    await expect(tradingPicker).toContainText(/Live|实盘/);
    await expect(tradingSection).toContainText(/No live session|当前没有实盘会话/);
    await expect(tradingSection.getByTestId('session-trading-row')).toHaveCount(0);
    await expect(tradingSection.getByTestId('session-trading-metrics')).toHaveCount(0);
    await tradingPicker.click();
    await page.getByRole('menu').getByRole('menuitem').nth(1).click();
    await expect(tradingPicker).toContainText(/Paper|模拟盘/);
    await expect(tradingRow).toBeVisible({ timeout: 20_000 });
    await expect(tradingSection.getByTestId('session-trading-metrics')).toBeVisible({ timeout: 20_000 });
    await expect(tradingSection.getByTestId('session-trading-metrics')).toContainText(/Equity|权益/);
    await shot(page, testInfo, 'us114-session-panel');

    await tradingRow.getByTestId('session-trading-open').click();
    await expect(page.locator(
      `[data-executor-session-page][data-executor-session-id="${seeded.executorSessionId}"]`,
    )).toBeVisible({ timeout: 30_000 });

    // 在这个真实 paper 执行会话里下一笔单，产生真实持仓；回到会话面板看持仓行。
    await placePaperOrder(page);
    await expect(page.locator('[data-executor-session-page]'))
      .toContainText(/订单已提交|Order submitted|fill/i, { timeout: 20_000 });
    await collapseRightSidebar(page);
    await openSessionPanel(page);
    const positionRow = page.locator('[data-session-panel-section="dsh-invest.trading"]')
      .getByTestId('session-trading-position');
    await expect(positionRow).toBeVisible({ timeout: 45_000 });
    await expect(positionRow).toContainText(/USDT/);
    await expect(positionRow).toContainText(/%/);
    await expect(positionRow).not.toContainText(/未实现盈亏|uPnL/);
    await expect(positionRow).not.toContainText(/Quantity|Entry/);
    await expect(positionRow.getByTestId('session-trading-position-spark')).toBeVisible({ timeout: 45_000 });
    const equityRow = page.locator('[data-session-panel-section="dsh-invest.trading"]')
      .getByTestId('session-trading-metrics');
    const equityName = await equityRow.locator('.dsh-invest-asset-session-trading-position-name').boundingBox();
    const positionName = await positionRow.locator('.dsh-invest-asset-session-trading-position-name').boundingBox();
    expect(Math.abs((equityName?.x ?? 0) - (positionName?.x ?? 0))).toBeLessThan(1);
    await positionRow.hover();
    const positionHover = page.getByTestId('session-trading-position-hover');
    await expect(positionHover).toBeVisible({ timeout: 30_000 });
    await expect(positionHover).toContainText(/ADA|USDT/);
    await expect(positionHover.getByTestId('quote-hover-chart')).toBeVisible({ timeout: 30_000 });
    await expect(positionHover.getByTestId('quote-hover-chart')).toHaveAttribute('data-status', 'ready', { timeout: 30_000 });
    await expect(positionHover.getByTestId('position-return-chart')).toBeVisible({ timeout: 30_000 });
    await expect(positionHover.getByTestId('position-return-chart')).toContainText('0.00%');
    await page.waitForTimeout(300);
    await shot(page, testInfo, 'us114-session-panel-trading-position-hover');
    await page.mouse.move(400, 200);
    await expect(positionHover).toBeHidden({ timeout: 10_000 });
    await shot(page, testInfo, 'us114-session-panel-trading-position');

    // 权益与未实现盈亏 hover：卡片悬在左侧，以会话的权益历史画出 SVG 曲线。
    const metrics = page.locator('[data-session-panel-section="dsh-invest.trading"]')
      .getByTestId('session-trading-metrics');
    await metrics.hover();
    const equityHover = page.getByTestId('session-trading-equity-hover');
    await expect(equityHover).toBeVisible({ timeout: 30_000 });
    await expect(equityHover).toContainText(/Equity|权益/);
    await expect(equityHover).toContainText(/10,000\.00/);
    await expect(equityHover.getByTestId('value-hover-chart')).toBeVisible();
    await shot(page, testInfo, 'us114-session-panel-trading-equity-hover');
    await page.locator('[data-session-panel-section="dsh-invest-watchlist.watch"]')
      .getByTestId('watchlist-panel-row').filter({ hasText: 'Bitcoin' }).locator('button').click();
    await expect(page.getByTestId('instrument-detail-identity')).toContainText(/Bitcoin|BTC/i, { timeout: 30_000 });
  });
});
