/**
 * 用户故事 S5/S6：六种状态的卡片、chip 过滤、详情空态与多意图作用域、写失败。
 *
 * @module e2e/download-historical-data/task-states
 */

import { expect, test } from '@playwright/test';
import { openDownloads, shot } from './helpers.ts';

const T0 = Date.UTC(2026, 9, 1);
const T1 = T0 + 7 * 86_400_000;
const STATES = ['failed', 'blocked', 'paused', 'running', 'queued', 'done'] as const;

function intent(id: string, symbol: string, state: string, extra: Record<string, unknown> = {}) {
  return {
    id, venue: 'binance', marketType: 'usdm',
    target: { kind: 'range', from: T0, to: T1 },
    selector: { kind: 'list', symbols: [symbol], frozen: true },
    kinds: ['trade'], tfs: ['1h'], createdAt: T0, startedAt: T0,
    state, degraded: 0, seriesTotal: 1, seriesDone: 0, coveragePct: 0,
    ...extra,
  };
}

/** 一组横跨两段的生命周期事实：done 有结算时间与 detail，failed 有最近一次尝试。 */
function lifecycleOf(state: string): Record<string, unknown> {
  if (state === 'done') return { finishedAt: T0 + 3_600_000, detail: 'all series complete' };
  if (state === 'failed') {
    return { lastAttempt: { at: T0 + 60_000, outcome: 'error', message: '429 too many requests' } };
  }
  return {};
}

function row(symbol: string, intentIds: string[]) {
  return {
    seriesId: `binance:usdm:${symbol}:trade:1h`,
    venue: 'binance', marketType: 'usdm', symbol, kind: 'trade', tf: '1h',
    firstTs: T0, lastTs: T1, parts: 0, tailRows: 2, bytes: 100,
    segments: [{ from: T0, to: T1, status: 'missing' }],
    wantedBy: intentIds.map((intentId) => ({ intentId, from: T0, to: T1, target: 'range' })),
    blockedBy: [],
  };
}

async function install(page: import('@playwright/test').Page, intents: unknown[], rows: unknown[]): Promise<void> {
  await page.route('**/dsh-invest/lake/intents', (route) => route.fulfill({
    status: 200, contentType: 'application/json',
    body: JSON.stringify({ readOnly: false, writerPid: 1, revision: 1, generatedAt: Date.now(), intents }),
  }));
  await page.route('**/dsh-invest/lake/series?**', (route) => route.fulfill({
    status: 200, contentType: 'application/json',
    body: JSON.stringify({ readOnly: false, writerPid: 1, revision: 1, generatedAt: Date.now(), series: rows, nextCursor: null }),
  }));
  await page.route('**/dsh-invest/lake/suppressions', (route) => route.fulfill({
    status: 200, contentType: 'application/json',
    body: JSON.stringify({ readOnly: false, writerPid: 1, revision: 1, generatedAt: Date.now(), suppressions: [] }),
  }));
}

test.describe('US 历史数据下载 · 任务状态矩阵', () => {
  test('六状态卡 + chip 过滤 + 顺序', async ({ page }, testInfo) => {
    const intents = STATES.map((state, index) => intent(`in_${state}`, `S${index}USDT`, state, lifecycleOf(state)));
    const rows = STATES.map((_, index) => row(`S${index}USDT`, [`in_${STATES[index]}`]));
    await install(page, intents, rows);
    await openDownloads(page);
    await expect(page.getByTestId('downloads-task-list')).toBeVisible();
    await expect(page.locator('[data-task-id]')).toHaveCount(6);
    const states = await page.locator('[data-task-id]').evaluateAll((els) => els.map((el) => el.getAttribute('data-state')));
    expect(new Set(states)).toEqual(new Set(STATES));

    // 同一 venue 聚合成一张卡；五个进行中，done 在「已完成」折叠区里。
    await expect(page.getByTestId('downloads-venue-list')).toBeVisible();
    const settled = page.getByTestId('downloads-task-settled');
    await expect(settled).toContainText(/已完成 1|Done 1/);
    await settled.locator('summary').click();
    // 已完成卡：定格的耗时来自 finishedAt，并带 settlement detail。
    await expect(settled.locator('[data-testid="downloads-card-duration"]')).toContainText('1h 00m');
    await expect(settled.locator('[data-testid="downloads-card-detail"]')).toContainText('all series complete');
    // 进行中卡：最近一次 attempt 的原因原样露出（组内自动展开）。
    await expect(page.locator('[data-testid="downloads-venue-members"]')).toContainText('429 too many requests');

    await expect(page.locator('button[data-action="chip-all"]')).toContainText('5');
    await page.locator('button[data-action="chip-failed"]').click();
    const members = page.getByTestId('downloads-venue-members').locator('[data-task-id]');
    await expect(members).toHaveCount(1);
    await expect(members.first()).toHaveAttribute('data-state', 'failed');
    await page.locator('button[data-action="chip-all"]').click();
    await expect(page.getByTestId('downloads-venue-members').locator('[data-task-id]')).toHaveCount(5);
    await shot(page, testInfo, 's5-states');
  });

  test('详情空态、双意图作用域、暂停写失败', async ({ page }, testInfo) => {
    const intents = [
      intent('in_one', 'AAAUSDT', 'running'),
      intent('in_two', 'AAAUSDT', 'running'),
      intent('in_empty', 'EMPTYUSDT', 'done'),
    ];
    await install(page, intents, [row('AAAUSDT', ['in_one', 'in_two'])]);
    await page.route('**/dsh-invest/lake/intents/in_one/pause', (route) => route.fulfill({
      status: 500, contentType: 'application/json', body: JSON.stringify({ code: 'boom', message: 'pause failed' }),
    }));
    await openDownloads(page);

    // AAA 卡有两个成员意图 + 作用域提示。
    const aaa = page.locator('[data-task-id]').filter({ hasText: 'AAAUSDT' }).first();
    await aaa.locator('button[data-action="detail"]').click();
    const detail = page.getByTestId('downloads-task-detail');
    await expect(detail).toBeVisible();
    await expect(detail.getByTestId('downloads-detail-scope')).toBeVisible();
    await shot(page, testInfo, 's6-scope');
    await detail.locator('button[data-action="pause"]').click();
    await expect(page.getByTestId('downloads-action-error')).toBeVisible();
    await detail.locator('button[data-action="detail-close"]').click();

    // EMPTY 卡没有序列事实 -> 详情空态；done 卡在折叠区里。
    await page.getByTestId('downloads-task-settled').locator('summary').click();
    await page.locator('[data-task-id]').filter({ hasText: 'EMPTYUSDT' }).first().locator('button[data-action="detail"]').click();
    await expect(detail.getByTestId('downloads-detail-empty')).toBeVisible();
    await shot(page, testInfo, 's6-detail-empty');
  });
});
