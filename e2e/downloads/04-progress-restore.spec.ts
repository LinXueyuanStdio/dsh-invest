/**
 * 用户场景：下载中点了返回、去别的界面转一圈，再回到这个执行器的数据台账 ——
 * 进度卡片必须还在（它属于湖里的 Intent，不属于页面的内存状态）。
 */
import { expect, test } from '@playwright/test';
import { dayAgo, openLedger, openManager } from './helpers.ts';

test.describe('US-DL4 下载进度跨页面恢复', () => {
  test('下载中离开再回来，进度卡片还在', async ({ page }) => {
    test.setTimeout(600_000);
    const manager = await openManager(page);
    await openLedger(page, manager, 'binance:spot');

    // 走接口建一条真实 Intent（等价于在弹窗里提交；这里不测弹窗）。
    const created = await page.evaluate(async ({ from, to, requestId }) => {
      const response = await fetch('/dsh-invest/lake/downloads/static', {
        method: 'POST',
        headers: { 'content-type': 'application/json' },
        body: JSON.stringify({
          action: 'static',
          venue: 'binance',
          marketType: 'spot',
          selector: { kind: 'list', symbols: ['BTCUSDT'] },
          kinds: ['trade'],
          tfs: ['1d'],
          from,
          to,
          requestId,
        }),
      });
      return { status: response.status, body: (await response.json()) as { intent?: { id?: unknown } } };
    }, {
      from: Date.parse(`${dayAgo(30)}T00:00:00+08:00`),
      to: Date.parse(`${dayAgo(2)}T23:59:59.999+08:00`),
      requestId: `e2e-restore-${String(Date.now())}`,
    });
    expect(created.status).toBeLessThan(300);
    const id = created.body.intent?.id;
    expect(typeof id).toBe('string');

    // 离开数据台账，再回来。
    await page.locator('[data-action="back"]').click();
    await expect(manager).toBeVisible({ timeout: 20_000 });
    await openLedger(page, manager, 'binance:spot');

    // 卡片从 listIntents() 恢复：状态与「下载了什么」都来自 Intent 快照。
    await expect(page.getByTestId('download-progress')).toBeVisible({ timeout: 30_000 });
    await expect(page.getByTestId('download-progress')).toHaveAttribute('data-state', /queued|running/);
    await expect(page.getByTestId('download-progress-request')).toContainText('1d');

    await page.evaluate(async (intentId) => {
      await fetch(`/dsh-invest/lake/intents/${encodeURIComponent(intentId)}`, { method: 'DELETE' });
    }, id as string);
  });
});
