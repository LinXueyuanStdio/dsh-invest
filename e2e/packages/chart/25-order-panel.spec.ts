/**
 * 用户故事：腾讯 A 股图带着「交易」面板重新打开时，面板里真的能下单。
 *
 * 轨迹：磁盘上种一张贵州茅台（`tencent:600519`）且上次关页时「交易」面板开着 →
 * 打开图表 → Vela 在 workspace 构造期恢复这块面板 → 面板正文是执行器票据
 * （±10% 涨跌停、T+1、100 股一手、盘口），而不是空白。
 *
 * 这条钉的是**挂载时序**：Vela 恢复面板时还没有活动 cell，`WidgetContext.chart`
 * 是个会抛的 getter。面板一旦在 `mount` 里摊开上下文，挂载就失败，Vela 只记一条
 * warning，正文永远空着 —— 单元测试测不到，只能在真页面里种一张图看出来。
 *
 * @module e2e/packages/chart/order-panel
 */

import { mkdir, writeFile } from 'node:fs/promises';
import { join } from 'node:path';
import { expect, test } from '@playwright/test';
import { openChartTabs } from '../../support/chart.ts';

const SLUG = 'ashare-orders-panel';
const SYMBOL = 'tencent:600519';

/** 种一张已经开着「交易」面板的贵州茅台日线图。 */
async function seed(): Promise<void> {
  const root = process.env.DSH_E2E_WORKSPACE;
  if (root === undefined || root === '') throw new Error('DSH_E2E_WORKSPACE 未设置');
  const charts = join(root, '.dsh', 'invest', 'charts');
  const document = {
    schemaVersion: 2,
    revision: 0,
    instrument: { venue: 'tencent', market: 'stock', ticker: '600519' },
    timeframe: 'D',
    view: { from: 0, to: 0 },
    studies: [],
    drawings: [],
    reports: [],
    name: 'Orders',
    workspaceInstruments: { c1: { venue: 'tencent', market: 'stock', ticker: '600519' } },
    workspace: {
      version: 1,
      layout: '1',
      timezone: 'Asia/Shanghai',
      sync: {},
      charts: [{
        id: 'c1',
        symbol: SYMBOL,
        provider: 'tencent',
        timeframe: 'D',
        priceStyle: 'candles',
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
      timeframeFavorites: ['15', '60', '240', 'D', 'W'],
      panels: { open: 'dsh-invest-orders' },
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

test.describe('US 图表交易面板', () => {
  test('腾讯 A 股图恢复「交易」面板时正文是执行器票据', async ({ page }, testInfo) => {
    test.setTimeout(240_000);
    await seed();
    const warnings: string[] = [];
    page.on('console', (message) => {
      if (message.text().includes('failed to mount')) warnings.push(message.text());
    });

    await openChartTabs(page);
    await expect(page.locator('.dsh-invest-chart-root[data-chart-state="ready"]')).toHaveCount(1, { timeout: 90_000 });

    const panel = page.locator('.vela-panel.vela-panel-dsh-invest-orders');
    await expect(panel).toBeVisible({ timeout: 30_000 });
    const ticket = panel.locator('[data-chart-executor-ticket]');
    await expect(ticket).toBeVisible({ timeout: 30_000 });
    await expect(ticket).toHaveAttribute('data-executor-id', 'paper:tencent:stock');
    // A 股票据的三条产品事实：涨跌停、T+1、100 股一手。
    await expect(ticket).toContainText(/±10%/);
    await expect(ticket).toContainText(/T\+1/);
    await expect(ticket).toContainText(/100 (股|shares)/);
    await expect(ticket.locator('[data-ticket-instrument]')).toHaveValue('600519');

    // 挂载没有失败：Vela 只会在 mount 抛错时留这条 warning。
    expect(warnings).toEqual([]);
    await page.waitForTimeout(1_000);
    await page.screenshot({ path: testInfo.outputPath('ashare-orders-panel.png'), fullPage: true });
  });
});
