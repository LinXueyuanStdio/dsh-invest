/**
 * 用户故事 S6：running 卡暂停/继续（注入稳定状态，避免等真实 60s tick）。
 *
 * @module e2e/download-historical-data/pause-resume
 */

import { expect, test } from '@playwright/test';
import { openDownloads, openFirstMembers, shot } from './helpers.ts';

const T0 = Date.UTC(2026, 9, 1);
const T1 = T0 + 7 * 86_400_000;

test.describe('US 历史数据下载 · 暂停/继续', () => {
  test('running → paused → running', async ({ page }, testInfo) => {
    let paused = false;
    const intent = () => ({
      id: 'in_pause', venue: 'binance', marketType: 'usdm',
      target: { kind: 'range', from: T0, to: T1 },
      selector: { kind: 'list', symbols: ['BTCUSDT'], frozen: true },
      kinds: ['trade'], tfs: ['1h'], createdAt: T0, startedAt: T0,
      state: paused ? 'paused' : 'running', degraded: 0,
      seriesTotal: 1, seriesDone: 0, coveragePct: 0,
    });
    await page.route('**/dsh-invest/lake/intents', (route) => route.fulfill({
      status: 200, contentType: 'application/json',
      body: JSON.stringify({ readOnly: false, writerPid: 1, revision: 1, generatedAt: Date.now(), intents: [intent()] }),
    }));
    await page.route('**/dsh-invest/lake/series?**', (route) => route.fulfill({
      status: 200, contentType: 'application/json',
      body: JSON.stringify({
        readOnly: false, writerPid: 1, revision: 1, generatedAt: Date.now(),
        series: [{
          seriesId: 'binance:usdm:BTCUSDT:trade:1h', venue: 'binance', marketType: 'usdm',
          symbol: 'BTCUSDT', kind: 'trade', tf: '1h',
          firstTs: T0, lastTs: T1, parts: 0, tailRows: 2, bytes: 100,
          segments: [{ from: T0, to: T1, status: 'missing' }],
          wantedBy: [{ intentId: 'in_pause', from: T0, to: T1, target: 'range' }],
          blockedBy: [],
        }], nextCursor: null,
      }),
    }));
    await page.route('**/dsh-invest/lake/suppressions', (route) => route.fulfill({
      status: 200, contentType: 'application/json',
      body: JSON.stringify({ readOnly: false, writerPid: 1, revision: 1, generatedAt: Date.now(), suppressions: [] }),
    }));
    await page.route('**/dsh-invest/lake/intents/in_pause/pause', (route) => {
      paused = true;
      return route.fulfill({ status: 200, contentType: 'application/json', body: JSON.stringify({ readOnly: false, revision: 2, intent: intent() }) });
    });
    await page.route('**/dsh-invest/lake/intents/in_pause/resume', (route) => {
      paused = false;
      return route.fulfill({ status: 200, contentType: 'application/json', body: JSON.stringify({ readOnly: false, revision: 3, intent: intent() }) });
    });

    await openDownloads(page);
    await openFirstMembers(page);
    const card = page.locator('[data-task-id]').first();
    await expect(card).toHaveAttribute('data-state', 'running', { timeout: 20_000 });
    await card.locator('button[data-action="pause"]').click();
    await expect(card).toHaveAttribute('data-state', 'paused', { timeout: 20_000 });
    await shot(page, testInfo, 's6-pause');
    await card.locator('button[data-action="resume"]').click();
    await expect(card).toHaveAttribute('data-state', 'running', { timeout: 20_000 });
    await shot(page, testInfo, 's6-resume');
  });
});
