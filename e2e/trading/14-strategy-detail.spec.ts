/**
 * 用户故事 12:策略详情(P2)的版式、工具条与窄屏降级。
 *
 * 轨迹:进交易 → 管理工作区建 Strategy/Executor Session（paper 执行器 + 起始资金）→ 返回策略
 * 列表 → 点策略名 → 截图 → 核对规格:第一行是 Runs 表、下面 GitHub 式两栏
 * (窄面板退回单栏)、右栏 About 里有 Configuration 与 Hard limits、文件表列是
 * Name/Size/Updated。
 *
 * 窄屏不是「把视口改小」:交易页住在右侧栏里,宽度由侧栏拖拽决定,视口一毫米
 * 都没动。所以这里直接改插件根节点的宽度,让容器查询真正生效,再截图与量边界。
 */

import { expect, test, type Locator, type Page } from '@playwright/test';
import {
  attachStrategy, createStrategy, createExecutorSession, openTrading, unique,
} from './helpers.ts';

/** 把插件根节点固定成指定宽度;容器查询读的是它,不是视口。 */
async function resizePanel(page: Page, width: number): Promise<void> {
  await page.evaluate((next) => {
    const root = document.querySelector('.dsh-invest-trade-root') as HTMLElement | null;
    if (root === null) throw new Error('trading root is missing');
    root.style.width = `${next}px`;
    root.style.boxSizing = 'border-box';
  }, width);
  // 让容器查询与 flex 布局都落定,再量边界。
  await page.waitForTimeout(150);
}

interface Layout {
  readonly rootWidth: number;
  readonly rootScrollWidth: number;
  readonly pageScrollWidth: number;
  readonly toolsRight: number;
  readonly headRight: number;
  readonly segmentRight: number;
  readonly inboxLeft: number;
  readonly filesBottom: number;
  readonly aboutTop: number;
  readonly actionLeft: number;
  readonly actionRight: number;
  readonly visibleExecutorSessionColumns: readonly (string | null)[];
  readonly labelDisplay: string;
}

/** 读一次布局事实;断言都建立在这些数字/可见性上。 */
async function layoutOf(page: Page): Promise<Layout> {
  return page.evaluate(() => {
    const rect = (selector: string): DOMRect | null => document.querySelector(selector)?.getBoundingClientRect() ?? null;
    const root = document.querySelector('.dsh-invest-trade-root') as HTMLElement;
    const pageRoot = document.querySelector('.dsh-invest-workspace-page') as HTMLElement;
    const rootRect = root.getBoundingClientRect();
    const segment = rect('.dsh-invest-workspace-segment-button');
    const inbox = rect('.dsh-invest-workspace-inbox');
    const files = rect('.dsh-invest-strategy-files');
    const about = rect('.dsh-invest-strategy-about');
    const tools = rect('.dsh-invest-strategy-sessions-card .dsh-invest-strategy-list-tools');
    const head = rect('.dsh-invest-strategy-sessions-card .dsh-invest-strategy-list-head');
    const action = rect('[data-testid="trading-session-strategy"]');
    const labels = document.querySelector('.dsh-invest-strategy-sessions-card .dsh-invest-strategy-label');
    const visible = [...document.querySelectorAll('.dsh-invest-strategy-detail .dsh-invest-strategy-table thead th')]
      .filter((cell) => getComputedStyle(cell).display !== 'none')
      .map((cell) => cell.getAttribute('data-col'));
    return {
      rootWidth: rootRect.width,
      rootScrollWidth: root.scrollWidth,
      pageScrollWidth: pageRoot.scrollWidth,
      toolsRight: tools?.right ?? 0,
      headRight: head?.right ?? 0,
      segmentRight: segment?.right ?? 0,
      inboxLeft: inbox?.left ?? 0,
      filesBottom: (files?.top ?? 0) + (files?.height ?? 0),
      aboutTop: about?.top ?? 0,
      actionLeft: (action?.left ?? 0) - rootRect.left,
      actionRight: (action?.right ?? 0) - rootRect.left,
      visibleExecutorSessionColumns: visible,
      labelDisplay: labels === null ? 'none' : getComputedStyle(labels).display,
    };
  });
}

