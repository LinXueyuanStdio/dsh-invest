/**
 * 真实 ccxt + 真实公网：Gate / Coinbase / Hyperliquid 的公共 K 线。
 *
 * 不走 Vela 导入 worker(它会等握手信号,真实磁盘/网络下偶发超时);改用图表 API
 * 播种文档,再在真实页面里点开。默认 e2e 用 mock,只有 DSH_E2E_REAL_CCXT=1 才跑。
 */

import { readFile } from 'node:fs/promises';
import { join } from 'node:path';
import { expect, test } from '@playwright/test';
import { dismissStartupGates, openChartTabs, openChartSlug, isBarsUrl } from '../../../support/chart.ts';

const CASES = [
  { id: 'gate', label: 'Gate', host: 'GATE', fixture: 'gate-real-chart.json' },
  { id: 'coinbase', label: 'Coinbase', host: 'COINBASE', fixture: 'coinbase-real-chart.json' },
  { id: 'hyperliquid', label: 'Hyperliquid', host: 'HYPERLIQUID', fixture: 'hyperliquid-real-chart.json' },
] as const;

test.describe('真实 ccxt 公网图表', () => {
  test.skip(process.env.DSH_E2E_REAL_CCXT !== '1', 'set DSH_E2E_REAL_CCXT=1 to hit real exchanges');

  for (const item of CASES) {
    test(`${item.label} 公共 K 线经 ${item.host} 画出`, async ({ page }, testInfo) => {
      test.setTimeout(180_000);
      await openChartTabs(page);
      // 真实 ccxt 的发现是异步的(104 个构造函数);等 provider 注册完再导入。
      await page.waitForTimeout(8_000);

      const document = JSON.parse(await readFile(join(process.cwd(), 'e2e', 'integrations', 'dsh-invest-provider-ccxt', 'fixtures', item.fixture), 'utf8'));
      const created = await page.evaluate(async (doc) => {
        const response = await fetch('/dsh-invest/charts', {
          method: 'POST',
          headers: { 'content-type': 'application/json' },
          body: JSON.stringify({ name: `ccxt ${doc.symbol.split(':')[0].toLowerCase()} real`, document: doc }),
        });
        return { status: response.status, text: await response.text() };
      }, document);
      expect(created.status, created.text).toBe(201);
      const slug = (JSON.parse(created.text) as { slug?: string }).slug;
      expect(slug).toBeTruthy();
      if (slug === undefined) return;

      // API 创建的图可能尚未挂到标签栏，也可能在 reload 时已开始回填。
      const barsResponse = page.waitForResponse((response) => {
        if (!isBarsUrl(response.url()) || response.request().method() !== 'GET') return false;
        const params = new URL(response.url()).searchParams;
        return params.get('venue') === document.instrument.venue
          && params.get('ticker') === document.instrument.ticker
          && !['1', 'true'].includes(params.get('partial') ?? '')
          && Number(params.get('limit')) > 2;
      }, { timeout: 90_000 });
      await page.reload({ waitUntil: 'domcontentloaded' });
      await dismissStartupGates(page);
      await openChartSlug(page, slug);
      const chart = page.locator('.dsh-invest-chart-root');
      await expect(chart).toContainText(item.host, { timeout: 30_000 });
      const response = await barsResponse;
      expect(response.status()).toBe(200);
      const body = await response.json() as { bars?: unknown[] };
      const payload = (body as { readonly data?: { readonly bars?: unknown[] } }).data ?? body;
      expect(payload.bars?.length ?? 0).toBeGreaterThanOrEqual(1);
      await expect(chart.locator('canvas').first()).toBeVisible();
      await page.screenshot({ path: testInfo.outputPath(`ccxt-${item.id}-real.png`), fullPage: true });
    });
  }
});
