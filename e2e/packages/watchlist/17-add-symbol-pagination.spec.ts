/**
 * 用户故事 17：多选器里往下翻，标的会一页页自动长出来。
 *
 * 行为轨迹：打开自选 → 点「+」→ 首屏 40 行 → 滚到底 → 渲染窗口追加 →
 * 预取下一页 → 翻到「已加载全部」→ 索引预热结束后列表自动刷新。
 *
 * 目录三条 `/dsh-invest/catalog/*` 用 `page.route` 换成确定性分页数据：
 * 这条故事要证明的是**弹窗的分页/预加载/自动刷新**，不是某个交易所此刻的目录。
 * 宿主那边真实的 offset 语义由核心单测钉住。
 */

import { expect, test, type Page } from '@playwright/test';
import { openWatchlist, resetWatchlist } from '../../support/watchlist.ts';

/** 假目录的总行数；两页（500 + 200）刚好够翻一次页。 */
const ROWS = 700;

/** 「股票」tab 的源子集返回的行（带中文简称，验证名称不是代码）。 */
const STOCK_ROWS = Array.from({ length: 60 }, (_, index) => ({
  venue: 'tencent',
  market: '',
  ticker: String(600000 + index),
  description: index === 0 ? '浦发银行' : `股票${index}`,
  base: String(600000 + index),
  quote: '',
}));

interface MockRow {
  readonly venue: string;
  readonly market: string;
  readonly ticker: string;
  readonly description: string;
  readonly base: string;
  readonly quote: string;
}

/** 第 `index` 行；base 唯一，所以行数就是标的数。 */
function rowOf(index: number, base?: string): MockRow {
  const code = base ?? `P${String(index).padStart(4, '0')}`;
  return {
    venue: 'binance',
    market: 'spot',
    ticker: `${code}USDT`,
    description: `${code} / USDT`,
    base: code,
    quote: 'USDT',
  };
}

interface MockCatalog {
  rows: MockRow[];
  warming: {
    running: boolean; total: number; done: number;
    failed: number; pending: number; active: number;
  };
  indexRows: number;
  /** 收到过的搜索 URL，用来断言翻页游标真的前进了。 */
  readonly searches: string[];
}

/** 数据源表也钉住:宿主启动期一个 provider 投影抛错,`/sources` 就是 500。 */
async function mockSources(page: Page): Promise<void> {
  await page.route('**/dsh-invest/sources*', async (route) => {
    await route.fulfill({
      status: 200,
      contentType: 'application/json',
      body: JSON.stringify({
        sources: [
          { id: 'binance', label: { zh: '币安', en: 'Binance' }, order: 0, venue: { capabilities: { enumerate: true, stream: true, symbolInfo: true } } },
          { id: 'tencent', label: { zh: '腾讯自选股', en: 'Tencent' }, order: 1, venue: { capabilities: { enumerate: true, stream: false, symbolInfo: true } } },
        ],
      }),
    });
  });
}

/** 把 `/dsh-invest/catalog/*` 三条路由换成确定性数据。 */
async function mockCatalog(page: Page): Promise<MockCatalog> {
  const state: MockCatalog = {
    rows: Array.from({ length: ROWS }, (_, index) => rowOf(index)),
    warming: { running: true, total: 2, done: 0, failed: 0, pending: 2, active: 0 },
    indexRows: ROWS,
    searches: [],
  };
  await page.route('**/dsh-invest/catalog/**', async (route) => {
    const request = route.request();
    const url = new URL(request.url());
    const json = (body: unknown): Promise<void> => route.fulfill({
      status: 200,
      contentType: 'application/json',
      body: JSON.stringify(body),
    });
    if (url.pathname.endsWith('/catalog/status')) {
      await json({
        ok: true,
        index: {
          available: true,
          rows: state.indexRows,
          venues: [{ venue: 'binance', rows: state.indexRows, fetchedAt: 1 }],
          updatedAt: 1,
        },
        warming: state.warming,
      });
      return;
    }
    if (url.pathname.endsWith('/catalog/warm')) {
      await route.fulfill({
        status: 202,
        contentType: 'application/json',
        body: JSON.stringify({ ok: true, warming: state.warming }),
      });
      return;
    }
    if (url.pathname.endsWith('/catalog/search')) {
      state.searches.push(request.url());
      const offset = Number(url.searchParams.get('offset') ?? 0);
      const q = url.searchParams.get('q') ?? '';
      // 资产类别 tab 现在把源子集下发到宿主：股票 tab 只回 tencent 的行。
      const venues = url.searchParams.get('venues');
      const tencentVenue = venues === null
        ? undefined
        : venues.split(',').find((venue) => venue.includes('tencent'));
      const scoped = tencentVenue === undefined
        ? state.rows
        : STOCK_ROWS.map((row) => ({ ...row, venue: tencentVenue }));
      await json({
        ok: true,
        q,
        limit: 500,
        total: scoped.length,
        rows: scoped.slice(offset, offset + 500),
        warming: state.warming,
      });
      return;
    }
    await route.continue();
  });
  return state;
}

