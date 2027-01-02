/**
 * 用户故事:热榜 —— 分类榜单页。
 *
 * 二级类目(A 股/板块/ETF/可转债/期货/港股/美股)、类目内 chips、滚动到底自动加载到
 * 全部。可转债和人气榜保留真实订阅，布局与详情入口另见 04-ranking-ui。
 */

import { expect, test, type Locator, type TestInfo } from '@playwright/test';
import { routeDataset } from '../../support/dataset-fixture.ts';
import { openRanking } from '../../support/home.ts';
import { scrollToPage } from '../../support/viewport.ts';
import { upstreamEvidence } from '../../support/upstream.ts';

const UPSTREAM_CODES = /^(rate-limited|upstream-error|timeout)$/;

/** 榜单首帧等待超时:数据源这次没在窗口内给出结果,与坏请求/code 缺失分开。 */
function timeoutEvidence(message: string): string | undefined {
  return message.match(/读取超时\(\d+ms\)|No data arrived within \d+ seconds|数据在 \d+ 秒内没有到达|scene 在 \d+ 秒内没有发出第一帧/)?.[0];
}

/** 先悬停当前榜标题，滚动到横向标签栏内的重试按钮。 */
async function retryRanking(panel: Locator) {
  const heading = panel.locator('.dsh-invest-home-ranking-sources .dsh-invest-home-heading:has(.dsh-invest-home-card-retry):visible');
  await heading.hover({ position: { x: 5, y: 5 } });
  const retry = heading.getByRole('button', { name: /重试|Retry/ });
  await retry.click();
  return retry;
}

// 首帧和后续分页共用相同的证据与重试上限。只重试一次，未证实的错误仍失败。
async function waitRankingRows(
  panel: Locator, testInfo: TestInfo, label: string, all = false,
): Promise<boolean> {
  const alert = panel.getByRole('alert');
  const target = all
    ? panel.locator('.dsh-invest-home-ranking-foot').filter({ hasText: /已加载全部|All \d+ loaded/ })
    : panel.locator('.dsh-invest-home-ranking-row').first();
  const wait = () => all
    ? scrollToPage(panel.locator('.dsh-invest-home-ranking-sentinel'), target.or(alert), 45_000)
    : expect(target.or(alert)).toBeVisible({ timeout: 60_000 });
  await wait();
  if (!await alert.isVisible()) return false;
  await retryRanking(panel);
  await wait();
  if (!await alert.isVisible()) return false;
  const message = (await alert.innerText()).trim();
  const code = await alert.getAttribute('data-error-code');
  const proof = upstreamEvidence(message) ?? timeoutEvidence(message);
  if (!UPSTREAM_CODES.test(code ?? '') || !proof) throw new Error(`${label} 未证实上游限制 ${code} ${message}`);
  testInfo.annotations.push({ type: 'upstream-restriction', description: `${label} ${code} ${proof}` });
  return true;
}

