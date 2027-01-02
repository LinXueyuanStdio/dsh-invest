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
      const error = body.error ?? body;
      return {
        status: response.status,
        ok: body.ok,
        code: error.code ?? body.code,
        message: typeof error.message === 'string' ? error.message : '',
        retryable: error.retryable === true,
        hasItems: Array.isArray(body.data?.items),
        hasProfile: body.data?.item?.[0]?.thscode === '000001.OF',
      };
    }
    const publicList = await read('hot-list', { period: 'day', limit: 5 });
    const fund = await read('api-fund-profile', { thscode: '000001.OF' });
    return { publicList, fund };
  });
  /*
   * 同花顺公开榜单在这个环境里只有 8 秒取数预算：502 + upstream-error + retryable +
   * 可读的读取超时/连接失败才是「这次取不到」；协议变化、缺字段、401 等仍然失败。
   */
  const upstreamProof = (read: typeof publicList): boolean => read.status === 502
    && read.ok === false && read.code === 'upstream-error' && read.retryable
    && /读取超时\(\d+ms\)|上游请求超时|连接超时|连接中断|ETIMEDOUT|ECONNRESET/.test(read.message);
  if (publicList.ok === true) {
    expect(publicList).toMatchObject({ status: 200, ok: true, hasItems: true });
  } else if (upstreamProof(publicList)) {
    test.info().annotations.push({ type: 'upstream-restriction', description: `ths:hot-list ${publicList.code}: ${publicList.message}` });
  } else {
    expect(publicList).toMatchObject({ status: 200, ok: true, hasItems: true });
  }
  if (process.env.HITHINK_FINANCE_API_KEY?.trim()) {
    if (fund.ok === true) expect(fund).toMatchObject({ status: 200, ok: true, hasProfile: true });
    else if (upstreamProof(fund)) {
      test.info().annotations.push({ type: 'upstream-restriction', description: `ths:api-fund-profile ${fund.code}: ${fund.message}` });
    } else {
      expect(fund).toMatchObject({ status: 200, ok: true, hasProfile: true });
    }
  } else {
    expect(fund).toMatchObject({ ok: false, code: 'unconfigured' });
  }
});
