/**
 * 用户故事 4：账户和策略共用 provider 只读持仓卡。
 *
 * 现货与合约的字段、单位、动作各不相同，通用四列表列不出这些差异，所以账户切片
 * 交给 `resolveExecutorUi` 选出的 provider 卡；策略切片按每条持仓的场所和市场选卡。
 * 资产页是只读概览，卡片不能画平仓/保护单按钮。
 *
 * 数据由 mux 替身固定；e2e 的临时 profile 会装 Binance provider，卡片是真注册的。
 */

import { expect, test } from '@playwright/test';
import { assetsSurface, mockPortfolios, openAssets } from './helpers.ts';

/** 一个 Binance 永续账户、一个策略（策略只有逐仓的市场身份）。 */
const BODY = {
  portfolios: [
    {
      id: 'acct:binance-perp',
      scope: { kind: 'account', accountId: 'binance-perp' },
      label: 'Binance · Perpetual',
      asOf: 1_763_800_698_000,
      cash: 8_400,
      equity: 12_600,
      executor: {
        executorId: 'live:binance:linear-usdt',
        pluginId: 'binance',
        kind: 'perp',
        venue: 'binance',
        mode: 'live',
        marketType: 'linear-usdt',
        currency: 'USDT',
      },
      positions: [
        { instrument: { venue: 'binance', market: 'linear-usdt', ticker: 'BTC/USDT:USDT' }, qty: 0.05, avgPrice: 61_200, markPrice: 65_340, notional: 3_267, unrealizedPnl: 207, weight: 0.2593 },
        { instrument: { venue: 'binance', market: 'linear-usdt', ticker: 'ETH/USDT:USDT' }, qty: -0.8, avgPrice: 3_100, markPrice: 2_940, notional: -2_352, unrealizedPnl: 128, weight: -0.1867 },
      ],
      exposure: { net: 915, gross: 5_619 },
      realizedPnl: 96,
      unrealizedPnl: 335,
    },
    {
      id: 'strat:perp-basis',
      scope: { kind: 'strategy', strategyId: 'perp-basis' },
      label: 'Perp basis',
      asOf: 1_763_800_698_000,
      positions: [
        { instrument: { venue: 'binance', market: 'linear-usdt', ticker: 'SOL/USDT:USDT' }, qty: 20, avgPrice: 130, markPrice: 138.4, notional: 2_768, unrealizedPnl: 168, weight: 1, leverage: 10, marginMode: 'isolated', margin: 285, liquidationPrice: 119.3 },
      ],
      exposure: { net: 2_768, gross: 2_768 },
      realizedPnl: 12,
      unrealizedPnl: 168,
    },
  ],
  failures: [],
};

