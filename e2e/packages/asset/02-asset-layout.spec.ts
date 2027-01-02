/**
 * 用户故事 2：资产页在默认栏宽、窄屏与深色下都读得出来。
 *
 * 组合数据由 mux 替身固定：要判断的是**版面**（hero、构成带、数字行、持仓四列、
 * 页级对账），不是某个时刻的真实权益。数据形状与核心的 `PortfolioView` 一致。
 *
 * 断言只看结构：构成带的可读文本、持仓行数、窄档表头隐藏且不横向溢出、深色下背景
 * 不是白底。
 */

import { expect, test } from '@playwright/test';
import { assetsSurface, mockPortfolios, openAssets } from './helpers.ts';

/** 一份覆盖多空、多个账户与对账差额的组合。 */
const BODY = {
  portfolios: [
    {
      id: 'acct:binance-spot',
      scope: { kind: 'account', accountId: 'binance-spot' },
      label: 'Binance · Spot',
      asOf: 1_763_800_698_000,
      cash: 12_400.2,
      equity: 42_180.55,
      positions: [
        { instrument: { venue: 'binance', ticker: 'BTC/USDT' }, qty: 0.35, avgPrice: 61_200, markPrice: 65_340, notional: 22_869, unrealizedPnl: 1_449, weight: 0.5421 },
        { instrument: { venue: 'binance', ticker: 'ETH/USDT' }, qty: -3, avgPrice: 3_100, markPrice: 2_940, notional: -8_820, unrealizedPnl: 480, weight: -0.2091 },
        { instrument: { venue: 'binance', ticker: 'SOL/USDT' }, qty: 120, avgPrice: 130, markPrice: 138.4, notional: 16_608, unrealizedPnl: 1_008, weight: 0.3937 },
      ],
      exposure: { net: 30_657, gross: 48_297 },
      reconciliation: [
        { instrument: { venue: 'binance', ticker: 'BTC/USDT' }, oursQty: 0.35, venueQty: 0.35, diffQty: 0 },
        { instrument: { venue: 'binance', ticker: 'ETH/USDT' }, oursQty: 3, venueQty: 2, diffQty: -1 },
      ],
      realizedPnl: 620.4,
      unrealizedPnl: 2_937,
    },
    {
      id: 'acct:longbridge',
      scope: { kind: 'account', accountId: 'longbridge' },
      label: 'Longbridge · Live',
      asOf: 1_763_800_698_000,
      cash: 8_240,
      equity: 8_240,
      positions: [],
      exposure: { net: 0, gross: 0 },
      realizedPnl: 0,
      unrealizedPnl: 0,
    },
    {
      id: 'strat:btc-momentum',
      scope: { kind: 'strategy', strategyId: 'btc-momentum' },
      label: 'BTC 动量',
      asOf: 1_763_800_698_000,
      positions: [
        { instrument: { venue: 'binance', ticker: 'BTC/USDT' }, qty: 0.2, avgPrice: 60_800, markPrice: 65_340, notional: 13_068, unrealizedPnl: 908, weight: 0.5712 },
      ],
      exposure: { net: 13_068, gross: 13_068 },
      realizedPnl: 180,
      unrealizedPnl: 908,
    },
  ],
  failures: [],
};

