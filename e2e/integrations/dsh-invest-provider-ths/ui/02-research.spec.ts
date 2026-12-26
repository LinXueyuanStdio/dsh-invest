import { openNews } from '../../../support/home.ts';
import { expect, test, type Locator } from '@playwright/test';
import { openMarket, openMarketTab } from '../../../support/market.ts';
import { configured, result, select, timeout } from './support.ts';

test.skip(!configured, '需要 HITHINK_FINANCE_API_KEY');
test.setTimeout(150_000);

// The server can reject a burst when a second page opens. Use the real
// retry action once and still require the selected scene to render its data.
async function ready(panel: Locator, view: string) {
  const body = result(panel, view);
  const retry = panel.locator(`[data-section="${view}"] .dsh-invest-market-notice button`).first();
  await expect(body.or(retry)).toBeVisible({ timeout });
  if (await retry.isVisible()) {
    await panel.page().waitForTimeout(2500);
    if (await retry.isVisible()) await retry.click({ timeout });
  }
  await expect(body).toBeVisible({ timeout });
  return body;
}

test('复盘的连板、人气和监控，港股递表', async ({ page }) => {
  await openMarket(page);
  const stocks = await openMarketTab(page, 'a-share');
  await select(stocks, 'review');
  await select(stocks, 'ladder');
  await expect((await ready(stocks, 'ladder')).locator('dd').first()).toHaveText(/\d/);
  await select(stocks, 'skyrocket');
  await expect((await ready(stocks, 'skyrocket')).locator('button').first()).toBeVisible();
  await select(stocks, 'monitor');
  await select(stocks, 'history');
  await expect((await ready(stocks, 'monitor')).locator('dd').first()).toHaveText(/^\d{4}-/);
  const hk = await openMarketTab(page, 'hk');
  await select(hk, 'hkFilings');
  await expect((await ready(hk, 'hkFilings')).locator('strong').first()).toBeVisible();
});

test('首页资讯打开专题、分类快讯和正文，滚动加载历史', async ({ page }, info) => {
  const news = await openNews(page);
  await news.locator('[data-news-section="topics"]').click();
  const topics = news.locator('[data-news-feed="topics"]');
  await expect(topics.locator('a').first()).toBeVisible({ timeout });
  await news.locator('[data-news-section="headlines"]').click();
  const feed = news.locator('[data-news-feed="headlines"]');
  const first = feed.locator('button.dsh-invest-home-news-title').first();
  await expect(first).toBeVisible({ timeout });
  await first.click();
  const article = feed.locator('[data-news-article]');
  await expect(article.locator('p')).toHaveText(/\S/, { timeout });
  await expect(article.locator('script, iframe, img')).toHaveCount(0);
  await page.screenshot({ path: info.outputPath('ths-article.png') });
  await first.click();
  await expect(article).toHaveCount(0);
  const items = feed.locator('li');
  await expect.poll(async () => {
    await items.last().scrollIntoViewIfNeeded();
    return items.count();
  }, { timeout }).toBeGreaterThan(20);
  await news.locator('[data-news-channel="hk"]').click();
  await expect(first).toBeVisible({ timeout });
  await feed.locator('header button').click();
  await expect(feed.locator('header button')).toBeEnabled({ timeout });
});

test('基金从经理资料进入业绩、持仓报告和财务数据', async ({ page }, info) => {
  await page.setViewportSize({ width: 390, height: 844 });
  await openMarket(page);
  const fund = await openMarketTab(page, 'etf');
  await select(fund, 'managers');
  const code = fund.locator('form input');
  await code.fill('华夏成长');
  await code.press('Enter');
  await (await ready(fund, 'fundSearch')).locator('.dsh-invest-market-drill').first().click({ timeout });
  await expect(code).toHaveValue(/^\d{6}$/);
  await code.fill('110011');
  await code.press('Enter');
  const profile = await ready(fund, 'profile');
  await expect(profile).toContainText('110011', { timeout });
  await profile.locator('button').first().click({ timeout });
  await ready(fund, 'managerInfo');
  await select(fund, 'managerReturns');
  await expect((await ready(fund, 'managerReturns')).locator('dd').first()).toHaveText(/%/);
  await select(fund, 'managerHistory');
  await ready(fund, 'managerHistory');
  await select(fund, 'performance');
  await expect((await ready(fund, 'returns')).locator('dd').first()).toHaveText(/%/);
  await select(fund, 'navHistory');
  await expect((await ready(fund, 'navHistory')).locator('strong').first()).toHaveText(/^\d{4}-/);
  await select(fund, 'positionsGroup');
  await ready(fund, 'allocation');
  await select(fund, 'industries');
  await expect((await ready(fund, 'industries')).locator('dd').first()).toHaveText(/%/);
  expect(await fund.evaluate(el => el.scrollWidth <= el.clientWidth + 1)).toBe(true);
  await page.screenshot({ path: info.outputPath('ths-fund-sectors.png') });
  await select(fund, 'stockDates');
  await (await ready(fund, 'stockDates')).locator('.dsh-invest-market-drill').first().click({ timeout });
  await ready(fund, 'stockHoldings');
  await select(fund, 'reports');
  await expect((await ready(fund, 'fundResults')).locator('strong').first()).toHaveText(/^\d{4}-/);
  await select(fund, 'distribution');
  await ready(fund, 'offers');
  await select(fund, 'quota');
  await expect((await ready(fund, 'quota')).locator('dd').first()).toHaveText(/\d/);
});

test('由期货和期权目录打开同一合约的资料、日行情与交易时段', async ({ page }) => {
  await openMarket(page);
  const futures = await openMarketTab(page, 'futures');
  await select(futures, 'catalog');
  await ready(futures, 'futVarieties');
  await select(futures, 'main');
  const row = (await ready(futures, 'main')).locator('.dsh-invest-market-drill').first();
  const code = await row.locator('.dsh-invest-market-research-code').innerText();
  await row.click({ timeout });
  await expect(await ready(futures, 'futInfo')).toContainText(code);
  await select(futures, 'futDay');
  await expect((await ready(futures, 'futDay')).locator('dd').first()).toHaveText(/\d/);
  await select(futures, 'futSession');
  await expect((await ready(futures, 'futSession')).locator('dd').first()).toHaveText(/\d\d:\d\d/);
  await select(futures, 'positionList');
  await ready(futures, 'positions');
  const options = await openMarketTab(page, 'options');
  await select(options, 'contracts');
  const option = (await ready(options, 'contracts')).locator('.dsh-invest-market-drill').first();
  const optionCode = await option.locator('.dsh-invest-market-research-code').innerText();
  await option.click({ timeout });
  await expect(await ready(options, 'optInfo')).toContainText(optionCode);
  await select(options, 'optSession');
  await ready(options, 'optSession');
});
