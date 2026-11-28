/**
 * 用户故事:热榜 —— 分类榜单页。
 *
 * 二级类目(A 股/板块/ETF/可转债/期货/港股/美股)、类目内 chips、滚动到底自动加载到
 * 全部。上游是真实公开端点，断言只落到形状/计数/文案，不绑定某一刻的名次。
 */

import { expect, test, type Locator, type Page } from '@playwright/test';
import { openHome } from './helpers.ts';

const RANKING = '.dsh-invest-home-ranking';

/** 打开首页并切到热榜。 */
async function openRanking(page: Page): Promise<{ root: Locator; ranking: Locator }> {
  const root = await openHome(page);
  const tab = root.getByRole('tab', { name: /热榜|Hot list/ }).first();
  await expect(tab).toBeVisible({ timeout: 20_000 });
  if (await tab.getAttribute('aria-selected') !== 'true') await tab.click();
  const ranking = root.locator(RANKING);
  await expect(ranking).toBeVisible({ timeout: 20_000 });
  return { root, ranking };
}

/** 把首页根滚到底，直到该榜表尾说全部加载完。 */
async function loadAll(page: Page, root: Locator, ranking: Locator, timeout = 45_000): Promise<void> {
  const foot = ranking.locator('.dsh-invest-home-ranking-foot').first();
  const done = /已加载全部|All \d+ loaded/;
  const deadline = Date.now() + timeout;
  while (Date.now() < deadline) {
    if (done.test((await foot.textContent()) ?? '')) return;
    await root.evaluate((element) => { element.scrollTop = element.scrollHeight; });
    await page.waitForTimeout(300);
  }
  await expect(foot).toContainText(done);
}

test.describe('US-4 热榜', () => {
  test('类目/榜单/自动加载/深色/窄屏', async ({ page }, testInfo) => {
    const { root, ranking } = await openRanking(page);

    // ── 二级类目：至少 A 股/板块/ETF/期货 ─────────────────────────────
    const categories = ranking.locator('.dsh-invest-home-ranking-cats [role="tab"]');
    await expect(categories.first()).toBeVisible({ timeout: 20_000 });
    const labels = await categories.allTextContents();
    expect(labels.join(' ')).toMatch(/A股|A-shares/);
    expect(labels.join(' ')).toMatch(/板块|Sectors/);
    expect(labels.join(' ')).toMatch(/ETF/);
    expect(labels.join(' ')).toMatch(/期货|Futures/);

    // ── A 股默认榜：行、涨跌幅形状、chips ────────────────────────────
    const panel = ranking.locator('.dsh-invest-home-ranking-catpanel:not([hidden])');
    const rows = panel.locator('.dsh-invest-home-ranking-row');
    await expect(rows.first()).toBeVisible({ timeout: 60_000 });
    expect(await rows.count()).toBeGreaterThanOrEqual(5);
    const metric = rows.first().locator('.dsh-invest-home-ranking-metric[data-col="changePct"]').first();
    await expect(metric).toHaveText(/^[-+]?\d+(\.\d+)?%$|^—$/);
    const chips = panel.locator('.dsh-invest-home-ranking-chip');
    expect(await chips.count()).toBeGreaterThan(1);
    await page.screenshot({ path: testInfo.outputPath('ranking-a-share.png') });

    // ── 切 chips：人气 / 涨幅是两条不同的榜 ──────────────────────────
    const popular = chips.filter({ hasText: /人气|Popular/ }).first();
    await popular.click();
    await expect(panel.locator('.dsh-invest-home-ranking-row').first()).toBeVisible({ timeout: 45_000 });
    await page.screenshot({ path: testInfo.outputPath('ranking-popular.png') });

    // ── 滚到底自动加载到全部 ────────────────────────────────────────
    await loadAll(page, root, panel);
    const total = await panel.locator('.dsh-invest-home-ranking-row').count();
    expect(total).toBeGreaterThan(20);
    await page.screenshot({ path: testInfo.outputPath('ranking-loaded.png') });

    // ── 切类目：板块 / ETF + 类目内 chip ────────────────────────────
    await ranking.getByRole('tab', { name: /板块|Sectors/ }).first().click();
    const sectors = ranking.locator('.dsh-invest-home-ranking-catpanel:not([hidden])');
    await expect(sectors.locator('.dsh-invest-home-ranking-row').first()).toBeVisible({ timeout: 45_000 });
    await page.screenshot({ path: testInfo.outputPath('ranking-sectors.png') });

    await ranking.getByRole('tab', { name: /^ETF$/ }).first().click();
    const etf = ranking.locator('.dsh-invest-home-ranking-catpanel:not([hidden])');
    await expect(etf.locator('.dsh-invest-home-ranking-row').first()).toBeVisible({ timeout: 45_000 });
    const etfChips = etf.locator('.dsh-invest-home-ranking-chip');
    await expect(etfChips).not.toHaveCount(0);
    await etfChips.filter({ hasText: /涨幅|Gainers/ }).first().click();
    await expect(etf.locator('.dsh-invest-home-ranking-row').first()).toBeVisible({ timeout: 45_000 });
    await page.screenshot({ path: testInfo.outputPath('ranking-etf.png') });

    // ── 深色与窄屏 ──────────────────────────────────────────────────
    await page.evaluate(() => { document.body.setAttribute('data-ds-dark-theme', ''); });
    await page.waitForTimeout(400);
    await page.screenshot({ path: testInfo.outputPath('ranking-dark.png') });
    await page.evaluate(() => { document.body.removeAttribute('data-ds-dark-theme'); });

    await page.setViewportSize({ width: 1024, height: 900 });
    await page.waitForTimeout(500);
    const overflow = await ranking.evaluate((element) => element.scrollWidth - element.clientWidth);
    expect(overflow).toBeLessThanOrEqual(1);
    await page.screenshot({ path: testInfo.outputPath('ranking-narrow.png') });
    await page.setViewportSize({ width: 1440, height: 900 });
  });
});
