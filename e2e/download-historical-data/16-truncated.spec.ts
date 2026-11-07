/**
 * 用户故事 S9：首屏只拉一页，nextCursor 存在时给「加载更多」，不静默当完整。
 *
 * @module e2e/download-historical-data/pagination-continue
 */

import { expect, test } from '@playwright/test';
import { openDownloads, openFirstMembers, shot } from './helpers.ts';

const T0 = Date.UTC(2026, 9, 1);
const T1 = T0 + 7 * 86_400_000;

test.describe('US 历史数据下载 · 分页续拉', () => {
  test('nextCursor 非空：显示加载更多并能续拉下一页', async ({ page }, testInfo) => {
    test.slow();
    await page.route('**/dsh-invest/lake/intents', (route) => route.fulfill({
      status: 200, contentType: 'application/json',
      body: JSON.stringify({
        readOnly: false, writerPid: 1, revision: 1, generatedAt: Date.now(),
        intents: [{
          id: 'in_big', venue: 'binance', marketType: 'usdm',
          target: { kind: 'range', from: T0, to: T1 },
          selector: { kind: 'list', symbols: Array.from({ length: 5000 }, (_, index) => `S${index}`), frozen: true },
          kinds: ['trade'], tfs: ['1h'], createdAt: T0, startedAt: T0,
          state: 'running', degraded: 0, seriesTotal: 5000, seriesDone: 0, coveragePct: 0,
        }],
      }),
    }));
    let calls = 0;
    await page.route('**/dsh-invest/lake/series?**', (route) => {
      calls += 1;
      return route.fulfill({
        status: 200, contentType: 'application/json',
        body: JSON.stringify({
          readOnly: false, writerPid: 1, revision: 1, generatedAt: Date.now(),
          series: [{
            seriesId: `binance:usdm:S${calls}:trade:1h`, venue: 'binance', marketType: 'usdm',
            symbol: `S${calls}`, kind: 'trade', tf: '1h', firstTs: T0, lastTs: T1,
            parts: 0, tailRows: 0, bytes: 0,
            segments: [{ from: T0, to: T1, status: 'missing' }],
            wantedBy: [{ intentId: 'in_big', from: T0, to: T1, target: 'range' }],
            blockedBy: [],
          }], nextCursor: calls === 1 ? 'more' : null,
        }),
      });
    });
    await page.route('**/dsh-invest/lake/suppressions', (route) => route.fulfill({
      status: 200, contentType: 'application/json',
      body: JSON.stringify({ readOnly: false, writerPid: 1, revision: 1, generatedAt: Date.now(), suppressions: [] }),
    }));

    await openDownloads(page);
    await openFirstMembers(page);
    await expect(page.getByTestId('downloads-truncated')).toHaveCount(0);
    const more = page.locator('button[data-action="venue-members-server"]');
    await expect(more).toBeVisible({ timeout: 20_000 });
    await more.click();
    await expect(more).toBeHidden({ timeout: 20_000 });
    expect(calls).toBe(2);
    await shot(page, testInfo, 's9-pagination-more');
  });
});
