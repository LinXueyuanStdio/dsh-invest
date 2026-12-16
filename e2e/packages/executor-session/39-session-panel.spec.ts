/**
 * 用户故事 114：会话面板里的「盯盘」与「交易」。
 *
 * 轨迹：在一个新会话里先生成自选与一条绑定到当前会话的 paper 执行会话 →
 * 收起右侧栏让会话面板停靠 → 面板里出现自选行情和这条执行会话的权益/浮亏/
 * 持仓/待审批 → 点执行会话行进入执行会话整页；再收起右侧栏、点自选行进标的页。
 *
 * 会话先用脚本化模型的一轮文本回复变成非空白（面板开关只在非空白 Chat View 里
 * 出现），自选与执行会话再通过 e2e 的 seed 接口创建（与其它故事同一条路）。
 */

import { expect, test, type Page } from '@playwright/test';
import { appUrl, unique } from '../../support/env.ts';
import { dismissStartupGates } from '../../support/gates.ts';
import { openTrading, seedJsonlSession } from '../../support/trading.ts';
import { seedWatchlist } from '../../support/watchlist.ts';
import { shot } from '../../support/shot.ts';

/** 在会话输入框里发一句话（Lexical contenteditable，`fill` 不进编辑器状态）。 */
async function sendMessage(page: Page, text: string): Promise<void> {
  const composer = page.locator('[data-input-scroll] [contenteditable="true"]').first();
  await expect(composer).toBeVisible({ timeout: 30_000 });
  await composer.click();
  await page.keyboard.insertText(text);
  await expect(composer).toContainText(text.slice(0, 6), { timeout: 10_000 });
  await composer.press('Enter');
}

/** 收起右侧栏：它占着右边时，会话面板没有停靠空间。 */
async function collapseRightSidebar(page: Page): Promise<void> {
  await page.getByRole('button', { name: /收起右侧边栏|Collapse right sidebar/i }).first().click();
  await expect(page.locator('[data-rightbar-collapsed]')).toHaveCount(1, { timeout: 10_000 });
  await page.waitForTimeout(800);
}

/** 会话面板在收起右侧栏后自动停靠；已经关了才点开关。 */
async function openSessionPanel(page: Page): Promise<void> {
  const panel = page.locator('[data-session-panel]').first();
  if ((await panel.count()) === 0 || !(await panel.isVisible().catch(() => false))) {
    await page.locator('[data-session-panel-toggle]').first().click();
  }
  await expect(panel).toBeVisible({ timeout: 10_000 });
}

test.describe('US-114 会话面板的盯盘与交易组件', () => {
  test.skip(process.env.DSH_E2E_SCRIPTED_MODEL !== '1', '需要脚本化模型（DSH_E2E_SCRIPTED_MODEL=1）');

  test('自选行情与当前会话绑定的执行会话出现在会话面板，并且可以点进对应页面', async ({ page }, testInfo) => {
    test.setTimeout(300_000);
    await page.goto(appUrl(), { waitUntil: 'domcontentloaded' });
    await expect(page.locator('body')).toContainText(/探索|DeepSeek|Harness/, { timeout: 20_000 });
    await dismissStartupGates(page);

    const newSession = page.getByRole('button', { name: /^(new session|新建会话|新会话)$/i }).first();
    if (await newSession.isVisible().catch(() => false)) {
      await newSession.click({ timeout: 8_000 }).catch(() => {});
      await page.waitForTimeout(1_500);
      await dismissStartupGates(page);
    }

    await seedWatchlist(page, {
      groups: [{ id: 'g-session-panel', name: 'Watchlist', parentId: null, order: 0 }],
      items: [{
        id: 'm-session-panel',
        venue: 'binance',
        market: 'spot',
        ticker: 'BTC/USDT',
        name: 'Bitcoin',
        groupId: 'g-session-panel',
        order: 0,
        addedAt: Date.now(),
        pinned: true,
      }],
    });

    /*
     * 先让会话有一轮对话：会话面板开关只在非空白的 Chat View 的 header 里出现。
     * `e2e-pine` 是脚本化模型的收尾标记，不触发工具，只回一句话。
     */
    await sendMessage(page, 'e2e-pine 会话面板');
    await expect(page.locator('body')).toContainText(/收到 Pine 信号/, { timeout: 60_000 });

    // 打开投资 tab 让 seed 拿到当前 agent session 的工作区，再建一条绑定到它的执行会话。
    await openTrading(page);
    const seeded = await seedJsonlSession(page, unique('E2E Session Panel'), 'e2e-session-panel');

    await collapseRightSidebar(page);
    await openSessionPanel(page);

    const watchSection = page.locator('[data-session-panel-section="dsh-invest-watchlist.watch"]');
    const watchRow = watchSection.getByTestId('watchlist-panel-row').first();
    await expect(watchRow).toBeVisible({ timeout: 20_000 });
    await expect(watchRow).toContainText('Bitcoin');
    // 报价是真实推送/轮询来的：等到数字出现，而不是只看到名字和占位符。
    await expect(watchRow).toContainText(/\d/, { timeout: 30_000 });

    const tradingSection = page.locator('[data-session-panel-section="dsh-invest.trading"]');
    const tradingRow = tradingSection.locator(
      `[data-testid="session-trading-row"][data-executor-session-id="${seeded.executorSessionId}"]`,
    );
    await expect(tradingRow).toBeVisible({ timeout: 20_000 });
    await expect(tradingSection.getByTestId('session-trading-metric')).toHaveCount(4, { timeout: 20_000 });
    await shot(page, testInfo, 'us114-session-panel');

    await tradingRow.locator('button').click();
    await expect(page.locator(
      `[data-executor-session-page][data-executor-session-id="${seeded.executorSessionId}"]`,
    )).toBeVisible({ timeout: 30_000 });

    await collapseRightSidebar(page);
    await openSessionPanel(page);
    await page.locator('[data-session-panel-section="dsh-invest-watchlist.watch"]')
      .getByTestId('watchlist-panel-row').first().locator('button').click();
    await expect(page.getByTestId('instrument-detail-identity')).toContainText(/Bitcoin|BTC/i, { timeout: 30_000 });
  });
});
