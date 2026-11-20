/**
 * 用户故事：行情页的十个分类 tab、全球/A 股两页、手势、粘滞视差、分类索引、
 * 详情页与窄栏/深色主题。
 *
 * 真实 DSH 页面 + 真实公开行情：断言只看「出现/消失/顺序/几何」，不绑具体数字。
 */

import { expect, test } from '@playwright/test';
import { marketPanel, marketTab, openMarket, openMarketTab, waitForRows } from './helpers.ts';

test.describe('US-17 行情页的分类版式', () => {
  test('十个分类 tab，默认落在全球，三区域指数有真实报价', async ({ page }, testInfo) => {
    test.setTimeout(180_000);
    const panel = await openMarket(page);

    const tabs = panel.getByRole('tab');
    await expect(tabs).toHaveCount(10, { timeout: 20_000 });
    await expect(tabs.nth(0)).toHaveAttribute('aria-selected', 'true');
    // 默认是「全球」页：九格指数（三个区域）+ 八格股指期货 + 资讯。
    const indices = panel.locator('section[data-section="global-indices"]');
    const regions = indices.locator('.dsh-invest-market-quote-region');
    await expect(regions).toHaveCount(3, { timeout: 20_000 });
    await expect(regions.nth(0)).toContainText(/亚太市场|Asia-Pacific/);
    await expect(indices.locator('.dsh-invest-market-quote-item')).toHaveCount(9, { timeout: 20_000 });
    await expect(indices.locator('.dsh-invest-market-quote-price').first()).toContainText(/\d/, { timeout: 90_000 });
    const futures = panel.locator('section[data-section="index-futures"]');
    await expect(futures.locator('.dsh-invest-market-quote-item')).toHaveCount(8, { timeout: 20_000 });
    await expect(futures).toContainText(/股指期货|Index futures/);
    // 已挂载的页都离开 loading（数据 / 空 / 可重试失败之一）；不允许永恒转圈。
    await expect(panel.locator('.dsh-invest-market-loading')).toHaveCount(0, { timeout: 90_000 });
    await expect(panel).toHaveAttribute('data-scrolled', 'false');

    await page.screenshot({ path: testInfo.outputPath('market-global.png'), fullPage: true });

    // 要闻/快讯在下方，滚到位再拍一张。
    await panel.locator('section[data-section="news"]').scrollIntoViewIfNeeded();
    await page.screenshot({ path: testInfo.outputPath('market-news.png'), fullPage: true });
    await panel.evaluate((element) => { element.scrollTop = 0; });
  });

  test('A 股页：大盘/板块/个股三段，各自的分区与数据都可断言', async ({ page }, testInfo) => {
    test.setTimeout(180_000);
    await openMarket(page);
    const aShare = await openMarketTab(page, 'a-share');
    const segments = aShare.locator('.dsh-invest-market-segment');

    await expect(segments).toHaveCount(3, { timeout: 20_000 });
    // 默认「大盘」：指数 / 脉搏 / 主力资金。
    await expect(aShare.locator('section[data-section]')).toHaveCount(3, { timeout: 20_000 });
    await expect(aShare.locator('.dsh-invest-market-index-price').first()).toContainText(/\d/, { timeout: 90_000 });
    await expect(aShare.locator('.dsh-invest-market-loading')).toHaveCount(0, { timeout: 90_000 });
    await page.screenshot({ path: testInfo.outputPath('market-a-share.png'), fullPage: true });
    await aShare.locator('section[data-section="capital-flow"]').scrollIntoViewIfNeeded();
    await page.screenshot({ path: testInfo.outputPath('market-capital.png'), fullPage: true });

    // 「板块」：板块热点 + 热门板块。
    await segments.nth(1).click();
    await expect(segments.nth(1)).toHaveAttribute('aria-pressed', 'true', { timeout: 10_000 });
    await expect(aShare.locator('section[data-section]')).toHaveCount(2, { timeout: 20_000 });
    await expect(aShare).toContainText(/板块热点|Sector hotspots/);
    await expect(aShare).toContainText(/热门板块|Hot sectors/);
    await page.screenshot({ path: testInfo.outputPath('market-sectors.png'), fullPage: true });

    // 「个股」：涨停池 + 四张排行榜。
    await segments.nth(2).click();
    await expect(aShare.locator('section[data-section]')).toHaveCount(2, { timeout: 20_000 });
    await expect(aShare).toContainText(/涨停池|Limit-up pool/);
    await expect(aShare).toContainText(/个股排行|Stock movers/);
    await aShare.locator('section[data-section="limit-up"]').scrollIntoViewIfNeeded();
    await page.screenshot({ path: testInfo.outputPath('market-limit-up.png'), fullPage: true });
    await aShare.locator('section[data-section="movers"]').scrollIntoViewIfNeeded();
    await page.screenshot({ path: testInfo.outputPath('market-movers.png'), fullPage: true });
  });

  test('滑动手势：拖拽 / 触控板 / 键盘都能翻页', async ({ page }) => {
    test.setTimeout(180_000);
    const panel = await openMarket(page);
    const tabs = panel.getByRole('tab');
    const pager = panel.locator('.dsh-invest-market-pager-viewport');

    // ── 拖拽（鼠标走同一套 pointer 手势）──
    const box = await pager.boundingBox();
    expect(box).not.toBeNull();
    await page.mouse.move(box!.x + box!.width * 0.82, box!.y + 60);
    await page.mouse.down();
    await page.mouse.move(box!.x + box!.width * 0.18, box!.y + 60, { steps: 10 });
    await page.mouse.up();
    await expect(tabs.nth(1)).toHaveAttribute('aria-selected', 'true', { timeout: 10_000 });
    await page.waitForTimeout(350);

    // ── 触控板横滑：一次手势只翻一页 ──
    await pager.hover();
    await page.mouse.wheel(120, 0);
    await expect(tabs.nth(2)).toHaveAttribute('aria-selected', 'true', { timeout: 10_000 });
    await page.waitForTimeout(350);

    // ── 键盘 Home 回第一项 ──
    await panel.getByRole('tablist').press('Home');
    await expect(tabs.nth(0)).toHaveAttribute('aria-selected', 'true', { timeout: 10_000 });
  });

  test('滚动后分类条粘在顶部，页头位移并淡出（视差）', async ({ page }, testInfo) => {
    test.setTimeout(180_000);
    // 用矮视口 + 内容最多的「个股」段，保证一定滚得动：视差/粘滞要的是几何，
    // 不是某个高度下的版式。涨停池来自 push2ex（与 push2 的横截面数据不同源）。
    await page.setViewportSize({ width: 1440, height: 520 });
    const panel = await openMarket(page);
    const aShare = await openMarketTab(page, 'a-share');
    await aShare.locator('[data-segment="stocks"]').click();
    await expect(aShare.locator('.dsh-invest-market-limit-up-row').first()).toBeVisible({ timeout: 90_000 });
    await expect.poll(
      () => panel.evaluate((element) => element.scrollHeight - element.clientHeight),
      { timeout: 20_000 },
    ).toBeGreaterThan(100);
    await panel.evaluate((element) => {
      element.scrollTop = Math.min(element.scrollHeight - element.clientHeight, 240);
      element.dispatchEvent(new Event('scroll', { bubbles: true }));
    });
    await page.waitForTimeout(350);
    const geometry = await panel.evaluate((element) => {
      const stick = element.querySelector('.dsh-invest-market-stick');
      const hero = element.querySelector('.dsh-invest-market-hero-inner');
      if (stick === null || hero === null) return null;
      const rootBox = element.getBoundingClientRect();
      const stickBox = stick.getBoundingClientRect();
      const style = getComputedStyle(hero);
      return {
        scrolled: element.getAttribute('data-scrolled'),
        offset: stickBox.top - rootBox.top,
        transform: style.transform,
        opacity: Number(style.opacity),
        scrollTop: element.scrollTop,
      };
    });
    expect(geometry).not.toBeNull();
    expect(geometry!.scrollTop).toBeGreaterThan(100);
    expect(geometry!.scrolled).toBe('true');
    // 分类条粘在顶部（允许 1px 亚像素差）。
    expect(Math.abs(geometry!.offset)).toBeLessThanOrEqual(1);
    // 页头按滚动距离位移，并且已经淡出到看不见。
    expect(geometry!.transform).not.toBe('none');
    expect(geometry!.opacity).toBeLessThan(0.2);
    await page.screenshot({ path: testInfo.outputPath('market-scrolled.png') });
  });
});

