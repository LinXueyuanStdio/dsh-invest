/**
 * provider 故事:Yahoo(美股 / 港股 / A 股)。
 *
 * 这条源**没有目录面**（只有 history），所以走不了 `runProviderStory` 那条
 * 「搜到 → 点中 → 出图」的路。这里直接打生产同一条数据路由
 * `/dsh-invest/router/history`，证明「装进宿主之后真的取到 >1 根」——
 * 各市场和周期独立报告，单个请求受限不会遮住后面的断言。
 */
import { expectUnavailable } from '../../../support/upstream.ts';
import { expect, test } from '@playwright/test';

/*
 * 窗口必须显式给：不给 `from` 时 provider 只倒推 `limit` 根，1m 就是最近 5 分钟 ——
 * 三个市场的开市时段永不重叠，那样同一次运行里不可能全过。
 */
const CASES: readonly { instrument: string; timeframe: string; days: number; label: string }[] = [
  { instrument: 'yahoo.us:AAPL', timeframe: '1m', days: 7, label: '美股 1 分钟' },
  { instrument: 'yahoo.us:AAPL', timeframe: '5m', days: 30, label: '美股 5 分钟' },
  { instrument: 'yahoo.us:AAPL', timeframe: '1d', days: 400, label: '美股日线' },
  { instrument: 'yahoo.hk:0700.HK', timeframe: '1m', days: 7, label: '港股 1 分钟' },
  { instrument: 'yahoo.hk:0700.HK', timeframe: '5m', days: 30, label: '港股 5 分钟' },
  { instrument: 'yahoo.cn:600519.SS', timeframe: '1m', days: 7, label: 'A 股 1 分钟' },
  { instrument: 'yahoo.cn:600519.SS', timeframe: '5m', days: 30, label: 'A 股 5 分钟' },
];

test.describe('provider / yahoo', () => {
  for (const one of CASES) {
    test(`${one.label} 取到多于一根 K 线`, async ({ page }) => {
      const url = process.env.DSH_E2E_URL;
      if (!url) throw new Error('DSH_E2E_URL is not set');
      await page.goto(url, { waitUntil: 'domcontentloaded' });
      const result = await page.evaluate(async (input) => {
        const to = Date.now();
        const from = to - input.days * 86_400_000;
        const split = input.instrument.indexOf(':');
        const venue = input.instrument.slice(0, split);
        const ticker = input.instrument.slice(split + 1);
        const url = `/dsh-invest/router/history?venue=${encodeURIComponent(venue)}&ticker=${encodeURIComponent(ticker)}`
          + `&timeframe=${encodeURIComponent(input.timeframe)}`
          + `&from=${from}&to=${to}&limit=300`;
        const response = await fetch(url);
        // 成功信封是 { ok, data: { venue, bars }, asOf }，不是裸 bars。
        const body = await response.json().catch(() => ({})) as { code?: string; message?: string; data?: { bars?: unknown[] } };
        const bars = body.data?.bars;
        return { status: response.status, code: body.code, message: body.message, count: Array.isArray(bars) ? bars.length : 0 };
      }, one);
      // 上游按 IP 限流：共享出口被限时这不是产品缺陷，跳过并说明原因。
    if (result.status !== 200) {
      expectUnavailable(`Yahoo ${one.label}`, result.status, result);
      return;
    }
      expect(result.status, `${one.label} 的 HTTP 状态`).toBe(200);
      expect(result.count, `${one.label} 的 K 线根数`).toBeGreaterThan(1);
    });
  }
});
