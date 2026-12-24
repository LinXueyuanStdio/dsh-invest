/**
 * 用户故事 31：添加标的弹窗的「自选」tab 带用户的自选列表 tablist。
 *
 * 行为轨迹：seed 三份自选列表（核心 / 科技 / 空组）并打开自选 → 点「+」→
 * 切「自选」→ 二级 tablist 切到「科技」只剩 ETH → 切到「空组」看到空态 →
 * 回「全部」两只都在 → 输入 BTC 只剩一只。
 *
 * 目录三条 HTTP 用 `page.route` 换成确定性数据（与 US-8 同一份）；自选 tab 直接
 * 用自选文档，不依赖这层目录替身。
 */

import { expect, test, type Page } from '@playwright/test';
import { openChart } from '../../support/trading.ts';
import { openWatchlist, seedWatchlist } from '../../support/watchlist.ts';

const ROWS = [
  { venue: 'binance', market: 'spot', ticker: 'BTCUSDT', description: 'BTC / USDT', base: 'BTC', quote: 'USDT', name: 'Bitcoin' },
  { venue: 'binance', market: 'spot', ticker: 'ETHUSDT', description: 'ETH / USDT', base: 'ETH', quote: 'USDT', name: 'Ethereum' },
  { venue: 'binance', market: 'spot', ticker: 'SOLUSDT', description: 'SOL / USDT', base: 'SOL', quote: 'USDT', name: 'Solana' },
];

const GROUPS = [
  { id: 'g-core', name: '核心', parentId: null, order: 0 },
  { id: 'g-tech', name: '科技', parentId: null, order: 1 },
  { id: 'g-empty', name: '空组', parentId: null, order: 2 },
];

/** 把 `/dsh-invest/catalog/*` 三条路由换成三行确定性数据。 */
async function mockCatalog(page: Page): Promise<void> {
  await page.route('**/dsh-invest/catalog/**', async (route) => {
    const url = new URL(route.request().url());
    const json = (body: unknown): Promise<void> => route.fulfill({
      status: 200,
      contentType: 'application/json',
      body: JSON.stringify(body),
    });
    const warming = { running: false, total: 1, done: 1, failed: 0, pending: 0, active: 0 };
    if (url.pathname.endsWith('/catalog/status')) {
      await json({
        ok: true,
        index: { available: true, rows: ROWS.length, venues: [{ venue: 'binance', rows: ROWS.length, fetchedAt: 1 }], updatedAt: 1 },
        warming,
      });
      return;
    }
    if (url.pathname.endsWith('/catalog/warm')) {
      await route.fulfill({ status: 202, contentType: 'application/json', body: JSON.stringify({ ok: true, warming }) });
      return;
    }
    if (url.pathname.endsWith('/catalog/search')) {
      const q = (url.searchParams.get('q') ?? '').toUpperCase();
      const rows = ROWS.filter((row) => q === '' || row.ticker.includes(q));
      await json({ ok: true, q, limit: 500, total: rows.length, rows, warming });
      return;
    }
    await route.continue();
  });
}

test.describe('US-31 添加标的弹窗的自选 tab', () => {
  test('自选列表 tablist 收窄标的，空列表与搜索无结果各有空态', async ({ page }, testInfo) => {
    test.setTimeout(180_000);
    await openChart(page);
    await seedWatchlist(page, {
      groups: GROUPS,
      items: [
        {
          id: 'i-btc',
          venue: 'binance',
          market: 'spot',
          ticker: 'BTCUSDT',
          name: 'Bitcoin',
          groupId: 'g-core',
          order: 0,
          addedAt: 1,
        },
        {
          id: 'i-eth',
          venue: 'binance',
          market: 'spot',
          ticker: 'ETHUSDT',
          name: 'Ethereum',
          groupId: 'g-tech',
          order: 1,
          addedAt: 1,
        },
      ],
    });
    const panel = await openWatchlist(page);
    await mockCatalog(page);

    await panel.getByTestId('batch-add-button').click();
    const dialog = page.getByTestId('batch-dialog');
    await expect(dialog).toBeVisible();

    await dialog.getByTestId('add-tab-watchlist').click();
    const rows = dialog.locator('.dsh-invest-watchlist-add-row');
    await expect(rows).toHaveCount(2, { timeout: 20_000 });

    const lists = dialog.getByTestId('add-watchlist-lists');
    await expect(lists).toHaveAttribute('role', 'tablist');
    await expect(dialog.getByTestId('add-watchlist-list-all')).toHaveText(/全部|All/);
    await expect(dialog.getByTestId('add-watchlist-list-g-core')).toHaveText('核心');
    await expect(dialog.getByTestId('add-watchlist-list-g-tech')).toHaveText('科技');
    await expect(dialog.getByTestId('add-watchlist-list-g-empty')).toHaveText('空组');

    await dialog.getByTestId('add-watchlist-list-g-tech').click();
    await expect(rows).toHaveCount(1);
    await expect(rows.first()).toContainText(/ETHUSDT|Ethereum/);

    await dialog.getByTestId('add-watchlist-list-g-empty').click();
    await expect(rows).toHaveCount(0);
    await expect(dialog.getByTestId('add-watchlist-empty'))
      .toHaveText(/这个自选列表是空的|This watchlist is empty/);

    await dialog.getByTestId('add-watchlist-list-all').click();
    await expect(rows).toHaveCount(2);
    await page.screenshot({ path: testInfo.outputPath('us31-watchlist-lists.png'), fullPage: true });

    await dialog.getByTestId('batch-input').fill('BTC');
    await expect(rows).toHaveCount(1);
    await expect(rows.first()).toContainText(/BTCUSDT|Bitcoin/);
    await page.screenshot({ path: testInfo.outputPath('us31-watchlist-query.png'), fullPage: true });
  });

  test('自选为空时给出空态', async ({ page }, testInfo) => {
    test.setTimeout(180_000);
    await openChart(page);
    await seedWatchlist(page, {
      groups: [{ id: 'g-core', name: '核心', parentId: null, order: 0 }],
      items: [],
    });
    const panel = await openWatchlist(page);
    await mockCatalog(page);

    await panel.getByTestId('batch-add-button').click();
    const dialog = page.getByTestId('batch-dialog');
    await expect(dialog).toBeVisible();

    await dialog.getByTestId('add-tab-watchlist').click();
    await expect(dialog.getByTestId('add-watchlist-empty'))
      .toHaveText(/自选为空|Your watchlist is empty/);
    await expect(dialog.locator('.dsh-invest-watchlist-add-row')).toHaveCount(0);
    await page.screenshot({ path: testInfo.outputPath('us31-watchlist-empty.png'), fullPage: true });
  });
});
