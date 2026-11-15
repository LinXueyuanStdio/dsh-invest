/**
 * 用户故事 14：标的详情的主从布局。
 *
 * 三条真实路径：
 *  · 默认右侧栏（1440 视口下约 647）→ 右边就该常驻详情；
 *  · 工作台窗口（900×560 宽面）→ 分隔条可拖，拖动后详情变宽；
 *  · 390 视口（窄面）→ 点行开整页详情、tab 条吸在 header 下沿、可返回列表。
 */

import { expect, test, type Page } from '@playwright/test';
import { addSymbol, openWatchlist, resetWatchlist, rowOf, surface } from './helpers.ts';

/** 在最后一个自选面里执行添加（工作台窗口打开时它会排在 tab 后面）。 */
async function addInLastSurface(page: Page, symbol: string): Promise<void> {
  await addSymbol(page, symbol);
}

test.describe('US-14 标的详情主从布局', () => {
  test('默认右侧栏就够宽：右栏常驻详情', async ({ page }, testInfo) => {
    await openWatchlist(page);
    await resetWatchlist(page);
    await addSymbol(page, 'BTCUSDT');
    const pane = page.getByTestId('watchlist-detail-pane').last();
    await expect(pane).toBeVisible({ timeout: 20_000 });
    const detail = page.getByTestId('instrument-detail-page').last();
    await expect(detail).toHaveAttribute('data-variant', 'split');
    await expect(page.getByTestId('watchlist-splitter').last()).toBeVisible();
    // Vela 真的画出来了(不是一块空容器)。
    const chart = page.getByTestId('instrument-detail-chart').last();
    await expect(chart).toHaveAttribute('data-status', 'ready', { timeout: 30_000 });
    await expect(chart.locator('canvas').first()).toBeVisible();
    console.log('VELA DOM', JSON.stringify(await chart.evaluate((el) => ({
      buttons: [...el.querySelectorAll('button')].map((b) => b.getAttribute('aria-label') ?? b.getAttribute('title') ?? b.textContent?.trim()).filter(Boolean).slice(0, 40),
      classes: [...el.querySelectorAll('*')].map((n) => n.className).filter((c) => typeof c === 'string' && /gear|setting|toolbar|topbar|legend/.test(c)).slice(0, 20),
    }))));
    await expect(page.getByTestId('instrument-detail-indicators').last()).toBeVisible();
    await expect(page.getByTestId('instrument-detail-settings').last()).toBeVisible();
    await page.screenshot({ path: testInfo.outputPath('us14-default-sidebar.png'), fullPage: true });

    // Vela 原生指标菜单:只列当前图支持的指标;点一行会加到图上。
    await page.getByTestId('instrument-detail-indicators').last().click();
    await expect(page.getByTestId('instrument-detail-indicator-menu').last()).toBeVisible();
    await expect(page.getByTestId('instrument-detail-indicator-sma').last()).toBeVisible();
    await page.screenshot({ path: testInfo.outputPath('us14-indicators.png'), fullPage: true });
    await page.getByTestId('instrument-detail-indicator-sma').last().click();
    await expect(page.getByTestId('instrument-detail-indicator-menu')).toHaveCount(0);
    // Vela 原生设置对话框:gear 打开的是它,不是我们另做的一套。
    await page.getByTestId('instrument-detail-settings').last().click();
    await expect(page.getByText(/Canvas|Scales and lines/).first()).toBeVisible({ timeout: 10_000 });
    await page.screenshot({ path: testInfo.outputPath('us14-chart-settings.png'), fullPage: true });
    await page.keyboard.press('Escape');

    // 切周期:重取 bars 后还是 ready。先等一帧让 effect 把状态切回 loading,
    // 否则刚点完读到的还是旧图的 ready。
    await page.getByTestId('instrument-detail-period-60').last().click();
    await expect(chart).toHaveAttribute('data-period', '60');
    await page.waitForTimeout(400);
    await expect(chart).toHaveAttribute('data-status', 'ready', { timeout: 30_000 });
  });

  test('工作台窗口：分隔条拖动改变宽度', async ({ page }, testInfo) => {
    await openWatchlist(page);
    await resetWatchlist(page);
    await surface(page).getByRole('button', { name: /更多|More/ }).click();
    await page.getByRole('menuitem', { name: /在投资工作台打开|Open in invest workbench/ }).click();
    await expect(page.getByTestId('watchlist-surface')).toHaveCount(2, { timeout: 15_000 });

    await addInLastSurface(page, 'BTCUSDT');
    await addInLastSurface(page, 'ETHUSDT');

    const detail = page.getByTestId('instrument-detail-page').last();
    await expect(detail).toBeVisible({ timeout: 25_000 });
    await expect(detail).toHaveAttribute('data-variant', 'split');
    const pane = page.getByTestId('watchlist-detail-pane').last();
    await expect(pane).toBeVisible();
    await expect(page.getByTestId('instrument-detail-search').last()).toBeVisible();
    // 详情数据读到之前不能截图;失败也会有可读说明,不会永远停在加载中。
    await expect(page.getByTestId('instrument-detail-body').last()).not.toContainText(/Loading|正在读取/, { timeout: 25_000 });

    const before = await pane.boundingBox();
    expect(before).not.toBeNull();
    const splitter = page.getByTestId('watchlist-splitter').last();
    const box = await splitter.boundingBox();
    expect(box).not.toBeNull();
    await page.mouse.move(box!.x + box!.width / 2, box!.y + 120);
    await page.mouse.down();
    await page.mouse.move(box!.x - 120, box!.y + 120, { steps: 8 });
    await page.mouse.up();
    await page.waitForTimeout(300);
    const after = await pane.boundingBox();
    expect(after!.width).toBeGreaterThan(before!.width + 40);
    await page.screenshot({ path: testInfo.outputPath('us14-wide-split.png'), fullPage: true });
  });

  test('窄面：点行开整页详情，header 切标的、tab 条吸附、可返回', async ({ page }, testInfo) => {
    await page.setViewportSize({ width: 390, height: 844 });
    await openWatchlist(page);
    await resetWatchlist(page);
    await addSymbol(page, 'BTCUSDT');
    await addSymbol(page, 'ETHUSDT');

    await expect(page.getByTestId('watchlist-detail-pane')).toHaveCount(0);
    await rowOf(page, 'BTCUSDT').click();

    const detail = page.getByTestId('instrument-detail-page').last();
    await expect(detail).toHaveAttribute('data-variant', 'full', { timeout: 25_000 });
    await expect(page.getByTestId('instrument-detail-back').last()).toBeVisible();
    await expect(page.getByTestId('instrument-detail-search').last()).toBeVisible();
    const tabs = page.getByTestId('instrument-detail-tabs').last();
    await expect(tabs.getByRole('tab').nth(0)).toHaveText(/盘口|Depth/);
    await expect(tabs.getByRole('tab').nth(1)).toHaveText(/资讯|News/);
    await expect(tabs.getByRole('tab').nth(2)).toHaveText(/简况|Profile/);
    // 整页详情里没有列表。
    await expect(page.locator('tbody tr')).toHaveCount(0);
    await expect(page.getByTestId('instrument-detail-body').last()).not.toContainText(/Loading|正在读取/, { timeout: 25_000 });
    await expect(page.getByTestId('instrument-detail-chart').last()).toHaveAttribute('data-status', 'ready', { timeout: 30_000 });
    await expect(page.getByTestId('instrument-detail-chart').last().locator('canvas').first()).toBeVisible();
    await page.screenshot({ path: testInfo.outputPath('us14-mobile-detail.png'), fullPage: true });

    // 手机上的图表设置:走 Vela 的 mobile 呈现,不能被 390 宽裁掉。
    await page.getByTestId('instrument-detail-settings').last().click();
    await expect(page.getByText(/Canvas|Scales and lines/).first()).toBeVisible({ timeout: 10_000 });
    // 设置面板有淡入动画:等它落定再截图,否则会拍到半透明的一帧。
    await page.waitForTimeout(600);
    await page.screenshot({ path: testInfo.outputPath('us14-mobile-chart-settings.png'), fullPage: true });
    await page.keyboard.press('Escape');

    // header 的下一只:标的身份要换。
    const identity = page.getByTestId('instrument-detail-identity').last();
    const beforeName = await identity.innerText();
    await page.getByTestId('instrument-detail-next').last().click();
    await expect(identity).not.toHaveText(beforeName, { timeout: 15_000 });

    // 切到资讯:盘口只有几行,列表型内容才够高,才能验证吸附。
    await page.getByTestId('instrument-detail-tab-news').last().click();
    await expect(page.getByTestId('instrument-detail-body').last())
      .not.toContainText(/Loading|正在读取/, { timeout: 25_000 });

    // 矮一档让资讯列表真的溢出(844 高时三条资讯还装得下,没有滚动就不算验证吸附)。
    await page.setViewportSize({ width: 390, height: 560 });
    await page.waitForTimeout(400);
    const scrollTop = await page.getByTestId('instrument-detail-scroll').last().evaluate((element) => {
      // 滚到底:tab 条的原位置在图表之后,只有越过它才会吸顶。
      (element as HTMLElement).scrollTop = 10_000;
      return (element as HTMLElement).scrollTop;
    });
    expect(scrollTop).toBeGreaterThan(0);
    await page.waitForTimeout(250);
    const header = await page.getByTestId('instrument-detail-header').last().boundingBox();
    const sticky = await tabs.boundingBox();
    expect(header).not.toBeNull();
    expect(sticky).not.toBeNull();
    expect(Math.abs(sticky!.y - (header!.y + header!.height))).toBeLessThan(5);
    await page.screenshot({ path: testInfo.outputPath('us14-mobile-sticky.png'), fullPage: true });

    // 返回列表。
    await page.getByTestId('instrument-detail-back').last().click();
    await expect(page.locator('tbody tr').first()).toBeVisible({ timeout: 15_000 });
  });
});
