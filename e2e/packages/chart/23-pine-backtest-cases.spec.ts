/**
 * Pine 回测面板的多条真实用例：无输入策略、参数两次运行、指标运行记录、语法错误。
 */
import { requireServices } from '../../support/upstream.ts';
import { createHash } from 'node:crypto';
import { readFile, stat, writeFile } from 'node:fs/promises';
import { join } from 'node:path';
import { expect, test, type Locator, type Page } from '@playwright/test';
import { unzipSingle } from '../../../integrations/dsh-invest-provider-binance/src/host/binance-archive.ts';
import { hostAction } from '../../support/host-action.ts';
import { openChartSlug, openChartTabs, seedPlainChart } from '../../support/chart.ts';
import { restorePreferences, useChinese } from '../../support/watchlist.ts';

let caseSeq = 0;

/** 逐笔求和顺序不同会带来约 1e-10 的相对误差；按量级留容差，不拿绝对小数位当判据。 */
function expectNearly(actual: number, expected: number): void {
  const tolerance = Math.max(1e-6, Math.abs(expected) * 1e-8);
  expect(Math.abs(actual - expected), `${String(actual)} 与 ${String(expected)} 的差超过 ${String(tolerance)}`).toBeLessThanOrEqual(tolerance);
}

async function openPinePanel(page: Page): Promise<Locator> {
  const panel = page.locator('.vela-panel.vela-panel-dsh-invest-pine');
  if (await panel.isVisible().catch(() => false)) return panel;
  const more = page.locator('.dsh-invest-chart-canvas [data-action-id^="dsh-invest.chart-more-"]').first();
  if (await more.isVisible().catch(() => false)) await more.click();
  else await page.locator('.dsh-invest-chart-canvas .vela-widget-panels').first().click();
  const menu = page.locator('.vela-menu').last();
  await expect(menu).toBeVisible({ timeout: 10_000 });
  await menu.locator('.vela-menu-item').filter({ hasText: /代码编辑器|Code editor|Pine/ }).click();
  await expect(panel).toBeVisible({ timeout: 20_000 });
  return panel;
}

async function openCase(page: Page, market?: { chart: string; ticker: string; timeframe: string; market?: string }): Promise<Locator> {
  // 每个用例、每次重跑都换 slug：上一条测试卸载时写回的旧文档不能盖掉新种的数据。
  const slug = market?.chart ?? `pine-backtest-e2e-${process.pid}-${caseSeq}`;
  caseSeq += 1;
  await seedPlainChart(slug, market?.ticker, market?.timeframe, market?.market);
  await openChartSlug(page, slug);
  await expect(page.locator('.dsh-invest-chart-root[data-chart-state="ready"]')).toHaveCount(1, { timeout: 60_000 });
  const panel = await openPinePanel(page);
  await expect(panel.getByTestId('pine-editor')).toBeVisible({ timeout: 20_000 });
  await expect(panel.getByTestId('pine-tabs')).toBeVisible();
  // 每条用例用一张新的脚本标签，避免复用上一条用例的历史。
  await newScript(panel);
  await expect(panel.getByTestId('pine-status')).toContainText(/Ready|就绪/, { timeout: 240_000 });
  return panel;
}

async function newScript(panel: Locator): Promise<void> {
  const tabs = panel.getByTestId('pine-tabs').getByRole('tab');
  await expect(tabs.first()).toBeVisible();
  const before = await tabs.count();
  await panel.locator('[data-pp="new"]').click();
  await expect(tabs).toHaveCount(before + 1);
  await expect(tabs.last()).toHaveClass(/is-active/);
  // 运行面板展开时会顶满编辑区（设计如此，只留状态行）；要编辑新脚本就把它收起。
  const editor = panel.getByTestId('pine-editor');
  if (!(await editor.isVisible().catch(() => false))) {
    await panel.locator('[data-pp="toggle-drawer"]').click();
  }
  await expect(editor).toBeVisible();
}

async function runForHistory(page: Page, panel: Locator): Promise<Locator> {
  const history = panel.getByTestId('pine-history-row');
  await expect(history).toHaveCount(0);
  await runTop(page, panel);
  const status = panel.getByTestId('pine-status');
  const error = status.filter({ hasText: /运行失败|Run failed|有错误|Has errors/ });
  await expect(history.first().or(error).first()).toBeVisible({ timeout: 120_000 });
  const detail = await panel.locator('.dsh-invest-pine-diag-row .msg').allTextContents();
  await expect(status, detail.join('\n') || 'Pine 回测尚未提交').toContainText(/运行完成|Run complete/);
  await expect(history).toHaveCount(1);
  await expect(history.first()).toBeVisible();
  return history;
}

async function replaceSource(page: Page, panel: Locator, source: string): Promise<void> {
  // 运行面板展开时会顶满编辑区（设计如此，只留状态行）；要编辑就先把它收起。
  const drawer = panel.getByTestId('pine-drawer');
  if (!(await drawer.evaluate(el => el.classList.contains('is-closed')))) {
    await panel.locator('[data-pp="toggle-drawer"]').click();
    await expect(drawer).toHaveClass(/is-closed/);
  }
  const content = panel.locator('.cm-content');
  // 用脚本的显示名校验「整段替换真的发生了」：默认脚本也含 strategy(，只查关键字会被
  // 选择/替换失败骗过去，随后 run 用半截脚本跑不出历史。
  const marker = source.match(/"([^"]+)"/)?.[1] ?? 'plot(';
  const defaultMarker = /双均线示例|SMA crossover/;
  for (let attempt = 0; attempt < 2; attempt += 1) {
    await content.click();
    await page.keyboard.press('ControlOrMeta+a');
    // 整段插入，逐键回车会触发 CodeMirror 自动缩进，改变后续 if 的作用域。
    await page.keyboard.insertText(source);
    await page.waitForTimeout(300);
    const text = (await content.textContent()) ?? '';
    if (text.includes(marker) && !defaultMarker.test(text)) break;
  }
  await expect(content).toContainText(marker);
  await expect(content).not.toContainText(defaultMarker);
  // 输入会防抖 400ms 再校验；等校验停下（就绪或报错）再继续，别在 preparing 里丢一次点击。
  await expect(panel.getByTestId('pine-status')).toContainText(/Ready|就绪|Errors|错误/, { timeout: 240_000 });
}

async function runTop(page: Page, panel: Locator): Promise<void> {
  await expect(panel.getByTestId('pine-run-top')).toBeEnabled({ timeout: 240_000 });
  await panel.getByTestId('pine-run-top').click();
}

async function resizeDrawer(page: Page, panel: Locator, offset: number): Promise<void> {
  const grip = await panel.getByLabel(/调整运行面板高度|Resize run panel/).boundingBox();
  if (!grip) throw new Error('找不到运行面板拉手');
  await page.mouse.move(grip.x + grip.width / 2, grip.y + grip.height / 2);
  await page.mouse.down();
  await page.mouse.move(grip.x + grip.width / 2, grip.y + offset, { steps: 8 });
  await page.mouse.up();
}

// 以交易所原始逐笔独立核算。这里只选择数据完整的标的，不把成交注入宿主。
async function orderFlowWindow() {
  const minute = 60_000;
  // 最新的完整分钟可能还没进宿主的逐笔窗口；优先提前一分钟，找不到足够长的快照再退回。
  for (const skew of [minute, 0]) {
    for (const base of ['AVAX', 'LTC', 'LINK', 'DOT']) {
      const url = 'https://data-api.binance.vision/api/v3/trades?symbol=' + base + 'USDT&limit=1000';
      const response = await fetch(url, { signal: AbortSignal.timeout(15_000) });
      expect(response.status).toBe(200);
      const tape = await response.json() as { time: number; id: number; qty: string; price: string; isBuyerMaker: boolean }[];
      if (!tape.length) continue;
      const end = Math.floor(tape.at(-1)!.time / minute) * minute - skew;
      const start = end - 5 * minute;
      // 为提交脚本与加载 K 线留出余量，避免第一个分钟落到 1000 笔快照以外。
      if (tape[0]!.time >= start - minute || Date.now() - end > 2 * minute) continue;
      const rows = tape.filter(t => t.time >= start && t.time < end);
      const flow = Array.from({ length: 5 }, (_, i) => {
        const time = start + i * minute;
        const ticks = rows.filter(t => t.time >= time && t.time < time + minute);
        const buy = ticks.reduce((sum, t) => sum + (t.isBuyerMaker ? 0 : Number(t.qty)), 0);
        const sell = ticks.reduce((sum, t) => sum + (t.isBuyerMaker ? Number(t.qty) : 0), 0);
        return { time, count: ticks.length, buy, sell, delta: buy - sell, open: Number(ticks[0]?.price) };
      });
      if (flow.some(row => !row.count || Math.abs(row.delta) < 1e-8)) continue;
      return { base, url, start, end, rows, flow };
    }
  }
  throw new Error('Binance 最近 1000 笔成交无法提供连续 5 根完整且有方向的分钟线');
}

