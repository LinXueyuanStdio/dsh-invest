/**
 * 权益曲线的「先回填历史、再跟随最新」。
 *
 * Vela 在 jsdom 里没有 canvas,所以这里把曲线卡换成只记录点数的替身:
 * 要验证的是**分页顺序与合并结果**,不是 Vela 自己怎么画。
 */
import { describe, expect, test, vi } from 'vitest';
import type { EquityPoint } from '../../src/shared/trading/index.ts';
import { ExecutorSessionWorkspace } from '../../src/client/components/session-workspace.tsx';
import type { TradingApi } from '../../src/client/trading-api.ts';
import { flush, mount } from './helpers/kit.ts';

vi.mock('../../src/client/components/session-equity-chart.tsx', async () => {
  const { createElement } = await import('react');
  return {
    ExecutorSessionEquityChart: (props: { readonly points: readonly EquityPoint[]; readonly backfilling?: boolean }) => createElement(
      'div',
      { 'data-testid': 'equity-stub', 'data-backfilling': String(props.backfilling === true) },
      props.points.map((point) => point.at).join(','),
    ),
  };
});

const t = (key: string): string => key;
const point = (at: number): EquityPoint => ({ at, equity: 1000 + at, cash: 1000, positionsValue: at });

function api(readExecutorSessionEquity: TradingApi['readExecutorSessionEquity']): TradingApi {
  const executorSession = { id: 'r1', name: 'Executor Session 1', slug: 'r1', strategyId: 'p1', execution: { kind: 'paper', accounts: [{ accountId: 'a1', executorId: 'paper:binance:spot', initialCash: 1000 }] }, sessionId: '', status: 'running', riskRuleId: 'full-access', createdAt: 1, startedAt: 1 };
  return {
    async readState() {
      return {
        accounts: { revision: 1, items: [{ id: 'a1', label: 'Paper', executorId: 'paper', mode: 'paper', limits: {}, defaultRiskRuleId: 'full-access' }] },
        strategies: { revision: 1, items: [{ id: 'p1', name: 'Main', slug: 'main', createdAt: 1, updatedAt: 1 }] },
        executorSessions: [executorSession],
      } as never;
    },
    readExecutorSessionEquity,
    async accountPositions() { return []; },
    async accountSummary() { return { cash: 1000, positionsValue: 0, equity: 1000, pnl: 0, dayPnl: 0 }; },
    async readExecutorSessionReport() { return { metrics: { returnPct: 0, exposurePct: 0 } }; },
    async readExecutorSessionJournal(_id: string, kind: string) {
      if (kind === 'events') return { records: [], lastSeq: 0, badTail: false };
      return { records: [], lastSeq: 0, badTail: false };
    },
    async openOrders() { return []; },
    async listTriggers() { return []; },
    async listTriggerStates() { return []; },
    async startExecutorSession() { return executorSession as never; }, async stopExecutorSession() { return executorSession as never; }, async resumeExecutorSession() { return executorSession as never; },
    async reconcileExecutorSession() { return { ok: true }; },
  } as unknown as TradingApi;
}

describe('Executor Session equity backfill', () => {
  test('reads older pages until hasMore is false, then keeps the merged history', async () => {
    const readExecutorSessionEquity = vi.fn(async (_runId: string, options?: { readonly before?: number; readonly limit?: number }) => {
      if (options?.before === undefined) return { executorSessionId: 'r1', points: [point(5), point(6)], hasMore: true };
      if (options.before === 5) return { executorSessionId: 'r1', points: [point(3), point(4)], hasMore: true };
      if (options.before === 3) return { executorSessionId: 'r1', points: [point(1), point(2)], hasMore: false };
      return { executorSessionId: 'r1', points: [], hasMore: false };
    });
    const view = mount(<ExecutorSessionWorkspace t={t} api={api(readExecutorSessionEquity)} executorSessionId="r1" />);
    for (let index = 0; index < 8; index += 1) await flush(() => {});

    expect(readExecutorSessionEquity).toHaveBeenNthCalledWith(1, 'r1', { limit: 500 });
    expect(readExecutorSessionEquity).toHaveBeenNthCalledWith(2, 'r1', { before: 5, limit: 500 });
    expect(readExecutorSessionEquity).toHaveBeenNthCalledWith(3, 'r1', { before: 3, limit: 500 });
    const stub = view.query('[data-testid="equity-stub"]')!;
    // 回填完仍保留全部旧点,不是被最后一页覆盖成 1,2。
    expect(stub.textContent).toBe('1,2,3,4,5,6');
    expect(stub.getAttribute('data-backfilling')).toBe('false');
    view.unmount();
  });
});
