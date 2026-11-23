import { expect, test } from '@playwright/test';
import { appendJsonlSessionEvents, openSeededExecutorSession, openTrading, seedJsonlSession } from './helpers.ts';

test('journal reconnect', async ({ page }) => {
  test.setTimeout(60_000);
  await openTrading(page);
  const seeded = await seedJsonlSession(page, 'Chat Journal Reconnect', 'e2e-chat-reconnect');
  await appendJsonlSessionEvents(seeded.executorSessionId, [
    { type: 'turn/start', data: { turn: 1 } },
    { type: 'step/start', data: { turn: 1, step: 1 } },
  ]);
  let failed = false;
  await page.route('**/executor-sessions/*/journal*', async (route) => {
    if (!failed) { failed = true; await route.abort(); return; }
    await route.continue();
  });
  await openSeededExecutorSession(page, seeded);
  const shell = page.locator('[data-session-shell]');
  await expect(shell).toBeVisible({ timeout: 25_000 });
  await page.waitForTimeout(500);
  expect(failed).toBe(true);
  await appendJsonlSessionEvents(seeded.executorSessionId, [{ type: 'step/start', data: { turn: 1, step: 9 } }]);
  await expect(shell.locator('[data-chat]')).toContainText(/step 9|第 9 步/i, { timeout: 20_000 });
});
