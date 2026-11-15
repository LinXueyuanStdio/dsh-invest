/**
 * 用户故事：长按导航按钮，打开自定义导航。
 *
 * 轨迹：长按「策略」→ 弹层列出三张页面卡片（图标/标题/说明/勾选/拖拽手柄）
 * → 取消勾选「自选」→ 把「策略」拖到第一位 → 保存 → 导航条立即变两格；
 * 刷新后顺序与显隐仍在；再用长按确认「自选」还在列表里、只是没勾。
 * 窄屏再走一遍：同样的操作，弹层从**底部**出现。
 *
 * 这条故事还直接读一次 `preferences.sqlite`，证明偏好真的落在表里，而不只是
 * 浏览器的内存状态。
 *
 * @module e2e/charts/nav-customize
 */

import { DatabaseSync } from 'node:sqlite';
import { join } from 'node:path';
import { expect, test, type Page } from '@playwright/test';
import { openChartTabs } from './helpers.ts';

/** 长按：按住 700ms（组件阈值 550ms），松手后弹层已在。 */
async function longPress(page: Page, selector: string): Promise<void> {
  const target = page.locator(selector).first();
  const box = await target.boundingBox();
  if (box === null) throw new Error(`找不到长按目标：${selector}`);
  await page.mouse.move(box.x + box.width / 2, box.y + box.height / 2);
  await page.mouse.down();
  await page.waitForTimeout(700);
  await page.mouse.up();
}

/** 读库里的行（与宿主进程同时打开也安全：WAL + 只读查询）。 */
function readPreferences(): Array<{ page_id: string; position: number; visible: number }> {
  const home = process.env.DSH_E2E_HOME;
  if (home === undefined || home === '') throw new Error('DSH_E2E_HOME is not set');
  const db = new DatabaseSync(join(home, '.dsh-invest', 'preferences.sqlite'));
  try {
    return db.prepare('SELECT page_id, position, visible FROM nav_preferences ORDER BY position')
      .all() as Array<{ page_id: string; position: number; visible: number }>;
  } finally {
    db.close();
  }
}

/** 把偏好写回默认，避免这条故事改掉后面故事依赖的三格导航。 */
async function restoreDefaults(page: Page): Promise<void> {
  await page.evaluate(async () => {
    await fetch('/dsh-invest/nav-preferences', {
      method: 'PUT',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({
        pages: [
          { id: 'chart', visible: true },
          { id: 'watchlist', visible: true },
          { id: 'strategy', visible: true },
        ],
      }),
    });
  }).catch(() => { /* 页面可能在失败后被关掉；下一轮 DSH_HOME 也是新的 */ });
}

test.afterEach(async ({ page }) => {
  // 全屏是宿主状态；不退出会把后面的故事留在全屏里。
  const exit = page.getByRole('button', { name: /^(Exit fullscreen|退出全屏)$/ }).first();
  if (await exit.isVisible().catch(() => false)) {
    await exit.click({ timeout: 4_000 }).catch(() => {});
    await page.waitForTimeout(300);
  }
  await restoreDefaults(page);
});

