/**
 * 会话面板重建预算：反复收起/展开右侧栏（停靠 ↔ 卸载）时，
 * 自选与交易两个分区要重新花多少网络、CPU、堆与 mux/数据集订阅。
 *
 * 这里只看浏览器侧：请求按 URL 归类，堆在每次阶段末强制 GC 后取，mux 与数据集
 * 存量取宿主 `/health`。故事断言的是「重建后没有多出订阅/面板仍然可用」，
 * 具体数字只做同机前后对比。
 *
 * @module e2e/performance/session-panel-remount-budget
 */

import { readFileSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { expect, test, type Page } from '@playwright/test';
import { appUrl, unique, workspaceDir } from '../support/env.ts';
import { dismissStartupGates } from '../support/gates.ts';
import { appendJsonlSessionEvents, seedJsonlSession } from '../support/trading.ts';
import { seedWatchlist } from '../support/watchlist.ts';
import {
  collapseRightSidebar,
  newChat,
  openSessionPanel,
  sendMessage,
} from '../support/session-panel.ts';
import {
  NetworkLedger,
  installLongTasks,
  longTaskStats,
  metricDelta,
  openCdp,
  readHealth,
  readLongTasks,
  snapshot,
  topRequests,
  writeBudget,
  type Cdp,
  type MetricDelta,
} from './harness.ts';

const WATCH = '[data-session-panel-section="dsh-invest-watchlist.watch"]';
const TRADING = '[data-session-panel-section="dsh-invest.trading"]';

interface CycleCost {
  readonly index: number;
  readonly wallMs: number;
  readonly metrics: MetricDelta;
  readonly requests: number;
  readonly investRequests: number;
  readonly requestKinds: { url: string; count: number }[];
  readonly longTasks: { count: number; totalMs: number; longestMs: number };
  readonly heapMb: number;
  readonly nodes: number;
  readonly listeners: number;
  readonly muxLogical: number | undefined;
  readonly datasetTopics: number | undefined;
}

async function openRightSidebar(page: Page): Promise<void> {
  const open = page.getByRole('button', { name: /打开右侧边栏|Open right sidebar/i }).first();
  await expect(open).toBeVisible({ timeout: 10_000 });
  await open.click();
  await expect(page.locator('[data-rightbar-collapsed]')).toHaveCount(0, { timeout: 10_000 });
  // 右侧栏占掉会话区的停靠空间：停靠的会话面板应当整体卸下，而不是留在隐藏状态里。
  await expect(page.locator('[data-session-panel]')).toHaveCount(0, { timeout: 10_000 });
}

async function closeRightSidebar(page: Page): Promise<void> {
  await collapseRightSidebar(page);
  await expect(page.locator('[data-session-panel]')).toHaveCount(1, { timeout: 10_000 });
  await expect(page.locator(WATCH)).toBeVisible({ timeout: 20_000 });
  await expect(page.locator(TRADING)).toBeVisible({ timeout: 20_000 });
}

test.describe.configure({ retries: 0 });

test.skip(process.env.DSH_E2E_SCRIPTED_MODEL !== '1', '需要脚本化模型（DSH_E2E_SCRIPTED_MODEL=1）');

test('会话面板：反复停靠/卸载的资源账单', async ({ page }, testInfo) => {
  test.setTimeout(900_000);
  // 自选首帧失败会退回 HTTP，释放一条报价订阅。等这次选择完成再测重建，
  // 避免把上游响应速度算进停靠/卸载的订阅变化。交易分区只有 BTC。
  let watchQuotesSettled = false;
  page.on('websocket', (socket) => {
    if (!socket.url().includes('/dsh-invest/mux')) return;
    let watchId: string | undefined;
    socket.on('framesent', ({ payload }) => {
      if (watchQuotesSettled) return;
      const msg = JSON.parse(payload.toString());
      if (msg.ch === 'sub' && msg.kind === 'quotes'
        && msg.key?.rows?.some((row: { ticker: string }) => row.ticker === 'ETH/USDT')) watchId = msg.id;
    });
    socket.on('framereceived', ({ payload }) => {
      if (!watchId || watchQuotesSettled) return;
      const msg = JSON.parse(payload.toString());
      if (msg.id === watchId && (msg.ch === 'frame' || msg.ch === 'err')) watchQuotesSettled = true;
    });
  });
  const cdp: Cdp = await openCdp(page);
  await installLongTasks(page);
  const ledger = new NetworkLedger(cdp);

  await page.goto(appUrl(), { waitUntil: 'domcontentloaded' });
  await expect(page.locator('body')).toContainText(/探索|DeepSeek|Harness/, { timeout: 20_000 });
  await dismissStartupGates(page);
  await newChat(page);

  // 空白 Chat View 没有会话面板开关；侧栏选中的会话行就是当前 agent 会话 id。
  // 先建执行会话、再发那句把 Chat View 变成非空并订阅列表 dataset 的消息，这样
  // 首次订阅读到的就是包含这条绑定的新列表，不会落到订阅前留下的 `last` 帧。
  const selectedRow = page.locator('[data-row-key^="session:"][aria-selected="true"]').first();
  await expect(selectedRow).toBeVisible({ timeout: 20_000 });
  const rowKey = await selectedRow.getAttribute('data-row-key') ?? '';
  const agentSessionId = rowKey.startsWith('session:') ? rowKey.slice('session:'.length) : '';
  if (agentSessionId === '') throw new Error('侧栏没有选中当前 agent 会话');
  // seed 辅助从这份缓存拿工作区；平时它是投资 tab 写的，这条故事不打开投资 tab，
  // 免得右侧栏的图表/票据也给重建账单添请求。
  await page.evaluate(({ id, workspace }) => {
    localStorage.setItem(`dsh-invest:session-workspace:${id}`, workspace);
  }, { id: agentSessionId, workspace: workspaceDir() });
  // 直接写一份已经带持仓快照的合成会话日志：面板按同一份投影读出持仓，不需要启动 loop，
  // 也不会因启动 A 股纸面执行器去等行情。
  const seeded = await seedJsonlSession(page, unique('会话面板性能会话'), 'e2e-panel-perf', { synthetic: true });
  // 账户换成不接运行时的实盘形状，避免恢复时纸面执行器把自己空的 venue 快照写回来。
  const sessionFile = join(workspaceDir(), '.dsh', 'invest', 'executor-sessions', seeded.executorSessionId, 'session.jsonl');
  const header = JSON.parse(readFileSync(sessionFile, 'utf8').split('\n')[0]!) as Record<string, unknown>;
  header['accounts'] = [{
    executorId: 'live:binance:spot', pluginId: 'binance', kind: 'spot', mode: 'live', venue: 'binance',
    accountId: 'binance-live-spot', accountRef: 'binance-live-spot', instruments: [],
  }];
  header['agents'] = [agentSessionId];
  writeFileSync(sessionFile, `${JSON.stringify(header)}\n`);
  const position = {
    instrument: { venue: 'binance', ticker: 'BTC/USDT', market: 'spot' },
    qty: 0.01,
    avg: 60000,
    mark: 60000,
  };
  const sessionSnapshot = {
    executorId: 'live:binance:spot',
    accountId: 'binance-live-spot',
    source: 'venue',
    positions: [position],
    balances: { currency: 'USDT', cash: 9000, equity: 9600 },
  };
  await appendJsonlSessionEvents(seeded.executorSessionId, [
    { type: 'session/created', data: { by: 'human' } },
    { type: 'session/started', data: { by: 'human' } },
    { type: 'reconcile/snapshot', data: { ...sessionSnapshot, orders: [] } },
    { type: 'book/snapshot', data: sessionSnapshot },
  ]);
  const accountId = 'binance-live-spot';

  await seedWatchlist(page, {
    groups: [{ id: 'g-session-panel-perf', name: 'Watchlist', parentId: null, order: 0 }],
    items: ['BTC/USDT', 'ETH/USDT', 'SOL/USDT', 'BNB/USDT', 'XRP/USDT'].map((ticker, index) => ({
      id: `m-session-panel-perf-${index}`,
      venue: 'binance',
      market: 'spot',
      ticker,
      name: ticker,
      groupId: 'g-session-panel-perf',
      order: index,
      addedAt: Date.now(),
      pinned: index === 0,
    })),
  });

  await sendMessage(page, 'e2e-pine 会话面板性能');
  await expect(page.locator('body')).toContainText(/收到 Pine 信号/, { timeout: 60_000 });
  await expect(page.locator('[data-session-panel-toggle]')).toBeVisible({ timeout: 20_000 });
  await openSessionPanel(page);
  await expect(page.locator(WATCH).getByTestId('watchlist-panel-row').first()).toContainText('BTC/USDT', { timeout: 30_000 });
  await expect(page.locator(TRADING).getByTestId('session-trading-panel')).toBeVisible({ timeout: 30_000 });
  await expect(page.locator(TRADING).getByTestId('session-trading-positions')).toContainText(/BTC\s*\/\s*USDT/, { timeout: 30_000 });
  await expect.poll(() => watchQuotesSettled, { timeout: 60_000 }).toBe(true);
  await ledger.settle();
  await page.waitForTimeout(1_000);

  // 第一轮把暖机也算进来；后面几轮才是「已经打开过」的重建成本。
  const cycles: CycleCost[] = [];
  for (let index = 1; index <= 6; index += 1) {
    ledger.phase(`cycle-${index}`);
    const recordStart = ledger.records.length;
    const heapBefore = await snapshot(cdp);
    const from = await page.evaluate(() => performance.now());
    const started = Date.now();
    await openRightSidebar(page);
    await closeRightSidebar(page);
    await page.waitForTimeout(700);
    await ledger.settle();
    const to = await page.evaluate(() => performance.now());
    const after = await snapshot(cdp);
    const records = ledger.slice(`cycle-${index}`, recordStart);
    const investRecords = records.filter((entry) => entry.url.includes('/dsh-invest/'));
    const grouped = new Map<string, number>();
    for (const record of investRecords) {
      let key = record.url;
      try {
        const parsed = new URL(record.url);
        key = `${parsed.pathname}${parsed.search}`;
      } catch { /* 保留原文 */ }
      grouped.set(key, (grouped.get(key) ?? 0) + 1);
    }
    const health = await readHealth(page);
    cycles.push({
      index,
      wallMs: Date.now() - started,
      metrics: metricDelta(heapBefore, after),
      requests: records.length,
      investRequests: investRecords.length,
      requestKinds: [...grouped.entries()].map(([url, count]) => ({ url, count })).sort((a, b) => b.count - a.count),
      longTasks: longTaskStats(await readLongTasks(page), from, to),
      heapMb: Number(((after.JSHeapUsedSize ?? 0) / 1048576).toFixed(2)),
      nodes: after.Nodes ?? 0,
      listeners: after.JSEventListeners ?? 0,
      muxLogical: health.mux?.logical,
      datasetTopics: health.datasets?.topics,
    });
  }

  const health = await readHealth(page);
  expect(health.mux?.sockets).toBe(1);
  // 稳态轮（第 2 轮起）不允许每轮重建出新的常驻订阅：logical 与 topics 不增长。
  const baselineLogical = cycles[1]?.muxLogical ?? 0;
  const baselineTopics = cycles[1]?.datasetTopics ?? 0;
  for (const cycle of cycles.slice(1)) {
    expect(cycle.muxLogical, `cycle ${cycle.index} mux logical`).toBe(baselineLogical);
    expect(cycle.datasetTopics, `cycle ${cycle.index} dataset topics`).toBe(baselineTopics);
  }
  await expect(page.locator(WATCH)).toBeVisible();
  await expect(page.locator(TRADING)).toBeVisible();

  const steady = cycles.slice(1);
  const avg = (pick: (cost: CycleCost) => number): number => (
    steady.length === 0 ? 0 : Number((steady.reduce((sum, cost) => sum + pick(cost), 0) / steady.length).toFixed(1))
  );
  const report = {
    seed: { executorSessionId: seeded.executorSessionId, accountId },
    cycles,
    steady: {
      avgWallMs: avg((cost) => cost.wallMs),
      avgRequests: avg((cost) => cost.requests),
      avgInvestRequests: avg((cost) => cost.investRequests),
      avgTaskMs: avg((cost) => cost.metrics.taskMs),
      avgScriptMs: avg((cost) => cost.metrics.scriptMs),
      avgHeapDeltaMb: avg((cost) => cost.metrics.heapDeltaMb),
      avgNodesDelta: avg((cost) => cost.metrics.nodesDelta),
      avgListenersDelta: avg((cost) => cost.metrics.listenersDelta),
    },
    mux: health.mux,
    datasets: health.datasets,
  };

  await writeBudget(testInfo, 'session-panel-remount-budget', report, [
    '──── 会话面板重建预算（收起/展开右侧栏 × 6）────',
    `稳态每轮：${report.steady.avgWallMs}ms，请求 ${report.steady.avgInvestRequests}（投资路径）/${report.steady.avgRequests} 总，`
      + `任务 ${report.steady.avgTaskMs}ms，脚本 ${report.steady.avgScriptMs}ms，`
      + `堆 Δ${report.steady.avgHeapDeltaMb}MB，节点 Δ${report.steady.avgNodesDelta}，监听 Δ${report.steady.avgListenersDelta}`,
    ...cycles.map((cycle) => `#${cycle.index} ${cycle.wallMs}ms 投资请求 ${cycle.investRequests} 长任务 ${cycle.longTasks.count} 节点 ${cycle.nodes} 堆 ${cycle.heapMb}MB`),
    `请求最多：${JSON.stringify(topRequests(ledger.records.filter((entry) => entry.url.includes('/dsh-invest/')), 12))}`,
  ], page, 'session-panel-remount.png');
});
