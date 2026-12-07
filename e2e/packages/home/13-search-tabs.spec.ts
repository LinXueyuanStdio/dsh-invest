/**
 * 用户故事：宽屏 symbol search 的市场分类按标的地区拆开。
 *
 * 分类里不再有「港美股」这种跨市场席，也没有「股票」这种兜底席：
 * 港股 tab 下推的源子集只含港股源（长桥这类同时有美股行的源按标的地区筛），
 * A 股源（`tencent`）不在里面。
 */
import { expect, test } from '@playwright/test';
import { openDiscover } from '../../support/home.ts';
import { shot } from '../../support/shot.ts';

test('US-14 symbol search 的市场分类：港股/美股各一席，没有港美股与股票兜底', async ({ page }, testInfo) => {
  test.setTimeout(180_000);
  const root = await openDiscover(page);

  await root.getByRole('button', { name: /^搜索$|^Search$/ }).click();
  const dialog = page.locator('.dsh-invest-watchlist-adddialog');
  await expect(dialog).toBeVisible({ timeout: 15_000 });

  const tabs = dialog.locator('.dsh-invest-watchlist-add-tab');
  const cnTab = tabs.filter({ hasText: /^A股$|^A-shares$/ });
  const hkTab = tabs.filter({ hasText: /^港股$|^HK stocks$/ });
  const usTab = tabs.filter({ hasText: /^美股$|^US stocks$/ });
  const commoditiesTab = tabs.filter({ hasText: /^大宗商品$|^Commodities$/ });
  await expect(cnTab).toHaveCount(1, { timeout: 30_000 });
  await expect(hkTab).toHaveCount(1);
  await expect(usTab).toHaveCount(1);
  await expect(commoditiesTab).toHaveCount(1);
  await expect(tabs.filter({ hasText: /^港美股$|^HK\/US stocks$/ })).toHaveCount(0);
  await expect(tabs.filter({ hasText: /^股票$|^Stocks$/ })).toHaveCount(0);
  await shot(page, testInfo, 'search-tabs-split');

  const scoped = page.waitForRequest((request) => request.url().includes('/dsh-invest/catalog/search')
    && request.url().includes('venues='), { timeout: 30_000 });
  await hkTab.click();
  const venues = (new URL((await scoped).url()).searchParams.get('venues') ?? '').split(',');
  // 港股源在，A 股源（同插件的另一个 venue）不在：分类是下推到源子集的，不只是已加载行的过滤。
  expect(venues).toContain('tencent.hk');
  expect(venues).not.toContain('tencent');
  expect(venues).not.toContain('tdx');
  await shot(page, testInfo, 'search-tabs-hk');

  // 新浪期货一个源里既有股指/国债也有商品：分类按行拆，两边都下推它。
  const commodityScoped = page.waitForRequest((request) => request.url().includes('/dsh-invest/catalog/search')
    && request.url().includes('venues='), { timeout: 30_000 });
  await commoditiesTab.click();
  const commodityVenues = (new URL((await commodityScoped).url()).searchParams.get('venues') ?? '').split(',');
  expect(commodityVenues).toContain('sina.futures');
  await shot(page, testInfo, 'search-tabs-commodities');
});
