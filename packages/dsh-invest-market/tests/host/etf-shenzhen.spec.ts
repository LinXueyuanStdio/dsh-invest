import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { expect, it, vi } from 'vitest';
import type { DatasetReadContext, InvestReadsService } from 'dsh-invest';
import { createInvestSchedule } from '../../../dsh-invest/src/host/schedule/service.ts';
import { flowDataset } from '../../src/host/etf-dataset.ts';
import { EtfHistory } from '../../src/host/etf-history.ts';
import { disclosureAt } from '../../src/host/etf-schedule.ts';
import { shenzhenHistory, SZ_HISTORY } from '../../src/host/etf-shenzhen.ts';
import type { FlowPanel } from '../../src/shared/etf-flow.ts';

const sessions = [
  '2021-12-27', '2021-12-28', '2021-12-29', '2021-12-30', '2021-12-31',
  '2022-01-04', '2022-01-05', '2022-01-06', '2022-01-07', '2022-01-10', '2022-01-11',
];
const names = { '159915': '创业板ETF' };

function historyFor(params?: Readonly<Record<string, unknown>>) {
  const days = Object.fromEntries(sessions.flatMap((d, i) =>
    d >= String(params?.start) && d <= String(params?.end) ? [[d, { '159915': (10 + i) * 10000 }]] : []));
  return { ok: true as const, data: { names, days } };
}

it('同一披露窗口升级时独立补齐深市日表，覆盖旧推算，落盘后重启零请求', async () => {
  vi.useFakeTimers();
  vi.setSystemTime(new Date('2022-01-12T04:00:00Z'));
  const home = mkdtempSync(join(tmpdir(), 'market-etf-szse-'));
  const scheduler = createInvestSchedule();
  const dataset = vi.fn<InvestReadsService['dataset']>(async (id, params) => {
    if (id !== SZ_HISTORY) throw new Error(id);
    return historyFor(params);
  });
  const start = () => {
    const flow = flowDataset({ dataset, hasDataset: () => true }, home);
    flow.start(scheduler, () => ['A']);
    return flow;
  };
  const h = new EtfHistory(home, 'A', () => {});
  const end = sessions.at(-1)!;
  sessions.forEach((date, i) => h.addShares({
    date, rows: [{ code: '510300', name: '沪深300ETF', shares10k: (i + 1) * 10000 }],
  }, date === end ? 'sh' : undefined));
  h.addShares({ date: end, rows: [{ code: '159915', name: names['159915'], shares10k: 100 }] }, 'tencent');
  for (const code of ['510300', '159915']) h.addNav(code, sessions.map(d => [d, 2]));
  h.addSeries('e', '159915', sessions.map(d => [d, 999]));
  h.addSeries('r', '159915', [['2021-12-31', 888]]);
  h.complete(disclosureAt(Date.now(), []));
  h.close();
  let flow = start();
  const read = () => flow.provider.read({ workspace: 'A', params: {}, signal: new AbortController().signal } as DatasetReadContext) as Promise<FlowPanel>;
  try {
    await vi.advanceTimersByTimeAsync(10000);
    expect(dataset.mock.calls.map(([id, params]) => [id, params])).toEqual([
      [SZ_HISTORY, { start: sessions[0], end: sessions[4] }],
      [SZ_HISTORY, { start: sessions[5], end }],
    ]);
    const panel = await read();
    expect(panel).toMatchObject({
      szLoaded: 11, loaded: 11, step: 5, stale: false, szSource: 'szse',
      weekly: { sh: [10, 10], sz: [10, 10], total: [20, 20], estimatedCount: [0, 0] },
      quarterly: { sz: [12] },
    });
    expect(panel.rows.at(-1)?.shares).toBe(20);
    flow.close();
    dataset.mockClear();
    flow = start();
    await vi.advanceTimersByTimeAsync(10000);
    expect(dataset).not.toHaveBeenCalled();
    expect((await read()).weekly).toEqual(panel.weekly);
  } finally {
    flow.close();
    await scheduler.dispose();
    vi.useRealTimers();
    rmSync(home, { recursive: true, force: true });
  }
});

it('最新日未发布也能补更早的月份，缺行不插值，独立记录深市完成度', async () => {
  const h = new EtfHistory(undefined, 'A', () => {});
  const end = sessions.at(-1)!;
  const get = vi.fn(async (_id: string, range: Record<string, unknown>) => ({
    names, days: range.start === end ? {} : {
      '2021-12-27': { '159915': 12345 }, '2021-12-28': { '159915': -1 },
    },
  }));
  const load = shenzhenHistory(h, get, end);
  expect(await load([end])).toBe(false);
  expect(await load([end, sessions[0]!, sessions[1]!])).toBe(false);
  expect(await load([sessions[0]!])).toBe(true);
  expect(get).toHaveBeenCalledTimes(2);
  expect(h.szShares.get(sessions[0]!)?.get('159915')).toBe(1.2345);
  expect(h.szShares.size).toBe(1);
  expect(h.shares.size).toBe(0);
  expect(h.sz).toBeUndefined();
});

it('最新日尚未发布时使用同日快照，仍取历史日表，不触发全市场换手率回填', async () => {
  vi.useFakeTimers();
  vi.setSystemTime(new Date('2022-01-12T04:00:00Z'));
  const scheduler = createInvestSchedule();
  const end = sessions.at(-1)!;
  const dataset = vi.fn<InvestReadsService['dataset']>(async (id, params) => {
    if (id === SZ_HISTORY) {
      if (params?.start === end) return { ok: false, code: 'not-covered', message: '尚未披露' };
      return historyFor(params);
    }
    if (id === 'szse:etf-shares') return { ok: true, data: {
      date: end, rows: [{ code: '159915', name: names['159915'], shares10k: 200000 }],
    } };
    if (id === 'sse:etf-shares') return { ok: true, data: {
      date: params?.date, rows: [{ code: '510300', name: '沪深300ETF', shares10k: 10000 }],
    } };
    if (id === 'eastmoney:fund-net-value') return { ok: true, data: { rows: sessions.map(date => ({ date, netValue: 2 })) } };
    return { ok: true, data: {} };
  });
  const flow = flowDataset({ dataset, hasDataset: () => true });
  try {
    flow.start(scheduler, () => ['A']);
    await vi.advanceTimersByTimeAsync(10000);
    const panel = await flow.provider.read({ workspace: 'A', params: {}, signal: new AbortController().signal } as DatasetReadContext);
    expect(panel).toMatchObject({ szLoaded: 10, loaded: 11, step: 5, stale: true, weekly: { sz: [10, 10] } });
    expect(dataset.mock.calls.filter(([id]) => id === SZ_HISTORY)).toHaveLength(3);
    expect(dataset.mock.calls.some(([id, params]) =>
      id === 'eastmoney:fund-units' || (id === 'tencent:etf-history' && params?.symbol === 'sz159915'))).toBe(false);
  } finally {
    flow.close();
    await scheduler.dispose();
    vi.useRealTimers();
  }
});