test.describe('US-17b 其余分类与缺口', () => {
  test('港股 / 美股 / 期货 / 黄金：每条分类都有自己的报价板', async ({ page }, testInfo) => {
    test.setTimeout(240_000);
    await openMarket(page);

    const cases = [
      ['hk', /恒生|Hang Seng/, /蓝筹|Blue chips/, 'market-hk.png'],
      ['us', /道琼斯|Dow Jones/, /科技龙头|Mega caps/, 'market-us.png'],
      ['futures', /沪金|Shanghai gold/, /外盘|Overseas futures/, 'market-futures.png'],
      ['gold', /伦敦金|London gold/, /现货|Spot/, 'market-gold.png'],
    ] as const;
    for (const [id, text, group, shot] of cases) {
      const tab = await openMarketTab(page, id);
      await expect(tab).toContainText(text, { timeout: 60_000 });
      await expect(tab).toContainText(group, { timeout: 20_000 });
      if (!await waitForRows(page, tab)) test.skip(true, `${id} 的上游暂时不可达`);
      await expect(tab.locator('.dsh-invest-market-loading')).toHaveCount(0, { timeout: 90_000 });
      await page.screenshot({ path: testInfo.outputPath(shot), fullPage: true });
    }
  });

  test('ETF / 可转债 / 加密货币：榜单各有真实行与数据源说明', async ({ page }, testInfo) => {
    test.setTimeout(240_000);
    await openMarket(page);

    const etf = await openMarketTab(page, 'etf');
    if (!await waitForRows(page, etf)) test.skip(true, '东财 ETF 榜单上游暂时不可达');
    await expect(etf).toContainText(/成交额|turnover/, { timeout: 20_000 });
    await page.screenshot({ path: testInfo.outputPath('market-etf.png'), fullPage: true });

    const convertible = await openMarketTab(page, 'convertible');
    if (!await waitForRows(page, convertible)) test.skip(true, '新浪可转债榜单上游暂时不可达');
    await expect(convertible).toContainText(/可转债|Convertible bonds/, { timeout: 20_000 });
    await page.screenshot({ path: testInfo.outputPath('market-convertible.png'), fullPage: true });

    const crypto = await openMarketTab(page, 'crypto');
    if (!await waitForRows(page, crypto)) test.skip(true, 'CoinGecko 市值榜上游暂时不可达');
    await expect(crypto).toContainText(/CoinGecko/, { timeout: 20_000 });
    await expect(crypto.locator('.dsh-invest-market-loading')).toHaveCount(0, { timeout: 60_000 });
    await page.screenshot({ path: testInfo.outputPath('market-crypto.png'), fullPage: true });
  });

  test('全部分类：九行索引、覆盖度徽标，点一行切过去', async ({ page }, testInfo) => {
    test.setTimeout(180_000);
    await openMarket(page);
    const all = await openMarketTab(page, 'all');

    await expect(all.locator('.dsh-invest-market-category-row')).toHaveCount(9, { timeout: 20_000 });
    await expect(all.locator('.dsh-invest-market-category-badge.is-full').first()).toBeVisible();
    await expect(all.locator('.dsh-invest-market-category-badge.is-partial').first()).toBeVisible();
    await page.screenshot({ path: testInfo.outputPath('market-all.png'), fullPage: true });

    await all.locator('.dsh-invest-market-category-row[data-category="a-share"]').click();
    await expect(marketTab(page, 'a-share')).toHaveAttribute('aria-selected', 'true', { timeout: 10_000 });
    await expect(marketPanel(page, 'a-share').locator('section[data-section="indices"]')).toBeVisible();
  });
});