const SIMPLE_STRATEGY = [
  '//@version=6',
  'strategy("Simple Case", overlay=true, initial_capital=100000)',
  'if bar_index % 40 == 0',
  '    strategy.entry("L", strategy.long)',
  'if bar_index % 40 == 20',
  '    strategy.close("L")',
].join('\n');

const INDICATOR_SOURCE = [
  '//@version=6',
  'indicator("Case Indicator", overlay=true)',
  'plot(close, "Close", color=color.blue)',
].join('\n');

const INPUT_STRATEGY = [
  '//@version=6',
  'strategy("Input Case", overlay=true, initial_capital=100000)',
  'length = input.int(20, "Length", minval=1, group="均线")',
  'if bar_index % length == 0',
  '    strategy.entry("L", strategy.long)',
  'if bar_index % length == 10',
  '    strategy.close("L")',
].join('\n');

// COIN-M 逐笔与分钟线各自取精度。直接按归档 base_qty 的 1e-8 整数单位求和，
// 与 Pine 的价格分桶和浮点累加路径独立，保留逐分钟笔数以验证没有遗漏。
async function inverseTape(directory: string, days: readonly { day: string }[]) {
  const tape = new Map<number, { count: number; net: number }>();
  for (const { day } of days) {
    const csv = new TextDecoder().decode(unzipSingle(await readFile(join(directory, day + '.zip'))));
    const [header, ...rows] = csv.trim().split(/\r?\n/);
    expect(header).toBe('id,price,qty,base_qty,time,is_buyer_maker');
    for (const row of rows) {
      const [, , , base, time, maker] = row.split(',');
      const minute = Math.floor(Number(time) / 60_000) * 60_000;
      const bucket = tape.get(minute) ?? { count: 0, net: 0 };
      bucket.count++;
      bucket.net += Math.round(Number(base) * 1e8) * (maker === 'true' ? -1 : 1);
      tape.set(minute, bucket);
    }
  }
  return tape;
}

async function runFlow(page: Page, panel: Locator, source: string, start: number, end: number, screenshot: string,
  margin?: { leverage: number; makerBps: number; takerBps: number; tiers: { cap: number; maintenanceBps: number; maxLeverage: number }[] }) {
  const minute = 60_000;
  await replaceSource(page, panel, source);
  await panel.locator('.dsh-invest-pine-dtab').filter({ hasText: /Run|运行/ }).click();

  if (margin) await panel.locator('[data-fill-mode="trades"]').click();
  await resizeDrawer(page, panel, -280);
  const utc = (ms: number) => new Date(ms).toISOString().slice(0, 16);
  const dates = panel.locator('.dsh-invest-pine-range-dates input');
  await dates.first().fill(utc(start));
  await dates.last().fill(utc(end - minute));
  await expect(dates.first()).toHaveValue(utc(start));
  await expect(dates.last()).toHaveValue(utc(end - minute));
  if (margin) {
    const field = (name: string) => panel.locator('[data-margin="' + name + '"]');
    for (const key of ['leverage', 'makerBps', 'takerBps'] as const) await field(key).fill(String(margin[key]));
    for (const [i, tier] of margin.tiers.entries()) {
      if (i) await panel.locator('.dsh-invest-pine-margin button').first().click();
      for (const [name, value] of Object.entries(tier)) await field(name).nth(i).fill(String(value));
    }
  }
  await page.locator('.dsh-invest-chart-root').screenshot({ path: screenshot });
  const stage = page.waitForResponse(res => res.request().method() === 'POST' && res.url().endsWith('/backtests'), { timeout: 120_000 });
  await runTop(page, panel);
  const reply = await stage;
  expect(reply.request().postDataJSON()).toMatchObject({ source, from: start, to: end - 1 });
  if (margin) expect(reply.request().postDataJSON().margin).toEqual(margin);
  expect(reply.ok(), await reply.text()).toBe(true);
  const history = panel.getByTestId('pine-history-row');
  // 归档回放要下载两天逐笔压缩包、解数万笔再算订单流；满载 runner 上冷跑可能超过六分钟。
  await expect(history).toHaveCount(1, { timeout: 480_000 });
  const run = await history.getAttribute('data-name');
  expect(run).toBeTruthy();
  return { history, run: run! };
}

