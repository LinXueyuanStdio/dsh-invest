/** US-EXEC-UI：迁移后的执行会话详情页（新 surface、dock、三宽度）。 */
import { expect, test } from '@playwright/test';
import { openTrading, unique } from './helpers.ts';

test.describe('US-EXEC-UI 执行会话五 tab / 折叠 / 审批', () => {
  test('五 tab、dock 与三个宽度', async ({ page }, testInfo) => {
    test.setTimeout(180_000);
    await openTrading(page);
    const seeded = await page.evaluate(async (name) => {
      const keys = Object.keys(localStorage);
      const prefix = 'dsh-invest:session-workspace:';
      const key = keys.find((entry) => entry.startsWith(prefix));
      const agentSessionId = key === undefined ? '' : key.slice(prefix.length);
      const headers = { 'content-type': 'application/json', ...(agentSessionId === '' ? {} : { 'x-dsh-invest-session': agentSessionId }) };
      const state = await (await fetch('/dsh-invest/trading/state', { headers })).json() as { strategies: { revision: number } };
      const baseRevision = state.strategies.revision;
      const suffix = Math.random().toString(36).slice(2, 8);
      const strategyId = `e2e-executor-ui-${suffix}`;
      const created = await fetch('/dsh-invest/trading/strategies', {
        method: 'POST', headers,
        body: JSON.stringify({ id: strategyId, slug: strategyId, name, createdAt: Date.now(), updatedAt: Date.now(), riskRuleId: 'full-access', baseRevision }),
      });
      if (!created.ok) throw new Error(`strategy ${created.status}: ${await created.text()}`);
      const sessionResponse = await fetch('/dsh-invest/trading/sessions', {
        method: 'POST', headers,
        body: JSON.stringify({
          strategyId, name, slug: `e2e-session-${suffix}`,
          execution: { kind: 'paper', accounts: [{ executorId: 'paper:binance:spot', initialCash: 10000 }] },
          riskRuleId: 'full-access',
        }),
      });
      if (!sessionResponse.ok) throw new Error(`session ${sessionResponse.status}: ${await sessionResponse.text()}`);
      const executorSessionId = (await sessionResponse.json() as { executorSession: { id: string } }).executorSession.id;
      const started = await fetch(`/dsh-invest/trading/sessions/${encodeURIComponent(executorSessionId)}/start`, {
        method: 'POST', headers, body: '{}',
      });
      if (!started.ok) throw new Error(`start ${started.status}: ${await started.text()}`);
      const viewKey = `dsh-invest:workspace-view:${agentSessionId}`;
      localStorage.setItem(viewKey, JSON.stringify({ kind: 'session', strategyId, executorSessionId }));
      return { strategyId, executorSessionId };
    }, unique('e2e-executor-ui'));
    expect(seeded.executorSessionId).not.toBe('');

    await page.reload();
    await openTrading(page);
    const shell = page.locator('[data-session-shell]');
    await expect(shell).toBeVisible({ timeout: 25_000 });
    await expect(shell.locator('h1')).not.toHaveText('执行会话');
    const tabs = {
      chat: /^(对话|Chat)/i, trajectory: /^(轨迹|Trajectory)/i, trade: /^(交易详情|Trading)/i,
      orders: /^(订单历史|Order history)/i, fills: /^(成交历史|Fill history)/i,
    };
    for (const label of Object.values(tabs)) {
      await expect(shell.getByRole('tab', { name: label })).toBeVisible();
    }

    // 触发迁移，再截第一张图。
    await expect(shell.locator('[data-session-status="running"]')).toBeVisible({ timeout: 25_000 });
    await expect(shell.locator('[data-session-body]')).toBeVisible({ timeout: 25_000 });
    await page.waitForTimeout(800);
    await page.screenshot({ path: testInfo.outputPath('us-executor-ui-wide.png'), fullPage: true });

    // 底部 dock 的 tab/执行器多选。
    await expect(shell.locator('[data-dock]')).toBeVisible({ timeout: 25_000 });
    if (await shell.locator('[data-dock]').getAttribute('data-collapsed') === 'true') {
      await shell.locator('[data-dock-fold]').click();
    }
    await expect(shell.locator('[data-dock]')).toHaveAttribute('data-collapsed', 'false');
    await expect(shell.locator('[data-ticket-submit], [data-dock-prompt]').first()).toBeVisible({ timeout: 10_000 });
    await expect(shell.locator('[data-ob-row]').first()).toBeVisible({ timeout: 10_000 });
    await page.screenshot({ path: testInfo.outputPath('us-executor-ui-dock.png'), fullPage: true });

    // 密度菜单与折叠后切 dock tab 的自动展开。
    await shell.locator('[data-chat-mode-trigger]').click();
    await page.locator('[data-chat-mode-option="compact"]').click();
    await expect(shell.locator('[data-chat]')).toHaveAttribute('data-mode', 'compact');
    await shell.locator('[data-dock-fold]').click();
    await expect(shell.locator('[data-dock]')).toHaveAttribute('data-collapsed', 'true');
    await shell.locator('[data-dock-tab="positions"]').click();
    await expect(shell.locator('[data-dock]')).toHaveAttribute('data-collapsed', 'false');
    await shell.locator('[data-dock-tab="order"]').click();

    // 顶部账户筛选、执行器多选都用宿主 Menu。
    await shell.locator('[data-account-filter]').click();
    await expect(page.locator('[data-account-menu]')).toBeVisible();
    await page.keyboard.press('Escape');
    await shell.locator('[data-executor-trigger]').click();
    await expect(page.locator('[data-executor-menu]')).toBeVisible();
    await expect(page.locator('[data-executor-all]')).toBeVisible();
    await page.keyboard.press('Escape');

    await shell.getByRole('tab', { name: tabs.trade }).click();
    await expect(shell.locator('[data-kpi="equity"]')).toBeVisible();
    await page.screenshot({ path: testInfo.outputPath('us-executor-ui-trade.png'), fullPage: true });
    await shell.getByRole('tab', { name: tabs.orders }).click();
    await expect(shell.locator('[data-records="orders"]')).toBeVisible();
    await page.screenshot({ path: testInfo.outputPath('us-executor-ui-orders.png'), fullPage: true });
    await shell.getByRole('tab', { name: tabs.fills }).click();
    await expect(shell.locator('[data-records="fills"]')).toBeVisible();
    await shell.locator('[data-dock-tab="positions"]').click();
    await page.screenshot({ path: testInfo.outputPath('us-executor-ui-positions.png'), fullPage: true });
    await shell.locator('[data-dock-tab="orders"]').click();
    await shell.getByRole('tab', { name: tabs.chat }).click();

    await shell.getByRole('button', { name: /暂停执行会话|Pause/i }).click();
    await expect(shell.locator('[data-session-status]')).toHaveAttribute('data-session-status', 'paused', { timeout: 10_000 });
    await shell.getByRole('button', { name: /继续执行会话|Resume/i }).click();
    await expect(shell.locator('[data-session-status]')).toHaveAttribute('data-session-status', 'running', { timeout: 10_000 });

    for (const width of [1440, 1024, 390] as const) {
      await page.setViewportSize({ width, height: 1000 });
      await page.waitForTimeout(300);
      await page.screenshot({ path: testInfo.outputPath(`us-executor-ui-${String(width)}.png`), fullPage: true });
      const overflow = await page.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth);
      expect(overflow, `no horizontal overflow at ${String(width)}`).toBeLessThanOrEqual(1);
    }

    await shell.getByRole('button', { name: /停止执行会话|Stop/i }).click();
    await expect(shell.locator('[data-session-status]')).toHaveAttribute('data-session-status', 'stopped', { timeout: 10_000 });
  });
});
