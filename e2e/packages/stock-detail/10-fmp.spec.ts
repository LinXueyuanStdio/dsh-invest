/**
 * US-12：FMP 美股（`fmp:stock`）的简况与资讯在真实面板里出数据（opt-in）。
 *
 * 这条故事走**真实 FMP 端点**：panel → Host `/dsh-invest/detail/fmp/AAPL/profile`
 * → manifest 的 `detail` 切面 → `stable/profile`。所以它需要
 * `FMP_API_KEY`（`scripts/e2e/run.mjs` 从启动环境传给宿主，Key 不写进 profile /
 * 设置文件）；没有 Key 时整条跳过，不假装通过。
 *
 * 免费订阅的代码覆盖由 FMP 划：`AAPL` 是免费的常用样本。若当天 402/429/网络失败，
 * 这里验证面板给出的订阅限制/可重试错误后结束用例 —— 那是上游状态，不是面板回归；
 * 发布门禁不接受运行期 skip，验证到错误态也算这条故事通过。
 *
 * 盘口不在这条故事里：本 provider **不提供** `depth`（FMP 的 quote 只有一档
 * bid/ask，不是五档盘口），盘口 tab 对美股显示空态是预期行为。
 *
 * @module e2e/packages/stock-detail/12-fmp
 */

import { expect, test, type Page } from '@playwright/test';
import { dismissStartupGates, openChartTabs } from '../../support/chart.ts';
import { clickTab, mockDetail, openDetail, shot } from '../../support/detail.ts';

async function expectSubscriptionNotice(page: Page): Promise<void> {
  const notice = page.getByTestId('stock-detail-empty');
  await expect(notice).toContainText(/FMP.*HTTP\s*402\b/);
  await expect(notice).toContainText(/订阅|subscription/i);
  await expect(page.getByTestId('stock-detail-retry')).toHaveCount(0);
}

/** 验证 FMP 的上游限制/错误被面板正确呈现，返回后由用例结束。 */
async function checkRestriction(page: Page, section: string): Promise<void> {
  // FMP 把订阅未覆盖的 402 分类为 not-covered，重试无法解除它。
  if (await page.getByTestId('stock-detail-empty').isVisible()) {
    await expectSubscriptionNotice(page);
    return;
  }
  const error = page.getByTestId('stock-detail-error');
  await expect(error).toBeVisible();
  await expect(error.getByRole('button', { name: /重试|Retry/i })).toBeEnabled();
  const status = (await error.innerText()).match(/HTTP\s*(?:429|40[13])\b/)?.[0];
  if (!status) throw new Error(`FMP ${section} 错误缺少可识别的上游状态`);
}

test.describe('US 标的详情 · FMP 美股', () => {
  test('订阅不含个股新闻时明确提示 HTTP 402', async ({ page }) => {
    await mockDetail(page, 'news', {
      ok: false, code: 'not-covered', retryable: false, message: 'FMP 免费订阅不覆盖它(HTTP 402)',
    }, 404, 'AAPL');
    await seedFmpSymbol(page, 'AAPL');
    const panel = await openDetail(page);
    await expect(panel).toHaveAttribute('data-venue', 'fmp');
    await clickTab(page, 'news');
    await expectSubscriptionNotice(page);
  });

  test('真实 AAPL 简况与资讯', async ({ page }, testInfo) => {
    test.setTimeout(300_000);
    test.skip(
      (process.env.FMP_API_KEY ?? '') === '',
      '没有 FMP_API_KEY:这条走真实 FMP 端点,没有 Key 就证明不了简况/资讯取得到数',
    );

    await seedFmpSymbol(page, 'AAPL');
    const panel = await openDetail(page);
    await expect(panel).toHaveAttribute('data-venue', 'fmp');
    await expect(panel).toHaveAttribute('data-ticker', 'AAPL');

    // ── 简况 ──────────────────────────────────────────────────────────
    await clickTab(page, 'profile');
    const outcome = page.locator(
      '[data-testid="stock-detail-profile"], [data-testid="stock-detail-error"], [data-testid="stock-detail-empty"]',
    );
    await expect(outcome).toBeVisible({ timeout: 90_000 });
    if (!(await page.locator('[data-testid="stock-detail-profile"]').isVisible().catch(() => false))) {
      await checkRestriction(page, '简况');
      await shot(page, testInfo, 's12-fmp-profile-restricted');
      return;
    }
    await expect(panel).toHaveAttribute('data-source', /fmp/i);
    await shot(page, testInfo, 's12-fmp-profile');

    // ── 资讯 ──────────────────────────────────────────────────────────
    await clickTab(page, 'news');
    const newsItem = page.locator('[data-testid="stock-detail-news-item"]').first();
    const newsState = page.locator(
      '[data-testid="stock-detail-news-item"], [data-testid="stock-detail-error"], [data-testid="stock-detail-empty"]',
    );
    await expect(newsState.first()).toBeVisible({ timeout: 90_000 });
    if (!(await newsItem.isVisible().catch(() => false))) {
      await checkRestriction(page, '资讯');
      await shot(page, testInfo, 's12-fmp-news-restricted');
      return;
    }
    await expect(newsItem).toBeVisible();
    await shot(page, testInfo, 's12-fmp-news');
  });
});

