/**
 * 用户故事 5：图表底部的交易面板。
 *
 * 行为轨迹：进入投资 tab 图表 → 看底部面板的账户标签页与空态
 * → 点「连接 Binance」→ 设置直接落在交易账户页。
 *
 * 这条故事验证底部面板真实挂在图表页；空工作区没有账户时给出连接入口，
 * 而不是空白或伪造余额。
 */

import { expect, test } from '@playwright/test';
import { closeSettings, openChart } from './helpers.ts';

test.describe('US-5 图表底部交易面板', () => {
  test('标签页、空态与连接入口都在图表上', async ({ page }, testInfo) => {
    const chart = await openChart(page);
    const panel = page.getByTestId('chart-trading-panel');
    await expect(panel).toBeVisible({ timeout: 20_000 });

    // 底部面板默认折叠:先确认这一条,后面才是用户展开之后的界面。
    await expect(panel).toHaveClass(/is-collapsed/);
    await panel.getByTestId('chart-trading-collapse').click();
    await expect(panel).not.toHaveClass(/is-collapsed/);

    for (const tab of ['balance', 'positions', 'orders', 'algos', 'trades', 'orderHistory', 'strategies']) {
      await expect(panel.getByTestId(`chart-trading-tab-${tab}`)).toBeVisible();
    }

    await expect(panel).toContainText(/连接 Binance 以查看你的账户|Connect Binance to see your account/);
    await expect(panel).toContainText(/余额、持仓和订单|balances, positions, and orders/);
    await expect(panel.getByTestId('chart-trading-connect')).toBeVisible();

    // 高度可调:把上沿往上拖 80px,面板应该跟着长高。
    const handle = panel.getByTestId('chart-trading-resize');
    await expect(handle).toBeVisible();
    const before = await panel.boundingBox();
    const bar = await handle.boundingBox();
    if (before === null || bar === null) throw new Error('量不到面板或拖动条的位置');
    await page.mouse.move(bar.x + bar.width / 2, bar.y + bar.height / 2);
    await page.mouse.down();
    await page.mouse.move(bar.x + bar.width / 2, bar.y - 80, { steps: 6 });
    await page.mouse.up();
    await expect.poll(async () => (await panel.boundingBox())?.height ?? 0).toBeGreaterThan(before.height + 40);
    // 等图表首屏行情到位，让截图同时包含图表和底部面板。
    await page.waitForTimeout(2_500);
    await page.screenshot({ path: testInfo.outputPath('us5-chart-trading-panel.png'), fullPage: true });

    // 连接入口不是装饰：它直接打开设置里的交易账户 tab。
    await panel.getByTestId('chart-trading-connect').click();
    const dialog = page.locator('.dsh-invest-dialog');
    await expect(dialog).toBeVisible({ timeout: 20_000 });
    await expect(dialog.getByRole('tab', { name: /交易账户|Trading accounts/i }).first()).toHaveAttribute('aria-selected', 'true');
    await closeSettings(page);
    await expect(chart).toBeVisible();
  });
});
