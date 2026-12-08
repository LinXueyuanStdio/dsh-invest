/**
 * 用户故事：管理工作区。
 *
 * 用户从「策略 → 更多 → 管理工作区」进来，在同一页里管策略与执行会话：
 * 头部给出计数与新建入口，两张卡片分别是策略和执行会话；每张卡片里
 * 都有一条能直接提交的创建路径，不需要再回列表。
 *
 * 版式验收：侧栏宽度、全屏（两栏）、深色与 390px 手机四种形态都截一张，
 * 并断言手机宽度下不出现横向溢出。
 */
import { expect, test } from '@playwright/test';
import { createStrategy, openManageWorkspace, openTrading, seedJsonlSession, unique } from '../../support/trading.ts';
import { shot } from '../../support/shot.ts';

/** 宿主深浅色由 html/body 的属性驱动；切换后等一帧让 CSS 变量生效。 */
async function setTheme(page: import('@playwright/test').Page, dark: boolean): Promise<void> {
  await page.evaluate((enabled) => {
    for (const element of [document.documentElement, document.body]) {
      if (enabled) {
        element.setAttribute('data-ds-dark-theme', '');
        element.setAttribute('data-theme', 'dark');
      } else {
        element.removeAttribute('data-ds-dark-theme');
        element.removeAttribute('data-theme');
      }
    }
  }, dark);
  await page.waitForTimeout(200);
}

test.describe('US-50 管理工作区', () => {
  test('策略与执行会话同页管理，侧栏/全屏/深色/手机重排', async ({ page }, testInfo) => {
    await openTrading(page);
    // 列表工具栏比策略数据晚到；openTrading 可能刚好停在列表上，这里等到「更多」再进。
    await openManageWorkspace(page);
    const manage = page.getByTestId('manage-page');
    await expect(manage).toBeVisible({ timeout: 30_000 });

    // 页面标题与汇总先回答这一页现在有什么。
    await expect(manage.getByRole('heading', { name: /管理工作区|Manage workspace/i })).toBeVisible();
    await expect(manage.locator('.dsh-invest-manage-summary')).toContainText(/个策略|strateg/i);
    await expect(manage.getByTestId('manage-new-strategy')).toBeVisible();
    await expect(manage.getByRole('heading', { name: /^(策略|Strategies)$/ })).toBeVisible();
    await expect(manage.getByRole('heading', { name: /^(执行会话|Executor Sessions)$/ })).toBeVisible();

    // 两条创建路径都可见：策略的手动表单与会话表单。
    await expect(manage.getByTestId('strategy-id')).toBeVisible();
    await expect(manage.getByTestId('strategy-name')).toBeVisible();
    await expect(manage.getByTestId('strategy-create')).toBeVisible();
    await expect(manage.getByTestId('session-strategy')).toBeVisible();
    // 新工作区没有交易账户时表单会落到本地模拟盘;两侧都要能切回来。
    await manage.locator('#manage-target-account').click();
    await expect(manage.getByTestId('session-account')).toBeVisible();
    await expect(manage.getByTestId('session-create')).toBeVisible();
    await manage.locator('#manage-target-paper').click();
    await expect(manage.getByTestId('session-paper-executor')).toBeVisible();

    // 手动建一条：id/名称/单笔上限/结构化白名单都在同一张卡里，创建后行就地出现。
    const manualName = unique('Manual Strategy');
    await createStrategy(page, unique('e2e-manage'), manualName, 'BTC/USDT', '10000');
    await expect(manage.locator('.dsh-invest-manage-item', { hasText: manualName }).first()).toBeVisible({ timeout: 15_000 });
    await shot(page, testInfo, 'manage-sidebar-light');

    // 用 HTTP seed 落一条策略与它的一条 paper 执行会话；刷新后两张卡都要有行。
    const name = unique('Manage Strategy');
    const seeded = await seedJsonlSession(page, name, 'e2e-manage');
    await manage.getByTestId('manage-refresh').click();
    const strategyRow = manage.locator('.dsh-invest-manage-item', { hasText: name }).first();
    await expect(strategyRow).toBeVisible({ timeout: 20_000 });
    await expect(strategyRow).toContainText(seeded.strategyId);
    const sessionRow = manage.locator('.dsh-invest-manage-item', { hasText: seeded.executorSessionId }).first();
    await expect(sessionRow).toBeVisible({ timeout: 20_000 });
    await expect(sessionRow).toContainText(name);
    await expect(sessionRow.locator('.dsh-invest-status')).toBeVisible();
    await expect(sessionRow.getByTestId(`manage-session-open-${seeded.executorSessionId}`)).toBeVisible();
    await shot(page, testInfo, 'manage-sidebar-rows');

    // 全屏是两栏布局：策略卡与执行会话卡并排。
    await page.locator('[data-sidebar-right-mode="fullscreen"]').click();
    await page.waitForTimeout(500);
    // 宽档的导航是自动收起的浮层,切档时先亮 3s;等它自己收回去再截图。
    await page.waitForTimeout(3600);
    await expect(manage).toBeVisible();
    const columns = await manage.locator('.dsh-invest-manage-grid').evaluate((node) => getComputedStyle(node).gridTemplateColumns.split(' ').length);
    expect(columns).toBe(2);
    await shot(page, testInfo, 'manage-wide-light');

    await setTheme(page, true);
    await shot(page, testInfo, 'manage-wide-dark');
    await setTheme(page, false);
    await page.locator('[data-sidebar-right-mode="push"]').click();
    await page.waitForTimeout(400);

    // 手机：单列、表单控件可点、页面不横向溢出。
    await page.setViewportSize({ width: 390, height: 900 });
    await page.waitForTimeout(450);
    await expect(manage).toBeVisible();
    const single = await manage.locator('.dsh-invest-manage-grid').evaluate((node) => getComputedStyle(node).gridTemplateColumns.split(' ').length);
    expect(single).toBe(1);
    expect(await page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth)).toBe(true);
    await shot(page, testInfo, 'manage-phone');

    await page.setViewportSize({ width: 1440, height: 900 });
  });
});