test.describe('US-17c 详情与重开', () => {
  test('A 股点指数卡进详情：面板内整页，返回仍停在 A 股', async ({ page }, testInfo) => {
    test.setTimeout(180_000);
    await openMarket(page);
    const aShare = await openMarketTab(page, 'a-share');
    await expect(aShare.locator('.dsh-invest-market-index-price').first()).toContainText(/\d/, { timeout: 90_000 });

    const card = aShare.locator('.dsh-invest-market-index.is-clickable').first();
    await expect(card).toBeVisible({ timeout: 20_000 });
    await card.click();

    // 详情是面板里的整页（核心页面栈），不是盖住整个应用的窗口级浮层。
    await expect(page.locator('.dsh-invest-page-stack')).toBeVisible({ timeout: 20_000 });
    await expect(page.locator('.dsh-invest-instrument-overlay')).toHaveCount(0);
    const price = page.getByTestId('instrument-detail-price').last();
    await expect(price).not.toHaveText('—', { timeout: 20_000 });
    await page.screenshot({ path: testInfo.outputPath('market-index-detail.png'), fullPage: true });

    // 返回：页面栈弹出，回到 A 股 tab（不是被重置回全球）。
    await page.getByTestId('instrument-detail-back').last().click();
    await expect(page.locator('.dsh-invest-page-stack')).toHaveCount(0, { timeout: 20_000 });
    await expect(marketTab(page, 'a-share')).toHaveAttribute('aria-selected', 'true', { timeout: 20_000 });
    await expect(aShare.locator('section[data-section="indices"]')).toBeVisible({ timeout: 20_000 });
  });

  test('整页刷新后再开 A 股：第一帧先画缓存，不闪骨架', async ({ page }, testInfo) => {
    test.setTimeout(240_000);
    const panel = await openMarket(page);
    await openMarketTab(page, 'a-share');
    await expect(panel.locator('.dsh-invest-market-index-price').first()).toContainText(/\d/, { timeout: 90_000 });
    // 同步镜像真的落了盘（浏览器层），宿主 SQLite 那一层由更早的用例覆盖。
    await expect.poll(async () => page.evaluate(
      () => localStorage.getItem('dsh-invest-market:datasets:v1') ?? '',
    ), { timeout: 20_000 }).toContain('tencent:index-quotes');

    await page.reload();
    await openMarket(page);
    const again = await openMarketTab(page, 'a-share');
    await expect(again.locator('.dsh-invest-market-loading')).toHaveCount(0, { timeout: 5_000 });
    await expect(again.locator('.dsh-invest-market-index-price').first()).toContainText(/\d/, { timeout: 5_000 });
    await page.screenshot({ path: testInfo.outputPath('market-reload.png'), fullPage: true });
  });

  test('指数卡 → 相关 ETF tab（需要 LIXINGER_TOKEN）', async ({ page }, testInfo) => {
    test.skip((process.env.LIXINGER_TOKEN ?? '') === '', '没有 LIXINGER_TOKEN，跳过相关 ETF 故事');
    test.setTimeout(180_000);
    await openMarket(page);
    const aShare = await openMarketTab(page, 'a-share');
    await expect(aShare.locator('.dsh-invest-market-index-price').first()).toContainText(/\d/, { timeout: 90_000 });
    await aShare.locator('.dsh-invest-market-index.is-clickable').first().click();

    const tab = page.locator('[data-testid="instrument-detail-tab-market:related-etfs"]').last();
    await expect(tab).toBeVisible({ timeout: 20_000 });
    await tab.click();
    const body = page.getByTestId('market-related-etfs').last();
    await expect(body).toBeVisible({ timeout: 20_000 });
    await expect(body).toContainText(/ETF|暂无数据|No data|加载失败|Failed to load/, { timeout: 30_000 });
    await page.screenshot({ path: testInfo.outputPath('market-related-etfs.png'), fullPage: true });
  });
});

