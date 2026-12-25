/**
 * CCXT 长尾源在真实 DSH 页面里的图表故事。
 *
 * 用 mock ccxt 模块(见 e2e/fixtures/mock-ccxt.mjs),所以不依赖公网:
 * 用图表 API 播种一张 `ccxt.gate:BTC/USDT` 的图 → 图表必须真的向这个 venue 取 K 线并画出来。
 */

import { readFile } from 'node:fs/promises';
import { join } from 'node:path';
import { expect, test } from '@playwright/test';
import { dismissStartupGates, openChartSlug, openChartTabs, isBarsUrl } from '../../../../support/chart.ts';

test.describe('CCXT 长尾源图表', () => {
  test('导入 GATE 图表并画出 K 线', async ({ page }, testInfo) => {
    test.setTimeout(180_000);
    await openChartTabs(page);
    const document = JSON.parse(await readFile(
      join(process.cwd(), 'e2e', 'integrations', 'dsh-invest-provider-ccxt', 'fixtures', 'gate-chart.json'),
      'utf8',
    ));
    const origin = {
      kind: 'file',
      sourceName: 'gate-chart.json',
      importedAt: Date.now(),
      appliedRevision: 0,
      upstream: { ...document.origin, kind: 'cloud' },
    };
    // 真实 ccxt 的图表故事同样走图表 API 播种 + reload：导入成功后界面内的标签列表刷新
    // 与 Vela 的切换偶发卡住，重新加载页面能从宿主索引直接读回这张图。
    const created = await page.evaluate(async ({ document: doc, origin }) => {
      const response = await fetch('/dsh-invest/charts', {
        method: 'POST',
        headers: { 'content-type': 'application/json' },
        body: JSON.stringify({ document: { ...doc, origin } }),
      });
      return { status: response.status, text: await response.text() };
    }, { document, origin });
    expect(created.status, created.text).toBe(201);

    const barsResponse = page.waitForResponse((response) => {
      if (!isBarsUrl(response.url()) || response.request().method() !== 'GET') return false;
      const params = new URL(response.url()).searchParams;
      // 只检查导入图表的完整历史。首帧预览和实时刷新（limit=2）都可能先返回。
      return params.get('venue') === document.instrument.venue
        && params.get('ticker') === document.instrument.ticker
        && params.get('timeframe') === '4h'
        && !['1', 'true'].includes(params.get('partial') ?? '')
        && Number(params.get('limit')) > 10;
    }, { timeout: 60_000 });
    await page.reload({ waitUntil: 'domcontentloaded' });
    await dismissStartupGates(page);
    // API 创建不会自动把图挂成 tab；从「我的全部布局」打开它。
    await openChartSlug(page, 'ccxt-gate-chart');
    await expect(page.locator('.dsh-invest-chart-tabs [role="tab"][data-slug="ccxt-gate-chart"]'))
      .toBeVisible({ timeout: 60_000 });
    await dismissStartupGates(page);

    const chart = page.locator('.dsh-invest-chart-root');
    await expect(chart).toContainText(/GATE/, { timeout: 20_000 });
    // 直接看 HostFeed 的响应:mock ccxt 真的返回了 K 线,而不是画了个空画布。
    const response = await barsResponse;
    expect(response.status()).toBe(200);
    const body = await response.json() as { bars?: unknown[] };
    const payload = (body as { readonly data?: { readonly bars?: unknown[] } }).data ?? body;
    expect(Array.isArray(payload.bars)).toBe(true);
    expect(payload.bars?.length ?? 0).toBeGreaterThan(10);
    await expect(chart.locator('canvas').first()).toBeVisible({ timeout: 20_000 });
    await page.screenshot({ path: testInfo.outputPath('ccxt-gate-chart.png'), fullPage: true });
  });
});