/** 断言这一档宽度不会把插件撑出横向滚动,也不会让面包屑与工具条互相压住。 */
async function expectFits(page: Page, width: number): Promise<Layout> {
  const layout = await layoutOf(page);
  expect(layout.rootWidth).toBe(width);
  // 页面自身不许横向溢出;表格/文件表自己的横向滚动由它们各自的 wrap 承担。
  expect(layout.rootScrollWidth).toBeLessThanOrEqual(layout.rootWidth + 1);
  expect(layout.pageScrollWidth).toBeLessThanOrEqual(layout.rootWidth + 1);
  // 面包屑段按钮不许压到 inbox 上(长策略名曾经把它顶出去)。
  expect(layout.segmentRight).toBeLessThanOrEqual(layout.inboxLeft + 1);
  // 工具条贴右:右边缘与标题行只差卡片内边距。
  expect(layout.headRight - layout.toolsRight).toBeLessThanOrEqual(24);
  // 主行动(运行新实例)不能被挤出面板:窄屏可以换行,但不能裁掉。
  expect(layout.actionLeft).toBeGreaterThanOrEqual(0);
  expect(layout.actionRight).toBeLessThanOrEqual(layout.rootWidth + 1);
  return layout;
}

test.describe('US-12 策略详情', () => {
  test('第一行 Runs,下面是 GitHub 两栏,About 合并 Configuration 与 Hard limits', async ({ page }, testInfo) => {
    await openTrading(page);

    const name = unique('Detail Strategy');
    const strategy = await createStrategy(page, unique('e2e-detail'), name);
    await attachStrategy(page, strategy);
    await createExecutorSession(page, 'Detail Executor Session', 'human-approval', { executorId: 'paper:binance:spot', cash: '10000' });
    await page.locator('.dsh-invest-workspace-legacy-bar button').click();

    const list = page.locator('.dsh-invest-strategy-list');
    await expect(list).toBeVisible({ timeout: 15_000 });
    await page.getByTestId(`strategy-open-${strategy}`).click();

    const detail = page.locator('.dsh-invest-strategy-detail');
    await expect(detail).toBeVisible({ timeout: 15_000 });
    await expect(detail).toContainText(name);

    // ── 默认宽度(右侧栏 ~647px):两栏已经压不下,应退回单栏 ──────────────
    const layout = await expectFits(page, 647);
    // 窄面板里 GitHub 两栏退回单栏:About 落到文件区下方,而不是被挤成 260px 窄条。
    expect(layout.aboutTop).toBeGreaterThanOrEqual(layout.filesBottom - 1);
    // 默认面板 >560,结果列仍在;时间列已在 720 档退场。
    expect(layout.visibleExecutorSessionColumns).toEqual(['name', 'status', 'type', 'accounts', 'risk', 'pnl', 'orders', 'trades']);
    // 工具条文字在 720 档退成图标,但每个按钮仍有 aria-label。
    expect(layout.labelDisplay).toBe('none');
    await page.screenshot({ path: testInfo.outputPath('us12-strategy-detail.png'), fullPage: true });

    // 第一行必须是 Runs 表,不是策略卡片。
    const firstSection = detail.locator(':scope > section').first();
    await expect(firstSection).toContainText(/Runs/);
    await expect(firstSection).toContainText('Detail Executor Session');

    // 文件表头:Name / Size / Updated(中文界面走字典)。
    const fileTable = detail.locator('.dsh-invest-strategy-file-table');
    await expect(fileTable).toBeVisible();
    await expect(fileTable.locator('thead')).toContainText(/名称|Name/);
    await expect(fileTable.locator('thead')).toContainText(/大小|Size/);
    await expect(fileTable.locator('thead')).toContainText(/更新|Updated/);

    // About 有 Configuration 与 Hard limits,且不是独立卡片。
    const about = detail.locator('.dsh-invest-strategy-about');
    await expect(about).toContainText(/配置|Configuration/);
    await expect(about).toContainText(/硬性上限|Hard limits/);

    // ── 工具条:搜索框说的是「搜索 Executor Session」,不是列表页的搜索策略文案 ────────
    const search = page.getByTestId('detail-session-search');
    await expect(search).toHaveAttribute('placeholder', /搜索 Executor Session|Search sessions/);

    // 排序是有状态的开关。
    const sort = page.getByTestId('detail-session-sort');
    await sort.click();
    await expect(sort).toHaveAttribute('aria-pressed', 'true');
    await sort.click();
    await expect(sort).toHaveAttribute('aria-pressed', 'false');

    // 日期范围可切,当前 Executor Session 仍在。
    await page.getByTestId('detail-session-range').selectOption('7d');
    await expect(detail.locator('[data-testid^="detail-session-row-"]')).toHaveCount(1);
    await page.getByTestId('detail-session-range').selectOption('all');

    // 列设置:取消账户列后表头消失,勾回恢复。
    await page.getByTestId('detail-columns').click();
    await page.getByTestId('detail-column-accounts').uncheck();
    await expect(detail.locator('thead [data-col="accounts"]')).toBeHidden();
    await page.getByTestId('detail-column-accounts').check();
    await expect(detail.locator('thead [data-col="accounts"]')).toBeVisible();
    await page.getByTestId('detail-columns').click();

    // 导出真实触发 executorSessions.csv 下载,而不是只改 state。
    const downloadPromise = page.waitForEvent('download');
    await page.getByTestId('detail-export').click();
    expect((await downloadPromise).suggestedFilename()).toBe('executorSessions.csv');

    // 刷新重读后行仍在;更多菜单可开可关。
    await page.getByTestId('detail-refresh').click();
    await expect(detail.locator('[data-testid^="detail-session-row-"]')).toHaveCount(1);
    await page.getByTestId('detail-more').click();
    await expect(page.getByTestId('detail-manage-workspace')).toBeVisible();
    await page.keyboard.press('Escape');
    await expect(page.getByTestId('detail-manage-workspace')).toBeHidden();

    // 过滤到 Stopped:当前 Executor Session 是 Created,行消失并给出可断言的空态。
    await page.getByTestId('detail-session-filter').selectOption('stopped');
    await expect(detail.locator('[data-testid^="detail-session-row-"]')).toHaveCount(0);
    await expect(detail).toContainText(/没有匹配的 Executor Session|No executorSessions match/);
    await page.getByTestId('detail-session-filter').selectOption('all');
    await expect(detail.locator('[data-testid^="detail-session-row-"]')).toHaveCount(1);

    // ── 窄屏:390 是验收下限,480/360 是下限两侧的样本 ───────────────────────
    for (const width of [480, 390, 360] as const) {
      await resizePanel(page, width);
      const narrow = await expectFits(page, width);
      expect(narrow.aboutTop).toBeGreaterThanOrEqual(narrow.filesBottom - 1);
      expect(narrow.visibleExecutorSessionColumns).toEqual(['name', 'status', 'accounts']);
      await page.locator('.dsh-invest-trade-root').screenshot({ path: testInfo.outputPath(`us12-strategy-detail-${width}.png`) });
    }

    // ── 窄屏 + 矮视口:内容超过面板高度时,交易页根必须能纵向滚动到底 ──────
    await page.setViewportSize({ width: 1440, height: 620 });
    await resizePanel(page, 390);
    const scroller = page.locator('.dsh-invest-trade-root');
    const scrollMetrics = await scroller.evaluate((element) => ({
      clientHeight: element.clientHeight,
      scrollHeight: element.scrollHeight,
      overflowY: getComputedStyle(element).overflowY,
    }));
    expect(scrollMetrics.overflowY).toBe('auto');
    expect(scrollMetrics.scrollHeight).toBeGreaterThan(scrollMetrics.clientHeight);

    /*
     * 用真实滚轮而不是只改 scrollTop:文件表/明细表各自有 overflow-x:auto 的
     * 滚动容器,它们不能把纵向滚轮吞掉。滚轮落在内容中段,根节点必须往下走。
     */
    const rootBox = await scroller.boundingBox();
    expect(rootBox).not.toBeNull();
    await page.mouse.move(rootBox!.x + rootBox!.width / 2, rootBox!.y + rootBox!.height / 2);
    await page.mouse.wheel(0, 400);
    await page.waitForTimeout(400);
    expect(await scroller.evaluate((element) => element.scrollTop)).toBeGreaterThan(0);

    // 滚到底后 About 必须在视口内,而不是被 tab body 裁掉。
    const aboutBox = await detail.locator('.dsh-invest-strategy-about').boundingBox();
    expect(aboutBox).not.toBeNull();
    expect(aboutBox!.y + aboutBox!.height).toBeLessThanOrEqual(rootBox!.y + rootBox!.height + 1);
    await page.screenshot({ path: testInfo.outputPath('us12-strategy-detail-scroll.png') });
    await scroller.evaluate((element) => { element.scrollTop = 0; });

    // 恢复默认宽度/视口后,进 Executor Session 页,面包屑变成三段。
    await page.setViewportSize({ width: 1440, height: 900 });
    await resizePanel(page, 647);
    await detail.locator('[data-testid^="detail-session-row-"]').first().click();
    await expect(page.locator('.dsh-invest-session-page')).toBeVisible({ timeout: 15_000 });
    await expect(page.locator('.dsh-invest-workspace-breadcrumb')).toContainText('Detail Executor Session');
  });
});
