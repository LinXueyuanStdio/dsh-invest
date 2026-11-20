/**
 * 临时探针：用浏览器镜像缓存喂一帧 ETF 榜单 / 基金资料，在真实 DSH 页面里
 * 检查 ETF 行情板与 market:etf 详情模板（东财当前不可达时也能看版式）。
 * 不进 CI，评审完删除。
 *
 * @module e2e/market/92-etf-seeded
 */

import { expect, test } from '@playwright/test';
import { openMarket, openMarketTab, marketPanel } from './helpers.ts';

const NOW = Date.now();

const ROWS = [
  { code: '510300', name: '沪深300ETF华泰柏瑞', price: 4.018, change: -0.042, changePct: -1.03, amount: 1_825_503_912, volume: 45_417_170, market: 1, open: 4.06, high: 4.075, low: 3.986 },
  { code: '588000', name: '科创50ETF华夏', price: 1.284, change: 0.03, changePct: 2.41, amount: 1_402_884_120, volume: 1_092_490_000, market: 1, open: 1.26, high: 1.291, low: 1.252 },
  { code: '510500', name: '中证500ETF南方', price: 6.732, change: 0.058, changePct: 0.86, amount: 986_402_255, volume: 146_604_000, market: 1, open: 6.68, high: 6.751, low: 6.671 },
  { code: '512100', name: '中证1000ETF南方', price: 2.914, change: -0.012, changePct: -0.42, amount: 874_221_003, volume: 300_006_000, market: 1, open: 2.93, high: 2.941, low: 2.902 },
  { code: '159915', name: '创业板ETF易方达', price: 2.115, change: 0.029, changePct: 1.37, amount: 802_119_665, volume: 379_253_000, market: 0, open: 2.09, high: 2.122, low: 2.081 },
  { code: '512880', name: '证券ETF国泰', price: 0.948, change: 0.033, changePct: 3.62, amount: 748_902_331, volume: 789_980_000, market: 1, open: 0.916, high: 0.951, low: 0.914 },
  { code: '518880', name: '黄金ETF华安', price: 5.602, change: 0.022, changePct: 0.39, amount: 702_331_004, volume: 125_382_000, market: 1, open: 5.58, high: 5.613, low: 5.571 },
  { code: '512480', name: '半导体ETF国联安', price: 1.092, change: 0.044, changePct: 4.18, amount: 665_887_219, volume: 609_787_000, market: 1, open: 1.05, high: 1.096, low: 1.048 },
  { code: '159949', name: '创业板50ETF华安', price: 1.403, change: -0.01, changePct: -0.71, amount: 601_224_889, volume: 428_471_000, market: 0, open: 1.413, high: 1.418, low: 1.398 },
  { code: '515790', name: '光伏ETF华泰柏瑞', price: 0.812, change: -0.024, changePct: -2.87, amount: 574_002_145, volume: 706_653_000, market: 1, open: 0.836, high: 0.838, low: 0.809 },
];

const byAmount = ROWS;
const byGainers = [...ROWS].sort((a, b) => b.changePct - a.changePct);
const byLosers = [...ROWS].sort((a, b) => a.changePct - b.changePct);

const FUNDS = [
  { ticker: '510300', fundType: 'company', exchange: 'sh', inceptionDate: '2012-05-28', netValue: 4.012 },
  { ticker: '588000', fundType: 'company', exchange: 'sh', inceptionDate: '2020-09-28', netValue: 1.281 },
  { ticker: '518880', fundType: 'commodity', exchange: 'sh', inceptionDate: '2013-07-18', netValue: 5.588 },
];

