/** US-EXEC-APPROVAL：真实执行会话上注入 pending approval，验证审批卡与 allow 请求。 */
import { expect, test } from '@playwright/test';
import { openTrading, unique } from './helpers.ts';

test('审批卡出现，批准请求打到 host，随后 composer 折叠', async ({ page }, testInfo) => {
  test.setTimeout(90_000);
  await openTrading(page);
  const seeded = await page.evaluate(async (name) => {
    const keys = Object.keys(localStorage);
    const prefix = 'dsh-invest:session-workspace:';
    const key = keys.find((entry) => entry.startsWith(prefix));
    const agentSessionId = key === undefined ? '' : key.slice(prefix.length);
    const headers = { 'content-type': 'application/json', ...(agentSessionId === '' ? {} : { 'x-dsh-invest-session': agentSessionId }) };
    const state = await (await fetch('/dsh-invest/trading/state', { headers })).json() as { strategies: { revision: number } };
    const suffix = Math.random().toString(36).slice(2, 8);
    const strategyId = `e2e-approval-${suffix}`;
    const created = await fetch('/dsh-invest/trading/strategies', {
      method: 'POST', headers,
      body: JSON.stringify({ id: strategyId, slug: strategyId, name, createdAt: Date.now(), updatedAt: Date.now(), riskRuleId: 'full-access', baseRevision: state.strategies.revision }),
    });
    if (!created.ok) throw new Error(`strategy ${created.status}: ${await created.text()}`);
    const sessionResponse = await fetch('/dsh-invest/trading/sessions', {
      method: 'POST', headers,
      body: JSON.stringify({
        strategyId, name, slug: `e2e-approval-session-${suffix}`,
        execution: { kind: 'paper', accounts: [{ executorId: 'paper:binance:spot', initialCash: 10000 }] },
        riskRuleId: 'full-access',
      }),
    });
    if (!sessionResponse.ok) throw new Error(`session ${sessionResponse.status}: ${await sessionResponse.text()}`);
    const executorSessionId = (await sessionResponse.json() as { executorSession: { id: string } }).executorSession.id;
    const started = await fetch(`/dsh-invest/trading/sessions/${encodeURIComponent(executorSessionId)}/start`, { method: 'POST', headers, body: '{}' });
    if (!started.ok) throw new Error(`start ${started.status}: ${await started.text()}`);
    localStorage.setItem(`dsh-invest:workspace-view:${agentSessionId}`, JSON.stringify({ kind: 'session', strategyId, executorSessionId }));
    return { executorSessionId };
  }, unique('e2e-approval'));
  expect(seeded.executorSessionId).not.toBe('');

  let approved = false;
  let approvalPosts = 0;
  await page.route('**/dsh-invest/executor-sessions/**', async (route) => {
    const request = route.request();
    const url = new URL(request.url());
    if (request.method() === 'POST' && /\/approvals\/[^/]+$/.test(url.pathname)) {
      approvalPosts += 1;
      approved = true;
      await route.fulfill({ status: 200, contentType: 'application/json', body: JSON.stringify({ ok: true }) });
      return;
    }
    if (request.method() !== 'GET') { await route.fallback(); return; }
    const response = await route.fetch();
    const body = await response.json() as { approvals?: unknown[]; executors?: { executorId: string; accountId: string }[] };
    const executor = body.executors?.[0];
    if (executor !== undefined) {
      body.approvals = approved ? [] : [{
        actionId: 'act-approval-e2e',
        target: { kind: 'executor', executorId: executor.executorId, accountId: executor.accountId },
        order: 'BUY 0.001 ETH/BTC · limit 0.0282', notional: 'USDT 0.0000282',
        reason: '超过本会话单笔上限', remainingMs: 300_000, policy: 'human', deadline: Date.now() + 300_000,
      }];
    }
    await route.fulfill({ response, json: body });
  });

  await page.reload();
  await openTrading(page);
  const shell = page.locator('[data-session-shell]');
  await expect(shell).toBeVisible({ timeout: 25_000 });
  await expect(shell.locator('[data-approval-panel]')).toBeVisible({ timeout: 15_000 });
  await page.screenshot({ path: testInfo.outputPath('approval-pending.png'), fullPage: true });
  await shell.locator('[data-approval-action="allow"]').click();
  await expect(shell.locator('[data-approval-panel]')).toHaveCount(0, { timeout: 15_000 });
  expect(approvalPosts).toBe(1);
  await expect(shell.locator('[data-dock]')).toHaveAttribute('data-collapsed', 'true');
  await page.screenshot({ path: testInfo.outputPath('approval-collapsed.png'), fullPage: true });
});
