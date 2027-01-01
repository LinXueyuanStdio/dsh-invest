/**
 * 用户故事:热榜 —— 分类榜单页。
 *
 * 二级类目(A 股/板块/ETF/可转债/期货/港股/美股)、类目内 chips、滚动到底自动加载到
 * 全部。可转债和人气榜保留真实订阅，点进详情另用固定的标的验证。
 */

import { expect, test, type Locator, type Page, type TestInfo } from '@playwright/test';
import { routeDataset } from '../../support/dataset-fixture.ts';
import { openRanking } from '../../support/home.ts';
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

/** 等榜单出数或可重试的上游错误；错误时用页面自己的重试再取一次。 */
async function waitRankingRows(
  page: Page,
  panel: Locator,
  testInfo: TestInfo,
  label: string,
  timeout = 60_000,
): Promise<boolean> {
  const rows = panel.locator('.dsh-invest-home-ranking-row');
  const alert = panel.getByRole('alert');
  await expect(rows.first().or(alert)).toBeVisible({ timeout });
  if (await alert.isVisible()) {
    await retryRanking(panel);
    await expect(rows.first().or(alert)).toBeVisible({ timeout: 60_000 });
    if (await alert.isVisible()) {
      const message = ((await alert.allTextContents()).join(' ')).trim();
      const code = await alert.getAttribute('data-error-code');
      const proof = upstreamEvidence(message) ?? timeoutEvidence(message);
      if (UPSTREAM_CODES.test(code ?? '') && proof !== undefined) {
        testInfo.annotations.push({ type: 'upstream-restriction', description: `${label}：${code ?? ''} ${message}` });
        return true;
      }
      throw new Error(`${label} 仍失败但不是已证实的上游限制：${code ?? '缺错误码'} ${message}`);
    }
  }
  return false;
}

/** 把首页根滚到底，直到该榜表尾说全部加载完；上游在加载中途失败时用页面重试继续。 */
async function loadAll(
  page: Page,
  root: Locator,
  ranking: Locator,
  testInfo: TestInfo,
  label: string,
  timeout = 45_000,
): Promise<boolean> {
  const foot = ranking.locator('.dsh-invest-home-ranking-foot').first();
  const done = /已加载全部|All \d+ loaded/;
  const alert = ranking.getByRole('alert');
  const deadline = Date.now() + timeout;
  while (Date.now() < deadline) {
    if (await foot.filter({ hasText: done }).isVisible()) return false;
    if (await alert.isVisible().catch(() => false)) {
      await retryRanking(ranking);
      await page.waitForTimeout(300);
      continue;
    }
    await root.evaluate((element) => { element.scrollTop = element.scrollHeight; });
    await page.waitForTimeout(300);
  }
  if (await alert.isVisible().catch(() => false)) {
    const message = ((await alert.allTextContents()).join(' ')).trim();
    const code = await alert.getAttribute('data-error-code');
    const proof = upstreamEvidence(message) ?? timeoutEvidence(message);
    if (UPSTREAM_CODES.test(code ?? '') && proof !== undefined) {
      testInfo.annotations.push({ type: 'upstream-restriction', description: `${label}：${code ?? ''} ${message}` });
      return true;
    }
  }
  await expect(foot).toContainText(done);
  return false;
}