test.describe('US-4 热榜', { tag: '@live' }, () => {
  test('人气榜仅有代码和名次时仍能请求对应的详情行情', async ({ page }, testInfo) => {
    await routeDataset(page, id => id === 'home:ranking:dsh-invest-home.ths-hot'
      ? { items: [{ rank: 1, ticker: '601360', rankChange: 0 }] }
      : undefined);
    const { ranking } = await openRanking(page);
    await ranking.getByRole('tab', { name: /A股|A-shares/ }).first().click();
    const panel = ranking.locator('.dsh-invest-home-ranking-catpanel:not([hidden])');
    await panel.locator('.dsh-invest-home-ranking-chip').filter({ hasText: /人气|Popular/ }).first().click();
    const row = panel.locator('button.dsh-invest-home-ranking-row').filter({ hasText: '601360' });
    await expect(row).toBeVisible();
    const history = page.waitForRequest(request => {
      const url = new URL(request.url());
      return url.pathname.endsWith('/dsh-invest/router/history')
        && url.searchParams.get('venue') === 'tencent'
        && url.searchParams.get('ticker')?.toLowerCase() === 'sh601360';
    }, { timeout: 30_000 });
    await Promise.all([history, row.click()]);
    const detail = page.locator('[data-testid="instrument-detail-page"][data-variant="page"]').last();
    await expect(detail.getByTestId('instrument-detail-identity')).toContainText('601360');
    await expect(detail.getByTestId('instrument-detail-chart')).toHaveAttribute('data-status', 'ready', { timeout: 60_000 });
    // ready 时数据已到，画布的首屏绘制动画还在进行。
    await page.waitForTimeout(800);
    await detail.screenshot({ path: testInfo.outputPath('ranking-code-detail.png') });
  });

  test('人气榜真实订阅出数或在上游受限时允许重试', async ({ page }, testInfo) => {
    const { ranking } = await openRanking(page);
    await ranking.getByRole('tab', { name: /A股|A-shares/ }).first().click();
    const panel = ranking.locator('.dsh-invest-home-ranking-catpanel:not([hidden])');
    const popular = panel.locator('.dsh-invest-home-ranking-chip').filter({ hasText: /人气|Popular/ }).first();
    await popular.click();
    await expect(popular).toHaveAttribute('aria-pressed', 'true');
    const row = panel.locator('button.dsh-invest-home-ranking-row').first();
    const alert = panel.getByRole('alert');
    await expect(row.or(alert)).toBeVisible({ timeout: 30_000 });
    if (await alert.isVisible()) {
      const retry = await retryRanking(panel);
      await expect(row.or(alert)).toBeVisible({ timeout: 30_000 });
      if (await alert.isVisible()) {
        await expect(alert).toHaveAttribute('data-error-code', /^(rate-limited|upstream-error|timeout)$/);
        await expect(retry).toBeEnabled();
        testInfo.annotations.push({ type: 'upstream', description: 'A-share popularity: ' + await alert.getAttribute('data-error-code') });
        return;
      }
    }
    await expect(row.locator('.dsh-invest-home-ranking-name').first()).toHaveText(/\S/);
  });

  test('真实可转债涨幅与成交额榜出数并加载全部', async ({ page }, testInfo) => {
    const { ranking } = await openRanking(page);
    // ── 可转债（新浪公开端点，比东财榜单更稳）：行、涨跌形状、chips ──────
    await ranking.getByRole('tab', { name: /可转债|Convertibles/ }).first().click();
    const panel = ranking.locator('.dsh-invest-home-ranking-catpanel:not([hidden])');
    const rows = panel.locator('.dsh-invest-home-ranking-row');
    if (await waitRankingRows(panel, testInfo, '可转债榜')) return;
    expect(await rows.count()).toBeGreaterThanOrEqual(5);
    const metric = rows.first().locator('.dsh-invest-home-ranking-metric[data-col="changePct"]').first();
    await expect(metric).toHaveText(/^[-+]?\d+(\.\d+)?%$|^—$/);
    const chips = panel.locator('.dsh-invest-home-ranking-chip');
    expect(await chips.count()).toBeGreaterThan(1);
    await page.screenshot({ path: testInfo.outputPath('ranking-live-convertible.png') });

    // ── 切 chips：成交额是另一条榜 ──────────────────────────────────
    await chips.filter({ hasText: /成交额|Turnover/ }).first().click();
    if (await waitRankingRows(panel, testInfo, '可转债成交额榜')) return;
    await page.screenshot({ path: testInfo.outputPath('ranking-live-turnover.png') });

    // ── 滚到底自动加载到全部 ────────────────────────────────────────
    if (await waitRankingRows(panel, testInfo, '可转债榜加载全部', true)) return;
    const total = await panel.locator('.dsh-invest-home-ranking-row').count();
    expect(total).toBeGreaterThan(20);
    await page.screenshot({ path: testInfo.outputPath('ranking-live-loaded.png') });
  });
});