test.describe('US-2 资产页的版面', () => {
  test('默认栏宽看得懂构成,390 与深色仍可读', async ({ page }, testInfo) => {
    // 版面只验固定数据：掐掉实时报价，避免 markPrice 随上游波动改掉构成比例。
    await mockPortfolios(page, BODY, { holdQuotes: true });

    const root = await openAssets(page);
    const surface = assetsSurface(page);
    await expect(surface).toContainText('Binance · Spot');

    // hero + 构成带:多空按毛敞口,空头取绝对值。
    await expect(surface).toContainText('Total equity');
    await expect(surface.locator('.dsh-invest-asset-band-track')).toHaveAttribute('role', 'img');
    await expect(surface.locator('.dsh-invest-asset-band-track')).toHaveAttribute(
      'aria-label',
      /Long 82%, short 18%/,
    );

    // 数字行与持仓:两个账户 = 折叠行,第一个默认展开。
    await expect(surface.locator('.dsh-invest-asset-hero .dsh-invest-asset-stat')).toHaveCount(6);
    await expect(surface.locator('.dsh-invest-asset-book-row')).toHaveCount(2);
    await expect(surface.locator('.dsh-invest-asset-position')).toHaveCount(3);
    await page.screenshot({ path: testInfo.outputPath('asset-rich.png'), fullPage: true });

    // 折叠:点第二个组合把它打开、第一个收起;再点回来,持仓回到 3 行。
    const rows = surface.locator('.dsh-invest-asset-book-row');
    await rows.nth(1).click();
    await expect(rows.nth(0)).toHaveAttribute('aria-expanded', 'false');
    await expect(rows.nth(1)).toHaveAttribute('aria-expanded', 'true');
    await expect(surface.locator('.dsh-invest-asset-position')).toHaveCount(0);
    // 展开有一段 160ms 的进入动效;截图等它落定,否则拍到半透明的展开体。
    await page.waitForTimeout(250);
    await page.screenshot({ path: testInfo.outputPath('asset-swapped.png'), fullPage: true });
    await rows.nth(0).click();
    await expect(surface.locator('.dsh-invest-asset-position')).toHaveCount(3);

    // 收起全部:再点一次已展开的行,两个组合都收起来,页面不自动弹回第一个。
    await rows.nth(0).click();
    await expect(rows.nth(0)).toHaveAttribute('aria-expanded', 'false');
    await expect(rows.nth(1)).toHaveAttribute('aria-expanded', 'false');
    await expect(surface.locator('.dsh-invest-asset-position')).toHaveCount(0);
    await page.screenshot({ path: testInfo.outputPath('asset-collapsed.png'), fullPage: true });
    await rows.nth(0).click();
    await expect(surface.locator('.dsh-invest-asset-position')).toHaveCount(3);

    // 深色:背景交给宿主令牌,不能还是白底。
    await page.evaluate(() => { document.body.setAttribute('data-ds-dark-theme', ''); });
    await page.waitForTimeout(200);
    const darkBackground = await surface.evaluate((element) => getComputedStyle(element).backgroundColor);
    expect(darkBackground).not.toBe('rgb(255, 255, 255)');
    await page.screenshot({ path: testInfo.outputPath('asset-rich-dark.png'), fullPage: true });
    await page.evaluate(() => { document.body.removeAttribute('data-ds-dark-theme'); });

    // 390:表头隐藏、改卡片排布,整页不横向溢出。
    await page.setViewportSize({ width: 390, height: 844 });
    await page.waitForTimeout(400);
    const head = surface.locator('.dsh-invest-asset-table thead').first();
    await expect(head).toHaveCSS('display', 'none');
    await expect(surface.locator('.dsh-invest-asset-position').first()).toBeVisible();
    const overflow = await root.evaluate((element) => element.scrollWidth - element.clientWidth);
    expect(overflow).toBeLessThanOrEqual(1);
    await page.screenshot({ path: testInfo.outputPath('asset-rich-390.png'), fullPage: true });
  });

  test('持仓长名称换行后仍可见代码和方向', async ({ page }, testInfo) => {
    const fund = '示例科技创新产业主题交易型开放式指数证券投资基金';
    await mockPortfolios(page, {
      portfolios: [{
        id: 'acct:cn',
        scope: { kind: 'account', accountId: 'cn' },
        label: 'A 股持仓',
        asOf: 1_763_800_698_000,
        cash: 1966.8,
        equity: 253000,
        exposure: { net: 251033.2, gross: 251033.2 },
        realizedPnl: 0,
        unrealizedPnl: 15871.8,
        positions: [
          { instrument: { venue: 'tencent', market: 'stock', ticker: '603667', name: '五洲新春' }, qty: 2200, avgPrice: 52.405, markPrice: 60.77, notional: 133694, unrealizedPnl: 18403, weight: 0.53 },
          { instrument: { venue: 'tencent', market: 'etf', ticker: 'sh588950', name: fund }, qty: 90400, avgPrice: 1.326, markPrice: 1.298, notional: 117339.2, unrealizedPnl: -2531.2, weight: 0.46 },
        ],
      }],
      failures: [],
    }, { holdQuotes: true });
    const root = await openAssets(page);
    const lines = root.locator('.dsh-invest-asset-symbol-line');
    for (const width of [1440, 390]) {
      await page.setViewportSize({ width, height: 844 });
      await expect(lines.first()).toContainText('五洲新春 603667');
      await expect(lines.last()).toContainText(fund + ' sh588950');
      // 等宿主侧栏完成收起，避免把遮住名称的过渡帧当作窄屏结果。
      await lines.last().locator('.dsh-invest-asset-symbol-name').click({ trial: true });
      await expect(lines.last().locator('.dsh-invest-asset-side')).toBeInViewport();
      for (const element of [root.locator('.dsh-invest-asset-table-wrap'), lines.last(), lines.last().locator('.dsh-invest-asset-symbol')]) {
        expect(await element.evaluate((el) => el.scrollWidth - el.clientWidth)).toBeLessThanOrEqual(1);
      }
      await page.screenshot({ path: testInfo.outputPath(`asset-names-${width}.png`), animations: 'disabled' });
    }
  });
});
