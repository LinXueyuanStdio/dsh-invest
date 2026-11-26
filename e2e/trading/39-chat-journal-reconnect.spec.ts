import { expect, test } from '@playwright/test';
import { appendJsonlSessionEvents, openSeededExecutorSession, openTrading, seedJsonlSession } from './helpers.ts';

test('journal reconnect', async ({ page, context }) => {
  test.setTimeout(60_000);
  await openTrading(page);
  const seeded = await seedJsonlSession(page, 'Chat Journal Reconnect', 'e2e-chat-reconnect');
  await appendJsonlSessionEvents(seeded.executorSessionId, [
    { type: 'turn/start', data: { turn: 1 } },
    { type: 'step/start', data: { turn: 1, step: 1 } },
  ]);
  await openSeededExecutorSession(page, seeded);
  const shell = page.locator('[data-session-shell]');
  await expect(shell).toBeVisible({ timeout: 25_000 });
  // mux 的 journal 订阅断线后由连接层续读；断网再恢复就是这条重连路径。
  await context.setOffline(true);
  await page.waitForTimeout(800);
  await context.setOffline(false);
  await appendJsonlSessionEvents(seeded.executorSessionId, [{ type: 'step/start', data: { turn: 1, step: 9 } }]);
  await expect(shell.locator('[data-chat]')).toContainText(/step 9|第 9 步/i, { timeout: 20_000 });
});
