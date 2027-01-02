/**
 * provider 故事:东方财富 ETF(`eastmoney`)。
 *
 * 搜到它的一只标的 → 点中 → 图上画出 K 线,每一步一张截图(在
 * `artifacts/e2e/results-<executorSessionId>/` 下)。判据与截图说明见 `../../../../support/provider-story.ts`。
 */
import { expectUnavailable } from '../../../../support/upstream.ts';
import { expect, test } from '@playwright/test';
import { runProviderStory, type ProviderStory } from '../../../../support/provider-story.ts';

const story: ProviderStory = {
  id: 'eastmoney.sh.etf',
  name: '东方财富 ETF',
  query: '510050',
  acceptBarsFrom: ['eastmoney.sh.etf', 'sse', 'szse'],
  ticker: '510050',
  // 冷启动时全市场预热可能先返回其他源同名 ETF，等沪市 ETF 目录写入再打开选择器。
  catalogWaitMs: 120_000,
};

test.describe('provider / eastmoney', () => {
  test('搜到、点中、画出 K 线', async ({ page }, testInfo) => {
    test.setTimeout(420_000);
    await runProviderStory(page, testInfo, story);
  });
});

// 分钟线：港股 5m–1h 走 kline、A/H/US 的 1m 走 trends2。这条只证明数据路由，
// 目录与点击由上面的故事覆盖。
const MINUTES = [
  { instrument: 'eastmoney.hk.stock:00700', timeframe: '5m', days: 30, label: '港股 5 分钟' },
  { instrument: 'eastmoney.hk.stock:00700', timeframe: '1m', days: 5, label: '港股 1 分钟' },
  { instrument: 'eastmoney.sh.stock:600519', timeframe: '1m', days: 5, label: 'A 股 1 分钟' },
];

test.describe('provider / eastmoney 分钟线', () => {
  for (const one of MINUTES) {
    test(`${one.label} 取到多于一根`, async ({ page }) => {
      const base = process.env.DSH_E2E_URL;
      if (!base) throw new Error('DSH_E2E_URL is not set');
      await page.goto(base, { waitUntil: 'domcontentloaded' });
      const result = await page.evaluate(async (input) => {
        const to = Date.now();
        const from = to - input.days * 86_400_000;
        const split = input.instrument.indexOf(':');
        const venue = input.instrument.slice(0, split);
        const ticker = input.instrument.slice(split + 1);
        const url = `/dsh-invest/router/history?venue=${encodeURIComponent(venue)}&ticker=${encodeURIComponent(ticker)}`
          + `&timeframe=${encodeURIComponent(input.timeframe)}&from=${from}&to=${to}&limit=300`;
        const response = await fetch(url);
        const body = await response.json().catch(() => ({})) as { code?: string; message?: string; data?: { bars?: unknown[] } };
        const bars = body.data?.bars;
        return { status: response.status, code: body.code, message: body.message, count: Array.isArray(bars) ? bars.length : 0 };
      }, one);
      if (result.status !== 200) {
        expectUnavailable(`东财 ${one.label}`, result.status, result);
        return;
      }
      expect(result.status, `${one.label} 的 HTTP 状态`).toBe(200);
      expect(result.count, `${one.label} 的 K 线根数`).toBeGreaterThan(1);
    });
  }
});
