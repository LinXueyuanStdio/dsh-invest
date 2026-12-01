/** provider 故事：Finnhub 美股（需要 FINNHUB_API_KEY，否则跳过）。 */
import { expect, test } from '@playwright/test';

interface CallResult {
  readonly status: number;
  readonly body: unknown;
}

test.describe('provider / finnhub', () => {
  test('目录、报价、简况、新闻与财报惊喜都取得到数', async ({ page }) => {
    if ((process.env.FINNHUB_API_KEY ?? '') === '') test.skip(true, '需要 FINNHUB_API_KEY');
    const base = process.env.DSH_E2E_URL;
    if (base === undefined || base === '') throw new Error('DSH_E2E_URL is not set');
    await page.goto(base, { waitUntil: 'domcontentloaded' });

    const result = await page.evaluate(async () => {
      const call = async (url: string): Promise<{ status: number; body: unknown }> => {
        const response = await fetch(url);
        return { status: response.status, body: await response.json().catch(() => ({})) };
      };
      const params = encodeURIComponent(JSON.stringify({ ticker: 'AAPL' }));
      return {
        symbols: await call('/dsh-invest/data/finnhub/symbols?limit=5'),
        quote: await call('/dsh-invest/router/quote?instrument=finnhub%3AAAPL'),
        profile: await call('/dsh-invest/detail/finnhub/AAPL/profile'),
        news: await call('/dsh-invest/detail/finnhub/AAPL/news'),
        earnings: await call(`/dsh-invest/datasets/finnhub%3Aearnings-surprises?params=${params}`),
      };
    }) as Record<string, CallResult>;

    expect(result.symbols!.status).toBe(200);
    const symbols = result.symbols!.body as { symbols?: readonly { ticker?: string }[] };
    expect(Array.isArray(symbols.symbols) ? symbols.symbols.length : 0).toBeGreaterThan(0);

    expect(result.quote!.status).toBe(200);
    const quote = result.quote!.body as { data?: { price?: number } };
    expect(quote.data?.price).toBeGreaterThan(0);

    expect(result.profile!.status).toBe(200);
    const profile = result.profile!.body as { ok?: boolean; data?: { title?: string } };
    expect(profile.ok).toBe(true);
    expect((profile.data?.title ?? '').length).toBeGreaterThan(0);

    expect(result.news!.status).toBe(200);
    const news = result.news!.body as { ok?: boolean; data?: { items?: unknown[] } };
    expect(news.ok).toBe(true);

    expect(result.earnings!.status).toBe(200);
    const earnings = result.earnings!.body as { ok?: boolean; data?: { rows?: unknown[] } };
    expect(earnings.ok).toBe(true);
    expect(Array.isArray(earnings.data?.rows) ? earnings.data!.rows!.length : 0).toBeGreaterThan(0);
  });
});
