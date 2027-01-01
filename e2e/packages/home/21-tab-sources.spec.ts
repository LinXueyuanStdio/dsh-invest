import { expect, test, type Locator } from '@playwright/test';
import { routeDataset } from '../../support/dataset-fixture.ts';
import { openRanking } from '../../support/home.ts';

test.use({ hasTouch: true });

test('首页标签选源按子榜、资讯分栏和日历事件独立切换', async ({ page }, info) => {
  test.setTimeout(105_000);
  const rankingScene = 'home:ranking:eastmoney.a-share-losers';
  const today = new Date(Date.now() + 8 * 3600_000).toISOString().slice(0, 10);
  await routeDataset(page, id => {
    if (id === rankingScene) return { losers: [{ ticker: '600001', name: '远山股份', price: 20, changePct: -2 }] };
    if (id.startsWith('home:crypto-news:')) return { rows: [{ name: id, published: 1 }] };
    if (id === 'market:flash') return { items: [{ id: '1', title: '市场快讯', time: '2026-12-31 14:30', summary: '盘后数据' }] };
    if (id === 'market:headlines') return { rows: [{ name: '市场要闻' }] };
    if (id === 'calendar:macro') return { rows: [{ date: today, event: '采购经理指数', time: '09:30' }] };
    if (id === 'calendar:lockup' || id === 'calendar:ipo') return { rows: [] };
  }, {
    'home:crypto-news:coindesk': 'coindesk:headlines', 'home:crypto-news:theblock': 'theblock:headlines',
    [rankingScene]: 'eastmoney:a-share-movers', 'market:flash': 'eastmoney:flash', 'market:headlines': 'sina:news-roll',
    'calendar:macro': 'eastmoney:calendar', 'calendar:lockup': 'sina:lockup', 'calendar:ipo': 'eastmoney:ipo-calendar',
  });
  const { root, ranking } = await openRanking(page);
  await page.locator('[data-sidebar-right-mode="fullscreen"]').first().click();
  const badge = (scene: string) => (scene.startsWith('market:') ? root.getByTestId('home-news') : root)
    .locator('button[data-scene="' + scene + '"]:visible');
  const change = async (scene: string, option: RegExp, source: string, query: Record<string, unknown>, context?: Locator) => {
    const path = '/scenes/' + encodeURIComponent(scene);
    const choices = page.waitForRequest(req => req.url().endsWith(path + '/choices'));
    if (context) await context.click({ button: 'right' });
    else await badge(scene).click();
    expect((await choices).postDataJSON()).toMatchObject({ queries: [query] });
    const auto = page.getByRole('menuitem', { name: /自动选择|Automatic/ });
    await expect(auto).toBeVisible();
    const pin = () => page.waitForResponse(r => r.url().endsWith(path + '/pin') && r.ok());
    const [saved] = await Promise.all([pin(), page.getByRole('menuitem', { name: option }).click()]);
    expect(saved.request().postDataJSON()).toEqual({ source });
    await expect(auto).toBeHidden();
    await badge(scene).click();
    const [cleared] = await Promise.all([pin(), auto.click()]);
    expect(cleared.request().postDataJSON()).toEqual({ source: null });
    await expect(auto).toBeHidden();
  };
  await ranking.getByRole('button', { name: /^(跌幅|Losers)$/ }).click();
  await expect(badge(rankingScene)).toHaveText(/东方财富|Eastmoney/i);
  await expect(ranking.locator('.dsh-invest-home-ranking-foot:visible')).toHaveCount(0);
  await page.screenshot({ path: info.outputPath('ranking-sources.png') });
  await change(rankingScene, /新浪财经|Sina Finance/, 'sina:a-share-losers', { limit: 100 });
  await root.getByRole('tab', { name: /^(资讯|News)$/ }).click();
  await expect(badge('market:flash')).toHaveText(/东方财富|Eastmoney/i);
  await expect(badge('market:headlines')).toHaveText(/新浪财经|Sina Finance/);
  await expect(root.locator('[data-news-feed] header small:visible')).toHaveCount(0);
  await page.screenshot({ path: info.outputPath('news-sources.png') });
  await change('market:flash', /新浪财经|Sina Finance/, 'sina:news-roll', { limit: 50 },
    root.locator('[data-news-feed="wire"] h3'));
  await root.getByRole('tab', { name: /^(日历|Calendar)$/ }).click();
  await expect(badge('calendar:macro')).toHaveText(/华尔街见闻|Wallstreetcn/i);
  await expect(badge('calendar:lockup')).toHaveText(/新浪财经|Sina Finance/);
  const calendar = root.locator('.dsh-invest-calendar');
  await expect(calendar.locator('.dsh-invest-cal-note').filter({ hasText: /财经|Macro/ })).toHaveCount(0);
  await page.screenshot({ path: info.outputPath('calendar-sources.png') });
  await page.setViewportSize({ width: 390, height: 844 });
  await expect.poll(() => calendar.evaluate(el => {
    const box = el.getBoundingClientRect();
    return el.contains(document.elementFromPoint(box.left + 8, box.top + 24));
  })).toBe(true);
  await expect.poll(() => calendar.evaluate(el => el.scrollWidth - el.clientWidth)).toBeLessThanOrEqual(1);
  await page.screenshot({ path: info.outputPath('calendar-sources-mobile.png'), animations: 'disabled' });
  await calendar.locator('[data-category="lockup"]').tap();
  await expect(badge('calendar:macro')).toHaveCount(0);
  await change('calendar:lockup', /东方财富|Eastmoney/i, 'eastmoney:lockup', { limit: 1000, from: expect.any(String) });
  if (!process.env.HITHINK_FINANCE_API_KEY) {
    await calendar.locator('[data-category="fund"]').tap();
    await expect(badge('calendar:fund')).toHaveText(/未配置|Not configured/, { timeout: 6000 });
    await expect(calendar.locator('.dsh-invest-home-source-setup button')).toHaveText(/同花顺|THS|HiThink/i);
    await page.screenshot({ path: info.outputPath('calendar-key-mobile.png'), animations: 'disabled' });
  }
  await root.getByRole('tab', { name: /^(资讯|News)$/ }).tap();
  await expect(badge('market:flash')).toBeInViewport({ ratio: 1 });
  const news = root.getByTestId('home-news');
  await expect.poll(() => news.evaluate(el => el.getBoundingClientRect().left >= 0)).toBe(true);
  await page.screenshot({ path: info.outputPath('news-sources-mobile.png'), animations: 'disabled' });
  await news.locator('[data-news-section="headlines"]').tap();
  await news.locator('[data-news-channel="crypto"]').tap();
  await expect(badge('home:crypto-news:coindesk')).toHaveText('CoinDesk');
  await expect(badge('home:crypto-news:theblock')).toHaveText('The Block');
  const selected = page.waitForRequest(req => req.url().endsWith('theblock/choices'));
  await badge('home:crypto-news:theblock').tap();
  expect((await selected).postDataJSON()).toEqual({ queries: [{}] });
  await page.keyboard.press('Escape');
  await root.getByRole('tab', { name: /^(热榜|Hot list)$/ }).tap();
  await expect(badge(rankingScene)).toBeInViewport({ ratio: 1 });
  await expect.poll(() => ranking.evaluate(el => el.getBoundingClientRect().left >= 0)).toBe(true);
  await page.screenshot({ path: info.outputPath('ranking-sources-mobile.png'), animations: 'disabled' });
});