const ENTRIES = [
  ...([
    ['amount', byAmount],
    ['gainers', byGainers],
    ['losers', byLosers],
  ] as const).map(([sort, rows]) => ({
    dataset: 'eastmoney:etf-quotes',
    params: { limit: 10, sort },
    data: { rows },
    asOf: NOW,
    cachedAt: NOW,
  })),
  ...FUNDS.flatMap((fund) => [
    {
      dataset: 'lixinger:fund-profile',
      params: { ticker: fund.ticker },
      data: {
        ticker: fund.ticker,
        fundType: fund.fundType,
        exchange: fund.exchange,
        inceptionDate: fund.inceptionDate,
      },
      asOf: NOW,
      cachedAt: NOW,
    },
    {
      dataset: 'lixinger:fund-net-value',
      params: { ticker: fund.ticker, days: 1 },
      data: { ticker: fund.ticker, rows: [{ date: '2026-11-20', netValue: fund.netValue }] },
      asOf: NOW,
      cachedAt: NOW,
    },
  ]),
];

test.describe('ETF 版式（缓存喂帧）', () => {
  test('行情板、窄栏、详情页与持仓 tab', async ({ page }, testInfo) => {
    test.setTimeout(240_000);
    await page.addInitScript((entries) => {
      try {
        window.localStorage.setItem(
          'dsh-invest-market:datasets:v1',
          JSON.stringify({ version: 1, entries }),
        );
      } catch {
        /* 隐私模式：探针照常跑，只是没有缓存帧 */
      }
    }, ENTRIES);

    const panel = await openMarket(page);
    await openMarketTab(page, 'etf');
    const etf = marketPanel(page, 'etf');
    await expect(etf.locator('.dsh-invest-market-etf-lane[data-active="true"] .dsh-invest-market-etf-row')).toHaveCount(10, { timeout: 20_000 });
    await expect(etf).toContainText('Top 10 turnover');
    await page.waitForTimeout(800);
    await page.screenshot({ path: testInfo.outputPath('etf-page-1440.png'), fullPage: true });

    await page.setViewportSize({ width: 720, height: 1000 });
    await page.waitForTimeout(500);
    await page.screenshot({ path: testInfo.outputPath('etf-page-720.png'), fullPage: true });
    await page.setViewportSize({ width: 420, height: 900 });
    await page.waitForTimeout(500);
    await page.screenshot({ path: testInfo.outputPath('etf-page-420.png'), fullPage: true });

    await page.setViewportSize({ width: 1440, height: 900 });
    await page.emulateMedia({ colorScheme: 'dark' });
    await page.waitForTimeout(500);
    await page.screenshot({ path: testInfo.outputPath('etf-page-dark.png'), fullPage: true });
    await page.emulateMedia({ colorScheme: 'light' });

    // 第一行 → 详情页。
    await etf.locator('.dsh-invest-market-etf-lane[data-active="true"] .dsh-invest-market-etf-row.is-clickable').first().click();
    const detail = page.getByTestId('instrument-detail-page').last();
    await expect(detail).toBeVisible({ timeout: 20_000 });
    await expect(detail).toHaveAttribute('data-template', 'market:etf');
    await expect(detail.locator('.dsh-invest-market-etf-hero')).toBeVisible();
    await expect(detail.locator('.dsh-invest-market-etf-tag').first()).toContainText(/Shanghai|上交所/);
    await expect(detail.locator('[role="img"]')).toHaveCount(1);
    await page.waitForTimeout(1800);
    await page.screenshot({ path: testInfo.outputPath('etf-detail-1440.png'), fullPage: true });

    // 持仓 tab 必须在第一位，并且能被点开（数据是否成功由 provider 决定）。
    const holdings = detail.locator('[data-testid="instrument-detail-tab-market:etf-holdings-view"]');
    await expect(holdings).toBeVisible({ timeout: 10_000 });
    await holdings.click();
    await page.waitForTimeout(1200);
    await page.screenshot({ path: testInfo.outputPath('etf-detail-holdings.png'), fullPage: true });

    await page.emulateMedia({ colorScheme: 'dark' });
    await page.waitForTimeout(400);
    await page.screenshot({ path: testInfo.outputPath('etf-detail-dark.png'), fullPage: true });

    await page.getByTestId('instrument-detail-back').last().click();
    await expect(marketPanel(page, 'etf').locator('.dsh-invest-market-etf-lane[data-active="true"] .dsh-invest-market-etf-row')).toHaveCount(10, { timeout: 20_000 });
    expect(await panel.getAttribute('data-category')).toBe('etf');
  });
});
