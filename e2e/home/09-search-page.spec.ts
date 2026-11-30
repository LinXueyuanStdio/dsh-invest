/**
 * 窄屏的搜索面:头像与消息之间的搜索输入框打开页面栈的一整页 symbol search。
 *
 * 页面里嵌的是核心通用面板的 `panel` 模式(自选「添加标的」同一份);宽屏弹窗由
 * `01-home` / `02-discover` 覆盖。
 */

import { expect, test } from '@playwright/test';
import { openDiscover } from './helpers.ts';

test.use({ viewport: { width: 390, height: 844 }, hasTouch: true });

test('US-1 窄屏搜索:输入框在头像与消息之间,点开页面栈的一整页', async ({ page }, testInfo) => {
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

  await input.fill('600519');
  const rows = stack.locator('.dsh-invest-watchlist-add-row');
  const empty = stack.locator('.dsh-invest-watchlist-add-empty');
  // 等目录落定成行或一句非 loading 的空/错态,再截图。
  await expect.poll(async () => {
    if (await rows.count() > 0) return 'rows';
    const text = (await empty.first().textContent().catch(() => '')) ?? '';
    return text !== '' && !/正在读取标的目录|Loading symbol catalog/.test(text) ? 'state' : 'pending';
  }, { timeout: 90_000 }).not.toBe('pending');
  await page.screenshot({ path: testInfo.outputPath('mobile-search-page.png') });

  await page.keyboard.press('Escape');
  await expect(stack).toHaveCount(0, { timeout: 15_000 });
  await expect(trigger).toBeFocused();
});
