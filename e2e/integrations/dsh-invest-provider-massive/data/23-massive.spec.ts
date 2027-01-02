/** provider 故事：Massive 五个 venue 与几个 dataset（需要 MASSIVE_API_KEY，否则跳过）。 */
import { expect, test, type Page } from '@playwright/test';
import { expectUnavailable } from '../../../support/upstream.ts';

function dataset(id: string, params: Record<string, unknown> = {}): string {
  return `/dsh-invest/datasets/${encodeURIComponent('massive:' + id)}?params=${encodeURIComponent(JSON.stringify(params))}`;
}

test.describe('provider / massive', () => {
  test.skip(!process.env.MASSIVE_API_KEY, '需要 MASSIVE_API_KEY');
  let page: Page;
  test.beforeAll(async ({ browser }) => {
    const base = process.env.DSH_E2E_URL;
    if (!base) throw new Error('DSH_E2E_URL is not set');
    page = await browser.newPage();
    await page.goto(base, { waitUntil: 'domcontentloaded' });
  });
  test.afterAll(async () => { await page?.close(); });

  test('美股日线、新闻与简况', async () => {
    test.setTimeout(150_000);
    const out = await page.evaluate(async () => {
      const to = Date.now();
      const from = to - 30 * 86_400_000;
      const call = async (path: string) => {
        const response = await fetch(path);
        return { status: response.status, body: await response.json().catch(() => ({})) } as { status: number; body: any };
      };
      return {
        history: await call(`/dsh-invest/router/history?venue=massive&ticker=AAPL&timeframe=1d&from=${from}&to=${to}&limit=10`),
        news: await call('/dsh-invest/detail/massive/AAPL/news?limit=3'),
        profile: await call('/dsh-invest/detail/massive/AAPL/profile'),
      };
    });
    expect(out.history.status).toBe(200);
    expect(out.history.body.data?.bars?.length).toBeGreaterThan(1);
    expect(out.news.status).toBe(200);
    expect(out.profile.status).toBe(200);
  });

  test('宏观、公司行动、期权合约、期货与汇率 dataset', async () => {
    test.setTimeout(150_000);
    const urls = {
      treasury: dataset('treasury-yields', { limit: 3 }),
      dividends: dataset('dividends', { ticker: 'AAPL', limit: 3 }),
      options: dataset('option-contracts', { underlying: 'AAPL', limit: 3 }),
      futures: dataset('futures-contracts', { productCode: 'GC', limit: 3 }),
      conversion: dataset('fx-conversion', { from: 'EUR', to: 'USD', amount: 100 }),
    };
    for (const [name, url] of Object.entries(urls)) {
      const { status, body } = await page.evaluate(async (path) => {
        const response = await fetch(path);
        return { status: response.status, body: await response.json().catch(() => ({})) };
      }, url);
      if (status !== 200) {
        // 套餐按端点授权。只认可本端点的 403 映射，缺失路由或无效 Key 仍需报错。
        if (name === 'conversion' && status === 404 && body.error?.code === 'not-covered') {
          expect(body).toMatchObject({
            ok: false,
            error: {
              providerId: 'massive:fx-conversion', retryable: false,
              message: expect.stringMatching(/权限.*HTTP 403/),
            },
          });
          test.info().annotations.push({ type: 'upstream-restriction', description: 'Massive fx-conversion 套餐未授权（HTTP 403）' });
          continue;
        }
        expectUnavailable('Massive ' + name, status, body.error ?? body);
        test.info().annotations.push({ type: 'upstream-restriction', description: `Massive ${name} HTTP ${status}` });
        continue;
      }
      expect(status, name).toBe(200);
      expect(body.ok, name).toBe(true);
    }
  });
});