test.describe('Pine 回测面板用例', () => {
  test.beforeEach(async ({ page }) => {
    await page.setViewportSize({ width: 1440, height: 900 });
  });

  test('无输入策略:运行、历史、结果四个标签', async ({ page }, testInfo) => {
    test.setTimeout(720_000);
    if (!(await requireServices('spotData'))) return;
    const panel = await openCase(page);
    await replaceSource(page, panel, SIMPLE_STRATEGY);
    await runTop(page, panel);

    const history = panel.getByTestId('pine-history-row');
    await expect(history.first()).toBeVisible({ timeout: 420_000 });
    await expect(panel.getByTestId('pine-status')).toContainText(/Run complete|运行完成/);
    await history.first().click();
    await expect(panel.getByTestId('pine-result')).toBeVisible({ timeout: 30_000 });

    await panel.locator('.dsh-invest-pine-rtab').filter({ hasText: /Performance|表现/ }).click();
    await expect(panel).toContainText(/净值曲线|Equity/);
    await panel.locator('.dsh-invest-pine-rtab').filter({ hasText: /Trades|成交/ }).click();
    await expect(panel.locator('.dsh-invest-pine-trade th').first()).toBeVisible();
    await panel.locator('.dsh-invest-pine-rtab').filter({ hasText: /Settings|设置/ }).click();
    await expect(panel).toContainText(/运行设置|Run settings/);
    await panel.locator('.dsh-invest-pine-rtab').filter({ hasText: /Overview|概览/ }).click();
    await expect(panel).toContainText(/净值曲线|Equity/);
    await page.screenshot({ path: testInfo.outputPath('pine-case-simple.png'), fullPage: true });
  });

  test('输入参数修改后两次运行:历史各留一条,结果快照区分', async ({ page }, testInfo) => {
    test.setTimeout(480_000);
    if (!(await requireServices('spotData'))) return;
    const panel = await openCase(page);
    await replaceSource(page, panel, INPUT_STRATEGY);
    await panel.locator('.dsh-invest-pine-dtab').filter({ hasText: /Run|运行/ }).click();
    const field = panel.locator('[data-pp-input="length"]');
    await expect(field).toBeVisible({ timeout: 20_000 });

    await field.fill('40');
    await field.press('Enter');
    await runTop(page, panel);
    const history = panel.getByTestId('pine-history-row');
    await expect(history).toHaveCount(1, { timeout: 240_000 });

    await field.fill('20');
    await field.press('Enter');
    await runTop(page, panel);
    await expect(history).toHaveCount(2, { timeout: 240_000 });

    await history.first().click();
    await expect(panel.getByTestId('pine-result')).toBeVisible({ timeout: 30_000 });
    await panel.locator('.dsh-invest-pine-rtab').filter({ hasText: /Settings|设置/ }).click();
    const latestInputs = panel.locator('.dsh-invest-pine-card').filter({ hasText: /Input snapshot|输入快照/ });
    await expect(latestInputs).toContainText('20');
    await page.screenshot({ path: testInfo.outputPath('pine-case-input-20.png'), fullPage: true });

    await panel.locator('[data-pp="back"]').click();
    await history.last().click();
    await expect(panel.getByTestId('pine-result')).toBeVisible({ timeout: 30_000 });
    await panel.locator('.dsh-invest-pine-rtab').filter({ hasText: /Settings|设置/ }).click();
    const olderInputs = panel.locator('.dsh-invest-pine-card').filter({ hasText: /Input snapshot|输入快照/ });
    await expect(olderInputs).toContainText('40');
    await page.screenshot({ path: testInfo.outputPath('pine-case-input-40.png'), fullPage: true });
  });

  test('指标脚本:运行记录与无账本结果', async ({ page }, testInfo) => {
    test.setTimeout(180_000);
    if (!(await requireServices('spotData'))) return;
    const panel = await openCase(page);
    await replaceSource(page, panel, INDICATOR_SOURCE);
    await runTop(page, panel);

    const history = panel.getByTestId('pine-history-row');
    await expect(history.first()).toBeVisible({ timeout: 60_000 });
    await expect(history.first()).toContainText(/条线|plot/);
    await history.first().click();
    await expect(panel.getByTestId('pine-result')).toBeVisible({ timeout: 30_000 });
    await expect(panel.locator('.dsh-invest-pine-rtab')).toHaveCount(2);
    await expect(panel).toContainText(/指标脚本没有回测账本|Indicator scripts have no backtest ledger/);
    await page.screenshot({ path: testInfo.outputPath('pine-case-indicator.png'), fullPage: true });
  });

  test('Pine 图表保留布尔标记，脚本改错后保留上一次成功结果', async ({ page }, testInfo) => {
    if (!(await requireServices('spotData'))) return;
    const panel = await openCase(page);
    const source = [
      '//@version=6',
      'indicator("Event markers", overlay=true)',
      'plot(close, "Price")',
      'plotshape(barstate.islast, title="Last buy", style=shape.triangleup)',
    ].join('\n');
    await replaceSource(page, panel, source);
    await runTop(page, panel);
    const history = panel.getByTestId('pine-history-row');
    await expect(history).toHaveCount(1, { timeout: 60_000 });
    await history.first().click();
    const result = panel.getByTestId('pine-result');
    await expect(result).toContainText('Last buy');
    await expect(result.locator('.dsh-invest-pine-stat').filter({ hasText: /标记|Markers/ }).locator('.v')).toHaveText('1');
    await page.screenshot({ path: testInfo.outputPath('pine-shape-result.png'), fullPage: true });
    await panel.locator('[data-pp="back"]').click();
    await replaceSource(page, panel, '//@version=6\nindicator("Bad draft")\nplot(unknown_price(close))');
    await expect(panel.getByTestId('pine-run-top')).toBeDisabled();
    await expect(panel.getByTestId('pine-status')).toContainText(/错误|errors/i);
    await panel.locator('.dsh-invest-pine-dtab').filter({ hasText: /Run|运行/ }).click();
    await expect(history).toHaveCount(1);
    await history.first().click();
    await expect(result).toContainText('Last buy');
  });

  test('Binance 真实逐笔驱动 footprint 回测，成交方向和数量匹配主动买卖差', async ({ page }, testInfo) => {
    test.setTimeout(180_000);
    await page.setViewportSize({ width: 1600, height: 1050 });
    const chart = 'pine-flow-' + Date.now();
    if (!(await requireServices('spotData'))) return;
    const { base, url, start, end, rows, flow } = await orderFlowWindow();
    const panel = await openCase(page, { chart, ticker: base + '/USDT', timeframe: '1' });
    await panel.getByRole('button', { name: /Maximize|最大化/ }).click();
    const source = [
      '//@version=6',
      'strategy("' + base + ' Order Flow", initial_capital=1000000)',
      'fp = request.footprint(1)',
      'delta = na(fp) ? na : fp.delta()',
      'plot(delta, "Buy volume - sell volume")',
      'if not na(delta) and bar_index % 2 == 0',
      '    strategy.entry("Flow", delta > 0 ? strategy.long : strategy.short, qty=math.abs(delta))',
      'if bar_index % 2 == 1',
      '    strategy.close("Flow")',
    ].join('\n');
    const { history, run } = await runFlow(page, panel, source, start, end, testInfo.outputPath('footprint-script.png'));
    const result = await hostAction('chart.backtest.result', { chartSlug: chart, runName: run });
    expect(result).toMatchObject({ ok: true, result: {
      mode: 'strategy', tradeCount: 2, equity: expect.any(Array),
    } });
    const report = result.result as {
      trades: { qty: number; entryTime: number; exitTime: number; entryPrice: number; exitPrice: number; pnl: number }[];
      equity: { time: number; value: number }[];
    };
    expect(report.equity.map(point => point.time)).toEqual(flow.map(row => row.time));
    for (const [i, trade] of report.trades.entries()) {
      const signal = flow[2 * i]!;
      const entry = flow[2 * i + 1]!;
      const exit = flow[2 * i + 2]!;
      expectNearly(trade.qty, signal.delta);
      expectNearly(trade.pnl, signal.delta * (exit.open - entry.open));
      expect(trade).toMatchObject({ entryTime: entry.time, exitTime: exit.time, entryPrice: entry.open, exitPrice: exit.open });
    }
    const evidence = testInfo.outputPath('binance-trades.json');
    await writeFile(evidence, JSON.stringify({ chart, run, url, source, flow, report, rows }, null, 2));
    await testInfo.attach('binance-trades', { path: evidence, contentType: 'application/json' });
    await history.click();
    await expect(panel.getByTestId('pine-result')).toContainText(/Equity|净值曲线/);
    await expect(panel.locator('.dsh-invest-pine-result-title')).toHaveText(base + ' Order Flow');
    await page.locator('.dsh-invest-chart-root').screenshot({ path: testInfo.outputPath('footprint-overview.png') });
    await panel.locator('.dsh-invest-pine-rtab').filter({ hasText: /Trades|成交/ }).click();
    await expect(panel.locator('.dsh-invest-pine-trade tbody tr')).toHaveCount(2);
    await resizeDrawer(page, panel, 300);
    await page.locator('.dsh-invest-chart-root').screenshot({ path: testInfo.outputPath('footprint-trades.png') });
  });

  test('永续默认 K 线模拟，逐笔全仓自动填写参数且不回退', async ({ page }, testInfo) => {
    test.setTimeout(120_000);
    const hour = 3_600_000;
    const end = Math.floor(Date.now() / hour) * hour;
    const bars = Array.from({ length: 300 }, (_, i) => ({
      time: end - (300 - i) * hour, open: 100, high: 102, low: 99, close: 101, volume: 10,
    }));
    await page.route('**/dsh-invest/router/history?*', route => route.fulfill({
      json: { ok: true, asOf: Date.now(), data: { venue: 'binance', bars } },
    }));
    await page.route('**/dsh-invest/charts/*/backtests', route => route.fulfill({
      status: 502, json: { code: 'data-unavailable', message: '缺少逐笔归档' },
    }));
    const panel = await openCase(page, {
      chart: 'pine-bars-' + Date.now(), ticker: 'BTC/USDT:USDT', timeframe: '60', market: 'linear-usdt',
    });
    await panel.locator('.dsh-invest-pine-dtab[data-tab="run"]').click();
    await expect(panel.locator('[data-fill-mode="bars"]')).toHaveAttribute('aria-pressed', 'true');
    await panel.locator('[data-fill-mode="trades"]').click();
    const fields = panel.locator('[data-margin]');
    await expect(fields).toHaveCount(6);
    for (const input of await fields.all()) expect(Number(await input.inputValue())).toBeGreaterThan(0);
    await panel.locator('.dsh-invest-pine-margin').scrollIntoViewIfNeeded();
    await page.screenshot({ path: testInfo.outputPath('pine-cross.png') });
    await panel.locator('[data-fill-mode="bars"]').click();
    await expect(panel.locator('.dsh-invest-pine-range-dates input').first()).toHaveValue('');
    await page.screenshot({ path: testInfo.outputPath('pine-bars-form.png') });
    await panel.locator('[data-fill-mode="trades"]').click();
    const replay = page.waitForRequest(req => req.method() === 'POST' && req.url().endsWith('/backtests'));
    await runTop(page, panel);
    expect((await replay).postDataJSON()).toMatchObject({ fillMode: 'trades', margin: { leverage: 2 } });
    await expect(panel.getByTestId('pine-drawer')).toContainText('缺少逐笔归档');
    await panel.locator('.dsh-invest-pine-dtab[data-tab="run"]').click();
    await expect(panel.locator('[data-fill-mode="trades"]')).toHaveAttribute('aria-pressed', 'true');
  });

  for (const spec of [
    { market: 'spot', ticker: 'BTC/USDT', symbol: 'BTCUSDT', service: 'spotData', api: 'https://data-api.binance.vision/api/v3' },
    { market: 'linear-usdt', ticker: 'BTC/USDT:USDT', symbol: 'BTCUSDT', service: 'linearData', api: 'https://fapi.binance.com/fapi/v1' },
    { market: 'inverse-btc', ticker: 'BTC/USD:BTC', symbol: 'BTCUSD_PERP', service: 'inverseData', api: 'https://dapi.binance.com/dapi/v1' },
  ] as const) {
    test('Binance 模板菜单逐个直接运行 ' + spec.market, async ({ page }, testInfo) => {
      test.setTimeout(300_000);
      if (!(await requireServices(spec.service))) return;
      const { ticker, market } = spec;
      const chart = 'pine-templates-' + market + '-' + Date.now();
      const panel = await openCase(page, { chart, ticker, timeframe: '60', market });
      const defaults = {
        sma: { fastLength: 10, slowLength: 30 },
        ema: { fastLength: 20, slowLength: 50 },
        macd: { fastLength: 12, slowLength: 26, signalLength: 9 },
        rsi: { length: 14, oversold: 30, target: 55 },
        stoch: { length: 14, smoothK: 3, smoothD: 3 },
        bollinger: { length: 20, mult: 2 },
        donchian: { entryLength: 20, exitLength: 10 },
        keltner: { length: 20, atrLength: 10, mult: 1.5 },
        volume: { length: 20, volumeMult: 1.5 },
      };
      const runs: { id: string; title: string; inputs: Record<string, number>; trades: number; from: number; to: number }[] = [];
      const tabs = panel.getByTestId('pine-tabs').getByRole('tab');
      const before = await tabs.count();
      const create = panel.getByRole('group', { name: /新建脚本与策略模板|New script and strategy templates/ });
      await expect(create.getByRole('button')).toHaveCount(2);
      for (const [id, inputs] of Object.entries(defaults)) {
        await test.step(id, async () => {
          const templateButton = create.getByRole('button', { name: /策略模板|Strategy templates/ });
          const menu = page.getByRole('menu').filter({ has: page.locator('[data-vei-id="sma"]') });
          const item = menu.locator('[data-vei-id="' + id + '"]');
          // 图还在落稳时 Vela 菜单会被面板重排关掉；没开着就再点一次。
          await expect(async () => {
            if (!await menu.isVisible().catch(() => false)) await templateButton.click();
            await expect(menu).toBeVisible({ timeout: 1_500 });
          }).toPass({ timeout: 20_000 });
          await expect(menu.getByRole('menuitem')).toHaveCount(Object.keys(defaults).length);
          await expect(item).toContainText(Object.values(inputs).join(' / '));
          if (!runs.length) await page.screenshot({ path: testInfo.outputPath('pine-templates.png') });
          await expect(async () => {
            if (!await menu.isVisible().catch(() => false)) await templateButton.click();
            await expect(menu).toBeVisible({ timeout: 1_500 });
            await item.click({ timeout: 2_500 });
          }).toPass({ timeout: 30_000 });
          await expect(tabs).toHaveCount(before + runs.length + 1);
          await expect(tabs.last()).toHaveClass(/is-active/);
          await expect(panel.getByTestId('pine-editor')).toBeVisible();
          await expect(panel.getByTestId('pine-status')).toContainText(/Ready|就绪/);
          const stage = page.waitForRequest(req => req.method() === 'POST' && req.url().endsWith('/backtests'));
          const history = await runForHistory(page, panel);
          const request = (await stage).postDataJSON();
          expect(request.inputs).toEqual(inputs);
          expect(request.fillMode).toBe('bars');
          for (const key of ['from', 'to', 'margin']) expect(request).not.toHaveProperty(key);
          const name = await history.first().getAttribute('data-name');
          const dir = join(process.env.DSH_E2E_WORKSPACE!, '.dsh', 'invest', 'backtest', name!);
          const read = async (file: string) => JSON.parse(await readFile(join(dir, file), 'utf8'));
          const meta = await read('request.json');
          expect(meta).toMatchObject({ venue: 'binance', ticker, market, timeframe: '60', bars: 1000 });
          const result = await read('result.json');
          expect(result.equity).toHaveLength(1000);
          expect(result.equity.every((p: { value: number }) => Number.isFinite(p.value))).toBe(true);
          expect(result.source.to + 3_600_000).toBeLessThanOrEqual(meta.createdAt);
          expect(result.trades.length).toBeGreaterThan(0);
          await history.first().click();
          const title = request.source.match(/strategy\("([^"]+)"/)[1];
          await expect(panel.locator('.dsh-invest-pine-result-title')).toHaveText(title);
          await expect(panel.getByTestId('pine-result')).toContainText(/K 线模拟|Bar simulation/);
          runs.push({ id, title, inputs, trades: result.trades.length, from: result.source.from, to: result.source.to });
        });
      }
      await writeFile(testInfo.outputPath('pine-template-runs.json'), JSON.stringify(runs, null, 2));
      await page.screenshot({ path: testInfo.outputPath('pine-template-result.png') });
    });

    test('Binance 双均线默认参数与最近 1000 根已收盘小时线 ' + spec.market, async ({ page }, testInfo) => {
      test.setTimeout(180_000);
      if (!(await requireServices(spec.service))) return;
      const { ticker, market, symbol, api } = spec;
      const chart = 'pine-bars-' + market + '-' + Date.now();
      const panel = await openCase(page, { chart, ticker, timeframe: '60', market });
      const stage = page.waitForRequest(req => req.method() === 'POST' && req.url().endsWith('/backtests'));
      const hour = 3_600_000;
      const before = Date.now();
      const history = await runForHistory(page, panel);
      const request = (await stage).postDataJSON();
      expect(request.inputs).toEqual({ fastLength: 10, slowLength: 30 });
      expect(request.fillMode).toBe('bars');
      expect(request).not.toHaveProperty('margin');
      const run = await history.first().getAttribute('data-name');
      const dir = join(process.env.DSH_E2E_WORKSPACE!, '.dsh', 'invest', 'backtest', run!);
      const read = (file: string) => readFile(join(dir, file), 'utf8');
      const meta = JSON.parse(await read('request.json'));
      const result = JSON.parse(await read('result.json'));
      const bars = (await read('data/60.jsonl')).trim().split('\n').map(line => JSON.parse(line));
      await page.screenshot({ path: testInfo.outputPath('pine-bars.png') });
      await history.first().click();
      await expect(panel.getByTestId('pine-result')).toContainText(/K 线模拟|Bar simulation/);
      await expect(panel.locator('[data-tab="margin"]')).toHaveCount(0);
      await page.screenshot({ path: testInfo.outputPath('pine-bars-result.png') });
      expect(meta).toMatchObject({ venue: 'binance', market, ticker, timeframe: '60' });
      const end = bars.at(-1).time + hour;
      expect(end).toBeGreaterThanOrEqual(Math.floor(before / hour) * hour);
      expect(end).toBeLessThanOrEqual(meta.createdAt);
      expect(bars).toHaveLength(1000);
      expect(result.equity).toHaveLength(1000);
      const response = await fetch(api + '/klines?symbol=' + symbol + '&interval=1h&limit=1000&endTime=' + (end - 1),
        { signal: AbortSignal.timeout(20_000) });
      expect(response.status).toBe(200);
      const candles = (await response.json() as unknown[][]).map(row => row.map(Number));
      expect(candles).toHaveLength(1000);
      for (const [i, bar] of bars.entries()) {
        expect([bar.time, bar.open, bar.high, bar.low, bar.close]).toEqual(candles[i]!.slice(0, 5));
        expect(result.equity[i].time).toBe(bar.time);
      }
    });
  }

  test('中文策略模板保留旧草稿和逐笔设置，独立使用默认参数', async ({ page }, testInfo) => {
    if (!(await requireServices('linearData'))) return;
    const slug = 'pine-template-zh-' + Date.now();
    // 工作区可能会恢复上一次打开的面板。先切换语言，再挂载新图的编辑器。
    await openChartTabs(page);
    try {
      await useChinese(page);
      await seedPlainChart(slug, 'BTC/USDT:USDT', '60', 'linear-usdt');
      // seedPlainChart 直接写盘，重新加载图库才能发现新布局。
      await page.reload({ waitUntil: 'domcontentloaded' });
      await openChartSlug(page, slug);
      await expect(page.locator('.dsh-invest-chart-canvas [lang="zh-Hans"]').first()).toBeAttached();
      const panel = await openPinePanel(page);
      await expect(panel.getByTestId('pine-status')).toContainText('就绪');
      await replaceSource(page, panel, INPUT_STRATEGY);
      await panel.locator('.dsh-invest-pine-dtab[data-tab="run"]').click();
      await panel.locator('[data-fill-mode="trades"]').click();
      await panel.getByRole('button', { name: '策略模板' }).click();
      const menu = page.getByRole('menu').filter({ hasText: '放量突破' });
      await expect(menu.getByRole('menuitem')).toHaveCount(9);
      await page.screenshot({ path: testInfo.outputPath('pine-templates-zh.png') });
      await menu.getByRole('menuitem', { name: /RSI 超卖反弹/ }).click();
      await expect(panel.getByTestId('pine-status')).toContainText('就绪');
      const stage = page.waitForRequest(req => req.method() === 'POST' && req.url().endsWith('/backtests'));
      await runForHistory(page, panel);
      const request = (await stage).postDataJSON();
      expect(request).toMatchObject({ fillMode: 'bars', inputs: { length: 14, oversold: 30, target: 55 } });
      expect(request).not.toHaveProperty('from');
      await panel.getByRole('tab', { name: /Input Case/ }).click();
      await expect(panel.locator('[data-fill-mode="trades"]')).toHaveAttribute('aria-pressed', 'true');
      await panel.locator('[data-pp="toggle-drawer"]').click();
      await expect(panel.locator('.cm-content')).toContainText('Input Case');
    } finally {
      await restorePreferences(page, { languageOnly: true });
    }
  });

  test('Binance 数值选项、布尔值和价格源保留 Pine 类型，提交值与成交一致', async ({ page }, testInfo) => {
    test.setTimeout(180_000);
    if (!(await requireServices('spotData'))) return;
    const panel = await openCase(page);
    await replaceSource(page, panel, [
      '//@version=6',
      'strategy("Typed inputs", initial_capital=100000)',
      // 与新建脚本同名，原来自动填的 10 不应覆盖新源码声明的 20。
      'fastLength = input.int(20, "Period", options=[10,20,40])',
      'size = input.float(0.02, "Size", options=[0.01,0.02,0.05])',
      'enabled = input.bool(true, "Enabled")',
      'price = input.source(close, "Price")',
      'if enabled and price > 0 and bar_index % fastLength == 0',
      '    strategy.entry("L", strategy.long, qty=size)',
      'if bar_index % fastLength == 5',
      '    strategy.close("L")',
    ].join('\n'));
    await panel.locator('.dsh-invest-pine-dtab[data-tab="run"]').click();
    const field = (name: string) => panel.locator('[data-pp-input="' + name + '"]');
    await expect(field('fastLength')).toHaveValue('20');
    await expect(field('size')).toHaveValue('0.02');
    await expect(field('enabled')).toBeChecked();
    await expect(field('price')).toHaveValue('close');
    await field('fastLength').selectOption('40');
    await field('size').selectOption('0.05');
    await expect(field('fastLength')).toHaveValue('40');
    await field('price').scrollIntoViewIfNeeded();
    await page.screenshot({ path: testInfo.outputPath('pine-typed-inputs.png') });
    const stage = page.waitForRequest(req => req.method() === 'POST' && req.url().endsWith('/backtests'));
    const history = await runForHistory(page, panel);
    expect((await stage).postDataJSON().inputs).toEqual({ fastLength: 40, size: 0.05, enabled: true, price: 'close' });
    const run = await history.first().getAttribute('data-name');
    const dir = join(process.env.DSH_E2E_WORKSPACE!, '.dsh', 'invest', 'backtest', run!);
    const result = JSON.parse(await readFile(join(dir, 'result.json'), 'utf8'));
    expect(result.trades.map((trade: { qty: number }) => trade.qty)).toEqual(Array(25).fill(0.05));
  });

  for (const spec of [
    { prefix: 'um', name: 'USD-M', market: 'linear-usdt', symbol: 'AVAXUSDT', ticker: 'AVAX/USDT:USDT' },
    { prefix: 'cm', name: 'COIN-M', market: 'inverse-btc', symbol: 'AVAXUSD_PERP', ticker: 'AVAX/USD:AVAX' },
  ]) {
    test('Binance ' + spec.name + ' 合约逐笔撮合限价、止盈止损、条件入场和立即平仓', async ({ page }, testInfo) => {
      test.setTimeout(210_000);
      const { prefix, market, symbol, ticker, name } = spec;
      const inverse = prefix === 'cm';
      const available = inverse
        ? await requireServices('inverseData', 'inverseArchive')
        : await requireServices('linearData', 'linearArchive');
      if (!available) return;
      const start = Date.UTC(2025, 0, 15), minute = 60_000, end = start + 12 * minute;
      const chart = 'orders-' + prefix + '-' + Date.now();
      const margin = { leverage: 5, makerBps: 2, takerBps: 5, tiers: [{ cap: 10000, maintenanceBps: 50, maxLeverage: 50 }] };
      const capital = inverse ? 10 : 1000;
      const source = [
        '//@version=6', 'strategy("' + name + ' Trade Replay", initial_capital=' + capital + ')',
        'if bar_index == 0',
        '    strategy.entry("Offer", strategy.short, qty=1, limit=36.60)',
        '    strategy.exit("Bracket", "Offer", limit=36.59, stop=36.68)',
        'if bar_index == 2',
        '    strategy.entry("Long", strategy.long, qty=1)',
        '    strategy.exit("Guard", "Long", stop=36.53, limit=36.64)',
        'if bar_index == 5',
        '    strategy.entry("Breakout", strategy.long, qty=1, stop=36.51)',
        'if bar_index == 7',
        '    strategy.close("Breakout", immediately=true)',
        'if bar_index == 8',
        '    strategy.entry("StopLimit", strategy.short, qty=1, stop=36.56, limit=36.48)',
        'if bar_index == 10',
        '    strategy.close_all(immediately=true)',
      ].join('\n');
      await page.setViewportSize({ width: 1750, height: 1100 });
      const panel = await openCase(page, { chart, ticker, market, timeframe: '1' });
      await panel.getByRole('button', { name: /Maximize|最大化/ }).click();
      const { history, run } = await runFlow(page, panel, source, start, end, testInfo.outputPath(prefix + '-orders-setup.png'), margin);
      await history.click();
      await panel.locator('[data-tab="margin"]').click();
      const view = panel.locator('.dsh-invest-pine-margin-report');
      await expect(view).toContainText(symbol);
      await page.locator('.dsh-invest-chart-root').screenshot({ path: testInfo.outputPath(prefix + '-orders.png') });
      const dir = join(process.env.DSH_E2E_WORKSPACE!, '.dsh', 'invest', 'backtest');
      const report = JSON.parse(await readFile(join(dir, run, 'result.json'), 'utf8'));
      await writeFile(testInfo.outputPath(prefix + '-orders-report.json'), JSON.stringify(report, null, 2));
      const archive = await readFile(join(process.env.DSH_E2E_HOME!, 'invest', 'lake', 'binance', market, symbol, 'trades', '2025-01-15.zip'));
      const csv = new TextDecoder().decode(unzipSingle(archive));
      const prints: { id: string; time: number; price: number; sell: boolean }[] = [];
      for (const line of csv.split(/\r?\n/, 40000).slice(1)) {
        const [id, raw, , , stamp, maker] = line.split(',');
        if (Number(stamp) >= end) break;
        prints.push({ id: id!, time: Number(stamp), price: Number(raw), sell: maker === 'true' });
      }
      const bar = (i: number) => prints.filter(t => Math.floor((t.time - start) / minute) === i);
      const offer = bar(1).find(t => !t.sell && t.price > 36.60)!;
      const profit = bar(1).find(t => t.time > offer.time && t.sell && t.price < 36.59)!;
      const stop = [...bar(3), ...bar(4)].find(t => t.price <= 36.53)!;
      const breakout = [...bar(6), ...bar(7)].find(t => t.price >= 36.51)!;
      const triggered = bar(9).find(t => t.price <= 36.56)!;
      const expected = [offer, profit, bar(3)[0]!, stop, breakout, bar(7).at(-1)!, triggered, bar(10).at(-1)!];
      const prices = expected.map((tick, i) => [36.60, 36.59][i] ?? tick.price);
      const methods = ['limit', 'take-profit', 'market', 'stop-loss', 'stop', 'immediate', 'stop-limit', 'immediate'];
      expect(report.contract.events).toHaveLength(8);
      expect(report.trades).toHaveLength(4);
      let wallet = capital;
      for (const [i, tick] of expected.entries()) {
        const event = report.contract.events[i];
        expect(event).toMatchObject({ time: tick.time, price: prices[i], execution: {
          tradeId: tick.id, tradePrice: tick.price, maker: i < 2, method: methods[i],
        } });
        const value = (n: number) => inverse ? 10 / prices[n]! : prices[n]!;
        const fee = value(i) * (i < 2 ? 0.0002 : 0.0005);
        expect(event.amount).toBeCloseTo(-fee, 10);
        wallet -= fee;
        if (i % 2) wallet += (inverse ? -1 : 1) * (i === 1 || i === 7 ? -1 : 1) * (value(i) - value(i - 1));
        expect(event.wallet).toBeCloseTo(wallet, 10);
      }
      expect(report.metrics.finalEquity).toBeCloseTo(wallet, 9);
      const onClose = [
        '//@version=6', 'strategy("On Close", process_orders_on_close=true, initial_capital=' + capital + ')',
        'if bar_index == 0', '    strategy.entry("L", strategy.long, qty=1)',
        'if bar_index == 1', '    strategy.close("L")',
      ].join('\n');
      const second = await hostAction('chart.backtest.run', { chartSlug: chart, scriptSource: onClose, margin, from: start, to: end - 1, waitMs: 60_000 });
      expect(second).toMatchObject({ ok: true, result: { status: 'done' } });
      const closeRun = (second.result as { runName: string }).runName;
      const closeReport = JSON.parse(await readFile(join(dir, closeRun, 'result.json'), 'utf8'));
      expect(closeReport.trades).toMatchObject([{ entryTime: bar(0).at(-1)!.time, exitTime: bar(1).at(-1)!.time }]);
      await writeFile(testInfo.outputPath(prefix + '-close-report.json'), JSON.stringify(closeReport, null, 2));

      // COIN-M 同一毫秒的两笔分别为 9 张和 10 张。第二笔只能消耗余下 3 张。
      const size = inverse ? 12 : 2;
      const split = [
        '//@version=6', 'strategy("Partial", initial_capital=' + capital + ')',
        'if bar_index == 0', '    strategy.entry("Offer", strategy.short, limit=36.60, qty=' + size + ')',
        'if bar_index == 1', '    strategy.close_all(immediately=true)',
        'if bar_index == 2', '    strategy.entry("Canceled", strategy.long, limit=36.48, qty=1)',
        'if bar_index == 3', '    strategy.cancel("Canceled")',
      ].join('\n');
      const partial = await hostAction('chart.backtest.run', { chartSlug: chart, scriptSource: split, margin, from: start, to: end - 1, waitMs: 60_000 });
      expect(partial).toMatchObject({ ok: true, result: { status: 'done' } });
      const partialRun = (partial.result as { runName: string }).runName;
      const splitReport = JSON.parse(await readFile(join(dir, partialRun, 'result.json'), 'utf8'));
      await writeFile(testInfo.outputPath(prefix + '-partial-report.json'), JSON.stringify(splitReport, null, 2));
      const makers = bar(1).filter(t => !t.sell && t.price > 36.60);
      const opens = splitReport.contract.events.filter((event: { kind: string }) => event.kind === 'open');
      expect(opens).toMatchObject([
        { quantity: inverse ? -9 : -1, execution: { tradeId: makers[0]!.id, maker: true } },
        { quantity: -size, execution: { tradeId: makers[1]!.id, maker: true } },
      ]);
      expect(splitReport.contract.last.quantity).toBe(0);
      expect(splitReport.contract.events.at(-1).time).toBe(bar(1).at(-1)!.time);
    });
  }

  test('Binance 反向合约触及维持保证金时按标记价格停止，无虚构成交', async ({ page }, testInfo) => {
    test.setTimeout(150_000);
    await page.setViewportSize({ width: 1600, height: 1050 });
    if (!(await requireServices('inverseData'))) return;
    const chart = 'margin-risk-' + Date.now();
    const start = Date.UTC(2025, 0, 16);
    const end = start + 90 * 60000;
    const panel = await openCase(page, { chart, ticker: 'AVAX/USD:AVAX', market: 'inverse-btc', timeframe: '1' });
    await panel.getByRole('button', { name: /Maximize|最大化/ }).click();
    const source = [
      '//@version=6', 'strategy("COIN-M Margin Stop", initial_capital=3.1)',
      'if bar_index == 0', '    strategy.entry("Long", strategy.long, qty=1000)',
      'if bar_index == 80', '    strategy.close("Long")',
    ].join('\n');
    const margin = { leverage: 100, makerBps: 2, takerBps: 5, tiers: [{ cap: 2000, maintenanceBps: 50, maxLeverage: 100 }] };
    const { history, run } = await runFlow(page, panel, source, start, end, testInfo.outputPath('risk-setup.png'), margin);
    await history.click();
    await panel.locator('[data-tab="margin"]').click();
    await expect(panel.getByTestId('pine-result')).toContainText(/维持保证金|maintenance margin reached/);
    await page.locator('.dsh-invest-chart-root').screenshot({ path: testInfo.outputPath('risk-stop.png') });
    const report = JSON.parse(await readFile(join(process.env.DSH_E2E_WORKSPACE!, '.dsh', 'invest', 'backtest', run, 'result.json'), 'utf8'));
    expect(report.contract.risk).toMatchObject({ reason: 'maintenance-margin' });
    expect(report.contract.last.equity).toBeLessThanOrEqual(report.contract.last.maintenance);
    expect(report.trades).toEqual([]);
    expect(report.contract.events.map((e: { kind: string }) => e.kind)).toEqual(['open', 'risk']);
    const marks = await fetch('https://dapi.binance.com/dapi/v1/markPriceKlines?symbol=AVAXUSD_PERP&interval=1m&startTime='
      + start + '&endTime=' + (end - 1) + '&limit=90').then(r => r.json()) as number[][];
    const price = report.contract.events[0].price;
    const liquidation = 10000 * 1.005 / (3.1 - 10000 / price * 0.0005 + 10000 / price);
    const index = marks.findIndex((row, i) => i > 0 && Number(row[3]) <= liquidation);
    expect(index).toBeGreaterThan(0);
    expect(report.contract.events[0].liquidationPrice).toBeCloseTo(liquidation, 9);
    expect(report.contract.risk.minute).toBe(marks[index]![0]);
    expect(report.equity).toHaveLength(index + 1);
    await writeFile(testInfo.outputPath('risk-report.json'), JSON.stringify(report, null, 2));
  });

  for (const spec of [
    {
      kind: 'spot', label: '', title: 'AVAX Daily Trades', market: 'spot', ticker: 'AVAX/USDT', symbol: 'AVAXUSDT',
      api: 'https://data-api.binance.vision/api/v3', firstDay: 14, expectedTicks: 550361,
      checksums: [
        'dc90df2e807b2936e2c74247cc5a1ac8475f4ac379a2b002a9372d9329cac822',
        '84a844df851dd0ce4433ebd26396054a5481ab9b10ad56981962115891fd778e',
      ],
    },
    {
      kind: 'um', label: 'U 本位', title: 'AVAXUSDT USD-M Order Flow', market: 'linear-usdt',
      ticker: 'AVAX/USDT:USDT', symbol: 'AVAXUSDT', api: 'https://fapi.binance.com/fapi/v1',
      firstDay: 15, expectedTicks: 2034759,
      checksums: [
        '95d7ce3695f3cc11c58e1865e1ee68bd374473039ef646d3fbb4c5933c4a022f',
        '3f3d9f4a45c989c022cc53e3203c0de5adf48225063707e912ae32be40c26a81',
      ],
    },
    {
      kind: 'cm', label: '币本位', title: 'AVAXUSD_PERP COIN-M Order Flow', market: 'inverse-btc',
      ticker: 'AVAX/USD:AVAX', symbol: 'AVAXUSD_PERP', api: 'https://dapi.binance.com/dapi/v1',
      firstDay: 15, expectedTicks: 91942,
      checksums: [
        '2fd8e9e80341dd4691774c57bfa7a565ce76c33e3dea905f6afc957a83ea917d',
        'b00b8187266b6c418a57f5230961be294ed036cbd958dbfb27b7d92e95dbc86c',
      ],
    },
  ] as const) {
    test('Binance ' + spec.label + '跨日逐笔归档从行情湖回放，四次订单流交易与官方分钟线一致', async ({ page }, testInfo) => {
      const { kind, market, title, ticker, symbol, api, firstDay, expectedTicks, checksums } = spec;
      const available = kind === 'spot'
        ? await requireServices('spotData', 'spotArchive')
        : kind === 'cm'
          ? await requireServices('inverseData', 'inverseArchive')
          : await requireServices('linearData', 'linearArchive');
      if (!available) return;
      const prefix = kind === 'spot' ? '' : kind + '-';
      const capital = kind === 'cm' ? 500 : kind === 'um' ? 50000 : 10000000;
      const hold = kind === 'spot' ? 60 : 500;
      const margin = kind === 'spot' ? undefined : {
        leverage: 5, makerBps: 2, takerBps: 5,
        tiers: [
          { cap: kind === 'cm' ? 200 : 10000, maintenanceBps: 50, maxLeverage: 50 },
          { cap: kind === 'cm' ? 2000 : 1000000, maintenanceBps: 100, maxLeverage: 20 },
        ],
      };
      test.setTimeout(900_000);
      await page.setViewportSize({ width: 1600, height: 1050 });
      const chart = 'pine-archive-' + kind + '-' + Date.now();
      const start = Date.UTC(2025, 0, firstDay);
      const end = Date.UTC(2025, 0, firstDay + 2);
      const minute = 60_000;
      const panel = await openCase(page, { chart, ticker, market, timeframe: '1' });
      await panel.getByRole('button', { name: /Maximize|最大化/ }).click();
      const source = [
        '//@version=6',
        'strategy("' + title + '", initial_capital=' + capital + ')',
        'fp = request.footprint(1)',
        'delta = na(fp) ? na : fp.delta()',
        'plot(delta, "Buy volume - sell volume")',
        'if not na(delta) and bar_index % 720 == 0',
        '    strategy.entry("Flow", delta > 0 ? strategy.long : strategy.short, qty='
          + (kind === 'cm' ? 'math.round(math.abs(delta) * close / 10)' : 'math.abs(delta)') + ')',
        'if bar_index % 720 == ' + hold,
        '    strategy.close("Flow")',
      ].join('\n');
      const { history, run } = await runFlow(page, panel, source, start, end, testInfo.outputPath(prefix + 'archive-script.png'), margin);
      await history.click();
      await expect(panel.getByTestId('pine-result')).toContainText(/Equity|净值曲线/);
      await expect(panel.locator('.dsh-invest-pine-result-title')).toHaveText(title);
      const root = page.locator('.dsh-invest-chart-root');
      await root.screenshot({ path: testInfo.outputPath(prefix + 'archive-overview.png') });
      if (margin) {
        await panel.locator('[data-tab="margin"]').click();
        await expect(panel.locator('.dsh-invest-pine-margin-report')).toContainText(symbol);
        await root.screenshot({ path: testInfo.outputPath(prefix + 'margin.png') });
      }
      await panel.locator('.dsh-invest-pine-rtab').filter({ hasText: /Trades|成交/ }).click();
      await expect(panel.locator('.dsh-invest-pine-trade tbody tr')).toHaveCount(4);
      await resizeDrawer(page, panel, 300);
      await root.screenshot({ path: testInfo.outputPath(prefix + 'archive-trades.png') });

      const directory = join(process.env.DSH_E2E_HOME!, 'invest', 'lake', 'binance', market, symbol, 'trades');
      const files = async () => Promise.all([firstDay, firstDay + 1].map(async num => {
        const day = '2025-01-' + num;
        const file = join(directory, day + '.zip');
        const { size, mtimeMs } = await stat(file);
        return { day, size, mtimeMs, sha256: createHash('sha256').update(await readFile(file)).digest('hex') };
      }));
      const archives = await files();
      expect(archives.map(item => item.sha256)).toEqual(checksums);
      const storage = await hostAction('download.storage', {});
      expect(storage).toMatchObject({ ok: true, result: {
        markets: expect.arrayContaining([expect.objectContaining({
          venue: 'binance', marketType: market, tradeDays: 2,
          bytes: expect.objectContaining({ tradeArchives: archives[0]!.size + archives[1]!.size }),
        })]),
      } });
      const request = JSON.parse(await readFile(
        join(process.env.DSH_E2E_WORKSPACE!, '.dsh', 'invest', 'backtest', run, 'request.json'), 'utf8'));
      expect(request).toMatchObject({ venue: 'binance', market, ticker, timeframe: '1', bars: 2880 });
      const reportOf = async (id: string) => JSON.parse(await readFile(
        join(process.env.DSH_E2E_WORKSPACE!, '.dsh', 'invest', 'backtest', id, 'result.json'), 'utf8'));
      const report = await reportOf(run);
      expect(report.source).toMatchObject({ rows: 2880, from: start, to: end - minute });
      expect(report.equity).toHaveLength(2880);
      expect(report.trades).toHaveLength(4);
      // 独立核对 Binance K 线里的主动买入量、总量、成交笔数和开盘价。
      const bars: number[][] = [];
      for (let from = start; from < end; from += 1000 * minute) {
        const url = api + '/klines?symbol=' + symbol + '&interval=1m&limit=1000'
          + '&startTime=' + from + '&endTime=' + (Math.min(end, from + 1000 * minute) - 1);
        const get = () => fetch(url, { signal: AbortSignal.timeout(20_000) });
        let response = await get();
        if (response.status === 429) {
          const seconds = Number(response.headers.get('retry-after') || 60);
          if (seconds > 0 && seconds <= 90) {
            await new Promise(resolve => setTimeout(resolve, seconds * 1000));
            response = await get();
          }
        }
        expect(response.status).toBe(200);
        bars.push(...(await response.json() as unknown[][]).map(row => row.map(Number)));
      }
      expect(bars).toHaveLength(2880);
      const ticks = bars.reduce((total, bar) => total + bar[8]!, 0);
      expect(ticks).toBe(expectedTicks);
      expect(bars.every((row, i) => row[0] === start + i * minute)).toBe(true);
      const inverse = kind === 'cm' ? await inverseTape(directory, archives) : undefined;
      if (inverse) {
        expect(bars.map(bar => inverse.get(bar[0]!)?.count ?? 0)).toEqual(bars.map(bar => bar[8]));
      }
      const funding = margin ? await fetch(api + '/fundingRate?symbol=' + symbol + '&startTime=' + start
        + '&endTime=' + (end - 1) + '&limit=1000').then(r => r.json()) as {
          fundingTime: number; fundingRate: string; markPrice: string;
        }[] : [];
      const marks: number[][] = [];
      if (margin) {
        for (let from = start; from < end; from += 1000 * minute) {
          const url = api + '/markPriceKlines?symbol=' + symbol + '&interval=1m&limit=1000&startTime=' + from
            + '&endTime=' + (Math.min(end, from + 1000 * minute) - 1);
          marks.push(...await fetch(url).then(r => r.json()) as number[][]);
        }
        expect(marks).toHaveLength(2880);
        expect(report.contract).toMatchObject({
          model: kind === 'cm' ? 'inverse' : 'linear', currency: kind === 'cm' ? 'AVAX' : 'USDT',
          config: margin, parameterSource: 'user', symbol, contractSize: kind === 'cm' ? 10 : 1,
        });
        expect(report.contract.events).toHaveLength(12);
        expect(report.contract.risk).toBeUndefined();
      }
      let wallet = capital, fees = 0, netFunding = 0;
      const signals = report.trades.map((trade: { qty: number; pnl: number; entryTime: number; exitTime: number }, i: number) => {
        const index = i * 720;
        const signal = bars[index]!;
        // COIN-M 第 6、10 列是合约张数，必须使用第 8、11 列的基础币数量。
        const delta = kind === 'cm' ? signal[10]! * 2 - signal[7]! : signal[9]! * 2 - signal[5]!;
        const entry = bars[index + 1]!;
        const exit = bars[index + hold + 1]!;
        const raw = inverse?.get(signal[0]!);
        if (inverse) expect(raw).toBeDefined();
        // 分钟线和逐笔分别截位，买卖差的误差不超过各笔和汇总列的末位之和。
        if (raw) expect(Math.abs(raw.net / 1e8 - delta)).toBeLessThanOrEqual((raw.count + 2) * 1e-8);
        const expectedQty = raw ? Math.round(raw.net / 1e8 * signal[4]! / 10) : delta;
        expect(trade.qty).toBeCloseTo(expectedQty, 6);
        const value = (price: number) => kind === 'cm' ? 10 * expectedQty / price : expectedQty * price;
        const profit = (price: number) => kind === 'cm' ? value(entry[1]!) - value(price) : value(price) - value(entry[1]!);
        let pnl = profit(exit[1]!);
        if (margin) {
          const [opened, paid, closed] = report.contract.events.slice(i * 3, i * 3 + 3);
          expect([opened.kind, paid.kind, closed.kind]).toEqual(['open', 'funding', 'close']);
          const mark = Number(marks[index + 1]![1]);
          expect(opened.mark).toBe(mark);
          const nominal = Math.abs(value(mark));
          const threshold = margin.tiers[0]!.cap;
          expect(opened.initial).toBeCloseTo(nominal / 5, 9);
          expect(opened.maintenance).toBeCloseTo(Math.min(nominal, threshold) * 0.005
            + Math.max(0, nominal - threshold) * 0.01, 9);
          const record = funding.find(row => row.fundingTime > entry[0]! && row.fundingTime < exit[0]!)!;
          const charge = -value(Number(record.markPrice)) * Number(record.fundingRate);
          const entryFee = Math.abs(value(entry[1]!)) * 0.0005;
          const commission = entryFee + Math.abs(value(exit[1]!)) * 0.0005;
          expect(opened.available).toBeCloseTo(wallet - entryFee + profit(mark) - nominal / 5, 8);
          expect(paid.time).toBe(record.fundingTime);
          expect(paid.amount).toBeCloseTo(charge, 9);
          for (let n = index + 1; n < index + hold + 1; n++) {
            const balance = wallet - entryFee + profit(Number(marks[n]![4])) + (marks[n]![0]! + minute > record.fundingTime ? charge : 0);
            expect(report.equity[n].value).toBeCloseTo(balance, 7);
          }
          pnl += charge - commission;
          fees += commission;
          netFunding += charge;
          wallet += pnl;
          expect(closed.wallet).toBeCloseTo(wallet, 8);
        }
        expect(trade.pnl).toBeCloseTo(pnl, 6);
        expect(trade).toMatchObject({ entryPrice: entry[1], exitPrice: exit[1] });
        const minuteOf = (stamp: number) => Math.floor(stamp / minute) * minute;
        expect(minuteOf(trade.entryTime)).toBe(entry[0]);
        expect(minuteOf(trade.exitTime)).toBe(exit[0]);
        return { time: signal[0], delta, expectedQty, ...(raw ? { rawDelta: raw.net / 1e8 } : {}) };
      });
      if (margin) {
        expect(report.contract.fees).toBeCloseTo(fees, 9);
        expect(report.contract.funding).toBeCloseTo(netFunding, 9);
        expect(report.metrics.finalEquity).toBeCloseTo(wallet, 8);
      }
      const replay = await hostAction('chart.backtest.run', { chartSlug: chart, scriptSource: source, margin, from: start, to: end - 1, waitMs: 120_000 });
      expect(replay).toMatchObject({ ok: true, result: { status: 'done', runName: expect.any(String) } });
      const replayRun = (replay.result as { runName: string }).runName;
      expect(replayRun).not.toBe(run);
      const repeated = await reportOf(replayRun);
      expect(repeated.contract).toEqual(report.contract);
      expect(repeated.trades).toEqual(report.trades);
      expect(repeated.equity).toEqual(report.equity);
      expect(await files()).toEqual(archives);
      await writeFile(testInfo.outputPath(prefix + 'archive-report.json'), JSON.stringify({
        chart, market, ticker, symbol, api, run, replayRun, source, archives, ticks, contract: report.contract, bars: report.source, signals, trades: report.trades, metrics: report.metrics,
      }, null, 2));
    });
  }

  test('回测区间:选择预设后结果设置记录区间', async ({ page }, testInfo) => {
    test.setTimeout(240_000);
    if (!(await requireServices('spotData'))) return;
    const panel = await openCase(page);
    await panel.locator('.dsh-invest-pine-dtab').filter({ hasText: /Run|运行/ }).click();
    const range = panel.locator('.dsh-invest-pine-range');
    await expect(range).toBeVisible({ timeout: 20_000 });
    await range.locator('button').filter({ hasText: /1 年|1Y/ }).click();
    await page.screenshot({ path: testInfo.outputPath('pine-case-date-range-form.png'), fullPage: true });
    const history = await runForHistory(page, panel);
    await history.first().click();
    await expect(panel.getByTestId('pine-result')).toBeVisible({ timeout: 30_000 });
    await panel.locator('.dsh-invest-pine-rtab').filter({ hasText: /Settings|设置/ }).click();
    const rangeRow = panel.locator('.dsh-invest-pine-settings .row').filter({ hasText: /区间|Range/ });
    await expect(rangeRow).toContainText(/\d{2}-\d{2}-\d{2}/);
    await expect(rangeRow).toContainText(/—|–/);
    await page.screenshot({ path: testInfo.outputPath('pine-case-date-range.png'), fullPage: true });
  });

  test('全部策略历史:切到全部后能看到其他脚本的回测', async ({ page }, testInfo) => {
    test.setTimeout(240_000);
    if (!(await requireServices('spotData'))) return;
    const panel = await openCase(page);
    const history = await runForHistory(page, panel);
    const firstRun = await history.getAttribute('data-name');
    expect(firstRun).toBeTruthy();
    await newScript(panel);
    await runForHistory(page, panel);
    await expect(history).not.toHaveAttribute('data-name', firstRun!);

    await panel.locator('[data-pp="history-scope"][data-scope="all"]').click();
    await expect.poll(async () => history.count(), { timeout: 30_000 }).toBeGreaterThan(1);
    await page.screenshot({ path: testInfo.outputPath('pine-case-all-history-list.png'), fullPage: true });
    await history.last().click();
    await expect(panel.getByTestId('pine-result')).toBeVisible({ timeout: 30_000 });
    await page.screenshot({ path: testInfo.outputPath('pine-case-all-history.png'), fullPage: true });
  });

  test('语法错误:状态报错、Run 禁用、不产生历史', async ({ page }, testInfo) => {
    test.setTimeout(180_000);
    const panel = await openCase(page);
    await replaceSource(page, panel, '//@version=6\nindicator("Broken")\nplot(not_a_function(close))');
    await expect(panel.getByTestId('pine-status')).toContainText(/Errors|错误/, { timeout: 120_000 });
    await expect(panel.getByTestId('pine-run-top')).toBeDisabled();
    await panel.getByTestId('pine-drawer-head').click({ position: { x: 500, y: 18 } });
    await expect(panel.getByTestId('pine-drawer')).not.toHaveClass(/is-closed/);
    await panel.locator('.dsh-invest-pine-dtab').filter({ hasText: /Errors|错误/ }).click();
    await expect(panel).toContainText(/Errors|错误/);
    await expect(panel.getByTestId('pine-history-row')).toHaveCount(0);
    await page.screenshot({ path: testInfo.outputPath('pine-case-error.png'), fullPage: true });
  });
});