/** 当前标的的文本（还没恢复时给空串）。 */
async function currentSymbol(page: Page): Promise<string> {
  return (await page.locator('.vela-widget-symbol').first().textContent().catch(() => '')) ?? '';
}

/**
 * 把当前图表标的切成 `FMP:<ticker>`。
 *
 * 优先走 chart API：FMP 免费订阅的目录只有活跃榜，用 symbol picker 搜 `AAPL`
 * 也可以，但会多一次目录请求、还可能因为名录当天没有它而失败。API 失败时才回退
 * 到 picker；两条都不成就让后续断言超时并给出可读失败，而不是伪造数据。
 */
async function seedFmpSymbol(page: Page, ticker: string): Promise<void> {
  await openChartTabs(page);
  // chart.json 的 symbol 是异步恢复的，等它落定再读，避免把默认 BTCUSDT 误判成需要切票。
  await page.waitForTimeout(3_000);
  if ((await currentSymbol(page)).includes(ticker)) return;

  const seeded = await page.evaluate(async (target: string) => {
    try {
      const list = await (await fetch('/dsh-invest/charts')).json() as {
        active?: string | null;
        charts?: Array<{ slug: string }>;
      };
      const slug = list.active ?? list.charts?.[0]?.slug;
      if (slug === undefined || slug === null) return false;
      const doc = await (await fetch(`/dsh-invest/charts/${encodeURIComponent(slug)}`)).json() as { revision?: number };
      if (typeof doc.revision !== 'number') return false;
      const response = await fetch(`/dsh-invest/charts/${encodeURIComponent(slug)}`, {
        method: 'POST',
        headers: { 'content-type': 'application/json' },
        body: JSON.stringify({
          patch: {
            symbol: `FMP:${target}`,
            instrument: { venue: 'fmp', ticker: target },
          },
          baseRevision: doc.revision,
        }),
      });
      return response.ok;
    } catch {
      return false;
    }
  }, ticker);

  if (!seeded) {
    // 回退：真实 symbol picker（需要 FMP 的目录里今天有这只票）。
    await expect(page.locator('.vela-widget-symbol').first()).toBeVisible({ timeout: 20_000 });
    await page.locator('.vela-widget-symbol').first().click();
    const dialog = page.locator('.dsh-invest-watchlist-adddialog');
    await expect(dialog).toBeVisible({ timeout: 10_000 });
    const input = dialog.getByTestId('batch-input');
    await expect(input).toBeVisible({ timeout: 10_000 });
    await input.fill(ticker);
    const row = dialog.locator('.dsh-invest-watchlist-add-venue[data-instrument-id]').filter({ hasText: ticker }).first();
    await expect(row).toBeVisible({ timeout: 120_000 });
    await row.click();
    await page.waitForTimeout(2_000);
    return;
  }

  await page.reload({ waitUntil: 'domcontentloaded' });
  await dismissStartupGates(page);
  await openChartTabs(page);
  await expect(page.locator('.vela-widget-symbol')).toContainText(ticker, { timeout: 20_000 });
}
