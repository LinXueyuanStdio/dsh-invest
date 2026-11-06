/**
 * 用户故事 S9：一个 Intent 的 series 读失败不拖垮整页（skipped + retry）。
 *
 * @module e2e/download_historical_data/partial-failure
 */

import { expect, test } from '@playwright/test';
import { openDownloads, shot } from './helpers.ts';

const T0 = Date.UTC(2026, 9, 1);
const T1 = T0 + 7 * 86_400_000;

function intent(id: string, symbol: string) {
  return {
    id, venue: 'binance', marketType: 'usdm',
    target: { kind: 'range', from: T0, to: T1 },
    selector: { kind: 'list', symbols: [symbol], frozen: true },
    kinds: ['trade'], tfs: ['1h'], createdAt: T0, startedAt: T0,
    state: 'done', degraded: 0, seriesTotal: 1, seriesDone: 1, coveragePct: 100,
  };
}

function row(symbol: string) {
  return {
    seriesId: `binance:usdm:${symbol}:trade:1h`,
    venue: 'binance', marketType: 'usdm', symbol, kind: 'trade', tf: '1h',
    firstTs: T0, lastTs: T1, parts: 1, tailRows: 0, bytes: 100,
    segments: [{ from: T0, to: T1, status: 'covered' }],
    wantedBy: [{ intentId: symbol === 'AAAUSDT' ? 'in_a' : 'in_b', from: T0, to: T1, target: 'range' }],
    blockedBy: [],
  };
}

test.describe('US 历史数据下载 · 部分读失败', () => {
  test('一个 intent 失败：skipped 提示 + 成功卡，retry 后补齐', async ({ page }, testInfo) => {
    let fail = true;
    await page.route('**/dsh-invest/lake/intents', (route) => route.fulfill({
      status: 200, contentType: 'application/json',
      body: JSON.stringify({
        readOnly: false, writerPid: 1, revision: 1, generatedAt: Date.now(),
        intents: [intent('in_a', 'AAAUSDT'), intent('in_b', 'BBBUSDT')],
      }),
    }));
    await page.route('**/dsh-invest/lake/series?**', (route) => {
      const url = new URL(route.request().url());
      const intentId = url.searchParams.get('intentId');
      if (intentId === 'in_b' && fail) {
        return route.fulfill({ status: 500, contentType: 'application/json', body: JSON.stringify({ code: 'boom', message: 'series failed' }) });
      }
      const symbol = intentId === 'in_b' ? 'BBBUSDT' : 'AAAUSDT';
      return route.fulfill({
        status: 200, contentType: 'application/json',
        body: JSON.stringify({
          readOnly: false, writerPid: 1, revision: 1, generatedAt: Date.now(),
          series: [row(symbol)], nextCursor: null,
        }),
      });
    });
    await page.route('**/dsh-invest/lake/suppressions', (route) => route.fulfill({
      status: 200, contentType: 'application/json',
      body: JSON.stringify({ readOnly: false, writerPid: 1, revision: 1, generatedAt: Date.now(), suppressions: [] }),
    }));

    await openDownloads(page);
    await expect(page.getByTestId('downloads-skipped')).toBeVisible({ timeout: 20_000 });
    await expect(page.locator('[data-task-id]').filter({ hasText: 'AAAUSDT' })).toHaveCount(1);
    await shot(page, testInfo, 's9-partial');

    fail = false;
    await page.locator('button[data-action="retry-skipped"]').click();
    await expect(page.getByTestId('downloads-skipped')).toBeHidden({ timeout: 20_000 });
    await expect(page.locator('[data-task-id]').filter({ hasText: 'BBBUSDT' })).toHaveCount(1);
    await shot(page, testInfo, 's9-partial-retry');
  });
});
