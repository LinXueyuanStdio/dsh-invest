/**
 * provider 故事:TuShare A 股(`tushare`)。
 *
 * 搜到它的一只标的 → 点中 → 图上画出 K 线,每一步一张截图(在
 * `artifacts/e2e/results-<executorSessionId>/` 下)。判据与截图说明见 `../../../../support/provider-story.ts`。
 *
 * 检索词就是用户会敲的**裸 6 位代码**(与腾讯/东财同一套 ticker 约定,见
 * `src/host/symbol.ts` 的文件头)。同一只票在几家目录里都有,所以点中的那一行
 * 可能属于别家 —— `acceptBarsFrom` 就是为这种情况准备的(与 ETF 三家同型):
 * 「本源的目录在」由第 1 段的 `/data/tushare.sh.stock/symbols` 探测钉住,而「本源的 K 线
 * 取得到」由最后那段 `tushare.sh.stock:600519` 的日线探测钉住。
 *
 * 需要 `TUSHARE_TOKEN` **且**账户有接口权限(目录 2000 积分起)。两者缺一就跳过:
 * 上游对「有 Token 但没有接口权限」回的是 HTTP 200 + `code 40203`(实测 2026-11-21),
 * 而「Token 存不存在」在 skip 里探不到权限 —— 所以这里用显式开关 `TUSHARE_E2E=1`
 * 表示「这个 Token 确实能取数」。否则一条没权限的 Token 会让整个 providers 套件变红,
 * 而那不是代码的问题。
 */
import { expectUnavailable } from '../../../../support/upstream.ts';
import { expect, test } from '@playwright/test';
import { runProviderStory, type ProviderStory } from '../../../../support/provider-story.ts';

const story: ProviderStory = {
  id: 'tushare.sh.stock',
  name: 'TuShare A 股',
  // 裸码:核心的搜索排序是「ticker 前缀 > 子串」,裸码正好落在最高档。
  query: '600519',
  ticker: '600519',
  // 同一只票也有腾讯(含日线变体)与东财的目录行;点哪一行由登记顺序决定。
  // 最后那段日线探测用的是 acceptBarsFrom[0] = tushare.sh.stock,所以本源的数据面仍被钉住。
  acceptBarsFrom: ['tushare.sh.stock', 'tencent', 'tencent-1d', 'eastmoney.sh.stock'],
  skip: () => {
    if ((process.env.TUSHARE_TOKEN ?? '') === '') {
      return '没有 TUSHARE_TOKEN:这条走真实公网,没有 Token 就没法证明它取得到数';
    }
    return process.env.TUSHARE_E2E === '1'
      ? undefined
      : '没设 TUSHARE_E2E=1:Token 存在不等于账户有接口权限(2000 积分),只在确认能取数时打开';
  },
};

test.describe('provider / tushare', () => {
  test('搜到、点中、画出 K 线', async ({ page }, testInfo) => {
    await runProviderStory(page, testInfo, story);
  });
});

// 分钟线需要**单独开通**「A股历史分钟」权限，与积分无关；没开时上游回 40203。
test.describe('provider / tushare 分钟线', () => {
  test('5m 取到多于一根', async ({ page }) => {
    if ((process.env.TUSHARE_TOKEN ?? '') === '' || process.env.TUSHARE_E2E !== '1') {
      test.skip(true, '需要 TUSHARE_TOKEN 与 TUSHARE_E2E=1（含分钟权限）');
    }
    const base = process.env.DSH_E2E_URL;
    if (base === undefined || base === '') throw new Error('DSH_E2E_URL is not set');
    await page.goto(base, { waitUntil: 'domcontentloaded' });
    const result = await page.evaluate(async () => {
      const to = Date.now();
      const from = to - 5 * 86_400_000;
      const url = `/dsh-invest/router/history?venue=tushare.sh.stock&ticker=600519`
        + `&timeframe=5m&from=${from}&to=${to}&limit=300`;
      const response = await fetch(url);
      const body = await response.json().catch(() => ({})) as { code?: string; message?: string; data?: { bars?: unknown[] } };
      const bars = body.data?.bars;
      return { status: response.status, code: body.code, message: body.message, count: Array.isArray(bars) ? bars.length : 0 };
    });
    if (result.status === 404 && result.code === 'not-covered' && /没有.*权限|权限不足/.test(result.message ?? '')) {
      // 权限不足是上游账户状态；产品给出明确的「未覆盖」说明，故事验证到这条说明即可。
      expect(result.message).toMatch(/没有.*权限|权限不足/);
      return;
    }
    if (result.status !== 200) {
      expectUnavailable('TuShare 分钟线', result.status, result);
      return;
    }
    expect(result.status).toBe(200);
    expect(result.count).toBeGreaterThan(1);
  });
});
