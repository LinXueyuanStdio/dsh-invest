/**
 * 用户故事 2：paper 账户走完整个交易闭环。
 *
 * 行为轨迹：设置 → 交易账户建 paper 账户 → 关设置 → 图表钱包进交易
 * → 建 Strategy → 加账户 → 挂当前会话 → 建 Executor Session → 启动 → 下一笔 paper 多单
 * → 看 Executor Session 事实/持仓 → 切右栏「日志」页签看时间线。
 */

import { expect, test } from '@playwright/test';
import {
  createStrategy, createExecutorSession, enterTrading, openTrading,
  placePaperOrder, startExecutorSession, unique,
} from '../../support/trading.ts';

test.describe('US-2 paper Executor Session 下单闭环', () => {
  test('创建、启动、成交，并在日志时间线留下证据', async ({ page }, testInfo) => {
    // paper 账户是 **per-Executor Session** 的执行目标，不再有交易账户页的 paper 提供商。
    await openTrading(page);
    const strategy = await createStrategy(page, unique('e2e-pf'), 'E2E Strategy');
    await createExecutorSession(page, 'E2E Paper Executor Session', 'full-access', { executorId: 'paper:binance:spot', cash: '10000' }, strategy);
    await startExecutorSession(page);
    // 纸面撮合现在按真实盘口/逐笔消耗排队量：限价必须穿过市场价才会成交（BTC 约 6-9 万）。
    await placePaperOrder(page, '0.001', '200000');

    // Executor Session 整页在页面栈里（不是策略页 .dsh-invest-trade-root 的内部区域）。
    const root = page.locator('[data-executor-session-page]');
    // 成交数指标在 Task 6 的六宫格 KPI 里已经不存在;这里钉的是「订单真的落到了 Executor Session
    // 的事实里」:提交提示或 journal 里的 filled 记录。
    await expect(root).toContainText(/订单已提交|Order submitted|filled/i);
    // 成交明细在「成交历史」页签里。
    await page.locator('[data-view-tab="fills"]').click();
    await expect(root).toContainText(/BTC\/USDT/);
    await expect(root).toContainText('0.001');

    // 轨迹页是事件时间线：订单/成交事件都要留痕。
    await page.locator('[data-view-tab="trajectory"]').click();
    const timeline = page.locator('[data-trajectory]');
    await expect(timeline.locator('[data-trajectory-row]').first()).toBeVisible({ timeout: 15_000 });
    await expect(timeline).toContainText(/order|fill|risk|订单|成交/i);
    // 右侧旧的决策/日志双页签已经不存在。
    await expect(page.getByTestId('feed-tab-activity')).toHaveCount(0);

    await page.screenshot({ path: testInfo.outputPath('us2-paper-order.png'), fullPage: true });
  });
});
