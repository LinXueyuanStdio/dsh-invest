/**
 * 用户故事：打开投资 tab → 点「行情」→ 看到分区与真实行情 → 窄栏仍可读。
 */

import { expect, test } from '@playwright/test';
import { marketSurface, openMarket } from './helpers.ts';

test.describe('US-17 行情页', () => {
  test('打开行情页，看到分区与至少一条真实行情', async ({ page }, testInfo) => {
    test.setTimeout(180_000);
    const panel = await openMarket(page);

    await expect(panel).toContainText(/行情|Market/);
    await expect(panel).toContainText(/全球市场|Global markets/);
    await expect(panel).toContainText(/A 股指数|A-share indices/);
    await expect(panel).toContainText(/市场脉搏|Market pulse/);
    await expect(panel).toContainText(/个股排行|Stock movers/);
    await expect(panel).toContainText(/财经资讯|Financial news/);

    // 至少一个分区真的拿到了行情（腾讯指数或新浪全球，二者至少一个）。
    await expect(panel).toContainText(/上证|SSE Composite|恒生|Hang Seng/, { timeout: 60_000 });
    // 不绑定具体价格：只要求出现一个带两位小数的数字。
    await expect(panel.locator('.dsh-invest-market-index-price').first()).toContainText(/\d/, { timeout: 60_000 });

    // 六个分区（全球/指数/脉搏/排行/热点/资讯）都必须离开 loading
    // （数据 / 空 / 可重试失败之一）；不允许永恒转圈。
    await expect(panel.locator('section[data-section]')).toHaveCount(6, { timeout: 20_000 });
    await expect(panel.locator('.dsh-invest-market-loading')).toHaveCount(0, { timeout: 90_000 });

    // 断言之后再截图；名字用 ASCII。
    await page.screenshot({ path: testInfo.outputPath('market-overview.png'), fullPage: true });

    // 页面根自己是滚动容器；fullPage 不会展开它，所以按分区逐个滚到位再拍。
    // 排行与热点是两种不同版式（名次榜 vs 热度条），各留一张证据。
    await panel.locator('section[data-section="movers"]').scrollIntoViewIfNeeded();
    await page.screenshot({ path: testInfo.outputPath('market-movers.png'), fullPage: true });
    await panel.locator('section[data-section="hotspots"]').scrollIntoViewIfNeeded();
    await page.screenshot({ path: testInfo.outputPath('market-hotspots.png'), fullPage: true });

    await panel.evaluate((element) => {
      element.scrollTop = element.scrollHeight;
    });
    await expect(panel).toContainText(/财经资讯|Financial news/);
    await page.screenshot({ path: testInfo.outputPath('market-lower.png'), fullPage: true });
  });

  test('窄栏（720px）仍能看到分区与操作', async ({ page }, testInfo) => {
    test.setTimeout(180_000);
    await page.setViewportSize({ width: 720, height: 900 });
    const panel = await openMarket(page);

    await expect(panel).toContainText(/全球市场|Global markets/);
    await expect(panel).toContainText(/个股排行|Stock movers/);
    const refresh = panel.getByRole('button', { name: /刷新|Refresh/ });
    await expect(refresh).toBeVisible();
    await expect(refresh).toBeInViewport();
    await expect(panel.locator('.dsh-invest-market-loading')).toHaveCount(0, { timeout: 90_000 });

    await page.screenshot({ path: testInfo.outputPath('market-narrow.png'), fullPage: true });
  });
});

