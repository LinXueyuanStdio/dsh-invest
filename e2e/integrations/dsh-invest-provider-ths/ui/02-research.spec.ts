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

test('竞价机会与基金研究按需选源，切换后可恢复', async ({ page }, info) => {
  await openMarket(page);
  const stocks = await openMarketTab(page, 'a-share');
  await select(stocks, 'review');
  await select(stocks, 'opportunities');
  await expect(stocks.locator('[data-source="ths:api-auction-opportunity-dates"] input')).toHaveValue(/^\d{4}-\d{2}-\d{2}$/, { timeout });
  const board = await ready(stocks, 'opportunities');
  await expect(board).toHaveAttribute('data-source', 'ths:api-auction-opportunities');
  await expect(board.locator('dd').first()).toHaveText(/\d/, { timeout });
  await stocks.locator('[data-section="auctionDates"]').evaluate(el => el.scrollIntoView({ block: 'start' }));
  await page.screenshot({ path: info.outputPath('auction.png') });
  const calendar = stocks.locator('[data-section="auctionDates"]');
  const selected = await calendar.locator('input').inputValue();
  await calendar.locator('.dsh-invest-market-research-search button').first().click();
  const previous = await calendar.locator('input').inputValue();
  expect(previous < selected).toBe(true);
  await expect(board).toContainText(previous, { timeout });
  await expect(board.locator('dd').first()).toHaveText(/\d/, { timeout });
  await page.setViewportSize({ width: 390, height: 844 });
  const fund = await openMarketTab(page, 'etf');
  await select(fund, 'performance');
  await select(fund, 'rsi');
  const line = await ready(fund, 'rsi');
  await expect(line).toHaveAttribute('data-source', 'ths:api-fund-indicators-line');
  await expect(line.locator('svg').first()).toBeVisible({ timeout });
  await page.screenshot({ path: info.outputPath('fund-rsi.png') });
  await select(fund, 'compare');
  await fund.locator('form input[type=text]').fill('110011');
  await fund.locator('form input[type=text]').press('Enter');
  const table = await ready(fund, 'compare');
  await expect(table).toHaveAttribute('data-source', 'ths:api-fund-indicators-table');
  await expect(table.locator('dd')).toHaveCount(2, { timeout });
  await expect(table.locator('dd').first()).toHaveText(/\d/);
  await expect.poll(() => table.evaluate(el => el.scrollWidth <= el.clientWidth + 1)).toBe(true);
  await page.screenshot({ path: info.outputPath('fund-table.png') });
  await select(fund, 'diagnosis');
  const scores = await ready(fund, 'diagnosis');
  await expect(scores).toHaveAttribute('data-source', 'ths:api-fund-diagnosis');
  await expect(scores.locator('dd').first()).toHaveText(/\d/, { timeout });
  await expect.poll(() => scores.evaluate(el => el.scrollWidth <= el.clientWidth + 1)).toBe(true);
  await page.screenshot({ path: info.outputPath('fund-diagnosis.png') });
  await select(fund, 'rsi');
  await expect(line.locator('svg').first()).toBeVisible({ timeout });
});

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
    // 历史分页由列表后的「更多」按钮进入视口触发，末行可见时按钮仍可能在屏外。
    await feed.locator('.dsh-invest-home-news-more').evaluateAll(nodes => {
      nodes[0]?.scrollIntoView({ block: 'center' });
    });
    return items.count();
  }, { timeout }).toBeGreaterThan(20);
  await news.locator('[data-news-channel="hk"]').click();
  await expect(first).toBeVisible({ timeout });
  const refresh = feed.getByRole('button', { name: /^(刷新|Refresh)$/ });
  await refresh.click();
  await expect(refresh).toBeEnabled({ timeout });
});

test('基金从经理资料进入业绩、持仓报告和财务数据', async ({ page }, info) => {
  await page.setViewportSize({ width: 390, height: 844 });
  const headers: Record<string, string> = {};
  page.on('request', request => {
    for (const field of ['x-dsh-invest-session', 'x-dsh-invest-workspace']) {
      const value = request.headers()[field];
      if (value) headers[field] = value;
    }
  });
  await openMarket(page);
  const fund = await openMarketTab(page, 'etf');
  await select(fund, 'managers');
  const code = fund.locator('form input');
  await code.fill('华夏成长');
  await code.press('Enter');
  await (await ready(fund, 'fundSearch')).locator('.dsh-invest-market-drill').first().click({ timeout });
  await expect(code).toHaveValue(/^\d{6}$/);
  // 自动选源可能命中只含经理姓名的基金摘要。下钻用例要求 THS 返回的经理标识。
  const pin = async (source: string | null) => {
    const url = new URL('/dsh-invest/scenes/market%3Afund-profile/pin', page.url());
    const response = await page.request.put(url.href, { headers, data: { source } });
    expect(response.ok()).toBe(true);
  };
  await pin('ths:api-fund-profile');
  try {
    await code.fill('110011');
    await code.press('Enter');
    const profile = await ready(fund, 'profile');
    await expect(profile).toContainText('110011', { timeout });
    await expect(profile).toHaveAttribute('data-source', 'ths:api-fund-profile');
    await profile.locator('button').first().click({ timeout });
  } finally {
    await pin(null);
  }
  await ready(fund, 'managerInfo');
  await select(fund, 'managerReturns');
  // 最近一天可能只公布了基准。必须有经理本人的收益率，不能用同类或基准的数字代替。
  const performance = await ready(fund, 'managerReturns');
  await expect(performance).toHaveAttribute('data-source', 'ths:api-manager-performance');
  const returns = performance.locator('dl > div').filter({ has: page.locator('dt', { hasText: /^(经理|Manager)$/ }) });
  await expect(returns.locator('dd').filter({ hasText: /^-?\d+\.\d+%$/ }).first()).toBeVisible({ timeout });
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