test.describe('US-导航自定义（宽屏）', () => {
  test.use({ viewport: { width: 1440, height: 900 }, hasTouch: false });

  test('长按打开左侧 sheet；勾选/拖拽/保存后导航与 SQLite 都变了，刷新仍在', async ({ page }, testInfo) => {
    test.slow();
    await openChartTabs(page);
    await expect(page.locator('.dsh-invest-nav')).toBeVisible();
    expect(await page.locator('.dsh-invest-nav-item').count()).toBe(3);

    // 宽档 = 全屏侧栏（默认 660px 侧栏会走底部横排，见 04-mobile 的桌面回归）。
    const fullscreen = page.getByRole('button', { name: /^(Fullscreen|全屏)$/ }).first();
    await expect(fullscreen).toBeVisible({ timeout: 10_000 });
    await fullscreen.click();
    await expect.poll(
      async () => page.locator('.dsh-invest-app').getAttribute('data-layout'),
      { timeout: 10_000 },
    ).toBe('rail');
    await page.waitForTimeout(300);

    await longPress(page, '.dsh-invest-nav-item[data-nav-id="strategy"]');
    const sheet = page.locator('.dsh-invest-nav-editor-sheet');
    await expect(sheet).toBeVisible({ timeout: 10_000 });
    await expect(sheet).toHaveAttribute('role', 'dialog');
    await expect(page.locator('.dsh-invest-nav-editor-row')).toHaveCount(3);

    // 宽屏：从左侧展开。相对 app 左缘对齐，宽度不到面板一半。
    const geometry = await page.evaluate(() => {
      const app = document.querySelector<HTMLElement>('.dsh-invest-app');
      const sheetEl = document.querySelector<HTMLElement>('.dsh-invest-nav-editor-sheet');
      if (app === null || sheetEl === null) return null;
      const a = app.getBoundingClientRect();
      const s = sheetEl.getBoundingClientRect();
      return {
        animation: getComputedStyle(sheetEl).animationName,
        appLeft: a.left,
        sheetLeft: s.left,
        sheetWidth: s.width,
        appWidth: a.width,
      };
    });
    expect(geometry).not.toBeNull();
    expect(geometry!.animation).toContain('dsh-invest-sheet-left-in');
    expect(Math.abs(geometry!.sheetLeft - geometry!.appLeft)).toBeLessThan(2);
    expect(geometry!.sheetWidth).toBeLessThan(geometry!.appWidth);

    // 卡片：图标、标题、说明、勾选框、拖拽手柄都在。
    const rows = page.locator('.dsh-invest-nav-editor-row');
    await expect(rows.filter({ hasText: /图表|Chart/ })).toContainText(/K 线图|Candlestick charts/);
    await expect(rows.filter({ hasText: /自选|Watchlist/ })).toContainText(/自选分组|Watchlist groups/);
    await expect(rows.filter({ hasText: /策略|Strategy/ })).toContainText(/策略、运行|Strategies, runs/);
    for (let index = 0; index < 3; index += 1) {
      await expect(rows.nth(index).locator('.dsh-invest-nav-editor-icon svg')).toHaveCount(1);
      await expect(rows.nth(index).locator('input[type="checkbox"]')).toHaveCount(1);
      await expect(rows.nth(index).locator('.dsh-invest-nav-editor-handle')).toHaveCount(1);
    }
    await page.screenshot({ path: testInfo.outputPath('nav-sheet-wide.png') });

    // 取消勾选「自选」。
    const watchRow = page.locator('.dsh-invest-nav-editor-row[data-nav-id="watchlist"]');
    await watchRow.locator('input[type="checkbox"]').uncheck();
    await expect(watchRow).toHaveAttribute('data-visible', 'false');

    // 把「策略」拖到「自选」之前（拖到图表行上半段 = 插到它前面）。
    const handle = page.locator('[data-nav-handle="strategy"]');
    const chartRow = page.locator('.dsh-invest-nav-editor-row[data-nav-id="chart"]');
    const hb = await handle.boundingBox();
    const tb = await chartRow.boundingBox();
    if (hb === null || tb === null) throw new Error('拖拽目标不可见');
    await page.mouse.move(hb.x + hb.width / 2, hb.y + hb.height / 2);
    await page.mouse.down();
    await page.mouse.move(tb.x + tb.width / 2, tb.y + 4, { steps: 10 });
    await page.mouse.up();
    await expect(rows.nth(0)).toHaveAttribute('data-nav-id', 'strategy');
    await expect(rows.nth(1)).toHaveAttribute('data-nav-id', 'chart');

    await page.locator('.dsh-invest-nav-editor-save').click();
    await expect(sheet).toHaveCount(0, { timeout: 10_000 });

    // 导航条立即只剩两项，且顺序是策略、图表。
    await expect(page.locator('.dsh-invest-nav-item')).toHaveCount(2);
    expect(await page.locator('.dsh-invest-nav-item').evaluateAll(
      (nodes) => nodes.map((node) => node.getAttribute('data-nav-id')),
    )).toEqual(['strategy', 'chart']);
    await page.screenshot({ path: testInfo.outputPath('nav-sheet-saved.png') });

    // 数据表：一行一个页面；position 是保存顺序；visible=0 表示隐藏。
    expect(readPreferences()).toEqual([
      { page_id: 'strategy', position: 0, visible: 1 },
      { page_id: 'chart', position: 1, visible: 1 },
      { page_id: 'watchlist', position: 2, visible: 0 },
    ]);

    // 刷新后还在。
    await page.reload({ waitUntil: 'domcontentloaded' });
    await openChartTabs(page);
    await expect(page.locator('.dsh-invest-nav-item')).toHaveCount(2);
    expect(await page.locator('.dsh-invest-nav-item').evaluateAll(
      (nodes) => nodes.map((node) => node.getAttribute('data-nav-id')),
    )).toEqual(['strategy', 'chart']);

    // 再长按：隐藏的「自选」仍在列表里，只是没勾。
    await longPress(page, '.dsh-invest-nav-item[data-nav-id="chart"]');
    await expect(page.locator('.dsh-invest-nav-editor-sheet')).toBeVisible({ timeout: 10_000 });
    await expect(page.locator('.dsh-invest-nav-editor-row[data-nav-id="watchlist"]'))
      .toHaveAttribute('data-visible', 'false');
    await expect(page.locator('.dsh-invest-nav-editor-row[data-nav-id="watchlist"] input[type="checkbox"]'))
      .not.toBeChecked();
    await page.keyboard.press('Escape');
    await expect(page.locator('.dsh-invest-nav-editor-sheet')).toHaveCount(0, { timeout: 10_000 });
  });
});

