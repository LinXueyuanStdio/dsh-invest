import { expect, test, type Page } from '@playwright/test';
import { waitForSceneSnapshot, routeDataset } from '../../support/dataset-fixture.ts';
import { expectFits, fullscreen, phone, scrollToPage } from '../../support/viewport.ts';
import { openDiscover, openNews } from '../../support/home.ts';

async function newsFrames(page: Page) {
  await routeDataset(page, (id, params) => {
    if (id === 'market:flash') return { items: [
      { id: 'open', title: '交易所发布开市安排', summary: '本周一正常开市，交易时段保持不变。', time: '2026-11-30 09:30' },
    ] };
    if (id === 'market:headlines') return { items: [
      { id: 'lead', title: '本周市场要闻', summary: '交易日历更新', time: '2026-11-30 09:00' },
    ] };
    for (const [key, code] of [['coindesk', 'CoinDesk'], ['theblock', 'The Block']]) {
      if (id === 'home:crypto-news:' + key) return { rows: [{ name: key + ' market update', code, url: 'https://example.org/' + key }] };
    }
    if (id === 'market:news-by-category') {
      if (params.channel === 'hk') return { rows: [{ name: '港股开市', cursor: 'hk-1', published: 1796002200000 }] };
      if (params.channel !== 'a-share') return { rows: [] };
      if (params.before !== undefined) return { rows: params.before === 'a-20' ? [{ name: '前一交易日收盘' }] : [] };
      return { rows: Array.from({ length: 20 }, (_, i) => ({ name: '交易快讯 ' + (i + 1), cursor: 'a-' + (i + 1) })) };
    }
    if (id === 'market:flash-refresh') return { rows: params.channel === 'hk' && params.cursor === 'hk-1'
      && params.published === 1796002200000 ? [{ name: '港股午间更新', published: 1796011200000 }] : [] };
  });
}

test('分类快讯滚动到下一页，切换频道后只刷新当前游标', { tag: '@ui' }, async ({ page }, info) => {
  await newsFrames(page);
  const news = await openNews(page);
  await news.locator('[data-news-section="headlines"]').click();
  const feed = news.locator('[data-news-feed="headlines"]');
  await expect(feed.getByText('交易快讯 1', { exact: true })).toBeVisible();
  await scrollToPage(feed.locator('.dsh-invest-home-news-more'), feed.getByText('前一交易日收盘'));
  await expect(feed.locator('li')).toHaveCount(21);
  await news.locator('[data-news-channel="hk"]').click();
  await expect(feed.getByText('港股开市')).toBeVisible();
  await expect(feed.getByText('前一交易日收盘')).toHaveCount(0);
  await feed.getByRole('button', { name: /^(刷新|Refresh)$/ }).click();
  await expect(feed.locator('li').first()).toContainText('港股午间更新');
  await feed.screenshot({ path: info.outputPath('news-refresh.png') });
});

test('首页快讯重开保留旧帧和原时间，收到新帧后移除旧值提示', { tag: '@ui' }, async ({ page }, info) => {
  const old = '交易所公布本周交易安排';
  const fresh = '交易所更新本周交易安排';
  const wire = (title: string) => ({ items: [{ id: 'notice', title, summary: '', time: '2026-11-30 09:30' }] });
  let replay = false;
  const held = Promise.withResolvers<void>();
  await routeDataset(page, (id) => {
    // 首页很短时哨兵会立刻把 limit 从 20 加到 40/60…；这些页也必须由替身回答，
    // 否则请求落到真实上游，一次失败就把快讯打成 error。
    if (id === 'market:flash') {
      return replay ? held.promise.then(() => wire(fresh)) : wire(old);
    }
  });
  const first = (await openDiscover(page)).locator('.dsh-invest-home-feed');
  await expect(first).toContainText(old);
  const { asOf } = await waitForSceneSnapshot(page, 'market:flash', {
    data: { items: [{ title: old }] },
  }, { limit: 20 });

  replay = true;
  await page.goto('about:blank');
  const feed = (await openDiscover(page)).locator('.dsh-invest-home-feed');
  await expect(feed).toHaveAttribute('data-feed-status', 'stale');
  await expect(feed).toContainText(old);
  const status = feed.getByRole('status').filter({ hasText: /显示上次快讯|Showing previous updates/ });
  await expect(status).toBeVisible();
  await expect(status.locator('time')).toHaveAttribute('datetime', new Date(asOf).toISOString());
  await expect(status.getByRole('button', { name: /重试|Retry/ })).toBeVisible();
  await feed.screenshot({ path: info.outputPath('flash-replay.png') });
  held.resolve();
  await expect(feed).toHaveAttribute('data-feed-status', 'ready');
  await expect(feed).toContainText(fresh);
  await expect(feed).not.toContainText(old);
  await expect(status).toHaveCount(0);
  await feed.screenshot({ path: info.outputPath('flash-recovered.png') });
});

