/** provider 故事：Polygon 美股分钟线（需要 POLYGON_API_KEY，否则跳过）。 */
import { expectUnavailable } from '../../../support/upstream.ts';
import { expect, test } from '@playwright/test';

test.describe('provider / polygon', () => {
  test('5m 取到多于一根', async ({ page }) => {
    if ((process.env.POLYGON_API_KEY ?? '') === '') test.skip(true, '需要 POLYGON_API_KEY');
    const base = process.env.DSH_E2E_URL;
    if (base === undefined || base === '') throw new Error('DSH_E2E_URL is not set');
    await page.goto(base, { waitUntil: 'domcontentloaded' });
    test.setTimeout(150_000);
    const request = () => page.evaluate(async () => {
      const to = Date.now();
      const from = to - 10 * 86_400_000;
      const url = `/dsh-invest/router/history?venue=polygon&ticker=AAPL&timeframe=5m&from=${from}&to=${to}&limit=300`;
      const response = await fetch(url);
      const body = await response.json().catch(() => ({})) as { code?: string; message?: string; data?: { bars?: unknown[] } };
      const bars = body.data?.bars;
      return { status: response.status, code: body.code, message: body.message, count: Array.isArray(bars) ? bars.length : 0 };
    });
    let result = await request();
    // 三个平台共用凭据。只为明确的上游 429 等一个窗口，本地拒绝需暴露。
    if (result.status === 429 && result.code === 'rate-limited' && /HTTP 429\b/.test(result.message ?? '')) {
      await page.waitForTimeout(61_000);
      result = await request();
    }
    if (result.status !== 200) {
      expectUnavailable('Polygon', result.status, result);
      return;
    }
    expect(result.status).toBe(200);
    expect(result.count).toBeGreaterThan(1);
  });
});
