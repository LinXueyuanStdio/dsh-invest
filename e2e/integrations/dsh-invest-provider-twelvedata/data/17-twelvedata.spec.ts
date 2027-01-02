/** provider 故事：Twelve Data 美股分钟线（需要 TWELVEDATA_API_KEY，否则跳过）。 */
import { expectUnavailable } from '../../../support/upstream.ts';
import { expect, test } from '@playwright/test';

test.describe('provider / twelvedata', () => {
  test('5m 取到多于一根', async ({ page }) => {
    if ((process.env.TWELVEDATA_API_KEY ?? '') === '') test.skip(true, '需要 TWELVEDATA_API_KEY');
    const base = process.env.DSH_E2E_URL;
    if (base === undefined || base === '') throw new Error('DSH_E2E_URL is not set');
    await page.goto(base, { waitUntil: 'domcontentloaded' });
    const result = await page.evaluate(async () => {
      const to = Date.now();
      const from = to - 10 * 86_400_000;
      const url = `/dsh-invest/router/history?venue=twelvedata&ticker=AAPL&timeframe=5m&from=${from}&to=${to}&limit=300`;
      const response = await fetch(url);
      const body = await response.json().catch(() => ({})) as { code?: string; message?: string; data?: { bars?: unknown[] } };
      const bars = body.data?.bars;
      return { status: response.status, code: body.code, message: body.message, count: Array.isArray(bars) ? bars.length : 0 };
    });
    if (result.status === 429) {
      expectUnavailable('Twelve Data 分钟线', result.status, result);
      return;
    }
    expect(result.status).toBe(200);
    expect(result.count).toBeGreaterThan(1);
  });
});
