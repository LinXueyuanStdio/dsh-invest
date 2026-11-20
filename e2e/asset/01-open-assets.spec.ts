/**
 * 用户故事 1：从交易页回到投资导航组，打开「资产」。
 *
 * 行为轨迹：进交易页 → 建 Strategy → 建一条 paper Executor Session（不启动，不需要行情）
 * → 点一级导航「资产」→ 账户分类是空态 → 切到「策略」→ 看到策略组合与空持仓。
 *
 * 断言只看「出现/消失/计数」,不绑定某一刻的权益数字:paper 账户是 Executor Session 的内部账,
 * 不出现在账户切片里;策略切片仍然存在,这正是资产页要展示的东西。
 */

import { expect, test } from '@playwright/test';
import {
  createExecutorSession,
  createStrategy,
  openTrading,
  unique,
} from '../trading/helpers.ts';
import { assetsSurface, openAssets } from './helpers.ts';

test.describe('US-1 打开资产页', () => {
  test('账户空态、策略组合与空持仓都是可读的', async ({ page }, testInfo) => {
    const strategyName = 'E2E Assets';
    await openTrading(page);
    await createStrategy(page, unique('e2e-asset'), strategyName);
    await createExecutorSession(page, 'E2E Assets Executor Session', 'full-access', {
      executorId: 'paper:binance:spot',
      cash: '10000',
    });

    const root = await openAssets(page);
    const surface = assetsSurface(page);

    // 页面标题、两个切片入口与空账户提示。
    await expect(surface).toContainText(/Assets|资产/);
    await expect(surface).toContainText(/Total equity|总权益/);
    await expect(surface).toContainText(/No portfolios in this category yet|这个分类下还没有组合/);

    const strategyTab = surface.getByRole('tab', { name: /Strategies|策略/ });
    await expect(strategyTab).toBeVisible();
    await expect(strategyTab).toContainText('1');
    await strategyTab.click();

    // 策略切片:策略名、敞口汇总与空持仓。
    await expect(surface).toContainText(strategyName);
    await expect(surface).toContainText(/Gross exposure|毛敞口/);
    await expect(surface).toContainText(/No open positions|没有持仓/);

    // 刷新是真实动作:按钮回到可用状态,页面不进入永恒转圈。
    const refresh = surface.locator('button[aria-label]').first();
    await expect(refresh).toBeEnabled({ timeout: 15_000 });

    await page.screenshot({ path: testInfo.outputPath('asset-strategy.png'), fullPage: true });
    await expect(root).toBeVisible();
  });
});
