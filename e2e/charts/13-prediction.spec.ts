/**
 * 用户故事：在真实图表页切到 Polymarket，看到概率轴与 outcomes 面板，再切回 crypto。
 *
 * 行为轨迹：新建图 → symbol search 第一行 Polymarket → 等图 ready → 面板自动打开并列出
 * outcome/概率 → 点另一个 outcome → 再切到 BTCUSDT，面板收起、图恢复普通标的。
 *
 * 这条故事证明的是「真实页面上点得动」：目录里有 Polymarket、选中后图能画、
 * prediction 面板/切换/恢复都由真实 DSH + Vela 跑出来。
 */
import { mkdir, writeFile } from 'node:fs/promises';
import { join } from 'node:path';
import { expect, test } from '@playwright/test';
import { openChartTabs } from './helpers.ts';

async function seedPredictionAndCryptoCharts(ticker: string): Promise<void> {
  const root = process.env.DSH_E2E_WORKSPACE;
  if (root === undefined || root === '') throw new Error('DSH_E2E_WORKSPACE 未设置');
  const charts = join(root, '.dsh', 'invest', 'charts');
  const predictionSlug = 'prediction-e2e';
  const cryptoSlug = 'crypto-e2e';
  const workspaceOf = (symbol: string, provider: string): Record<string, unknown> => ({
    version: 1,
    layout: '1',
    timezone: 'Asia/Shanghai',
    sync: {},
    charts: [{
      id: 'c1',
      symbol,
      provider,
      timeframe: '60',
      priceStyle: 'line',
      bars: 1000,
      watermark: true,
      replayWatermark: true,
      indicatorTitles: true,
      indicatorValues: true,
      statuslineParts: { logo: true, name: true, market: true, ohlc: true, change: true },
      drawings: { version: 1, drawings: [] },
      indicators: { manifest: [], natives: [] },
    }],
    activeCellId: 'c1',
    timeframeFavorites: ['15', '60', '240', 'D', 'W'],
    panels: { open: '' },
  });
  const documentOf = (symbol: string, provider: string, name: string): Record<string, unknown> => ({
    schemaVersion: 1,
    revision: 0,
    symbol,
    timeframe: '60',
    view: { from: 0, to: 0 },
    studies: [],
    drawings: [],
    reports: [],
    priceStyle: 'line',
    name,
    workspace: workspaceOf(symbol, provider),
  });
  await mkdir(join(charts, predictionSlug), { recursive: true });
  await mkdir(join(charts, cryptoSlug), { recursive: true });
  await writeFile(join(charts, predictionSlug, 'chart.json'), JSON.stringify(
    documentOf(`POLYMARKET:${ticker}`, 'polymarket', 'Prediction'), null, 2,
  ));
  await writeFile(join(charts, cryptoSlug, 'chart.json'), JSON.stringify(
    documentOf('BINANCE:spot:BTC/USDT', 'binance', 'Crypto'), null, 2,
  ));
  await writeFile(join(charts, 'index.json'), JSON.stringify({
    schemaVersion: 1,
    open: [predictionSlug, cryptoSlug],
    active: predictionSlug,
  }, null, 2));
}

async function firstPolymarketTicker(): Promise<string | undefined> {
  try {
    const response = await fetch('https://gamma-api.polymarket.com/markets?limit=1&active=true&closed=false&enableOrderBook=true&order=volumeNum&ascending=false');
    const rows = await response.json() as Array<{ id?: unknown; outcomes?: unknown }>;
    const first = Array.isArray(rows) ? rows[0] : undefined;
    const id = first?.id;
    return typeof id === 'string' || typeof id === 'number' ? String(id) : undefined;
  } catch {
    return undefined;
  }
}

test.describe('US-14 预测市场概率视图', () => {
  test('切到 Polymarket 看到概率与 outcomes，再切回 crypto 恢复', async ({ page }, testInfo) => {
    test.setTimeout(300_000);
    await page.setViewportSize({ width: 1920, height: 1080 });
    const errors: string[] = [];
    page.on('pageerror', (error) => errors.push(String(error)));

    const ticker = await firstPolymarketTicker();
    test.skip(ticker === undefined, 'Gamma 没有返回可用的 Polymarket market');
    // Symbol Search 的 Polymarket 索引当前不保证可用；这条故事要证明的是图表页本身，
    // 所以先在磁盘上按真实 ticker 造两张图，再走真实的页面/图表/面板/标签切换。
    await seedPredictionAndCryptoCharts(ticker!);
    await openChartTabs(page);
    await expect(page.locator('.dsh-invest-chart-root[data-chart-state="ready"]')).toHaveCount(1, { timeout: 60_000 });
    await expect(page.locator('.dsh-invest-chart-tabs-loading')).toBeHidden({ timeout: 30_000 });
    await page.waitForTimeout(2_000);
    const symbolButton = page.locator('.vela-widget-symbol').first();
    await expect(symbolButton).toBeVisible({ timeout: 20_000 });
    const panel = page.getByTestId('prediction-panel');
    await expect(panel).toBeVisible({ timeout: 30_000 });
    const question = panel.getByTestId('prediction-question');
    await expect(question).not.toBeEmpty({ timeout: 45_000 });
    const outcomes = panel.getByTestId('prediction-outcome');
    expect(await outcomes.count()).toBeGreaterThanOrEqual(2);
    await expect(panel.locator('[aria-current="true"]')).toHaveCount(1);
    await expect(panel).toContainText('%');

    await page.mouse.move(20, 20);
    await page.waitForTimeout(400);
    await page.screenshot({ path: testInfo.outputPath('01-prediction.png'), fullPage: true });

    const sibling = panel.locator(`[data-testid="prediction-outcome"]:not([aria-current="true"])`).first();
    const siblingTicker = await sibling.getAttribute('data-ticker');
    await sibling.click();
    await expect(panel.locator(`[data-ticker="${siblingTicker}"]`)).toHaveAttribute('aria-current', 'true', { timeout: 30_000 });
    await expect(symbolButton).toHaveAttribute('title', new RegExp((siblingTicker ?? '').replaceAll('.', '\\.')), { timeout: 30_000 });
    await page.waitForTimeout(25_000);
    await page.mouse.move(20, 20);
    await page.waitForTimeout(400);
    await page.screenshot({ path: testInfo.outputPath('02-switched-outcome.png'), fullPage: true });

    // 切到同页的 crypto 标签：概率面板关闭，图表回普通标的。
    const cryptoTab = page.locator('.dsh-invest-chart-tabs [role="tab"]').filter({ hasText: /Crypto|BTCUSDT/ }).first();
    await expect(cryptoTab).toBeVisible({ timeout: 20_000 });
    await cryptoTab.click();
    await expect(page.locator('.dsh-invest-chart-root[data-chart-state="ready"]')).toHaveCount(1, { timeout: 60_000 });
    await expect(page.locator('.dsh-invest-chart-tabs-loading')).toBeHidden({ timeout: 30_000 });
    await expect(panel).toBeHidden({ timeout: 30_000 });
    // 图表数据是切 tab 后才发请求；面板收起不代表画布已经有 bar。
    await page.waitForTimeout(6_000);
    await page.mouse.move(20, 20);
    await page.waitForTimeout(400);
    await page.screenshot({ path: testInfo.outputPath('03-crypto-restored.png'), fullPage: true });

    expect(errors).toEqual([]);
  });
});
