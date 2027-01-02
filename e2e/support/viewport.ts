import { expect, type Locator, type Page } from '@playwright/test';

export const phone = { width: 390, height: 844 } as const;

export async function fullscreen(page: Page) {
  await page.locator('[data-sidebar-right-mode="fullscreen"]').first().click();
}

/** 布局收敛后，内容不应超出面板或视口。 */
export async function expectFits(panel: Locator) {
  await expect.poll(() => panel.evaluate(el => {
    const box = el.getBoundingClientRect();
    return box.width > 0 && box.left >= -1 && box.right <= innerWidth + 1 && el.scrollWidth <= el.clientWidth + 1;
  })).toBe(true);
}

/** 上方卡片可能继续展开。只重复滚动，等待该卡片的实际订阅结果。 */
export async function revealSubscription(card: Locator, ready: Locator) {
  await expect(async () => {
    await card.evaluate(el => el.scrollIntoView({ block: 'center' }), undefined, { timeout: 1500 });
    await expect(ready).toBeInViewport({ timeout: 1200 });
  }).toPass({ timeout: 20_000 });
}

/** 哨兵可能因预取已被替换或移除。用下一页的业务结果判断完成。 */
export async function scrollToPage(sentinel: Locator, loaded: Locator, timeout = 20_000) {
  await expect.poll(async () => {
    if (await loaded.isVisible()) return true;
    await sentinel.evaluateAll(nodes => nodes[0]?.scrollIntoView({ block: 'center' }));
    return loaded.isVisible();
  }, { timeout, message: `滚动 ${sentinel} 后等待 ${loaded}` }).toBe(true);
}
