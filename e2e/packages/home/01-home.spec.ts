/**
 * 用户故事 1:首页的头像 / 搜索 / 消息、四个 tab、滑动切换、粘滞与视差、登录。
 *
 * 关注 / 推荐的 tab 上游是 `e2e/fixtures/mock-viben.mjs`(真实 HTTP,固定演示数据),
 * 所以断言可以落到具体文案上,但**不**绑定真实 Viben 部署的排序/计数。发现页的
 * 今天炒什么卡走东财公开端点。
 *
 * 行为轨迹:打开首页(默认发现)→ 切到「关注」看登录按钮 → 回到发现 → 左右滑动切 tab →
 * 上下滚动看 tab 条粘住与头部视差 → 搜索过滤 → 消息空态 → 点左上角头像 →
 * 浏览器 OAuth 登录 → 回到「关注」看到关注流。
 */

import { expect, test } from '@playwright/test';
import { selectAcross, touchDrag } from '../../support/touch.ts';
import { openHome } from '../../support/home.ts';

test.describe('US-1 首页', () => {
  test('头像 / 搜索 / 消息、四个 tab、滑动、粘滞视差、登录', async ({ page }, testInfo) => {
    const root = await openHome(page);

    // ── 第一行:登录头像 / 搜索 / 消息 ────────────────────────────────
    const avatar = root.locator('.dsh-invest-home-avatar');
    /** 账号弹窗:宿主 Modal portal 到 body,不在页面根里。 */
    const auth = page.getByRole('dialog').last();
    await expect(avatar).toBeVisible();
    await expect(root.getByRole('button', { name: /Search|搜索/ })).toBeVisible();
    await expect(root.getByRole('button', { name: /Messages|消息/ })).toBeVisible();

    /*
     * 会话落在 host 的本地缓存里,而 Playwright 的一次 retry **换浏览器、留宿主**。
     * 所以重试时可能已经是登录态;先把会话退掉,故事才从同一起点开始(顺带测了退出)。
     */
    if (await avatar.getAttribute('data-status') === 'authenticated') {
      await avatar.click();
      await auth.getByRole('button', { name: /退出登录|Sign out/ }).click();
      await expect(avatar).toHaveAttribute('data-status', 'anonymous', { timeout: 20_000 });
      // 遮罩会挡住头像,所以用弹窗自己的关闭键退出,而不是再点头像。
      await auth.getByRole('button', { name: /关闭账号面板|Close account panel/ }).click();
      await expect(auth).toBeHidden();
    }

    // ── 第二行:provider 注入的关注/推荐 + 内建的发现/热榜 ──────────────
    const tabs = root.locator('.dsh-invest-home-tab');
    await expect(tabs).toHaveCount(4);
    await expect(tabs.nth(0)).toHaveText(/关注|Following/);
    await expect(tabs.nth(1)).toHaveText(/推荐|For you/);
    await expect(tabs.nth(2)).toHaveText(/发现|Discover/);
    await expect(tabs.nth(3)).toHaveText(/热榜|Hot list|Trending/);

    // ── 默认落在「发现」:匿名首屏先给内容,而不是登录引导 ────────────
    await expect(tabs.nth(2)).toHaveAttribute('aria-selected', 'true');
    const activePanel = root.locator('.dsh-invest-home-panel:not([aria-hidden="true"])');
    // 不锁卡数：默认布局会随已注册的数据源增长，这里只要求核心卡在。
    await expect(activePanel.locator('.dsh-invest-home-masonry-item[data-card-local="today"]'))
      .toHaveCount(1, { timeout: 20_000 });
    await expect(activePanel).toContainText(/今天炒什么|What's hot today/);

    // 顶部(未滚动)的样子:头像 / 搜索 / 消息一块,tab 条在第二行。
    await page.screenshot({ path: testInfo.outputPath('home-top.png') });

    // ── 「关注」未登录:卡片里就有登录按钮,点了直接开账号弹窗 ────────
    await tabs.nth(0).click();
    await expect(tabs.nth(0)).toHaveAttribute('aria-selected', 'true');
    const loginPanel = root.locator('.dsh-invest-home-panel:not([aria-hidden="true"])');
    await expect(loginPanel).toContainText(/登录后查看关注|Sign in to see Following/);
    await loginPanel.getByRole('button', { name: /^Sign in$|^登录$/ }).click();
    await expect(auth).toBeVisible();
    await expect(auth).toHaveAccessibleName(/Viben account|Viben 账号/);
    await auth.getByRole('button', { name: /关闭账号面板|Close account panel/ }).click();
    await expect(auth).toBeHidden();

    // ── 短页(关注,未登录)也铺满:翻页器底边贴滚动容器底边,下方空白仍能横滑 ──
    const pager = root.locator('.dsh-invest-home-pager-viewport');
    await page.waitForTimeout(350);
    const shortGap = await pager.evaluate((element) => {
      const scroller = element.closest('.dsh-invest-home-root');
      if (scroller === null) return Number.POSITIVE_INFINITY;
      return scroller.getBoundingClientRect().bottom - element.getBoundingClientRect().bottom;
    });
    expect(shortGap).toBeLessThanOrEqual(1);
    const shortBox = await pager.boundingBox();
    expect(shortBox).not.toBeNull();
    await page.mouse.move(shortBox!.x + shortBox!.width / 2, shortBox!.y + shortBox!.height - 30);
    await page.mouse.wheel(120, 0);
    await expect(tabs.nth(1)).toHaveAttribute('aria-selected', 'true');
    // 翻页有 220ms 的位移动画;截图/量几何前先让它落定。
    await page.waitForTimeout(350);

    // ── 触摸拖拽切 tab;鼠标横拖只选文字、不翻页 ──────────────────
    // 量视口,不是 track:track 有 n 页宽,按它算坐标会拖到屏幕外。
    const box = await pager.boundingBox();
    expect(box).not.toBeNull();
    await touchDrag(page, box!, { from: 0.82, to: 0.18, y: box!.y + 60 });
    await expect(tabs.nth(2)).toHaveAttribute('aria-selected', 'true');
    // 拖动时翻页器会临时取相邻页的高度，发现页的 feed 可能借机补页；只要求核心卡在。
    const discoverCards = activePanel.locator('.dsh-invest-home-masonry-item[data-card-local="today"]');
    await expect.poll(() => discoverCards.count(), { timeout: 20_000 }).toBeGreaterThanOrEqual(1);
    await page.waitForTimeout(350);

    const selected = await selectAcross(page, activePanel.locator('.dsh-invest-home-card-chip-text').first());
    expect(selected.trim().length).toBeGreaterThan(0);
    await expect(tabs.nth(2)).toHaveAttribute('aria-selected', 'true');
    await expect(page.locator('[data-dsh-invest-page-stack]')).toHaveCount(0);
    await page.evaluate(() => { window.getSelection()?.removeAllRanges(); });

    // ── 触控板横滑:一次手势只翻一页(惯性尾巴不许再翻) ────────────────
    await pager.hover();
    await page.mouse.wheel(120, 0);
    await expect(tabs.nth(3)).toHaveAttribute('aria-selected', 'true');
    await page.waitForTimeout(350);
    await page.screenshot({ path: testInfo.outputPath('home-wheel.png') });

    // ── 热榜是长页(视口底边在滚动区之外):滚轮落在视口内的任意位置仍能翻页 ──
    await root.evaluate((element) => { element.scrollTop = 0; });
    await page.waitForTimeout(400); // 离开上一次手势,否则算同一次
    const hotBox = await pager.boundingBox();
    expect(hotBox).not.toBeNull();
    await page.mouse.move(hotBox!.x + hotBox!.width / 2, Math.min(hotBox!.y + hotBox!.height - 30, 800));
    await page.mouse.wheel(-120, 0);
    await expect(tabs.nth(2)).toHaveAttribute('aria-selected', 'true');
    await page.waitForTimeout(350);

    // ── 缓存:切回发现,核心卡立刻还在(不锁卡数) ──────────────────
    await tabs.nth(2).click();
    const cachedCards = root.locator('.dsh-invest-home-panel:not([aria-hidden="true"]) .dsh-invest-home-masonry-item[data-card-local="today"]');
    await expect.poll(() => cachedCards.count(), { timeout: 20_000 }).toBeGreaterThanOrEqual(1);
    await page.waitForTimeout(350);

    // ── 粘滞 + 视差:滚动后 tab 条贴在容器顶部,头部内容继续位移并淡出 ──
    // 内容必须真的能滚(否则粘滞/视差无从谈起)。宿主导航在布局稳定前会量到
    // 临时尺寸,所以轮询而不是量一次。
    await expect.poll(
      () => root.evaluate((element) => element.scrollHeight - element.clientHeight),
      { timeout: 15_000 },
    ).toBeGreaterThan(120);
    await root.evaluate((element) => {
      element.scrollTop = Math.min(element.scrollHeight - element.clientHeight, 360);
      element.dispatchEvent(new Event('scroll', { bubbles: true }));
    });
    await page.waitForTimeout(350);
    const geometry = await root.evaluate((element) => {
      const stick = element.querySelector('.dsh-invest-home-stick');
      const hero = element.querySelector('.dsh-invest-home-hero-inner');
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
    expect(geometry!.scrollTop).toBeGreaterThan(120);
    expect(geometry!.scrolled).toBe('true');
    // tab 条粘在顶部(允许 1px 的亚像素差)。
    expect(Math.abs(geometry!.offset)).toBeLessThanOrEqual(1);
    // 头部按滚动距离位移(= 视差),并已经淡出到看不见。
    expect(geometry!.transform).not.toBe('none');
    expect(geometry!.opacity).toBeLessThan(0.2);

    await page.screenshot({ path: testInfo.outputPath('home-scrolled.png') });

    // ── 搜索:页头输入框打开通用 symbol search 弹窗,Esc 关闭 ───────
    await root.evaluate((element) => {
      element.scrollTop = 0;
      element.dispatchEvent(new Event('scroll', { bubbles: true }));
    });
    await root.getByRole('button', { name: /^搜索$|^Search$/ }).click();
    const searchDialog = page.locator('.dsh-invest-watchlist-adddialog');
    await expect(searchDialog).toBeVisible({ timeout: 15_000 });
    const searchInput = searchDialog.locator('[data-testid="batch-input"]');
    await searchInput.fill('600519');
    await expect.poll(async () => (
      await searchDialog.locator('.dsh-invest-watchlist-add-row, .dsh-invest-watchlist-add-empty').count()
    ) > 0, { timeout: 90_000 }).toBe(true);
    await page.screenshot({ path: testInfo.outputPath('home-search.png') });
    await page.keyboard.press('Escape');
    await expect(searchDialog).toBeHidden({ timeout: 15_000 });

    // ── 消息:宿主 Modal 的空态,不插进文档流 ────────────────────────
    await root.getByRole('button', { name: /Messages|消息/ }).click();
    await expect(auth).toContainText(/没有新的消息|No new messages/);
    // 宿主 Modal 有进入动画;等它落定再截。
    await page.waitForTimeout(400);
    await page.screenshot({ path: testInfo.outputPath('home-messages.png') });
    await auth.getByRole('button', { name: /Close messages|关闭消息/ }).click();
    await expect(auth).toBeHidden();

    /** 浏览器 OAuth:点 GitHub → 弹窗走 mock 授权 → 回调完成后弹窗自己关。 */
    const loginWithGithub = async (): Promise<void> => {
      const popupPromise = page.waitForEvent('popup', { timeout: 10_000 }).catch(() => null);
      await auth.getByRole('button', { name: /Continue with GitHub|使用 GitHub 登录/ }).click();
      const popup = await popupPromise;
      await expect(auth).toBeHidden({ timeout: 20_000 });
      await expect(avatar).toHaveAttribute('data-status', 'authenticated', { timeout: 20_000 });
      if (popup !== null && !popup.isClosed()) await popup.close().catch(() => undefined);
    };

    // ── 登录:头像 → OAuth 弹窗 → 已登录 → 关注流出现 ───────────────
    await avatar.click();
    await expect(auth).toHaveAccessibleName(/Viben account|Viben 账号/);
    await expect(auth.getByRole('button', { name: /Continue with GitHub|使用 GitHub 登录/ })).toBeVisible();
    await expect(auth.getByRole('button', { name: /Continue with Google|使用 Google 登录/ })).toBeVisible();
    await expect(auth).toContainText(/Viben 完成|sign up on Viben/);
    // 宿主的弹窗有进入动画;等它落定再截,否则截到半透明的一帧。
    await page.waitForTimeout(400);
    await page.screenshot({ path: testInfo.outputPath('home-login.png') });
    await loginWithGithub();
    await expect(avatar).toHaveAttribute('aria-label', /兮尘/, { timeout: 20_000 });

    await tabs.nth(0).click();
    await expect(activePanel).toContainText('[关注] 今天只做了一笔 BTC 的日内', { timeout: 20_000 });
    await page.waitForTimeout(350);
    await page.screenshot({ path: testInfo.outputPath('home-signed-in.png') });

    // ── 退出:弹窗留在原地并换回「登录」;顺便看深色与 320 的授权面板 ──
    await avatar.click();
    await auth.getByRole('button', { name: /退出登录|Sign out/ }).click();
    await expect(avatar).toHaveAttribute('data-status', 'anonymous', { timeout: 20_000 });

    await page.evaluate(() => { document.body.setAttribute('data-ds-dark-theme', ''); });
    await page.waitForTimeout(400);
    await page.screenshot({ path: testInfo.outputPath('home-login-dark.png') });
    await page.evaluate(() => { document.body.removeAttribute('data-ds-dark-theme'); });

    await page.setViewportSize({ width: 320, height: 568 });
    await page.waitForTimeout(400);
    await expect(auth.getByRole('button', { name: /Continue with GitHub|使用 GitHub 登录/ })).toBeInViewport();
    await page.screenshot({ path: testInfo.outputPath('home-login-320.png') });
    await page.setViewportSize({ width: 1440, height: 900 });
    await page.waitForTimeout(300);

    // 退出后重登:走同一条浏览器授权。
    await loginWithGithub();
    await expect(avatar).toHaveAttribute('aria-label', /兮尘/, { timeout: 20_000 });
    await tabs.nth(0).click();
    await expect(activePanel).toContainText('[关注] 今天只做了一笔 BTC 的日内', { timeout: 20_000 });

    // ── 深色主题:同一份 DOM 只换令牌,文字与卡片仍可读 ───────────────
    await page.evaluate(() => { document.body.setAttribute('data-ds-dark-theme', ''); });
    await page.waitForTimeout(400);
    await page.screenshot({ path: testInfo.outputPath('home-dark.png') });
    await page.evaluate(() => { document.body.removeAttribute('data-ds-dark-theme'); });

    // ── 窄面板:不横向溢出(容器查询只改间距,不压内容)───────────────
    await page.setViewportSize({ width: 1120, height: 820 });
    await page.waitForTimeout(500);
    if (await root.isVisible().catch(() => false)) {
      const overflowX = await root.evaluate((element) => element.scrollWidth - element.clientWidth);
      expect(overflowX).toBeLessThanOrEqual(0);
      await page.screenshot({ path: testInfo.outputPath('home-narrow.png') });
    }
    await page.setViewportSize({ width: 1440, height: 900 });

    await expect(root).toBeVisible();
  });
});
