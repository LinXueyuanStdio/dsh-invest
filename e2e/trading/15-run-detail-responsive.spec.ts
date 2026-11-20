/**
 * 用户故事 13：Executor Session 详情页在真实右侧栏里的版式与响应式。
 *
 * 行为轨迹：进交易 → 建 Strategy/Executor Session（paper 执行器 + 起始资金）→ 启动 →
 * 手下一笔单 → 看身份条/持仓/日志 → 拖窄右侧栏 → 再看同一页。
 *
 * 这里钉的是**版式与逻辑**，不是组件结构：
 *  · 默认侧栏宽度下两栏放不下，右栏必须落到左栏下方，不能把表格/页签挤坏；
 *  · 窄到 400px 左右时，页签换行、卡片头换行、日志 kind 落到第二行；
 *  · 宽侧栏里恢复「左事实 / 右决策」两栏，右栏从内容区顶部开始；
 *  · 身份条的引擎是账户执行器的人话名字；Executor Session files 的 Updated 是真实 mtime；
 *  · 右栏只有决策/日志两档，日志里同时有交易、事件与审计。
 */

import { expect, test, type Page } from '@playwright/test';
import {
  attachStrategy, createStrategy, createExecutorSession, openExecutorSessionLogTab, openTrading,
  placePaperOrder, startExecutorSession, unique,
} from './helpers.ts';

/**
 * 拖右侧栏的分隔条；正数把左边界往右推（变窄），负数变宽。
 *
 * 宿主 AppFrame 的画布拖动把手是 `[data-side="rightbar"]`（不是 dockkit 的
 * 分栏分隔条：单面板时没有后者）。指针事件必须走 mouse，宿主监听的是 pointerdown。
 */
async function dragSidebar(page: Page, deltaX: number): Promise<void> {
  const handle = page.locator('[data-side="rightbar"]').first();
  await expect(handle).toBeVisible({ timeout: 10_000 });
  const box = await handle.boundingBox();
  if (box === null) throw new Error('right sidebar handle has no box');
  const x = box.x + box.width / 2;
  const y = box.y + Math.min(160, box.height / 2);
  await page.mouse.move(x, y);
  await page.mouse.down();
  await page.mouse.move(x + deltaX, y, { steps: 12 });
  await page.mouse.up();
  await page.waitForTimeout(500);
}

