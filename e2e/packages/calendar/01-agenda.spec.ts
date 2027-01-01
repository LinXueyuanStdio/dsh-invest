import { expect, test } from '@playwright/test';
import { readSceneSnapshot, routeDataset } from '../../support/dataset-fixture.ts';
import { openDiscover, openHome } from '../../support/home.ts';

function date(offset: number) {
  return new Date(Date.now() + 28_800_000 + offset * 86_400_000).toISOString().slice(0, 10);
}

test('日历重开从 IndexedDB 恢复旧值，首帧到达后替换', async ({ page }, testInfo) => {
  const today = date(0);
  const macro = (event: string) => ({ rows: [{ date: today, time: '09:30', country: '中国', event }] });
  const old = '制造业采购经理指数初值';
  const fresh = '制造业采购经理指数终值';
  let replay = false;
  const held = Promise.withResolvers<void>();
  await routeDataset(page, (id, params) => {
    if (id === 'calendar:macro' && params.from === today) {
      return replay ? held.promise.then(() => macro(fresh)) : macro(old);
    }
    if (id.startsWith('calendar:')) return { rows: [] };
  });
  const open = async () => {
    const home = await openHome(page);
    await home.getByRole('tab', { name: /日历|Calendar/ }).click();
    return home.locator('.dsh-invest-calendar');
  };
  const first = await open();
  await expect(first.getByText(old)).toBeVisible();
  const savedTitle = async () => {
    const snapshot = await readSceneSnapshot<{ rows: { event: string }[] }>(page, 'calendar:macro', { from: today });
    return snapshot?.data.rows[0]?.event;
  };
  await expect.poll(savedTitle).toBe(old);

  // 销毁页面内存，同时扣住下一次订阅的上游帧，排除内存命中和宿主回放。
  replay = true;
  await page.goto('about:blank');
  const second = await open();
  /*
   * 重开时每个分类都会先从 IndexedDB 恢复。场景选源后旧数据状态挂在来源标题的
   * 状态位(旧数据 / Stale),不再是日历正文里的提示条;这里只按被扣住首帧的
   * 财经分类定位,别把其它分类刚恢复的状态也匹配进来。
   */
  const stale = second.locator('[data-source-scene="calendar:macro"] .dsh-invest-home-card-status');
  await expect(second.getByText(old)).toBeVisible();
  await expect(stale).toHaveCount(1);
  await expect(stale).toContainText(/旧数据|Stale/);
  await second.screenshot({ path: testInfo.outputPath('calendar-replay.png') });
  held.resolve();
  await expect(second.getByText(fresh)).toBeVisible();
  await expect(second.getByText(old)).toHaveCount(0);
  await expect(stale).toHaveCount(0);
  await expect.poll(savedTitle).toBe(fresh);
  await second.screenshot({ path: testInfo.outputPath('calendar-recovered.png') });
});

