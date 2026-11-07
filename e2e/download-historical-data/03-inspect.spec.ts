/**
 * 用户故事 S5/S6/S7/S8/S10：下载完成后看任务详情、覆盖、市场、存储，并刷新。
 *
 * 真数据：binance/usdm/BTCUSDT/1h/近 7 天（与 S1 同一窗口，下载很快）。
 *
 * @module e2e/download-historical-data/inspect
 */

import { expect, test } from '@playwright/test';
import { closeMembers, lakeDir, openDoneDetail, openDoneMembers, openDownloads, openFirstMembers, resetDownloads, shot } from './helpers.ts';

test.describe('US 历史数据下载 · 任务完成后的事实面板', () => {
  test('详情/覆盖/市场/存储/刷新', async ({ page }, testInfo) => {
    test.slow();
    await resetDownloads(page);

    // 建一条 7d/1h/BTCUSDT，等 done。
    await page.locator('button[data-action="template-90d"]').click();
    const dialog = page.getByTestId('downloads-new-dialog');
    await dialog.getByTestId('downloads-new-market').selectOption({ label: 'binance · usdm' });
    await dialog.getByRole('button', { name: /近 7 天|Last 7 days/ }).click();
    await dialog.locator('button[data-action="tf-none"]').click();
    await dialog.getByRole('button', { name: /^1h$/ }).click();
    await dialog.locator('button[data-action="selector-list"]').click();
    await dialog.locator('button[data-action="pick-symbols"]').click();
    const picker = page.getByTestId('downloads-symbol-dialog');
    await picker.getByTestId('downloads-symbol-search').fill('BTCUSDT');
    await picker.locator('[data-action="symbol-row"]').filter({ hasText: 'BTCUSDT' }).first().click();
    await picker.locator('button[data-action="symbol-apply"]').click();
    await dialog.getByRole('button', { name: /开始下载|Start download/ }).click();
    await openFirstMembers(page);
    const card = page.locator('[data-task-id]').first();
    await expect(card).toContainText('BTCUSDT', { timeout: 30_000 });
    await expect(page.locator('[data-task-id][data-state="done"]')).toHaveCount(1, { timeout: 180_000 });
    // 详情：每序列一行、覆盖段、part/tail、wantedBy。
    await card.locator('button[data-action="detail"]').click();
    const detail = page.getByTestId('downloads-task-detail');
    await expect(detail).toBeVisible();
    await expect(detail.locator('[data-testid="downloads-detail-row"]').first()).toBeVisible();
    await shot(page, testInfo, 's6-detail');
    await detail.locator('button[data-action="detail-close"]').click();
    await expect(detail).toBeHidden();
    await closeMembers(page);

    // 覆盖：legend 五态、行、居中弹窗、关闭。
    await page.getByTestId('downloads-page').getByRole('tab', { name: /覆盖|Coverage/ }).click();
    await expect(page.getByTestId('downloads-coverage')).toBeVisible({ timeout: 20_000 });
    await expect(page.getByTestId('downloads-coverage-legend')).toContainText(/Downloaded|已下载/);
    // 默认只看缺陷；这条真实下载已全绿，先切到“显示全部”再点行。
    await page.locator('button[data-action="coverage-toggle-issues"]').click();
    const row = page.getByTestId('downloads-coverage-row').first();
    await expect(row).toBeVisible();
    await shot(page, testInfo, 's7-coverage');
    await row.click();
    const modal = page.getByTestId('downloads-coverage-dialog');
    await expect(modal).toBeVisible();
    await expect(modal).toContainText(/parts|分区/i);
    await shot(page, testInfo, 's7-coverage-dialog');
    await modal.locator('button[data-action="coverage-close"]').click();
    await expect(modal).toBeHidden();

    // 市场：至少一行，且有标的数。
    await page.getByTestId('downloads-page').getByRole('tab', { name: /市场|Markets/ }).click();
    await expect(page.getByTestId('downloads-market-row').first()).toBeVisible({ timeout: 20_000 });
    await shot(page, testInfo, 's8-market');

    // 存储：懒加载后六块合计出现。
    await page.getByTestId('downloads-page').getByRole('tab', { name: /存储|Storage/ }).click();
    await expect(page.getByTestId('downloads-storage')).toBeVisible({ timeout: 20_000 });
    await expect(page.getByTestId('downloads-storage-totals')).toBeVisible({ timeout: 20_000 });
    await shot(page, testInfo, 's8-storage');

    /*
     * 结算事实（E17）：range 追平后由调度器写一次 `_meta/settlements.json`，卡片耗时
     * 从此定格。它比 done 晚一拍 —— done 由覆盖算出，结算只在整圈无活的那一拍写 ——
     * 所以先等文件里出现这条事实，再取耗时。
     */
    const fs = await import('node:fs/promises');
    const settlementsFile = `${lakeDir()}/_meta/settlements.json`;
    const settlementsOf = async (): Promise<Record<string, { finishedAt: number }>> => {
      try {
        const body = JSON.parse(await fs.readFile(settlementsFile, 'utf8')) as {
          items?: Record<string, { finishedAt: number }>;
        };
        return body.items ?? {};
      } catch {
        // 还没写过（ENOENT）就是「没有结算」；轮询会接着等。
        return {};
      }
    };
    const intentIds = await page.evaluate(async () => {
      const body = await (await fetch('/dsh-invest/lake/intents')).json() as { intents?: Array<{ id: string }> };
      return (body.intents ?? []).map((one) => one.id);
    });
    expect(intentIds).toHaveLength(1);
    const intentId = intentIds[0]!;
    await expect.poll(async () => Object.hasOwn(await settlementsOf(), intentId), {
      timeout: 60_000,
      message: 'done 之后调度器应写入结算事实',
    }).toBe(true);
    const finishedAt = (await settlementsOf())[intentId]!.finishedAt;
    // 刷新后仍然有这张卡和覆盖。
    await page.reload({ waitUntil: 'domcontentloaded' });
    await page.waitForTimeout(2_000);
    // 下载页是局部视图，刷新会回到策略页；重新点入口后事实应从同一份意图重建。
    await openDownloads(page);
    await openDoneDetail(page);
    const detail2 = page.getByTestId('downloads-task-detail');
    expect((await settlementsOf())[intentId]!.finishedAt).toBe(finishedAt);
    await shot(page, testInfo, 's10-reload');

    // 详情里的暂停/继续/删除：作用在所有成员意图上，删除后数据文件保留。
    const del = detail2.locator('button[data-action="delete"]');
    const rows = page.locator('.dsh-invest-downloads-done-venue');
    await del.click();
    await expect(del).toHaveAttribute('data-armed', 'true');
    await expect(rows).toHaveCount(1);
    await shot(page, testInfo, 's6-delete-armed');
    await expect(del).toHaveAttribute('data-armed', 'true');
    await del.click();
    await expect(rows).toHaveCount(0, { timeout: 20_000 });
    await expect(detail2).toBeHidden();
    await shot(page, testInfo, 's6-delete');
    // 删除后结算事实不能留下孤儿：它会变成一条永远指向已删 Intent 的「已完成」。
    await expect.poll(async () => Object.hasOwn(await settlementsOf(), intentId), {
      timeout: 20_000,
      message: '删除意图后结算事实应一起消失',
    }).toBe(false);

    // 磁盘：part/tail 存在，没有覆盖旁文件；意图删了，数据还在。
    const seriesDir = `${lakeDir()}/binance/usdm/BTCUSDT/trade/1h`;
    const files = await fs.readdir(seriesDir);
    expect(files.some((name) => name.endsWith('.parquet') || name === 'tail.jsonl')).toBe(true);
    expect(files.some((name) => name.endsWith('.meta.json'))).toBe(false);
  });
});
