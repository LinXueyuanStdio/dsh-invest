/**
 * 用户故事 6:策略工作区壳。
 *
 * 行为轨迹:建 paper 账户 → 管理工作区建 Portfolio/Run → 返回策略列表
 * → 打开策略详情 → 打开 Run → 用面包屑菜单回到策略详情。
 *
 * 这一条只钉**导航与布局**,不替代 US-2 的下单闭环。
 */

import { expect, test } from '@playwright/test';
import {
  addAccountAndAttach, closeSettings, createPaperAccount, createPortfolio, createRun,
  enterTrading, openTrading, unique,
} from './helpers.ts';

test.describe('US-6 策略工作区壳', () => {
  test('列表、详情、Run 与面包屑菜单可用', async ({ page }, testInfo) => {
    await openTrading(page, { accounts: true });
    const account = await createPaperAccount(page);
    await closeSettings(page);
    await enterTrading(page);

    const portfolio = await createPortfolio(page, unique('e2e-workspace'), 'Workspace Strategy');
    await addAccountAndAttach(page, portfolio, account);
    await createRun(page, 'Workspace Run', 'autonomous');

    await page.locator('.dsh-invest-workspace-legacy-bar button').click();
    const list = page.locator('.dsh-invest-strategy-list');
    await expect(list).toBeVisible({ timeout: 15_000 });
    await expect(list).toContainText('Workspace Strategy');
    // 行内动作与 Last 列必须在真实宽度下都还在视口里:表格不是靠横向滚动才能用。
    await expect(page.getByTestId(`strategy-run-${portfolio}`)).toBeInViewport();
    await expect(page.locator('.dsh-invest-strategy-table')).toContainText('Last');
    await page.screenshot({ path: testInfo.outputPath('us6-strategy-list.png'), fullPage: true });

    /*
     * 列降级看的是**面板**宽度,不是视口:侧栏折叠/拖拽时视口不动。
     * 每个宽度都同时读容器实际宽度,再断言该档位该藏的列真的藏了、动作列还在。
     */
    const displayOf = async (col: string): Promise<string> =>
      page.locator(`.dsh-invest-strategy-table [data-col="${col}"]`).first()
        .evaluate((cell) => getComputedStyle(cell).display);
    for (const width of [720, 620, 560, 500]) {
      await page.setViewportSize({ width, height: 900 });
      await page.waitForTimeout(250);
      const panel = await page.locator('.dsh-invest-trade-root').evaluate((root) => root.clientWidth);
      const hidden = {
        last: await displayOf('last') === 'none',
        sources: await displayOf('sources') === 'none',
        accounts: await displayOf('accounts') === 'none',
        risk: await displayOf('risk') === 'none',
      };
      if (panel <= 560) {
        expect(hidden, `panel=${panel} @viewport ${width}`).toEqual({ last: true, sources: true, accounts: true, risk: true });
      } else if (panel <= 720) {
        expect(hidden, `panel=${panel} @viewport ${width}`).toEqual({ last: true, sources: true, accounts: false, risk: false });
      } else {
        expect(hidden, `panel=${panel} @viewport ${width}`).toEqual({ last: false, sources: false, accounts: false, risk: false });
      }
      // 动作列不在任何降级档里:窄到 500 也必须还在视口内(贴右常驻)。
      expect(await displayOf('actions')).not.toBe('none');
      await expect(page.getByTestId(`strategy-run-${portfolio}`)).toBeInViewport();
      await page.screenshot({ path: testInfo.outputPath(`us6-${width}-list.png`), fullPage: true });
    }

    // 675px:设计稿的单列断点。策略行动作仍要在视口里,不能靠横向滚动才能用。
    await page.setViewportSize({ width: 675, height: 900 });
    await page.waitForTimeout(250);
    await expect(page.getByTestId(`strategy-run-${portfolio}`)).toBeInViewport();
    await page.screenshot({ path: testInfo.outputPath('us6-675-list.png'), fullPage: true });
    await page.setViewportSize({ width: 1440, height: 900 });
    await page.waitForTimeout(250);

    await list.locator(`[data-testid="strategy-open-${portfolio}"]`).click();
    const detail = page.locator('.dsh-invest-strategy-detail');
    await expect(detail).toBeVisible();
    await expect(detail).toContainText('Workspace Run');
    await page.screenshot({ path: testInfo.outputPath('us6-strategy-detail.png'), fullPage: true });

    await detail.locator('tbody button.dsh-invest-strategy-link').first().click();
    const runRoot = page.locator('.dsh-invest-trade-root');
    await expect(runRoot).toBeVisible({ timeout: 15_000 });
    await expect(page.getByTestId('trading-manual-order')).toBeVisible();
    // 风控策略标题只有一组真 key;旧稿里的 trading.risk.policies 不该被渲染。
    await expect(page.locator('body')).not.toContainText('trading.risk.policies');
    await expect(runRoot).toContainText(/Active risk policies|生效的风控策略/);
    await page.screenshot({ path: testInfo.outputPath('us6-run-status.png'), fullPage: true });

    /*
     * 抽屉和启动器都 portal 到 body:遮罩必须盖住**整页**,而不是只盖侧栏。
     * 675px 下同时验证 Esc 关闭、body 滚动锁回滚、焦点回到触发按钮。
     */
    await page.setViewportSize({ width: 675, height: 900 });
    await page.waitForTimeout(250);
    const viewport = page.viewportSize()!;
    await page.getByTestId('trading-manual-order').click();
    await expect(page.getByTestId('order-instrument')).toBeVisible({ timeout: 15_000 });
    await expect(page.getByTestId('order-place')).toBeDisabled();
    const drawerOverlay = page.locator('.dsh-invest-order-drawer-overlay');
    const drawerBox = await drawerOverlay.boundingBox();
    expect(drawerBox).not.toBeNull();
    expect(drawerBox!.x).toBeLessThanOrEqual(0.5);
    expect(drawerBox!.y).toBeLessThanOrEqual(0.5);
    expect(drawerBox!.width).toBeGreaterThanOrEqual(viewport.width - 1);
    expect(drawerBox!.height).toBeGreaterThanOrEqual(viewport.height - 1);
    expect(await page.evaluate(() => document.body.style.overflow)).toBe('hidden');
    await page.screenshot({ path: testInfo.outputPath('us6-manual-order-675.png'), fullPage: true });
    await page.keyboard.press('Escape');
    await expect(page.getByTestId('order-instrument')).toBeHidden({ timeout: 15_000 });
    await expect(page.getByTestId('trading-manual-order')).toBeFocused();
    expect(await page.evaluate(() => document.body.style.overflow)).toBe('');

    await page.getByTestId('trading-strategy-segment').click();
    await expect(page.getByRole('menu')).toBeVisible();
    await page.screenshot({ path: testInfo.outputPath('us6-strategy-menu-675.png'), fullPage: true });
    await page.getByRole('menuitem').filter({ hasText: 'Workspace Strategy' }).first().click();
    await expect(detail).toBeVisible();

    // 运行启动器同样 portal 到 body,并且 Esc 关闭后焦点回到「运行新实例」。
    const runButton = page.getByTestId('trading-run-strategy');
    await runButton.click();
    const launcher = page.locator('.dsh-invest-backtest-overlay');
    await expect(launcher).toBeVisible();
    const launcherBox = await launcher.boundingBox();
    expect(launcherBox).not.toBeNull();
    expect(launcherBox!.x).toBeLessThanOrEqual(0.5);
    expect(launcherBox!.y).toBeLessThanOrEqual(0.5);
    expect(launcherBox!.width).toBeGreaterThanOrEqual(viewport.width - 1);
    expect(launcherBox!.height).toBeGreaterThanOrEqual(viewport.height - 1);
    await page.screenshot({ path: testInfo.outputPath('us6-run-launcher-675.png'), fullPage: true });
    await page.keyboard.press('Escape');
    await expect(launcher).toBeHidden({ timeout: 15_000 });
    await expect(runButton).toBeFocused();

    await page.setViewportSize({ width: 1440, height: 900 });
  });
});
