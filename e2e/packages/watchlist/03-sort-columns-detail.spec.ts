/**
 * 用户故事 3：分析一只票 —— 表头排序、列显隐、详情 tab。
 *
 * 行为轨迹：加三只 → 点“涨跌幅”表头（降序）→ 再点（升序）→ 打开列菜单
 * → 关掉/打开“走势” → 选中一行 → 概览/分时/派生。
 *
 * 表头是 canvas：按列宽算出表头中心，真点 canvas；排序结果读读屏表的行顺序。
 */

import { expect, test, type Page } from '@playwright/test';
import {
  addSymbol,
  clickHeader,
  clickRow,
  columnIds,
  gridHead,
  gridRows,
  openWatchlist,
  resetWatchlist,
  rowOf,
  setColumn,
  surface,
  watchlistDocument,
} from '../../support/watchlist.ts';

/** 价格列（涨跌幅与最新价合并成一列），也是唯一一个默认可排序的行情列。 */
const PRICE = 'dsh-invest-watchlist:price';

/** 文档里的 `view.sort`（排序写回文档，行情跳动不该影响这条断言）。 */
async function sortOf(page: Page): Promise<string> {
  const view = (await watchlistDocument(page))['view'] as { sort?: { key?: string; dir?: string } } | undefined;
  return `${view?.sort?.key ?? ''}:${view?.sort?.dir ?? ''}`;
}

/**
 * 把当前工作区的视图排序恢复成稳定的自定义顺序（直接写文档，与 seedWatchlist 同一条路由）。
 *
 * 价格列的排序按实时涨跌幅排，行序会随 tick 互换；点行按读屏表行号算坐标，
 * 排序在「读行号」和「落下点击」之间换了个顺序就会点中相邻一行。
 */
async function restoreOrderSort(page: Page): Promise<void> {
  const workspace = process.env.DSH_E2E_WORKSPACE ?? '';
  await page.evaluate(async (workspaceDir) => {
    const headers: Record<string, string> = {
      'content-type': 'application/json',
      ...(workspaceDir === '' ? {} : { 'x-dsh-invest-workspace': workspaceDir }),
    };
    const read = await fetch('/dsh-invest/watchlist', { headers });
    const payload = await read.json() as { revision?: number; document?: Record<string, unknown> };
    const baseRevision = typeof payload.revision === 'number' ? payload.revision : 0;
    const existing = payload.document ?? {};
    const view = {
      ...((existing['view'] as Record<string, unknown> | undefined) ?? {}),
      sort: { key: 'order', dir: 'asc' },
    };
    const document = { ...existing, revision: baseRevision, updatedAt: Date.now(), view };
    const response = await fetch('/dsh-invest/watchlist', {
      method: 'PUT',
      headers,
      body: JSON.stringify({ document, baseRevision }),
    });
    if (!response.ok) throw new Error(`恢复排序失败 HTTP ${String(response.status)}`);
  }, workspace);
}

test.describe('US-3 排序、列与详情', () => {
  test.beforeEach(async ({ page }) => {
    await openWatchlist(page);
    await resetWatchlist(page);
  });

  test('表头是唯一排序入口；列菜单真的改变列；详情不再假装日 K', async ({ page }, testInfo) => {
    await addSymbol(page, 'BTCUSDT');
    await addSymbol(page, 'ETHUSDT');
    await addSymbol(page, 'SOLUSDT');

    await clickHeader(page, PRICE);
    const first = await sortOf(page);
    expect(first).toMatch(/^price:(asc|desc)$/);
    await clickHeader(page, PRICE);
    await expect.poll(() => sortOf(page)).not.toBe(first);
    expect(await sortOf(page)).toMatch(/^price:(asc|desc)$/);

    await setColumn(page, /走势|Trend/, false);
    await expect(gridHead(page)).not.toContainText(/走势|Trend/);
    await setColumn(page, /走势|Trend/, true);
    await expect(gridHead(page)).toContainText(/走势|Trend/);

    /*
     * 24H 列默认隐藏(涨幅合并进价格列):显式勾上再取消,价格格的涨幅不能跟着
     * 变成破折号 —— 它读的是同一行的 pct,与那一列显不显示无关。
     */
    const hasPct = async (): Promise<boolean> => (await columnIds(page)).includes('dsh-invest-watchlist:pct');
    await setColumn(page, '24H', true);
    await expect.poll(hasPct).toBe(true);
    await setColumn(page, '24H', false);
    await expect.poll(hasPct).toBe(false);
    await expect.poll(async () => (await rowOf(page, 'BTCUSDT').textContent()) ?? '', { timeout: 30_000 })
      .toMatch(/[+-]?\d+\.\d{2}%/);

    await restoreOrderSort(page);
    // 按加入顺序排回来：第一行应是先加的 BTCUSDT；等表格投影到新顺序再点行。
    await expect(gridRows(page).first()).toContainText('BTCUSDT', { timeout: 15_000 });
    await clickRow(page, 'BTCUSDT');
    const panel = surface(page);
    const pane = panel.getByTestId('watchlist-detail-pane');
    await expect(pane).toContainText(/BTC\/USDT|BTCUSDT/);
    await expect(panel.getByTestId('instrument-detail-chart').last())
      .toHaveAttribute('data-status', 'ready', { timeout: 30_000 });

    await page.screenshot({ path: testInfo.outputPath('us3-detail.png') });
  });
});
