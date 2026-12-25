/** 默认连本地 OpenD 替身，FUTU_E2E=1 时用已登录的真实网关。 */
import { expect, test, type Page } from '@playwright/test';

const mock = process.env.DSH_E2E_FUTU_MOCK === '1';
async function history(page: Page, ticker: string) {
  const base = process.env.DSH_E2E_URL;
  if (!base) throw new Error('DSH_E2E_URL is not set');
  await page.goto(base, { waitUntil: 'domcontentloaded' });
  return page.evaluate(async ({ ticker, mock }) => {
    const to = mock ? Date.UTC(2025, 2, 4, 2) : Date.now();
    const from = to - (mock ? 3_600_000 : 10 * 86_400_000);
    const url = `/dsh-invest/router/history?venue=futu.hk&ticker=${ticker}&timeframe=5m&from=${from}&to=${to}&limit=300`;
    const response = await fetch(url);
    const body = await response.json();
    return { status: response.status, body };
  }, { ticker, mock });
}

test.describe('provider / futu', () => {
  test('港股 5m 取到多于一根', async ({ page }) => {
    const { status, body } = await history(page, '700.HK');
    if (!mock && status === 404 && body.code === 'not-covered' && /权限|订阅|额度|未开通/.test(body.message)) {
      test.skip(true, '真实 OpenD 未开通行情权限或额度不足');
    }
    expect(status, body.message).toBe(200);
    expect(body.data.bars.length).toBeGreaterThan(1);
    if (mock) {
      expect(body.data.bars).toMatchObject([
        { time: Date.UTC(2025, 2, 4, 1, 35), close: 301 },
        { time: Date.UTC(2025, 2, 4, 1, 40), close: 302 },
      ]);
    }
  });

  if (mock) {
    test('行情权限不足时路由明确返回 not-covered', async ({ page }) => {
      const { status, body } = await history(page, '9988.HK');
      expect(status, body.message).toBe(404);
      expect(body).toMatchObject({ ok: false, code: 'not-covered' });
      expect(body.message).toContain('权限');
    });
  }
});