test('首页资讯加密频道合并两个来源，窄屏可按来源搜索', { tag: '@ui' }, async ({ page }, info) => {
  await newsFrames(page);
  const news = await openNews(page);
  await news.locator('[data-news-section="headlines"]').click();
  await news.locator('[data-news-channel="crypto"]').click();
  const feed = news.locator('[data-news-feed="headlines"]');
  const search = news.getByRole('searchbox');
  await fullscreen(page);
  await expect(news.locator('[data-news-feed="lead"]')).toBeVisible();
  await expect(feed.locator('li').first()).toBeVisible();
  await page.screenshot({ path: info.outputPath('news-crypto-wide.png'), animations: 'disabled' });
  await page.setViewportSize(phone);
  await expect(news.locator('[data-news-feed="lead"]')).toBeHidden();
  for (const publisher of ['CoinDesk', 'The Block']) {
    await search.fill(publisher);
    await expect(feed.getByText(publisher, { exact: true }).first()).toBeVisible();
    await expect(feed.locator('li a').first()).toHaveAttribute('href', /^https:\/\//);
    await search.clear();
  }
  await expect(news.locator('[data-news-channel="crypto"]')).toBeVisible();
  await expectFits(news);
  await page.screenshot({ path: info.outputPath('news-crypto.png'), animations: 'disabled' });
});

test('首页资讯随面板切换单双栏，搜索和摘要在窄屏仍可用', { tag: '@ui' }, async ({ page }, info) => {
  await newsFrames(page);
  const news = await openNews(page);
  const wire = news.locator('[data-news-feed="wire"]');
  const lead = news.locator('[data-news-feed="lead"]');
  await expect(wire.locator('li').first()).toBeVisible();
  await fullscreen(page);
  await expect(lead.locator('li').first()).toBeVisible();
  await expect.poll(async () => (await lead.boundingBox())!.x > (await wire.boundingBox())!.x).toBe(true);
  const rail = page.locator('.dsh-invest-nav-item[data-nav-id="home"]').first();
  // Move through the app's reveal zone first. The hidden rail is outside the viewport.
  const app = page.locator('.dsh-invest-app').filter({ has: page.getByTestId('home-news') }).first();
  await expect.poll(async () => (await app.boundingBox())!.x).toBeLessThan(5);
  const box = (await app.boundingBox())!;
  await page.mouse.move(box.x + 2, box.y + box.height / 2);
  await expect(app).toHaveAttribute('data-nav-revealed', 'true');
  await rail.hover({ timeout: 5000 });
  await expect.poll(async () => {
    const nav = await rail.boundingBox();
    return nav && (await wire.boundingBox())!.x >= nav.x + nav.width;
  }).toBe(true);
  await page.screenshot({ path: info.outputPath('news-wide.png') });

  await page.mouse.move(260, 300);
  await page.setViewportSize(phone);
  await expect(lead).toBeHidden();
  await expect.poll(() => news.evaluate(el => el.getBoundingClientRect().left >= 0 && el.getBoundingClientRect().right <= innerWidth)).toBe(true);
  const field = news.locator('input[type="search"]');
  await field.fill('no-match-test-5843');
  await expect(wire.locator('li')).toHaveCount(0);
  await field.clear();
  await expect(wire.locator('li').first()).toBeVisible();
  await expectFits(news);
  const summary = wire.locator('.dsh-invest-home-news-summary').first();
  await expect(summary).toBeVisible();
  await expect(wire.locator('details')).toHaveCount(0);
  expect(await summary.evaluate(el => {
    const title = el.closest('li')!.querySelector('.dsh-invest-home-news-title')!;
    const main = getComputedStyle(title);
    const sub = getComputedStyle(el);
    return parseFloat(main.fontSize) > parseFloat(sub.fontSize)
      && Number(main.fontWeight) > Number(sub.fontWeight) && main.color !== sub.color
      && el.scrollHeight <= el.clientHeight + 1;
  })).toBe(true);
  // The host's sidebar animates out over the left edge after the viewport changes.
  await expect.poll(() => news.evaluate(el => {
    const box = el.getBoundingClientRect();
    return el.contains(document.elementFromPoint(box.left + 3, box.top + 24));
  })).toBe(true);
  await page.screenshot({ path: info.outputPath('news-narrow.png'), animations: 'disabled' });
  await page.emulateMedia({ colorScheme: 'dark' });
  await news.locator('[data-news-section="lead"]').click();
  await expect(lead.locator('li').first()).toBeVisible();
  await page.screenshot({ path: info.outputPath('news-dark.png') });
});
