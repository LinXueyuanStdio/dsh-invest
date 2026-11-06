/**
 * 用户故事 S7：覆盖五态（covered/missing/verified-empty/closed/unknown）与弹窗。
 *
 * @module e2e/download-historical-data/coverage-states
 */

import { expect, test } from '@playwright/test';
import { openDownloads, shot } from './helpers.ts';

const T0 = Date.UTC(2026, 9, 1);
const H = 3_600_000;
const segments = [
  { from: T0, to: T0 + 5 * H, status: 'covered' },
  { from: T0 + 5 * H, to: T0 + 10 * H, status: 'missing' },
  { from: T0 + 10 * H, to: T0 + 15 * H, status: 'verified-empty' },
  { from: T0 + 15 * H, to: T0 + 20 * H, status: 'closed' },
  { from: T0 + 20 * H, to: T0 + 25 * H, status: 'unknown' },
];

test.describe('US 历史数据下载 · 覆盖五态', () => {
  test('legend、段落 data-status、居中弹窗', async ({ page }, testInfo) => {
    await page.route('**/dsh-invest/lake/intents', (route) => route.fulfill({
      status: 200, contentType: 'application/json',
      body: JSON.stringify({
        readOnly: false, writerPid: 1, revision: 1, generatedAt: Date.now(),
        intents: [{
          id: 'in_cov', venue: 'binance', marketType: 'usdm',
          target: { kind: 'range', from: T0, to: T0 + 25 * H },
          selector: { kind: 'list', symbols: ['BTCUSDT'], frozen: true },
          kinds: ['trade'], tfs: ['1h'], createdAt: T0, startedAt: T0,
          state: 'running', degraded: 0, seriesTotal: 1, seriesDone: 0, coveragePct: 20,
        }],
      }),
    }));
    await page.route('**/dsh-invest/lake/series?**', (route) => route.fulfill({
      status: 200, contentType: 'application/json',
      body: JSON.stringify({
        readOnly: false, writerPid: 1, revision: 1, generatedAt: Date.now(),
        series: [{
          seriesId: 'binance:usdm:BTCUSDT:trade:1h',
          venue: 'binance', marketType: 'usdm', symbol: 'BTCUSDT', kind: 'trade', tf: '1h',
          firstTs: T0, lastTs: T0 + 25 * H, parts: 1, tailRows: 3, bytes: 123,
          segments,
          wantedBy: [{ intentId: 'in_cov', from: T0, to: T0 + 25 * H, target: 'range' }],
          blockedBy: ['in_cov'],
        }],
        nextCursor: null,
      }),
    }));
    await page.route('**/dsh-invest/lake/suppressions', (route) => route.fulfill({
      status: 200, contentType: 'application/json',
      body: JSON.stringify({ readOnly: false, writerPid: 1, revision: 1, generatedAt: Date.now(), suppressions: [] }),
    }));

    await openDownloads(page);
    await page.getByTestId('downloads-page').getByRole('tab', { name: /覆盖|Coverage/ }).click();
    await expect(page.getByTestId('downloads-coverage-legend')).toContainText(/Downloaded|已下载/);
    const segs = page.getByTestId('downloads-seg');
    await expect(segs).toHaveCount(5);
    const statuses = await segs.evaluateAll((els) => els.map((el) => el.getAttribute('data-status')));
    expect(statuses).toEqual(['covered', 'missing', 'verified-empty', 'closed', 'unknown']);
    await shot(page, testInfo, 's7-coverage-states');

    await page.getByTestId('downloads-coverage-row').first().click();
    const modal = page.getByTestId('downloads-coverage-dialog');
    await expect(modal).toBeVisible();
    await expect(modal).toContainText(/Verified empty|核对为空/);
    await expect(modal.getByTestId('downloads-coverage-blocked')).toBeVisible();
    await shot(page, testInfo, 's7-coverage-states-dialog');
  });
});
