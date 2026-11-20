/**
 * 权益曲线的「先回填历史、再跟随最新」。
 *
 * Vela 在 jsdom 里没有 canvas,所以这里把曲线卡换成只记录点数的替身:
 * 要验证的是**分页顺序与合并结果**,不是 Vela 自己怎么画。
 */
import { describe, expect, test, vi } from 'vitest';
import type { EquityPoint } from '../../src/shared/trading/index.ts';
import { RunWorkspace } from '../../src/client/components/run-workspace.tsx';
import type { TradingApi } from '../../src/client/trading-api.ts';
import { flush, mount } from './helpers/kit.ts';

vi.mock('../../src/client/components/run-equity-chart.tsx', async () => {
  const { createElement } = await import('react');
  return {
    RunEquityChart: (props: { readonly points: readonly EquityPoint[]; readonly backfilling?: boolean }) => createElement(
      'div',
      { 'data-testid': 'equity-stub', 'data-backfilling': String(props.backfilling === true) },
      props.points.map((point) => point.at).join(','),
    ),
  };
});

const t = (key: string): string => key;
const point = (at: number): EquityPoint => ({ at, equity: 1000 + at, cash: 1000, positionsValue: at });

function api(readRunEquity: TradingApi['readRunEquity']): TradingApi {
  const run = { id: 'r1', name: 'Run 1', slug: 'r1', strategyId: 'p1', execution: { kind: 'paper', accounts: [{ accountId: 'a1', executorId: 'paper:binance:spot', initialCash: 1000 }] }, sessionId: '', status: 'running', riskRuleId: 'full-access', createdAt: 1, startedAt: 1 };
  return {
    async readState() {
      return {
        accounts: { revision: 1, items: [{ id: 'a1', label: 'Paper', executorId: 'paper', mode: 'paper', limits: {}, defaultRiskRuleId: 'full-access' }] },
        strategies: { revision: 1, items: [{ id: 'p1', name: 'Main', slug: 'main', createdAt: 1, updatedAt: 1 }] },
        runs: [run],
      } as never;
    },
    readRunEquity,
    async accountPositions() { return []; },
    async accountSummary() { return { cash: 1000, positionsValue: 0, equity: 1000, pnl: 0, dayPnl: 0 }; },
    async readRunReport() { return { metrics: { returnPct: 0, exposurePct: 0 } }; },
    async readRunJournal(_id: string, kind: string) {
      if (kind === 'events') return { records: [], lastSeq: 0, badTail: false };
      return { records: [], lastSeq: 0, badTail: false };
    },
    async openOrders() { return []; },
    async listTriggers() { return []; },
    async listTriggerStates() { return []; },
    async startRun() { return run as never; }, async stopRun() { return run as never; }, async resumeRun() { return run as never; },
    async reconcileRun() { return { ok: true }; },
  } as unknown as TradingApi;
}

describe('Run equity backfill', () => {
  test('reads older pages until hasMore is false, then keeps the merged history', async () => {
    const readRunEquity = vi.fn(async (_runId: string, options?: { readonly before?: number; readonly limit?: number }) => {
      if (options?.before === undefined) return { runId: 'r1', points: [point(5), point(6)], hasMore: true };
      if (options.before === 5) return { runId: 'r1', points: [point(3), point(4)], hasMore: true };
      if (options.before === 3) return { runId: 'r1', points: [point(1), point(2)], hasMore: false };
      return { runId: 'r1', points: [], hasMore: false };
    });
    const view = mount(<RunWorkspace t={t} api={api(readRunEquity)} runId="r1" />);
    for (let index = 0; index < 8; index += 1) await flush(() => {});

    expect(readRunEquity).toHaveBeenNthCalledWith(1, 'r1', { limit: 500 });
    expect(readRunEquity).toHaveBeenNthCalledWith(2, 'r1', { before: 5, limit: 500 });
    expect(readRunEquity).toHaveBeenNthCalledWith(3, 'r1', { before: 3, limit: 500 });
    const stub = view.query('[data-testid="equity-stub"]')!;
    // 回填完仍保留全部旧点,不是被最后一页覆盖成 1,2。
    expect(stub.textContent).toBe('1,2,3,4,5,6');
    expect(stub.getAttribute('data-backfilling')).toBe('false');
    view.unmount();
  });
});