test('首页日历前后翻周、月历选日与组合筛选', async ({ page }, testInfo) => {
  await routeDataset(page, id => {
    if (id === 'calendar:ipo') return { rows: [
      { name: '新禾科技', ticker: '688001', applyDate: date(0), ballotDate: date(2), board: '科创板', issuePrice: 16.8 },
    ] };
    if (id === 'calendar:hk-ipo') return { rows: [
      { name: '海洋科技', issueCode: 'HK6157', closeDate: date(1), listingDate: date(4), price: '3.92–5.07' },
    ] };
    if (id === 'calendar:fund') return { rows: [
      { code: '025480.OF', startDate: date(2), endDate: date(9) },
    ] };
    if (id === 'calendar:lockup') return { rows: [
      { name: '远山股份', ticker: '600001', date: date(1), shares: 13050000, ratioPct: 4.72, marketCap: 249000000 },
    ] };
    if (id === 'calendar:macro') return { rows: [
      { date: date(0), time: '09:30', country: '中国', event: '制造业采购经理指数', importance: 4, forecast: '50.2', previous: '49.9' },
      { date: date(1), time: '21:30', country: 'US', event: 'Core personal consumption expenditures price index, year over year', previous: '2.8%' },
    ] };
  });
  const home = await openHome(page);
  await expect(home.locator('.dsh-invest-home-tab').nth(5)).toHaveText(/日历|Calendar/);
  await home.getByRole('tab', { name: /日历|Calendar/ }).click();
  const calendar = home.locator('.dsh-invest-calendar');
  const dates = calendar.locator('.dsh-invest-cal-days button');
  await expect(dates).toHaveCount(7);
  await expect(calendar.locator('.dsh-invest-cal-row')).toHaveCount(8);
  await page.screenshot({ path: testInfo.outputPath('calendar-light.png') });
  await page.evaluate(() => document.body.setAttribute('data-ds-dark-theme', ''));
  await page.setViewportSize({ width: 1024, height: 900 });
  await expect.poll(() => calendar.evaluate(el => el.clientWidth)).toBeLessThan(550);
  expect(await calendar.evaluate(el => el.scrollWidth - el.clientWidth)).toBeLessThanOrEqual(1);
  await page.screenshot({ path: testInfo.outputPath('calendar-dark.png') });
  await calendar.getByRole('button', { name: /下一周|Next week/ }).click();
  await expect(dates.first()).toHaveAttribute('aria-label', new RegExp(date(7)));
  await expect(calendar.locator('li')).toHaveCount(1);
  await calendar.getByRole('button', { name: /上一周|Previous week/ }).click();
  await expect(dates.first()).toHaveAttribute('aria-label', new RegExp(date(0)));
  await calendar.getByRole('button', { name: /展开月历|Show month/ }).click();
  const month = calendar.locator('.dsh-invest-cal-month');
  await expect(month).toBeVisible();
  await page.screenshot({ path: testInfo.outputPath('calendar-month.png') });
  expect(await calendar.evaluate(el => el.scrollWidth - el.clientWidth)).toBeLessThanOrEqual(1);
  await calendar.getByRole('button', { name: /下个月|Next month/ }).click();
  const selected = month.locator('button:not([data-outside])').nth(14);
  const day = await selected.getAttribute('aria-label');
  await selected.click();
  await expect(month).toHaveCount(0);
  await expect(calendar.locator('.dsh-invest-cal-days [aria-pressed=true]')).toHaveAttribute('aria-label', new RegExp(day!));
  await calendar.locator('.dsh-invest-cal-today').click();
  await dates.nth(1).click();
  await expect(dates.nth(1)).toHaveAttribute('aria-pressed', 'true');
  await calendar.getByRole('button', { name: /^(解禁|Lock-ups)$/ }).click();
  await expect(calendar.locator('li')).toHaveCount(1);
  await expect(calendar.locator('li:not([data-kind="lockup"])')).toHaveCount(0);
  await calendar.getByRole('button', { name: /整周|Full week/ }).click();
  await expect(dates.nth(1)).toHaveAttribute('aria-pressed', 'false');
  await calendar.getByRole('searchbox').fill('ZZZ_NO_SUCH_STOCK');
  await expect(calendar.locator('li')).toHaveCount(0);
  await calendar.getByRole('button', { name: /清除筛选|Clear filters/ }).click();
  await expect(calendar.locator('li')).toHaveCount(8);
  await calendar.getByRole('button', { name: /远山股份/ }).click();
  await expect(page.locator('[data-dsh-invest-page-stack]')).toBeVisible();
  await page.keyboard.press('Escape');
  await expect(page.locator('[data-dsh-invest-page-stack]')).toHaveCount(0);
  await expect(calendar).toBeVisible();
});

test('发现卡片按分类压入日历，退栈回到发现', async ({ page }, testInfo) => {
  await routeDataset(page, (id, params) => {
    // 卡片自己的数据场景都钉住，用例只验证压栈分类，不依赖 THS 凭据或线上行情。
    if (id === 'home:calendar' || id === 'home:lockup' || id === 'home:ipo-calendar') return { rows: [] };
    if (id === 'home:ipo') return { rows: [{ name: '待上市新股', code: '688001', listing: date(2) }] };
    if (id === 'calendar:lockup' && params.days === 90) return { rows: [
      { name: '近期解禁', ticker: '600001', date: date(1) },
      { name: '远期解禁', ticker: '600002', date: date(90) },
    ] };
    if (id.startsWith('calendar:')) return { rows: [] };
  });
  const home = await openDiscover(page);
  const stack = page.locator('[data-dsh-invest-page-stack]');
  for (const [local, category] of [
    ['calendar', 'macro'], ['ipo-calendar', 'ipo'], ['lockup', 'lockup'], ['ipo', 'ipo'],
  ]) {
    const card = home.locator(`.dsh-invest-home-masonry-item[data-card-local="${local}"]`);
    await card.locator('.dsh-invest-home-card-title').click({ timeout: 15_000 });
    await expect(stack.locator(`.dsh-invest-calendar [data-category="${category}"]`)).toHaveAttribute('aria-pressed', 'true');
    if (category === 'lockup') {
      const all = stack.getByRole('button', { name: /未来 90 天|Next 90 days/ });
      await expect(all).toHaveAttribute('aria-pressed', 'true');
      await expect(stack.getByText('远期解禁')).toBeVisible();
      await page.screenshot({ path: testInfo.outputPath('lockup-90-days.png') });
      await stack.getByRole('button', { name: /整周|Full week/ }).click();
      await expect(stack.getByText('远期解禁')).toHaveCount(0);
      await all.click();
      await expect(stack.getByText('远期解禁')).toBeVisible();
    }
    await stack.locator('.dsh-invest-page-back').click();
    await expect(stack).toHaveCount(0);
    await expect(home.locator('.dsh-invest-home-discover')).toBeVisible();
  }
});