test.describe('US-17 加标的弹窗的分页与索引刷新', () => {
  let catalog: MockCatalog;

  test.beforeEach(async ({ page }) => {
    // 源表与目录都在首次导航前换成确定性数据：源表失败会让弹窗直接空态。
    await mockSources(page);
    catalog = await mockCatalog(page);
    await openWatchlist(page);
    await resetWatchlist(page);
  });

  test('滚到底自动加载下一页,索引建完后不用重开也会刷新', async ({ page }, testInfo) => {
    const surface = page.getByTestId('watchlist-surface').last();
    await surface.getByTestId('batch-add-button').click();
    const dialog = page.getByTestId('batch-dialog');
    await expect(dialog).toBeVisible();
    const list = dialog.getByTestId('add-list');
    const rows = dialog.locator('.dsh-invest-watchlist-add-row');

    // 首屏只渲染 40 个,但第一页 500 行已经取回来了。
    await expect(rows).toHaveCount(40, { timeout: 15_000 });
    expect(catalog.searches[0]).not.toContain('offset=');

    // 索引还在建时有一句可断言的进度。
    await expect(dialog).toContainText(/索引中|Indexing/);

    // 滚到底:渲染窗口 +60,已加载的数据还够,不该再发请求。
    const scrollToEnd = async (): Promise<void> => {
      await list.evaluate((element) => { element.scrollTop = element.scrollHeight; });
    };
    await scrollToEnd();
    await expect(rows).toHaveCount(100);

    // 一直往下滚:渲染窗口吃掉了第一页 → 预取第二页(offset=500)。
    await expect.poll(async () => {
      await scrollToEnd();
      return catalog.searches.some((url) => url.includes('offset=500'));
    }, { timeout: 20_000 }).toBe(true);

    // 继续滚到「已加载全部 700 个标的」。
    await expect.poll(async () => {
      await scrollToEnd();
      return rows.count();
    }, { timeout: 30_000 }).toBe(ROWS);
    await expect(dialog.getByTestId('add-loaded-all')).toBeVisible({ timeout: 15_000 });
    // 渲染窗口长大之后滚动位置不再是底部;再滚一次,让「已加载全部」出现在截图里。
    await scrollToEnd();
    await page.waitForTimeout(150);
    await page.screenshot({ path: testInfo.outputPath('us17-pagination-end.png') });

    // 索引这一轮建完:轮询发现后把已加载的页重取一遍,新标的不重开就出现。
    catalog.rows = [rowOf(0, 'AAA'), ...catalog.rows];
    catalog.indexRows = catalog.rows.length;
    catalog.warming = { running: false, total: 2, done: 2, failed: 0, pending: 0, active: 0 };
    await expect(rows.filter({ hasText: 'AAA' }).first()).toBeVisible({ timeout: 20_000 });
    await assertFirstRow(page, 'AAA');
    // 索引刷新把新行插在头部;回到顶部截图,证明它真的出现在列表里。
    await list.evaluate((element) => { element.scrollTop = 0; });
    await page.waitForTimeout(150);
    await page.screenshot({ path: testInfo.outputPath('us17-index-refreshed.png') });

    // 切到 A 股:筛选下推到宿主(venues 里带 tencent)，不是只在已加载的行里筛。
    await dialog.getByRole('button', { name: /^A-shares$/ }).click();
    await expect.poll(
      () => catalog.searches.some((one) => one.includes('venues=') && one.includes('tencent')),
      { timeout: 20_000 },
    ).toBe(true);
    await page.screenshot({ path: testInfo.outputPath('us17-stocks-tab.png') });
  });
});

/** 列表第一行是稳定排序后的头部;刷新后 AAA 应排在最前面。 */
async function assertFirstRow(page: Page, base: string): Promise<void> {
  const first = page.getByTestId('batch-dialog').locator('.dsh-invest-watchlist-add-row').first();
  await expect(first).toContainText(base);
}