test.describe('US-17d 深色与窄栏', () => {
  test('深色主题下全球页与 A 股页都还分得清', async ({ page }, testInfo) => {
    test.setTimeout(180_000);
    await page.emulateMedia({ colorScheme: 'dark' });
    const panel = await openMarket(page);
    await expect(panel.locator('section[data-section="global-indices"] .dsh-invest-market-quote-region')).toHaveCount(3, { timeout: 20_000 });
    await expect(panel.locator('section[data-section="global-indices"] .dsh-invest-market-quote-price').first()).toContainText(/\d/, { timeout: 90_000 });
    await expect(panel.locator('.dsh-invest-market-loading')).toHaveCount(0, { timeout: 90_000 });
    await page.screenshot({ path: testInfo.outputPath('market-dark-global.png'), fullPage: true });

    const aShare = await openMarketTab(page, 'a-share');
    await expect(aShare.locator('.dsh-invest-market-index-price').first()).toContainText(/\d/, { timeout: 90_000 });
    await page.screenshot({ path: testInfo.outputPath('market-dark-a-share.png'), fullPage: true });
    await aShare.locator('section[data-section="pulse"]').scrollIntoViewIfNeeded();
    await page.screenshot({ path: testInfo.outputPath('market-dark-pulse.png'), fullPage: true });
  });

  test('窄栏（720px、390px）：分类条可横滑，刷新按钮在视口内', async ({ page }, testInfo) => {
    test.setTimeout(240_000);
    for (const [width, name] of [[720, 'narrow'], [390, 'phone']] as const) {
      await page.setViewportSize({ width, height: 900 });
      const panel = await openMarket(page);
      const tabs = panel.getByRole('tab');
      await expect(tabs).toHaveCount(10, { timeout: 20_000 });
      // 分类条自己横向滚动，而不是把页面撑宽（720px 时十项刚好放得下）。
      const strip = panel.locator('.dsh-invest-market-stick');
      const overflow = await strip.evaluate((element) => element.scrollWidth > element.clientWidth);
      if (width <= 390) expect(overflow).toBe(true);
      expect(await panel.evaluate((element) => element.scrollWidth <= element.clientWidth + 1)).toBe(true);
      const refresh = panel.getByRole('button', { name: /刷新|Refresh/ });
      await expect(refresh).toBeVisible();
      await expect(refresh).toBeInViewport();
      await expect(panel.locator('.dsh-invest-market-loading')).toHaveCount(0, { timeout: 90_000 });
      await page.screenshot({ path: testInfo.outputPath(`market-${name}.png`), fullPage: true });
    }
  });
});
