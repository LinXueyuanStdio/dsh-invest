/**
 * 用户故事 1:首页的头像 / 搜索 / 消息、四个 tab、滑动切换、粘滞与视差、登录。
 *
 * 上游是 `e2e/fixtures/mock-viben.mjs`(真实 HTTP,固定演示数据),所以断言可以
 * 落到具体文案上,但**不**绑定真实 Viben 部署的排序/计数。
 *
 * 行为轨迹:打开首页 → 看到「登录后查看关注」→ 切到「发现」→ 左右滑动切 tab →
 * 上下滚动看 tab 条粘住与头部视差 → 搜索过滤 → 消息空态 → 点左上角头像登录 →
 * 回到「关注」看到关注流。
 */

import { expect, test } from '@playwright/test';
import { DEMO_EMAIL, DEMO_PASSWORD } from '../fixtures/mock-viben.mjs';
import { homeRoot, openHome } from './helpers.ts';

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
     * 会话只活在 host 进程内存里,而 Playwright 的一次 retry **换浏览器、留宿主**。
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

    // ── 第二行:provider 注入的四个 tab ────────────────────────────────
    const tabs = root.getByRole('tab');
    await expect(tabs).toHaveCount(4);
    await expect(tabs.nth(0)).toHaveText(/关注|Following/);
    await expect(tabs.nth(1)).toHaveText(/发现|Discover/);
    await expect(tabs.nth(2)).toHaveText(/推荐|For you/);
    await expect(tabs.nth(3)).toHaveText(/热榜|Trending/);

    // ── 默认落在「发现」:匿名首屏先给内容,而不是登录引导 ────────────
    await expect(tabs.nth(1)).toHaveAttribute('aria-selected', 'true');
    const activePanel = root.locator('[role="tabpanel"]:not([aria-hidden="true"])');
    await expect(activePanel.locator('.dsh-invest-viben-card')).toHaveCount(6, { timeout: 20_000 });
    await expect(activePanel).toContainText('ETH 的周线结构还没走坏');

    // 顶部(未滚动)的样子:头像 / 搜索 / 消息一块,tab 条在第二行。
    await page.screenshot({ path: testInfo.outputPath('home-top.png') });

    // ── 「关注」未登录:卡片里就有登录按钮,点了直接开账号弹窗 ────────
    await tabs.nth(0).click();
    await expect(tabs.nth(0)).toHaveAttribute('aria-selected', 'true');
    const loginPanel = root.locator('[role="tabpanel"]:not([aria-hidden="true"])');
    await expect(loginPanel).toContainText(/登录后查看关注|Sign in to see Following/);
    await loginPanel.getByRole('button', { name: /^Sign in$|^登录$/ }).click();
    await expect(auth).toBeVisible();
    await expect(auth).toHaveAccessibleName(/Viben account|Viben 账号/);
    await auth.getByRole('button', { name: /关闭账号面板|Close account panel/ }).click();
    await expect(auth).toBeHidden();

    // 回到默认页,继续后面的手势/滚动故事。
    await tabs.nth(1).click();
    // 翻页有 220ms 的位移动画;截图/量几何前先让它落定。
    await page.waitForTimeout(350);

    // ── 左右滑动切 tab(鼠标拖拽走同一套 pointer 手势)───────────────
    // 量视口,不是 track:track 有 n 页宽,按它算坐标会拖到屏幕外。
    const pager = root.locator('.dsh-invest-home-pager-viewport');
    const box = await pager.boundingBox();
    expect(box).not.toBeNull();
    await page.mouse.move(box!.x + box!.width * 0.82, box!.y + 60);
    await page.mouse.down();
    await page.mouse.move(box!.x + box!.width * 0.18, box!.y + 60, { steps: 10 });
    await page.mouse.up();
    await expect(tabs.nth(2)).toHaveAttribute('aria-selected', 'true');
    await expect(activePanel.locator('.dsh-invest-viben-card')).toHaveCount(6, { timeout: 20_000 });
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

    // ── 搜索:输入即过滤当前 tab ─────────────────────────────────────
    await root.evaluate((element) => {
      element.scrollTop = 0;
      element.dispatchEvent(new Event('scroll', { bubbles: true }));
    });
    await root.getByRole('button', { name: /Search|搜索/ }).click();
    const search = root.locator('.dsh-invest-home-search');
    await expect(search).toBeVisible();
    await search.fill('止损');
    // 非当前 tab 仍在 track 上(滑动预览),所以正文断言必须落在当前面板。
    await expect(activePanel).toContainText('复盘:这周最大的错误不是止损');
    await expect(activePanel).not.toContainText('ETH 的周线结构还没走坏');
    await page.screenshot({ path: testInfo.outputPath('home-search.png') });
    await search.fill('');
    // 搜索是导航行的状态:用 Cancel(或 Esc)退回去,导航行与 tab 条都不动。
    await root.getByRole('button', { name: /^Cancel$|^取消$/ }).click();
    await expect(root.locator('.dsh-invest-home-search')).toBeHidden();

    // ── 消息:宿主 Modal 的空态,不插进文档流 ────────────────────────
    await root.getByRole('button', { name: /Messages|消息/ }).click();
    await expect(auth).toContainText(/没有新的消息|No new messages/);
    // 宿主 Modal 有进入动画;等它落定再截。
    await page.waitForTimeout(400);
    await page.screenshot({ path: testInfo.outputPath('home-messages.png') });
    await auth.getByRole('button', { name: /Close messages|关闭消息/ }).click();
    await expect(auth).toBeHidden();

    // ── 登录:头像 → 弹窗 → 已登录 → 关注流出现 ─────────────────────
    await avatar.click();
    const email = auth.locator('input[name="email"]');
    await expect(email).toBeVisible();
    // 宿主的 Modal 按 data-modal-autofocus 决定初始焦点。
    await expect(email).toBeFocused();
    await expect(auth).toHaveAccessibleName(/Viben account|Viben 账号/);
    // 站点地址来自 /session,登录模式用它给出「忘记密码」入口。
    await expect(auth.getByRole('link', { name: /忘记密码|Forgot password/ })).toBeVisible();
    // 宿主的弹窗有进入动画;等它落定再截,否则截到半透明的一帧。
    await page.waitForTimeout(400);
    await page.screenshot({ path: testInfo.outputPath('home-login.png') });
    await email.fill(DEMO_EMAIL);
    await auth.locator('input[name="password"]').fill(DEMO_PASSWORD);
    await auth.locator('.dsh-invest-viben-auth button[type="submit"]').click();
    await expect(avatar).toHaveAttribute('aria-label', /兮尘/, { timeout: 20_000 });
    await expect(auth).toBeHidden();

    await tabs.nth(0).click();
    await expect(activePanel).toContainText('[关注] 今天只做了一笔 BTC 的日内', { timeout: 20_000 });
    await page.waitForTimeout(350);

    await page.screenshot({ path: testInfo.outputPath('home-signed-in.png') });

    // ── 注册:退出后在同一弹窗切换「注册」并创建账号(注册即登录)──────
    await avatar.click();
    await auth.getByRole('button', { name: /退出登录|Sign out/ }).click();
    await expect(avatar).toHaveAttribute('data-status', 'anonymous', { timeout: 20_000 });

    // 退出后弹窗还开着,认证面板直接换成「登录」模式。
    await auth.getByRole('button', { name: /^Sign up$|^注册$/ }).click();
    await expect(auth).toContainText(/显示名称|Display name/);
    const stamp = Date.now().toString(36);
    await auth.locator('input[name="username"]').fill(`e2e_${stamp}`);
    await auth.locator('input[name="displayName"]').fill('新注册用户');
    await auth.locator('input[name="email"]').fill(`e2e_${stamp}@viben.test`);
    await auth.locator('input[name="password"]').fill('Passw0rd!');
    // 强度提示与条款说明都在注册模式里。
    await expect(auth).toContainText(/强|Strong/);
    await expect(auth).toContainText(/Terms of Service|服务条款/);
    await page.screenshot({ path: testInfo.outputPath('home-register.png') });

    // 320×568:表单超过一屏时,主按钮必须仍然可见(吸底),不能藏在滚动区底部。
    await page.setViewportSize({ width: 320, height: 568 });
    await page.waitForTimeout(500);
    await expect(auth.locator('.dsh-invest-viben-auth button[type="submit"]')).toBeInViewport();
    await page.screenshot({ path: testInfo.outputPath('home-register-320.png') });
    await page.setViewportSize({ width: 1440, height: 900 });
    await page.waitForTimeout(300);

    // 深色主题下认证表单也读得清(模式、字段、强度、条款)。
    await page.evaluate(() => { document.body.setAttribute('data-ds-dark-theme', ''); });
    await page.waitForTimeout(300);
    await page.screenshot({ path: testInfo.outputPath('home-register-dark.png') });
    await page.evaluate(() => { document.body.removeAttribute('data-ds-dark-theme'); });

    await auth.locator('.dsh-invest-viben-auth button[type="submit"]').click();
    await expect(avatar).toHaveAttribute('aria-label', /新注册用户/, { timeout: 20_000 });
    await expect(avatar).toHaveAttribute('data-status', 'authenticated');
    await expect(auth).toBeHidden();
    await page.screenshot({ path: testInfo.outputPath('home-registered.png') });

    // 注册出来的账号同样能看到关注流(上游给的是真会话)。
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