test.describe('US-4 热榜', () => {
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

  test('类目/榜单/自动加载/深色/窄屏', async ({ page }, testInfo) => {
    await routeDataset(page, id => id === 'home:ranking:dsh-invest-home.ths-hot'
      ? { items: [{ rank: 1, ticker: '600519', market: 'sh', name: '贵州茅台', changePct: 1.25 }] }
      : undefined);
    const { root, ranking } = await openRanking(page);

    // ── 二级类目：至少 A 股/板块/ETF/期货 ─────────────────────────────
    const categories = ranking.locator('.dsh-invest-home-ranking-cats [role="tab"]');
    await expect(categories.first()).toBeVisible({ timeout: 20_000 });
    const labels = await categories.allTextContents();
    expect(labels.join(' ')).toMatch(/A股|A-shares/);
    expect(labels.join(' ')).toMatch(/板块|Sectors/);
    expect(labels.join(' ')).toMatch(/ETF/);
    expect(labels.join(' ')).toMatch(/可转债|Convertibles/);

    // ── 可转债（新浪公开端点，比东财榜单更稳）：行、涨跌形状、chips ──────
    await ranking.getByRole('tab', { name: /可转债|Convertibles/ }).first().click();
    const panel = ranking.locator('.dsh-invest-home-ranking-catpanel:not([hidden])');
    const rows = panel.locator('.dsh-invest-home-ranking-row');
    if (await waitRankingRows(page, panel, testInfo, '可转债榜')) return;
    expect(await rows.count()).toBeGreaterThanOrEqual(5);
    const metric = rows.first().locator('.dsh-invest-home-ranking-metric[data-col="changePct"]').first();
    await expect(metric).toHaveText(/^[-+]?\d+(\.\d+)?%$|^—$/);
    const chips = panel.locator('.dsh-invest-home-ranking-chip');
    expect(await chips.count()).toBeGreaterThan(1);
    await page.screenshot({ path: testInfo.outputPath('ranking-convertible.png') });

    // ── 切 chips：成交额是另一条榜 ──────────────────────────────────
    await chips.filter({ hasText: /成交额|Turnover/ }).first().click();
    if (await waitRankingRows(page, panel, testInfo, '可转债成交额榜', 45_000)) return;
    await page.screenshot({ path: testInfo.outputPath('ranking-turnover.png') });

    // ── 滚到底自动加载到全部 ────────────────────────────────────────
    if (await loadAll(page, root, panel, testInfo, '可转债榜加载全部')) return;
    const total = await panel.locator('.dsh-invest-home-ranking-row').count();
    expect(total).toBeGreaterThan(20);
    await page.screenshot({ path: testInfo.outputPath('ranking-loaded.png') });

    // ── 切类目：ETF / A 股（后者在上游限流时可以是错误态，但类目必须切换） ──
    await ranking.getByRole('tab', { name: /ETF/ }).first().click();
    await expect(ranking.locator('.dsh-invest-home-ranking-catpanel:not([hidden])')).toBeVisible();
    await page.screenshot({ path: testInfo.outputPath('ranking-etf.png') });

    await ranking.getByRole('tab', { name: /A股|A-shares/ }).first().click();
    await expect(ranking.locator('.dsh-invest-home-ranking-catpanel:not([hidden])')).toBeVisible();
    await page.screenshot({ path: testInfo.outputPath('ranking-a-share.png') });

    // ── 人气榜：标的行可点，打开对应 A 股详情 ────────────────────────
    const popular = panel.locator('.dsh-invest-home-ranking-chip').filter({ hasText: /人气|Popular/ }).first();
    await expect(popular).toBeVisible({ timeout: 20_000 });
    await popular.click();
    const stockRow = panel.locator('button.dsh-invest-home-ranking-row').first();
    if (await waitRankingRows(page, panel, testInfo, '人气榜')) return;
    const stockName = (await stockRow.locator('.dsh-invest-home-ranking-name').first().textContent())?.trim() ?? '';
    expect(stockName).toBe('贵州茅台');
    await stockRow.click();
    const instrument = page.locator('[data-testid="instrument-detail-page"][data-variant="page"]').last();
    await expect(instrument).toBeVisible({ timeout: 20_000 });
    await expect(instrument.locator('[data-testid="instrument-detail-identity"]').first())
      .toContainText(stockName, { timeout: 20_000 });
    await page.waitForTimeout(500);
    await page.screenshot({ path: testInfo.outputPath('ranking-row-detail.png') });
    await page.keyboard.press('Escape');
    if (await instrument.isVisible().catch(() => false)) {
      await instrument.getByTestId('instrument-detail-back').click({ timeout: 5_000 }).catch(() => undefined);
    }
    await expect(instrument).toBeHidden({ timeout: 15_000 });

    // ── 深色与窄屏：回到可转债，保证截到的是有数据的行 ────────────────
    await ranking.getByRole('tab', { name: /可转债|Convertibles/ }).first().click();
    if (await waitRankingRows(page, ranking.locator('.dsh-invest-home-ranking-catpanel:not([hidden])'), testInfo, '可转债榜（深色前）', 45_000)) return;
    await page.evaluate(() => { document.body.setAttribute('data-ds-dark-theme', ''); });
    await page.waitForTimeout(400);
    await page.screenshot({ path: testInfo.outputPath('ranking-dark.png') });
    await page.evaluate(() => { document.body.removeAttribute('data-ds-dark-theme'); });

    await page.setViewportSize({ width: 1024, height: 900 });
    await page.waitForTimeout(500);
    const table = ranking.locator('.dsh-invest-home-ranking-table').first();
    const overflow = await table.evaluate((element) => element.scrollWidth - element.clientWidth);
    expect(overflow).toBeLessThanOrEqual(1);
    await page.screenshot({ path: testInfo.outputPath('ranking-narrow.png') });
    await page.setViewportSize({ width: 1440, height: 900 });
  });
});