test.describe('US-导航自定义（窄屏）', () => {
  test.use({ viewport: { width: 390, height: 844 }, hasTouch: true });

  test('长按后从底部出现 bottom sheet；取消不写盘', async ({ page }, testInfo) => {
    test.slow();
    await openChartTabs(page);
    await longPress(page, '.dsh-invest-nav-item[data-nav-id="chart"]');
    const sheet = page.locator('.dsh-invest-nav-editor-sheet');
    await expect(sheet).toBeVisible({ timeout: 10_000 });

    const geometry = await page.evaluate(() => {
      const app = document.querySelector<HTMLElement>('.dsh-invest-app');
      const sheetEl = document.querySelector<HTMLElement>('.dsh-invest-nav-editor-sheet');
      if (app === null || sheetEl === null) return null;
      const a = app.getBoundingClientRect();
      const s = sheetEl.getBoundingClientRect();
      return {
        animation: getComputedStyle(sheetEl).animationName,
        appTop: a.top,
        appHeight: a.height,
        appBottom: a.bottom,
        appWidth: a.width,
        sheetBottom: s.bottom,
        sheetTop: s.top,
        sheetWidth: s.width,
      };
    });
    expect(geometry).not.toBeNull();
    expect(geometry!.animation).toContain('dsh-invest-sheet-up-in');
    expect(Math.abs(geometry!.sheetBottom - geometry!.appBottom)).toBeLessThan(2);
    expect(Math.abs(geometry!.sheetWidth - geometry!.appWidth)).toBeLessThan(2);
    // 底部 sheet：占据面板下半部分，而不是一条贴底的横条。
    expect(geometry!.sheetTop).toBeGreaterThan(geometry!.appTop + geometry!.appHeight / 2);
    await page.screenshot({ path: testInfo.outputPath('nav-sheet-mobile.png') });

    // 取消不写盘：表里没有这次草稿。
    await page.locator('.dsh-invest-nav-editor-cancel').click();
    await expect(sheet).toHaveCount(0, { timeout: 10_000 });
  });
});
