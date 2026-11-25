/**
 * provider 故事:Yahoo(美股 / 港股 / A 股)。
 *
 * 这条源**没有目录面**（只有 history），所以走不了 `runProviderStory` 那条
 * 「搜到 → 点中 → 出图」的路。这里直接打生产同一条数据路由
 * `/dsh-invest/router/history`，证明「装进宿主之后真的取到 >1 根」——
 * 三档周期 × 三个市场各一次。
 */
import { expect, test } from '@playwright/test';

const CASES: readonly { instrument: string; timeframe: string; label: string }[] = [
  { instrument: 'yahoo.us:AAPL', timeframe: '1m', label: '美股 1 分钟' },
  { instrument: 'yahoo.us:AAPL', timeframe: '5m', label: '美股 5 分钟' },
  { instrument: 'yahoo.us:AAPL', timeframe: '1d', label: '美股日线' },
  { instrument: 'yahoo.hk:0700.HK', timeframe: '5m', label: '港股 5 分钟' },
  { instrument: 'yahoo.cn:600519.SS', timeframe: '5m', label: 'A 股 5 分钟' },
];

test.describe('provider / yahoo', () => {
  test('三个市场都取到多于一根 K 线', async ({ page }) => {
    const url = process.env.DSH_E2E_URL;
    if (url === undefined || url === '') throw new Error('DSH_E2E_URL is not set');
    await page.goto(url, { waitUntil: 'domcontentloaded' });
    for (const one of CASES) {
      const result = await page.evaluate(async (input) => {
        const url = `/dsh-invest/router/history?instrument=${encodeURIComponent(input.instrument)}`
          + `&timeframe=${encodeURIComponent(input.timeframe)}&limit=5`;
        const response = await fetch(url);
        const body = await response.json().catch(() => ({})) as { bars?: unknown[] };
        return { status: response.status, count: Array.isArray(body.bars) ? body.bars.length : 0 };
      }, one);
      // 上游按 IP 限流：共享出口被限时这不是产品缺陷，跳过并说明原因。
      if (result.status === 429) test.skip(true, `Yahoo 对当前出口 IP 限流（429），跳过 ${one.label}`);
      expect(result.status, `${one.label} 的 HTTP 状态`).toBe(200);
      expect(result.count, `${one.label} 的 K 线根数`).toBeGreaterThan(1);
    }
  });
});
