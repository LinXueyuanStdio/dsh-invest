/**
 * 用户故事：管理页上的**每一个**本地模拟执行器都有自己的数据台账，台账里的
 * 「补齐缺口」弹窗按执行器的市场给出正确的周期；下载入口对每个执行器都打得开。
 *
 * 这里不下载数据，只钉「所有 executor 都在、都进得去、弹窗对每个市场都成立」；
 * 真实下载矩阵在 02-data-matrix。
 *
 * @module e2e/packages/download/01-executor-ledger
 */

import { expect, test } from '@playwright/test';
import {
  executorRows,
  lakeJson,
  openDownloadDialog,
  openLedger,
  openManager,
  waitForMarket,
} from './helpers.ts';

/** 从管理页进入数据台账的代表性执行器（按市场类别覆盖）。 */
const LEDGERS = [
  'binance:spot',
  'binance:inverse-btc',
  'tencent:stock',
  'sse:etf',
  'eastmoney.sh.etf:etf',
  'ccxt.okx:spot',
  'polymarket:prediction',
] as const;

interface ExecutorView {
  readonly id: string;
  readonly venue?: string;
  readonly marketType?: string;
  readonly selectable?: boolean;
}

test.describe('US-DL1 全部本地模拟执行器的数据台账入口', () => {
  test('每个 paper 执行器都能在管理页找到并打开下载弹窗', async ({ page }, testInfo) => {
    test.setTimeout(300_000);
    let manager = await openManager(page);
    // 行是 `listInstallations` + `/executors` 拼出来的；等最后一批（ccxt 长尾）落下来。
    await expect(manager.locator('tr[data-installation="ccxt.okx:spot"]')).toHaveCount(1, { timeout: 90_000 });

    // `/executors` 的 paper 执行器，只要湖里有可下载的市场，就应该在管理页出现。
    const executors = await lakeJson(page, '/dsh-invest/trading/executors');
    const markets = await lakeJson(page, '/dsh-invest/lake/markets');
    const marketRows = (markets['markets'] ?? []) as readonly Record<string, unknown>[];
    const usableKeys = new Set(marketRows
      .filter((market) => market['enabled'] !== false
        && (Number(market['symbols'] ?? 0) > 0 || market['symbolsIndexed'] === false))
      .map((market) => `${String(market['venue'])}:${String(market['marketType'])}`));
    const paper = ((executors['executors'] ?? []) as readonly ExecutorView[])
      .filter((executor) => executor.id.startsWith('paper:') && executor.selectable !== false)
      .filter((executor) => executor.venue !== undefined && executor.marketType !== undefined)
      .filter((executor) => usableKeys.has(`${executor.venue!}:${executor.marketType!}`));
    expect(paper.length).toBeGreaterThan(20);
    const expectedKeys = paper.map(executor => `${executor.venue!}:${executor.marketType!}`);
    let rowKeys = new Set<string>();
    await expect.poll(async () => {
      rowKeys = new Set((await executorRows(manager)).map(row => row.installation));
      return expectedKeys.filter(key => !rowKeys.has(key));
    }, { timeout: 90_000, message: '管理页应显示所有可下载的模拟执行器' }).toEqual([]);
    expect(rowKeys.size).toBeGreaterThan(20);
    console.info(`[dl1] ${String(paper.length)} paper executors / ${String(rowKeys.size)} market rows`);

    // 代表性市场：台账打开、弹窗打开、周期 pill 与市场元数据一致。
    for (const installation of LEDGERS) {
      const market = await waitForMarket(page, installation);
      if (rowKeys.has(installation)) {
        await openLedger(page, manager, installation);
        const dialog = await openDownloadDialog(page);
        await expect(dialog.locator('[data-tf]').first()).toBeAttached({ timeout: 30_000 });
        const tfs = await dialog.locator('[data-tf]').evaluateAll((nodes) =>
          nodes.map((node) => node.getAttribute('data-tf') ?? ''));
        const expected = [...(market['timeframes'] as readonly string[])].sort();
        expect([...tfs].sort()).toEqual(expected);
        await dialog.locator('[data-action="close-new"]').click();
        await page.locator('[data-action="back"]').click();
        await expect(page.getByTestId('simulator-page')).toBeVisible({ timeout: 20_000 });
      }
    }
    await page.screenshot({ path: testInfo.outputPath('dl1-executor-ledgers.png'), fullPage: true });
  });
});