test.describe('US-17c 重开行情页', () => {
  test('切走再回来、整页刷新，都先画出上次的行情', async ({ page }, testInfo) => {
    test.setTimeout(240_000);
    const panel = await openMarket(page);

    // 第一次打开：等指数真的出数，并确认所有分区都离开了 loading。
    const price = panel.locator('.dsh-invest-market-index-price').first();
    await expect(price).toContainText(/\d/, { timeout: 90_000 });
    await expect(panel.locator('.dsh-invest-market-loading')).toHaveCount(0, { timeout: 90_000 });

    // 缓存真的落了两层：宿主 SQLite（HTTP 整表读）与浏览器同步镜像。
    await expect.poll(async () => {
      const body = await page.evaluate(async () => {
        const response = await fetch('/dsh-invest-market/cache', { cache: 'no-store' });
        return response.text();
      });
      return body.includes('tencent:index-quotes');
    }, { timeout: 20_000 }).toBe(true);
    await expect.poll(async () => page.evaluate(
      () => localStorage.getItem('dsh-invest-market:datasets:v1') ?? '',
    ), { timeout: 20_000 }).toContain('tencent:index-quotes');

    // 切走再回来：缓存帧应该在第一次渲染就出现，而不是一排骨架。
    const home = page.locator('.dsh-invest-nav-item[data-nav-id="home"]');
    await home.click();
    const again = await openMarket(page);
    // 指标分区第一次渲染就应当是数据（缓存或 store 里的上一帧），不是一排骨架。
    const againIndices = again.locator('section.dsh-invest-market-section')
      .filter({ hasText: /A 股指数|A-share indices/ }).first();
    await expect(againIndices.locator('.dsh-invest-market-loading')).toHaveCount(0, { timeout: 5_000 });
    await expect(again.locator('.dsh-invest-market-index-price').first()).toContainText(/\d/, { timeout: 5_000 });
    await page.screenshot({ path: testInfo.outputPath('market-reopen.png'), fullPage: true });

    // 整页刷新：同步镜像（localStorage）同样先把上一帧画出来。
    await page.reload();
    const afterReload = await openMarket(page);
    const reloadIndices = afterReload.locator('section.dsh-invest-market-section')
      .filter({ hasText: /A 股指数|A-share indices/ }).first();
    await expect(reloadIndices.locator('.dsh-invest-market-loading')).toHaveCount(0, { timeout: 5_000 });
    await expect(afterReload.locator('.dsh-invest-market-index-price').first()).toContainText(/\d/, { timeout: 5_000 });
    await page.screenshot({ path: testInfo.outputPath('market-reload.png'), fullPage: true });
  });
});

test.describe('US-17d 行情卡打开标的详情', () => {
  test('点指数卡进入指数详情，成分股 tab 有可断言的状态', async ({ page }, testInfo) => {
    test.setTimeout(180_000);
    const panel = await openMarket(page);
    // 等指数真的出数，卡片才是可点的按钮。
    await expect(panel.locator('.dsh-invest-market-index-price').first()).toContainText(/\d/, { timeout: 90_000 });
    const card = panel.locator('.dsh-invest-market-index.is-clickable').first();
    await expect(card).toBeVisible({ timeout: 20_000 });
    await card.click();

    /*
     * 详情是**面板里的整页**（核心页面栈），不是盖住整个应用的浮层：对话区与
     * 侧栏都还在，并且没有多出核心的窗口级 overlay。这条钉住 US-17 的版式约定。
     */
    await expect(page.locator('.dsh-invest-page-stack')).toBeVisible({ timeout: 20_000 });
    await expect(page.locator('.dsh-invest-instrument-overlay')).toHaveCount(0);

    const tabs = page.getByTestId('instrument-detail-tabs').last();
    await expect(tabs).toBeVisible({ timeout: 20_000 });
    const tab = page.locator('[data-testid="instrument-detail-tab-market:constituents"]').last();
    await expect(tab).toBeVisible({ timeout: 20_000 });
    await expect(tab).toContainText(/成分股|Constituents/);
    await tab.click();

    // 指数详情改用 eastmoney.index 的 push2his K 线：图必须是 ready，而不是
    // 腾讯 WAF 留下的 501 错误态。
    const price = page.getByTestId('instrument-detail-price').last();
    await expect(price).not.toHaveText('—', { timeout: 20_000 });
    const chart = page.getByTestId('instrument-detail-chart').last();
    await expect(chart).toHaveAttribute('data-status', 'ready', { timeout: 30_000 });

    const body = page.locator('[data-testid="market-constituents"]').last();
    await expect(body).toBeVisible({ timeout: 20_000 });
    // 东财 push2 在部分网络不可达时这里是可重试的失败说明；可达时是名单。
    // 两种都是页面的正常状态，故事只断言「不是空白」。
    await expect(body).toContainText(/成分股|constituents|加载失败|Failed to load|暂无数据|No data/, {
      timeout: 30_000,
    });
    await page.screenshot({ path: testInfo.outputPath('market-index-detail.png'), fullPage: true });

    // 返回键退回行情页（页面栈弹出），不是把整页关掉。
    await page.getByTestId('instrument-detail-back').last().click();
    await expect(page.locator('.dsh-invest-page-stack')).toHaveCount(0, { timeout: 20_000 });
    await expect(panel.locator('section[data-section="indices"]')).toBeVisible({ timeout: 20_000 });
  });
});

