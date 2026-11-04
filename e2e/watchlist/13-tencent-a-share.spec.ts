/**
 * 用户故事 13：腾讯 A 股数据源（独立 provider 插件的真实页面验收）。
 *
 * 行为轨迹：打开自选 → 点「+」→ 在手动输入行写 tencent:600519 → 加入
 * → 看到 TENCENT 的真实 A 股价格 → 点行 → 新 tab → Invest
 * → 图表切到 TENCENT.HOST:600519 → 设置 → 金融数据里看见插件源。
 *
 * 这条故事同时回答三件事：
 *  1. `dsh-invest-provider-tencent-finance` 真的被 `dsh plugin add` 装进了隔离 profile；
 *  2. 手动输入行真的能把 A 股加入自选，行情走 HostFeed → 腾讯；
 *  3. 图表页从 `/sources` 注册了插件 venue，并能画出来。
 *
 * 价格只断言形状（真实端点在变），不断言某一刻的具体数字；A 股收盘后状态是
 * Stale，所以状态行接受 实时/Stale/延迟/过期。
 */

import { expect, test } from '@playwright/test';
import { openWatchlist, resetWatchlist, surface } from './helpers.ts';

test.describe('US-13 腾讯 A 股数据源', () => {
  test.beforeEach(async ({ page }) => {
    await openWatchlist(page);
    await resetWatchlist(page);
  });

  test('手动加入 tencent:600519 → 有价 → TENCENT.HOST 图表 → 设置里看见插件', async ({ page }, testInfo) => {
    test.setTimeout(240_000);
    const panel = surface(page);
    const dialog = page.getByTestId('batch-dialog');

    await panel.getByTestId('batch-add-button').click();
    await expect(dialog).toBeVisible();

    // 这一版新增的手动输入行：placeholder 自己就是 A 股写法。
    const manual = dialog.getByTestId('batch-manual-input');
    await expect(manual).toHaveAttribute('placeholder', /tencent:600519/);
    await manual.fill('tencent:600519');
    await dialog.getByTestId('batch-manual-add').click();

    // 行情是异步的：先等表格行出现真实价格，再关弹窗。
    const row = page.locator('tbody tr').filter({ hasText: '600519' }).first();
    await expect(row).toContainText(/[\d,]+\.[\d]{2}/, { timeout: 30_000 });
    await page.keyboard.press('Escape');
    await expect(dialog).toBeHidden();

    await expect(row).toBeVisible();
    await expect(row).toContainText('TENCENT');
    await expect(row).toContainText(/[+-]\d+\.\d{2}%/);
    await expect(row).not.toContainText('—');
    // 收盘后是 Stale、盘前/延迟是 Delay；不把「实时」写成硬要求。
    await expect(panel).toContainText(/实时|Stale|延迟|Delay|过期|Live/);

    // 首启会先写一份空 watchlist.json 并显示一次性状态行。刷新一次：
    // 既让那条提示消失，也顺带证明 tencent:600519 真的落盘了。
    await page.reload({ waitUntil: 'domcontentloaded' });
    await openWatchlist(page);
    const restoredPanel = surface(page);
    const restored = page.locator('tbody tr').filter({ hasText: '600519' }).first();
    await expect(restored).toContainText(/[\d,]+\.[\d]{2}/, { timeout: 30_000 });
    await expect(restoredPanel).not.toContainText(/No watchlist\.json|empty one was created/);
    await page.waitForTimeout(800);
    await page.screenshot({ path: testInfo.outputPath('us13-tencent-watchlist.png') });

    // 点行 → 新 tab → Invest：图表页从自选的活动标的接手。
    await restored.click();
    await page.waitForTimeout(500);
    await page.getByRole('button', { name: /New tab|新建标签页|新标签页/ }).first().click();
    await page.waitForTimeout(2_000);
    await page.getByRole('button', { name: /^(Invest|投资)$/ }).first().click();

    const chart = page.locator('.dsh-invest-chart-root');
    await expect(chart).toBeVisible({ timeout: 30_000 });
    // 标的段在图表头/状态行里;不再依赖某个具体的徽标元素(它随版式改过名)。
    // 图表写出去只有裸写法(`TENCENT:600519`);`.HOST` 只在读取期归一,不再显示。
    await expect(chart).toContainText('TENCENT', { timeout: 20_000 });
    await expect(chart).toContainText('600519');
    // 前一条故事可能把图表的「自选」侧栏留在打开状态：它会把画布挤没。
    // 用户要看的也是行情本身，所以先把侧栏收起来。
    // Vela 为每个侧栏都渲染一个 Close；只有当前打开的那一个是可见的。
    // 不能直接 locator('.vela-panel-close')：多个元素时 isVisible() 看的是第一个（隐藏的）。
    const panelClose = page.locator('.vela-panel-close:visible').first();
    // 侧栏是异步恢复的：先等它出现，再点关闭（否则会点空，画布仍被盖住）。
    await panelClose.waitFor({ state: 'visible', timeout: 3_000 }).catch(() => {});
    if (await panelClose.isVisible().catch(() => false)) {
      await panelClose.click();
      await expect(page.locator('.dsh-invest-ext-rich')).toBeHidden({ timeout: 5_000 }).catch(() => {});
      await page.waitForTimeout(800);
    }
    // 等首屏 K 线画出来，让截图不是空 canvas。
    await page.waitForTimeout(3_000);
    await page.screenshot({ path: testInfo.outputPath('us13-tencent-chart.png'), fullPage: true });

    // 安装证据：设置 → 金融数据 → 插件提供的数据源里真的有它。
    await page.locator('.dsh-invest-chart-settings').click();
    const prefs = page.locator('.dsh-invest-dialog');
    await expect(prefs).toBeVisible({ timeout: 20_000 });
    await prefs.getByRole('tab', { name: /金融数据|Market data/ }).first().click();
    // 插件源在列表下方：先滚到它、断言真的可见，再截图（只 toContainText 会拍到折叠区外）。
    // 界面语言可能是 en —— 源名是双语的,断言要两种都认。
    const pluginRow = prefs.locator('.dsh-invest-dialog-plugin')
      .filter({ hasText: /腾讯行情|Tencent Finance/ }).first();
    await expect(pluginRow).toBeVisible({ timeout: 20_000 });
    await pluginRow.scrollIntoViewIfNeeded();
    await expect(pluginRow).toContainText('tencent');
    await page.waitForTimeout(500);
    await page.screenshot({ path: testInfo.outputPath('us13-tencent-installed.png'), fullPage: true });
    await page.keyboard.press('Escape');
  });
});