test.describe('US-4 provider 持仓卡', () => {
  test('账户和策略共用 Binance 只读卡，策略占比按毛敞口计算', async ({ page }, testInfo) => {
    const mock = await mockPortfolios(page, BODY, { holdQuotes: true });

    await openAssets(page);
    const surface = assetsSurface(page);
    await expect(surface).toContainText('Binance · Perpetual');

    const cards = surface.locator('.dsh-invest-asset-position-cards [data-executor-ui-slot="position"]');
    await expect(cards).toHaveCount(2);
    await expect(cards.first()).toContainText('BTC/USDT:USDT');
    // 数字由 provider 卡自己格式化（千分位）；资产页只递原始字符串。
    await expect(cards.first()).toContainText('65,340');
    // 只读概览不画交易动作。
    await expect(surface.locator('[data-pos-action]')).toHaveCount(0);
    await page.screenshot({ path: testInfo.outputPath('asset-provider-cards.png'), fullPage: true });

    // 整张卡可点：详情压进宿主页面栈，不是全局浮层。
    await cards.first().click();
    const stack = page.locator('[data-dsh-invest-page-stack]');
    await expect(stack).toBeVisible({ timeout: 15_000 });
    await expect(stack.locator('.dsh-invest-instrument-page')).toBeVisible();
    await expect(stack).toContainText('BTC/USDT:USDT');
    await page.screenshot({ path: testInfo.outputPath('asset-provider-card-detail.png'), fullPage: false });
    await stack.getByRole('button', { name: /返回|Back/i }).click();
    await expect(stack).toHaveCount(0, { timeout: 10_000 });
    await expect(surface).toBeVisible();

    // 深色:卡片面板不能还是浅色底。
    await page.evaluate(() => { document.body.setAttribute('data-ds-dark-theme', ''); });
    await page.waitForTimeout(200);
    const cardBackground = await cards.first().evaluate((element) => getComputedStyle(element).backgroundColor);
    expect(cardBackground).not.toBe('rgb(246, 248, 251)');
    await page.screenshot({ path: testInfo.outputPath('asset-provider-cards-dark.png'), fullPage: true });
    await page.evaluate(() => { document.body.removeAttribute('data-ds-dark-theme'); });

    // 策略没有单一执行器，仍按标的匹配永续卡。
    await surface.getByRole('tab', { name: /Strateg|策略/ }).click();
    await expect(surface.locator('.dsh-invest-asset-hero, .dsh-invest-asset-band')).toHaveCount(0);
    await expect(surface.locator('.dsh-invest-asset-book .dsh-invest-asset-stat')).toHaveCount(4);
    await expect(cards).toHaveCount(1);
    await expect(cards.first()).toHaveAttribute('data-executor-ui', 'binance');
    await expect(cards.first()).toContainText('SOL/USDT:USDT');
    await expect(cards.first()).toContainText('100.0%');
    await expect(cards.first()).toContainText(/Isolated 10x|逐仓 10x/);
    await expect(cards.first()).toContainText('285.00');
    await expect(cards.first()).toContainText('119.3');
    await expect(cards.first()).not.toContainText(/Available margin|可开保证金/);
    await expect(surface.locator('[data-pos-action], .dsh-invest-asset-table')).toHaveCount(0);
    await page.screenshot({ path: testInfo.outputPath('asset-strategy-cards.png'), fullPage: true });

    // 第二个策略到达，保留各自的数字和持仓，不出现跨策略合计。
    mock.set({
      portfolios: [...BODY.portfolios, {
        id: 'strat:hedge', scope: { kind: 'strategy', strategyId: 'hedge' }, label: 'Hedge',
        asOf: 1_763_800_698_000, exposure: { net: -500, gross: 500 }, realizedPnl: -10, unrealizedPnl: 20,
        positions: [{
          instrument: { venue: 'binance', market: 'linear-usdt', ticker: 'ETH/USDT:USDT' },
          qty: -0.2, avgPrice: 2600, markPrice: 2500, notional: -500, unrealizedPnl: 20, weight: -1, leverage: 5,
        }],
      }],
      failures: [],
    });
    mock.push();
    const rows = surface.locator('.dsh-invest-asset-book-row');
    await expect(rows).toHaveCount(2);
    await expect(rows.first()).toContainText('2,768.00');
    await expect(rows.last()).toContainText('500.00');
    await expect(surface.locator('.dsh-invest-asset-hero, .dsh-invest-asset-band')).toHaveCount(0);
    await expect(surface).not.toContainText('3,268.00');
    await page.screenshot({ path: testInfo.outputPath('asset-strategies.png'), fullPage: true, animations: 'disabled' });

    // 390 下卡片单列、整页不横向溢出。
    await page.setViewportSize({ width: 390, height: 844 });
    await expect(cards.first()).toBeVisible();
    expect((await cards.first().boundingBox())?.width ?? 0).toBeGreaterThan(260);
    expect(await surface.evaluate((element) => element.scrollWidth - element.clientWidth)).toBeLessThanOrEqual(1);
    await page.screenshot({ path: testInfo.outputPath('asset-strategy-cards-390.png'), fullPage: true, animations: 'disabled' });
    await rows.last().click();
    await expect(cards).toHaveCount(1);
    await expect(cards.first()).toContainText('ETH/USDT:USDT');
    await surface.getByRole('tab', { name: /Account|账户/ }).click();
    await expect(cards).toHaveCount(2);
    const firstBox = await cards.first().boundingBox();
    expect(firstBox?.width ?? 0).toBeGreaterThan(260);
    const root = page.locator('.dsh-invest-asset-root');
    const overflow = await root.evaluate((element) => element.scrollWidth - element.clientWidth);
    expect(overflow).toBeLessThanOrEqual(1);
    await page.screenshot({ path: testInfo.outputPath('asset-provider-cards-390.png'), fullPage: true });
  });
});