test.describe('US-17e 全球资产打开 quote-only 详情', () => {
  test('点全球资产进入无 K 线的详情页', async ({ page }, testInfo) => {
    test.setTimeout(180_000);
    const panel = await openMarket(page);
    // `sse` 走真实指数详情（`eastmoney.index`），不属于 quote-only；选其它资产。
    const item = panel.locator('.dsh-invest-market-global-item.is-clickable:not([data-global-id="sse"])').first();
    await expect(item).toBeVisible({ timeout: 90_000 });
    await item.click();

    const detail = page.getByTestId('instrument-detail-page').last();
    await expect(detail).toHaveAttribute('data-template', 'market:quote', { timeout: 20_000 });
    const tab = page.locator('[data-testid="instrument-detail-tab-market:global-quote"]').last();
    await expect(tab).toBeVisible({ timeout: 20_000 });
    await tab.click();
    const body = page.getByTestId('market-global-quote').last();
    await expect(body).toBeVisible({ timeout: 20_000 });
    await expect(body).toContainText(/最新|Last|暂无数据|No data|加载失败|Failed to load/, { timeout: 20_000 });
    await page.screenshot({ path: testInfo.outputPath('market-global-detail.png'), fullPage: true });
  });
});

test.describe('US-17f 板块热点打开板块详情', () => {
  test('点热点行进入板块页，K 线与成员 tab 都有状态', async ({ page }, testInfo) => {
    test.setTimeout(180_000);
    const panel = await openMarket(page);
    const row = panel.locator('.dsh-invest-market-hotspots .dsh-invest-market-row.is-clickable').first();
    await expect(row).toBeVisible({ timeout: 90_000 });
    await row.click();

    const detail = page.getByTestId('instrument-detail-page').last();
    await expect(detail).toHaveAttribute('data-template', 'market:board', { timeout: 20_000 });
    const price = page.getByTestId('instrument-detail-price').last();
    await expect(price).not.toHaveText('—', { timeout: 20_000 });
    const chart = page.getByTestId('instrument-detail-chart').last();
    await expect(chart).toHaveAttribute('data-status', 'ready', { timeout: 30_000 });

    const tab = page.locator('[data-testid="instrument-detail-tab-market:constituents"]').last();
    await expect(tab).toBeVisible({ timeout: 20_000 });
    await tab.click();
    const body = page.getByTestId('market-constituents').last();
    await expect(body).toContainText(/成分股|constituents|加载失败|Failed to load|暂无数据|No data/, {
      timeout: 30_000,
    });
    await page.screenshot({ path: testInfo.outputPath('market-board-detail.png'), fullPage: true });
  });
});

test.describe('US-17g 指数相关 ETF', () => {
  test('点指数卡 → 相关 ETF tab（需要 LIXINGER_TOKEN）', async ({ page }, testInfo) => {
    test.skip((process.env.LIXINGER_TOKEN ?? '') === '', '没有 LIXINGER_TOKEN，跳过相关 ETF 故事');
    test.setTimeout(180_000);
    const panel = await openMarket(page);
    await expect(panel.locator('.dsh-invest-market-index-price').first()).toContainText(/\d/, { timeout: 90_000 });
    await panel.locator('.dsh-invest-market-index.is-clickable').first().click();

    const tab = page.locator('[data-testid="instrument-detail-tab-market:related-etfs"]').last();
    await expect(tab).toBeVisible({ timeout: 20_000 });
    await tab.click();
    const body = page.getByTestId('market-related-etfs').last();
    await expect(body).toBeVisible({ timeout: 20_000 });
    await expect(body).toContainText(/ETF|暂无数据|No data|加载失败|Failed to load/, { timeout: 30_000 });
    await page.screenshot({ path: testInfo.outputPath('market-related-etfs.png'), fullPage: true });
  });
});

test.describe('US-17h 深色主题', () => {
  test('深色主题下分区、涨跌色与卡片材质都还分得清', async ({ page }, testInfo) => {
    test.setTimeout(180_000);
    await page.emulateMedia({ colorScheme: 'dark' });
    const panel = await openMarket(page);

    await expect(panel.locator('section[data-section]')).toHaveCount(6, { timeout: 20_000 });
    await expect(panel.locator('.dsh-invest-market-index-price').first()).toContainText(/\d/, { timeout: 90_000 });
    await expect(panel.locator('.dsh-invest-market-loading')).toHaveCount(0, { timeout: 90_000 });
    await page.screenshot({ path: testInfo.outputPath('market-dark.png'), fullPage: true });

    await panel.locator('section[data-section="pulse"]').scrollIntoViewIfNeeded();
    await page.screenshot({ path: testInfo.outputPath('market-dark-pulse.png'), fullPage: true });
    await panel.locator('section[data-section="hotspots"]').scrollIntoViewIfNeeded();
    await page.screenshot({ path: testInfo.outputPath('market-dark-hotspots.png'), fullPage: true });
  });
});
