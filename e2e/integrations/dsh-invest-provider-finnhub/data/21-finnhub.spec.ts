/** Finnhub 免费档。每个端点独立报告，单项限流不能遮住其他响应。 */
import { expect, test, type Page } from '@playwright/test';
import { expectUnavailable } from '../../../support/upstream.ts';

function dataset(id: string, params: Record<string, unknown> = {}): string {
  return `/dsh-invest/datasets/${encodeURIComponent('finnhub:' + id)}?params=${encodeURIComponent(JSON.stringify(params))}`;
}

const endpoints = {
  symbols: '/dsh-invest/data/finnhub/symbols?limit=5',
  quote: '/dsh-invest/router/quote?venue=finnhub&ticker=AAPL',
  profile: '/dsh-invest/detail/finnhub/AAPL/profile',
  news: '/dsh-invest/detail/finnhub/AAPL/news',
  earnings: dataset('earnings-surprises', { ticker: 'AAPL' }),
  peers: dataset('peers', { ticker: 'AAPL' }),
  metrics: dataset('company-metrics', { ticker: 'AAPL' }),
  filings: dataset('filings', { ticker: 'AAPL' }),
  status: dataset('market-status'),
  forex: dataset('forex-exchanges'),
  countries: dataset('countries'),
};

test.describe('provider / finnhub 免费档', () => {
  test.skip(!process.env.FINNHUB_API_KEY, '需要 FINNHUB_API_KEY');
  // 同一宿主页面只启动一次，避免重复预热目录消耗免费额度。
  let page: Page;
  test.beforeAll(async ({ browser }) => {
    const base = process.env.DSH_E2E_URL;
    if (!base) throw new Error('DSH_E2E_URL is not set');
    page = await browser.newPage();
    await page.goto(base, { waitUntil: 'domcontentloaded' });
  });
  test.afterAll(async () => { await page?.close(); });

  for (const [name, url] of Object.entries(endpoints)) {
    test(name, async () => {
      const { status, body } = await page.evaluate(async (path) => {
        const response = await fetch(path);
        return { status: response.status, body: await response.json() };
      }, url);
      if (status !== 200) {
        expectUnavailable('Finnhub ' + name, status, body.error ?? body);
        return;
      }
      if (name === 'symbols') {
        expect(Array.isArray(body.symbols) ? body.symbols.length : 0).toBeGreaterThan(0);
      } else if (name === 'quote') {
        expect(body.data?.venue).toBe('finnhub');
        expect(body.data?.ticker?.price).toBeGreaterThan(0);
      } else {
        expect(body.ok).toBe(true);
        if (['earnings', 'peers', 'forex'].includes(name)) {
          expect(body.data?.rows?.length).toBeGreaterThan(0);
        }
      }
    });
  }
});
