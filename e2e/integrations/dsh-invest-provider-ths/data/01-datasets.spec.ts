import { expect, test } from '@playwright/test';

test('同花顺公开榜单与官方基金数据集各自处理凭据', async ({ page }) => {
  const base = process.env.DSH_E2E_URL;
  if (!base) throw new Error('DSH_E2E_URL is not set');
  await page.goto(base, { waitUntil: 'domcontentloaded' });
  const { publicList, fund } = await page.evaluate(async () => {
    async function read(id: string, params: Record<string, unknown>) {
      const path = '/dsh-invest/datasets/' + encodeURIComponent('ths:' + id);
      const response = await fetch(path + '?' + new URLSearchParams({ params: JSON.stringify(params) }));
      const body = await response.json();
      return {
        status: response.status,
        ok: body.ok,
        code: body.error?.code ?? body.code,
        hasItems: Array.isArray(body.data?.items),
        hasProfile: body.data?.item?.[0]?.thscode === '000001.OF',
      };
    }
    const publicList = await read('hot-list', { period: 'day', limit: 5 });
    const fund = await read('api-fund-profile', { thscode: '000001.OF' });
    return { publicList, fund };
  });
  expect(publicList).toMatchObject({ status: 200, ok: true, hasItems: true });
  if (process.env.HITHINK_FINANCE_API_KEY?.trim()) {
    expect(fund).toMatchObject({ status: 200, ok: true, hasProfile: true });
  } else {
    expect(fund).toMatchObject({ ok: false, code: 'unconfigured' });
  }
});
