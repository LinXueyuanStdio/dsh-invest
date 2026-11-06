/**
 * 用户故事 S9：分页到达上限时显式提示 truncated，不静默当完整。
 *
 * @module e2e/download-historical-data/truncated
 */

import { expect, test } from '@playwright/test';
import { openDownloads, shot } from './helpers.ts';

const T0 = Date.UTC(2026, 9, 1);
const T1 = T0 + 7 * 86_400_000;

test.describe('US 历史数据下载 · 分页裁剪', () => {
  test('50 页仍有 nextCursor：truncated 提示', async ({ page }, testInfo) => {
    test.slow();
    await page.route('**/dsh-invest/lake/intents', (route) => route.fulfill({
      status: 200, contentType: 'application/json',
      body: JSON.stringify({
        readOnly: false, writerPid: 1, revision: 1, generatedAt: Date.now(),
        intents: [{
          id: 'in_big', venue: 'binance', marketType: 'usdm',
          target: { kind: 'range', from: T0, to: T1 },
          selector: { kind: 'list', symbols: ['BTCUSDT'], frozen: true },
          kinds: ['trade'], tfs: ['1h'], createdAt: T0, startedAt: T0,
          state: 'running', degraded: 0, seriesTotal: 5000, seriesDone: 0, coveragePct: 0,
        }],
      }),
    }));
    await page.route('**/dsh-invest/lake/series?**', (route) => route.fulfill({
      status: 200, contentType: 'application/json',
      body: JSON.stringify({
        readOnly: false, writerPid: 1, revision: 1, generatedAt: Date.now(),
        series: [{
          seriesId: 'binance:usdm:BTCUSDT:trade:1h', venue: 'binance', marketType: 'usdm',
          symbol: 'BTCUSDT', kind: 'trade', tf: '1h', firstTs: T0, lastTs: T1,
          parts: 0, tailRows: 0, bytes: 0,
          segments: [{ from: T0, to: T1, status: 'missing' }],
          wantedBy: [{ intentId: 'in_big', from: T0, to: T1, target: 'range' }],
          blockedBy: [],
        }], nextCursor: 'more',
      }),
    }));
    await page.route('**/dsh-invest/lake/suppressions', (route) => route.fulfill({
      status: 200, contentType: 'application/json',
      body: JSON.stringify({ readOnly: false, writerPid: 1, revision: 1, generatedAt: Date.now(), suppressions: [] }),
    }));

    await openDownloads(page);
    await expect(page.getByTestId('downloads-truncated')).toBeVisible({ timeout: 60_000 });
    await shot(page, testInfo, 's9-truncated');
  });
});
