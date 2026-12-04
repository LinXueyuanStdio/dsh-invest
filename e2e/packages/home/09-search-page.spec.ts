/**
 * 窄屏的搜索面:头像与消息之间的搜索输入框打开页面栈的一整页 symbol search。
 *
 * 页面里嵌的是核心通用面板的 `panel` 模式(自选「添加标的」同一份);宽屏弹窗由
 * `01-home` / `02-discover` 覆盖。
 */

import { expect, test } from '@playwright/test';
import { openDiscover } from '../../support/home.ts';

test.use({ viewport: { width: 390, height: 844 }, hasTouch: true });

test('US-1 窄屏搜索:输入框在页头,市场 tab 单行横滑,venue 单选', async ({ page }, testInfo) => {
  const root = await openDiscover(page);

  const trigger = root.getByTestId('home-search-trigger');
  await expect(trigger).toBeVisible();
  await expect(trigger).toContainText(/输入代码或名称|Ticker or name/);
  await expect(trigger).toHaveAccessibleName(/^搜索$|^Search$/);

  // 同一行、夹在头像与消息按钮之间;不是一颗图标。
  const geometry = await page.evaluate(() => {
    const rootNode = document.querySelector('.dsh-invest-home-root');
    const avatar = document.querySelector('.dsh-invest-home-avatar');
    const triggerNode = document.querySelector('[data-testid="home-search-trigger"]');
    const messages = document.querySelector('.dsh-invest-home-icon');
    if (rootNode === null || avatar === null || triggerNode === null || messages === null) return null;
    const a = avatar.getBoundingClientRect();
    const s = triggerNode.getBoundingClientRect();
    const b = messages.getBoundingClientRect();
    return {
      rootWidth: rootNode.getBoundingClientRect().width,
      triggerWidth: s.width,
      avatarRight: a.right,
      triggerLeft: s.left,
      triggerRight: s.right,
      messagesLeft: b.left,
      avatarCenterY: a.top + a.height / 2,
      triggerCenterY: s.top + s.height / 2,
      messagesCenterY: b.top + b.height / 2,
    };
  });
  expect(geometry).not.toBeNull();
  expect(geometry!.triggerLeft).toBeGreaterThanOrEqual(geometry!.avatarRight);
  expect(geometry!.triggerRight).toBeLessThanOrEqual(geometry!.messagesLeft);
  expect(Math.abs(geometry!.triggerCenterY - geometry!.avatarCenterY)).toBeLessThan(3);
  expect(Math.abs(geometry!.triggerCenterY - geometry!.messagesCenterY)).toBeLessThan(3);
  expect(geometry!.triggerWidth).toBeGreaterThan(geometry!.rootWidth * 0.5);
  await expect(trigger).toBeInViewport();
  await page.screenshot({ path: testInfo.outputPath('mobile-home-search-trigger.png') });

  await trigger.click();

  const stack = page.locator('[data-dsh-invest-page-stack]');
  await expect(stack).toBeVisible({ timeout: 15_000 });
  await expect(stack).toHaveAttribute('aria-label', /搜索标的|Search symbol/);
  await expect(stack.getByTestId('home-search-page')).toBeVisible();
  await expect(stack.locator('.dsh-invest-watchlist-adddialog.is-panel')).toBeVisible();
  // 窄屏走页面栈,不是带遮罩的弹窗。
  await expect(page.locator('.dsh-invest-watchlist-add-backdrop')).toHaveCount(0);
  await expect(page.locator('.dsh-invest-watchlist-adddialog[role="dialog"]')).toHaveCount(0);

  const input = stack.locator('[data-testid="batch-input"]');
  await expect(input).toBeVisible();
  // 触屏不自动聚焦输入框(避免弹键盘)。
  await expect(input).not.toBeFocused();

  // 页头就是搜索行:没有独立标题,左侧是返回键。
  await expect(stack.getByText('Search symbol', { exact: true })).toHaveCount(0);
  await expect(stack.locator('.dsh-invest-page-header')).toHaveCount(0);
  await expect(stack.getByRole('button', { name: /^Back$|^返回$/ })).toBeVisible();

  // 市场 tab 单行横滑;右侧 venue 单选保留在可视区。
  const tabScroll = stack.locator('.dsh-invest-watchlist-add-tab-scroll');
  await expect(tabScroll).toBeVisible();
  await expect.poll(
    () => tabScroll.evaluate((element) => element.scrollWidth > element.clientWidth),
    { timeout: 15_000 },
  ).toBe(true);
  await tabScroll.evaluate((element) => { element.scrollLeft = 180; });
  expect(await tabScroll.evaluate((element) => element.scrollLeft)).toBeGreaterThan(0);
  await tabScroll.evaluate((element) => { element.scrollLeft = 0; });
  await stack.locator('.dsh-invest-watchlist-add-tab', { hasText: /^All$/ }).first().click();

  const venue = stack.locator('select.dsh-invest-watchlist-add-market');
  await expect(venue).toBeVisible();
  await expect.poll(() => venue.locator('option').count(), { timeout: 15_000 }).toBeGreaterThan(1);
  const venueOptions = await venue.locator('option').allTextContents();
  expect(venueOptions.some((label) => /All venues|全部市场/.test(label))).toBe(true);

  await input.fill('600519');
  const rows = stack.locator('.dsh-invest-watchlist-add-row');
  const empty = stack.locator('.dsh-invest-watchlist-add-empty');
  // 全市场目录可能还在建;先给行一点时间,别把早到的空态当成最终结果。
  await rows.first().waitFor({ state: 'visible', timeout: 30_000 }).catch(() => undefined);
  // 等目录落定成行或一句非 loading 的空/错态,再截图。
  await expect.poll(async () => {
    if (await rows.count() > 0) return 'rows';
    const text = (await empty.first().textContent().catch(() => '')) ?? '';
    return text !== '' && !/正在读取标的目录|Loading symbol catalog/.test(text) ? 'state' : 'pending';
  }, { timeout: 90_000 }).not.toBe('pending');
  // 股票行主文案是名称,代码在副行;tablist 已收紧。
  await expect(rows.first().locator('.dsh-invest-watchlist-add-name strong')).toHaveText('贵州茅台');
  await expect(rows.first().locator('.dsh-invest-watchlist-add-name small')).toContainText('600519.SS');
  const tabsHeight = await stack.locator('.dsh-invest-watchlist-add-tabs').evaluate((element) =>
    element.getBoundingClientRect().height);
  expect(tabsHeight).toBeLessThanOrEqual(41);
  await page.screenshot({ path: testInfo.outputPath('mobile-search-page.png') });

  await page.keyboard.press('Escape');
  await expect(stack).toHaveCount(0, { timeout: 15_000 });
  await expect(trigger).toBeFocused();
});