test.describe('US-13 Executor Session 详情版式与响应式', () => {
  test('默认与窄侧栏下都不挤坏，宽侧栏恢复两栏', async ({ page }, testInfo) => {
    test.setTimeout(180_000);
    await openTrading(page);

    const strategy = await createStrategy(page, unique('e2e-session-detail'), 'Executor Session Detail Strategy');
    await attachStrategy(page, strategy);
    await createExecutorSession(page, 'Executor Session Detail', 'full-access', { executorId: 'paper:binance:spot', cash: '10000' });
    await startExecutorSession(page);
    await placePaperOrder(page);

    const sessionPage = page.locator('.dsh-invest-session-page');
    await expect(sessionPage).toBeVisible({ timeout: 15_000 });
    // 身份卡右上角只有停止/开始;对账不再常驻(它只在 unknown 订单的告警里出现)。
    await expect(sessionPage.getByTestId('session-reconcile')).toHaveCount(0);
    await expect(sessionPage.getByTestId('session-stop')).toBeVisible();

    // 账户市值曲线:host 采样 + Vela 渲染;不是一张空白卡片。
    const equity = sessionPage.getByTestId('session-equity');
    await expect(equity).toBeVisible();
    await expect(equity.getByTestId('session-equity-canvas')).toBeVisible({ timeout: 15_000 });
    // 初始资金/回本线以横线 + 图例出现;自适应按钮把视口拉回全部采样点。
    await expect(equity.getByTestId('session-equity-guides')).toContainText(/初始资金|Initial capital/);
    await equity.getByTestId('session-equity-fit').click();

    // 决策卡聚合成交:手动下单已成交时,决策里应看到「已成交 / Filled」而不是
    // 一条孤立的 fill 日志。fill 百分比与均价同属这张卡。
    const decisions = page.getByTestId('decision-feed');
    await expect(decisions).toContainText(/已成交|Filled/);
    await expect(decisions).toContainText(/%/);
    await page.screenshot({ path: testInfo.outputPath('us13-session-decisions.png') });

    /*
     * Executor Session 面包屑下拉:锚点是触发按钮本身,弹层在按钮下方、左缘对齐且不超出视口。
     * 之前 portal/锚点走错时,弹层会跑到按钮左边或压住面包屑。
     */
    const sessionSegment = page.getByTestId('trading-session-segment');
    const segmentBox = await sessionSegment.boundingBox();
    await sessionSegment.click();
    const sessionMenu = page.locator('[role="menu"]').last();
    await expect(sessionMenu).toBeVisible();
    const menuBox = await sessionMenu.boundingBox();
    expect(segmentBox).not.toBeNull();
    expect(menuBox).not.toBeNull();
    expect(menuBox!.y).toBeGreaterThanOrEqual(segmentBox!.y + segmentBox!.height);
    // align=start:左缘贴触发按钮;portal 的视口夹取只会在贴边时再往左推。
    expect(menuBox!.x).toBeGreaterThanOrEqual(segmentBox!.x - 1);
    expect(menuBox!.x + menuBox!.width).toBeLessThanOrEqual(1441);
    await page.screenshot({ path: testInfo.outputPath('us13-session-menu.png') });
    await page.keyboard.press('Escape');
    await expect(sessionMenu).toBeHidden();

    // 身份条：实盘引擎是账户执行器，不是 —。
    const context = sessionPage.locator('.dsh-invest-session-context');
    await expect(context).toContainText(/Paper/);
    await expect(sessionPage.locator('.dsh-invest-session-meta')).not.toContainText(/Engine\s*—|引擎\s*—/);

    // 右栏只有决策/日志两档；日志同时包含交易与 Executor Session 审计。
    await expect(page.getByTestId('feed-tab-decisions')).toBeVisible();
    await expect(page.getByTestId('feed-tab-log')).toBeVisible();
    await expect(page.getByTestId('feed-tab-activity')).toHaveCount(0);
    const log = await openExecutorSessionLogTab(page);
    await expect(log.locator('.dsh-invest-trade-log-row').first()).toBeVisible({ timeout: 15_000 });
    await expect(log.locator('.dsh-invest-trade-log-row[data-kind="manual"]').first()).toBeVisible({ timeout: 15_000 });
    await expect(log).toContainText(/executorSession\.created/i);

    // Executor Session files 的 Updated 是真实 mtime，不是整列 —。
    const updated = sessionPage.locator('[data-testid="session-files"] tbody tr').first().locator('td').nth(2);
    await expect(updated).toHaveText(/\d{1,2}:\d{2}/);

    // 默认侧栏约 650px：单列，右栏落到左栏下方。
    const main = sessionPage.locator('.dsh-invest-session-main');
    const side = sessionPage.locator('.dsh-invest-session-side');
    const stacked = async (): Promise<boolean> => {
      const mainBox = await main.boundingBox();
      const sideBox = await side.boundingBox();
      if (mainBox === null || sideBox === null) return false;
      return Math.abs(sideBox.x - mainBox.x) < 8 && sideBox.y >= mainBox.y + 120;
    };
    await expect.poll(stacked, { timeout: 10_000 }).toBe(true);
    await page.screenshot({ path: testInfo.outputPath('us13-session-default.png'), fullPage: true });

    // 日志在单列布局的下方:截一张滚到决策/日志面板的图,证明日志行真的画出来了。
    await log.scrollIntoViewIfNeeded();
    await page.screenshot({ path: testInfo.outputPath('us13-session-log.png'), fullPage: true });
    await sessionPage.locator('.dsh-invest-session-context').scrollIntoViewIfNeeded();

    // 拖窄到约 390px：不出现横向溢出，页签/Header 动作都还在，KPI 降成两列。
    await dragSidebar(page, 300);
    await page.mouse.move(700, 700);
    const overflow = await sessionPage.evaluate((node) => node.scrollWidth - node.clientWidth);
    expect(overflow).toBeLessThanOrEqual(1);
    const panelWidth = await sessionPage.evaluate((node) => node.clientWidth);
    expect(panelWidth).toBeLessThanOrEqual(430);
    // Header 自己也会换行:先把面包屑滚回视口,再确认主要动作没被挤掉。
    await page.getByTestId('trading-breadcrumb-root').scrollIntoViewIfNeeded();
    await expect(page.getByTestId('trading-manual-order')).toBeVisible();
    for (const id of ['session-tab-orders', 'session-tab-triggers', 'session-tab-history', 'session-tab-trades']) {
      await expect(page.getByTestId(id)).toBeVisible();
    }
    // 七列放不下:Avg/Mark 先走,留下 Symbol/Side/Qty/uPnL/Notional。
    await expect(sessionPage.locator('.dsh-invest-position-table [data-col="avg"]').first()).toBeHidden();
    await expect(sessionPage.locator('.dsh-invest-position-table [data-col="mark"]').first()).toBeHidden();
    const cells = sessionPage.locator('.dsh-invest-session-kpis > div');
    const first = await cells.nth(0).boundingBox();
    const second = await cells.nth(1).boundingBox();
    const third = await cells.nth(2).boundingBox();
    expect(first).not.toBeNull();
    expect(second).not.toBeNull();
    expect(third).not.toBeNull();
    // 前两格同一行；第三格换行（同一列起点、纵坐标更大）。
    expect(Math.abs(first!.y - second!.y)).toBeLessThan(4);
    expect(third!.y).toBeGreaterThan(first!.y + 4);
    expect(Math.abs(third!.x - first!.x)).toBeLessThan(4);

    /*
     * 内容高于视口时必须真的能滚。宿主 tab body 是 overflow:hidden,滚动容器
     * 只能是交易页自己;滚轮事件也要落在这个容器上,而不是被内层面板吞掉。
     */
    const scrollRoot = page.locator('.dsh-invest-trade-root.dsh-invest-workspace-page');
    const metrics = await scrollRoot.evaluate((node) => ({
      top: node.scrollTop,
      height: node.scrollHeight,
      client: node.clientHeight,
      overflow: getComputedStyle(node).overflowY,
    }));
    expect(metrics.height).toBeGreaterThan(metrics.client);
    expect(['auto', 'scroll']).toContain(metrics.overflow);
    await scrollRoot.hover();
    await page.mouse.wheel(0, 900);
    await expect.poll(async () => scrollRoot.evaluate((node) => node.scrollTop)).toBeGreaterThan(metrics.top);
    // 截图证明滚轮之后确实看到了页面下半段,而不只是 scrollTop 变了。
    await page.screenshot({ path: testInfo.outputPath('us13-session-narrow-scrolled.png') });
    await scrollRoot.evaluate((node) => { node.scrollTop = 0; });
    await page.waitForTimeout(200);

    await page.screenshot({ path: testInfo.outputPath('us13-session-narrow.png'), fullPage: true });

    // 窄栏里的日志:kind 落到第二行,正文仍有宽度。
    await log.scrollIntoViewIfNeeded();
    await page.screenshot({ path: testInfo.outputPath('us13-session-narrow-log.png'), fullPage: true });
    await page.getByTestId('trading-breadcrumb-root').scrollIntoViewIfNeeded();

    /*
     * 面板宽度上限约是视口的 48%,普通窗口拖不到两栏断点。用户要两栏时走
     * 「全屏」这个真实入口(面板变成 100vw);这里用同一个按钮进/出。
     */
    const fullscreen = page.getByRole('button', { name: /Fullscreen|全屏/i }).first();
    await expect(fullscreen).toBeVisible({ timeout: 10_000 });
    await fullscreen.click();
    await page.waitForTimeout(600);
    const wide = async (): Promise<boolean> => {
      const mainBox = await main.boundingBox();
      const sideBox = await side.boundingBox();
      if (mainBox === null || sideBox === null) return false;
      return sideBox.x > mainBox.x + 120 && sideBox.y <= mainBox.y + 24;
    };
    await expect.poll(wide, { timeout: 10_000 }).toBe(true);
    // 宽面板里七列都回来。
    await expect(sessionPage.locator('.dsh-invest-position-table [data-col="avg"]').first()).toBeVisible();
    await expect(sessionPage.locator('.dsh-invest-position-table [data-col="mark"]').first()).toBeVisible();
    // 鼠标还停在全屏按钮上会带出「Exit fullscreen」提示,挪开再截。
    await page.mouse.move(700, 700);
    await page.waitForTimeout(400);
    await page.screenshot({ path: testInfo.outputPath('us13-session-wide.png'), fullPage: true });
    // 退出全屏,别把布局留给同一工作区的下一个故事。
    await page.getByRole('button', { name: /Fullscreen|全屏/i }).first().click();
    await page.waitForTimeout(400);

    /*
     * 文件名是动作:点击经 sidebar 宿主打开文档预览。断言 **预览 DOM**
     * (data-document-markdown),而不是「右边栏里多了一行字」—— 后者在文件
     * 列表里本来就有,证明不了任何事。
     */
    await sessionPage.getByTestId('session-file-README.md').click();
    await expect(page.locator('[data-document-markdown]')).toBeVisible({ timeout: 15_000 });
  });
});
