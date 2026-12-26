import { mkdtempSync, realpathSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { expect, it, vi } from 'vitest';
import type { DatasetReadContext, InvestReadsService } from 'dsh-invest';
import { createInvestSchedule } from '../../../dsh-invest/src/host/schedule/service.ts';
import { alignQuotes, calculate, plan, shift } from '../../src/host/etf-calculate.ts';
import { disclosureAt, nextDisclosure } from '../../src/host/etf-schedule.ts';
import { EtfHistory } from '../../src/host/etf-history.ts';
import { flowDataset } from '../../src/host/etf-dataset.ts';
import type { FlowPanel } from '../../src/shared/etf-flow.ts';
import { ETF_SCENES } from '../../src/shared/etf-scenes.ts';

const days = ['2026-12-21', '2026-12-22', '2026-12-23', '2026-12-24'];
const sh = (date: string, units = 10000) => ({ date, rows: [
  { code: '510300', name: '沪深300ETF', shares10k: units },
  { code: '588000', name: '科创50ETF', shares10k: 10000 },
] });
const tx = (date: string, units: number, sz: number) => [
  ...sh(date, units).rows, { code: '159915', name: '创业板ETF', shares10k: sz },
].map((row) => ({ ...row, exchange: row.code === '159915' ? 'szse' : 'sse', quoteDate: shift(date, 1), previousNav: 2 }));

it('跨休市按交易日取基期，年度按周年回溯，次日沿用大部分五日采样点', () => {
  const dates = Array.from({ length: 2000 }, (_, i) => shift('2026-12-24', i - 1999))
    .filter((d) => ![0, 6].includes(new Date(d).getUTCDay()) && d !== '2026-12-22');
  const full = plan(dates, '2026-12-24');
  expect(full.since).toEqual(['2026-12-23', '2026-12-17', '2026-12-16', dates.at(-21), dates.at(-61),
    '2025-12-24', '2023-12-22', '2021-12-24']);
  const last = plan(dates, '2026-12-23');
  expect(full.weekly.filter((d) => !last.weekly.includes(d))).toHaveLength(1);
  expect(full.weekly.length).toBeGreaterThan(240);
});

it('不把拆份、现金类或缺测计入趋势，缺失区间不跨越', () => {
  const shares = new Map(days.map((day, i) => [day, new Map([['510300', i ? 2 : 1], ['511880', i + 1]])]));
  const nav = new Map([['510300', new Map([[days[0]!, 4], [days[1]!, 2], [days[3]!, 2]])],
    ['511880', new Map(days.map((d) => [d, 100]))]]);
  const sheet = sh(days[3]!, 20000);
  sheet.rows.push({ name: '货币ETF', code: '511880', shares10k: 40000 });
  const result = calculate(sheet, undefined, shares, nav, plan(days, sheet.date), false, {
    reports: new Map(), estimates: new Map(), indices: new Map(), splits: new Map([['510300', new Map([[days[1]!, 2]])]]),
  });
  expect(result.daily.total).toEqual([0, null, 0]);
  expect(result.daily.coverage).toEqual([1, 0, 1]);
  expect(result.daily.cats.broad).toEqual(result.daily.total);
  expect(ETF_SCENES.find((s) => s.id === 'market:etf-flow')?.validate(result)).toBe(true);
});

it('行情总份额需同日多只对照，报价日期不能替代披露日', () => {
  const date = days[2]!;
  expect(alignQuotes(sh(date), tx(date, 10001, 30000))).toBeUndefined();
  expect(alignQuotes(sh(date), tx(date, 10000, 30000))).toMatchObject({ date, rows: [{ code: '159915' }] });
});

it('自动更新、沪深次日对齐、缓存恢复与工作区隔离', async () => {
  const home = mkdtempSync(join(tmpdir(), 'market-etf-'));
  vi.useFakeTimers({ toFake: ['Date'] });
  vi.setSystemTime(new Date('2026-12-24T00:00:00Z'));
  let end = 2;
  let offline = false;
  const dataset = vi.fn<InvestReadsService['dataset']>(async (id, params) => {
    if (offline || id.startsWith('szse')) return { ok: false, code: 'upstream-error', message: 'offline' };
    if (id === 'eastmoney:fund-net-value') return { ok: true, data: {
      rows: days.slice(0, end + 1).map((date) => ({ date, netValue: 2 })),
    } };
    if (id === 'tencent:etf-shares') return { ok: true, data: { rows: tx(days[end]!, 10000, end * 10000) } };
    return { ok: true, data: sh(String(params?.date)) };
  });
  const reads = { dataset, hasDataset: () => true };
  let flow = flowDataset(reads, home);
  const read = (workspace = 'A') => flow.provider.read({
    workspace, signal: new AbortController().signal, params: {},
  } as DatasetReadContext) as Promise<FlowPanel>;
  const scheduler = createInvestSchedule();
  const start = () => flow.start(scheduler, () => ['A']);
  try {
    start();
    await scheduler.runNow('market:etf-flow');
    const first = await read();
    expect(first.szSource).toBe('tencent');
    expect(first.rows.at(-1)?.bases[0]).toBeNull();
    dataset.mockClear();
    await read();
    expect(dataset).not.toHaveBeenCalled();
    end++;
    vi.setSystemTime(new Date('2026-12-25T00:00:00Z'));
    await scheduler.runNow('market:etf-flow');
    const next = await read();
    expect(next.rows.at(-1)).toMatchObject({ shares: 3, nav: 2 });
    expect(next.rows.at(-1)?.bases[0]).toBe(2);
    expect(dataset.mock.calls.filter(([id]) => id === 'sse:etf-shares')).toHaveLength(1);
    expect(dataset.mock.calls.some(([id, params]) => id === 'tencent:etf-history' && params?.symbol === 'sz159915')).toBe(false);
    flow.close();
    offline = true;
    flow = flowDataset(reads, home);
    start();
    expect(await scheduler.runNow('market:etf-flow')).toMatchObject({ ok: false, code: 'incomplete' });
    expect(await read()).toMatchObject({ updating: false, stale: true, date: days[3], rows: next.rows });
    await expect(read('B')).rejects.toThrow();
  } finally {
    flow.close();
    await scheduler.dispose();
    vi.useRealTimers();
    rmSync(home, { recursive: true, force: true });
  }
});

it('多年回填按已核实的区间依次细化到 5 日，缺净值保持空白', () => {
  const end = '2026-12-24';
  const sessions = Array.from({ length: 1827 }, (_, i) => shift(end, i - 1826))
    .filter((d) => ![0, 6].includes(new Date(d).getUTCDay()));
  const schedule = plan(sessions, end);
  for (const [step, dates] of [[60, schedule.coarse], [20, schedule.medium], [5, schedule.weekly]] as const) {
    const values = new Map(dates.map((day, i) => [day, new Map([['510300', i + 1]])]));
    const nav = new Map([['510300', new Map(dates.slice(2).map((day) => [day, 2]))]]);
    const result = calculate(sh(end), undefined, values, nav, schedule, false);
    expect(result.step).toBe(step);
    expect(result.weekly.dates.at(-1)).toBe(end);
    expect(result.weekly.total.slice(0, 3)).toEqual([null, 2, 2]);
  }
});

it('季末休市回到最后一个交易日，深市实测、季报、推算依次补缺并与沪市合并', () => {
  const dates = ['2024-03-29', '2024-06-28', '2024-09-30', '2024-12-31'];
  const end = dates.at(-1)!;
  const shares = new Map(dates.map((d, i) => [d, new Map([['510300', 1 + i]])]));
  shares.get(dates[0]!)!.set('159915', 1);
  shares.get(end)!.set('159915', 6);
  const sz = { sheet: { date: end, rows: [{ code: '159915', name: '创业板ETF', shares10k: 60000 }] }, source: 'tencent' as const };
  const nav = new Map(['510300', '159915'].map((code) => [code, new Map(dates.map((d) => [d, 2]))]));
  const reports = new Map([['159915', new Map([['2024-03-31', 100], ['2024-06-30', 2]])]]);
  const estimates = new Map([['159915', new Map(dates.map((d, i) => [d, i === 2 ? 4 : 50]))]]);
  const panel = calculate(sh(end), sz, shares, nav, plan(dates, end), false, { reports, estimates, indices: new Map() });
  expect(panel.quarterly).toMatchObject({
    total: [4, 6, 6], sh: [2, 2, 2], sz: [2, 4, 4], szCount: [1, 1, 1], coverage: [2, 2, 2],
    estimatedCount: [0, 1, 1], reported: { broad: [4, 2, 2] }, prices: { broad: [100, 100, 100] },
  });
  expect(panel.rows.at(-1)?.bases[0]).toBe(4);
  expect(panel.rows.at(-1)?.estimated).toBe(3);
  expect(shares.get(dates[2]!)?.has('159915')).toBe(false);
  panel.quarterly.prices.broad?.pop();
  expect(ETF_SCENES.find((s) => s.id === 'market:etf-flow')?.validate(panel)).not.toBe(true);
});

it('未打开 ETF 页面也会回填、刷新和落盘，关闭后停止', async () => {
  vi.useFakeTimers();
  vi.setSystemTime(new Date('2026-12-25T00:00:00Z'));
  const home = mkdtempSync(join(tmpdir(), 'market-etf-job-'));
  let offline = false;
  const dataset = vi.fn<InvestReadsService['dataset']>(async (id, params) => {
    if (offline) return { ok: false, code: 'upstream-error', message: 'offline' };
    if (id === 'eastmoney:fund-net-value') return { ok: true, data: { rows: [...days, '2026-12-25'].map((date) => ({ date, netValue: 2 })) } };
    if (id === 'tencent:etf-shares') return { ok: true, data: { rows: tx(days[3]!, 10000, 30000) } };
    if (id === 'eastmoney:fund-units') return { ok: false, code: 'not-covered', message: '尚无季报' };
    if (id === 'tencent:etf-history') return { ok: true, data: { rows: [{ asOf: days[2], estimatedShares: 2 }] } };
    if (id === 'sse:etf-shares') return { ok: true, data: sh(String(params?.date)) };
    return { ok: true, data: {} };
  });
  const reads = { dataset, hasDataset: (id: string) => id !== 'szse:etf-share-history' };
  let flow = flowDataset(reads, home);
  const scheduler = createInvestSchedule();
  const id = 'market:etf-flow';
  try {
    flow.start(scheduler, () => ['A']);
    await vi.advanceTimersByTimeAsync(10000);
    expect(dataset.mock.calls.some(([id, params, ctx]) =>
      id === 'tencent:etf-history' && params?.symbol === 'sz159915' && ctx?.workspace === 'A')).toBe(true);
    expect(scheduler.view(id)).toMatchObject({
      origin: 'plugin', owner: 'dsh-invest-market', canPause: true, canRunNow: true, lastRun: { ok: true },
    });
    expect(scheduler.detail(id)?.children[0]?.detail?.zh).toContain('净值 3 只');
    expect(dataset.mock.calls.some(([id, params]) => id === 'sse:etf-shares' && params?.date === '2026-12-25')).toBe(false);
    const calls = dataset.mock.calls.length;
    const emit = vi.fn();
    const subscription = flow.provider.subscribe!({
      workspace: 'A', params: {}, signal: new AbortController().signal, minIntervalMs: 5000, port: {} as DatasetReadContext['port'],
    }, emit);
    expect(emit).toHaveBeenCalledOnce();
    await vi.advanceTimersByTimeAsync(90 * 60000);
    expect(dataset).toHaveBeenCalledTimes(calls);
    expect(emit).toHaveBeenCalledOnce();
    await scheduler.pause(id);
    expect(scheduler.view(id)?.status).toBe('paused');
    await vi.advanceTimersByTimeAsync(60 * 60000);
    expect(dataset.mock.calls.filter(([name]) => name === 'tencent:etf-shares')).toHaveLength(1);
    await scheduler.resume(id);
    await vi.advanceTimersByTimeAsync(2000);
    expect(dataset.mock.calls.filter(([id]) => id === 'tencent:etf-shares')).toHaveLength(2);
    expect(emit.mock.calls.length).toBeGreaterThan(1);
    subscription.stop();
    expect(await scheduler.runNow(id)).toMatchObject({ ok: true });
    expect(dataset.mock.calls.filter(([name]) => name === 'tencent:etf-shares')).toHaveLength(3);
    flow.close();
    expect(scheduler.view(id)).toBeUndefined();
    dataset.mockClear();
    await vi.advanceTimersByTimeAsync(20 * 60000);
    expect(dataset).not.toHaveBeenCalled();
    offline = true;
    flow = flowDataset(reads, home);
    const cached = await flow.provider.read({ workspace: 'A', signal: new AbortController().signal, params: {} } as DatasetReadContext) as FlowPanel;
    expect(cached.daily.sz.at(-1)).toBe(2);
    expect(cached.daily.estimatedCount.at(-1)).toBe(1);
    flow.start(scheduler, () => ['A']);
    await vi.advanceTimersByTimeAsync(10000);
    expect(dataset).not.toHaveBeenCalled();
    expect(scheduler.view(id)?.nextAt).toBe('2026-12-28T02:00:00.000Z');
  } finally {
    flow.close();
    await scheduler.dispose();
    vi.useRealTimers();
    rmSync(home, { recursive: true, force: true });
  }
});

it('披露窗口以北京时间为准，跳过周末与 provider 公布的休市日', () => {
  const friday = Date.parse('2026-12-25T02:00:00Z');
  const holidays = ['2026-12-28'];
  const tuesday = Date.parse('2026-12-29T02:00:00Z');
  expect(nextDisclosure(friday - 1, holidays)).toBe(friday);
  expect(nextDisclosure(friday, holidays)).toBe(tuesday);
  expect(disclosureAt(tuesday - 1, holidays)).toBe(friday);
  expect(disclosureAt(tuesday, holidays)).toBe(tuesday);
});

it('折算周保留真实申赎，跨季复合多次拆分，规模相同的普通涨跌不消掉流量', () => {
  const dates = ['2024-06-28', '2024-08-23', '2024-09-13', '2024-09-24', '2024-09-30'];
  const end = dates.at(-1)!;
  const shares = new Map(dates.map((d, i) => [d, new Map([
    ['510300', [600, 1200, 1200, 630, 630][i]!], ['588000', i ? 50 : 100],
  ])]));
  const nav = new Map([['510300', new Map(dates.map((d, i) => [d, [3, 1.5, 1.5, 3.2, 3.2][i]!]))],
    ['588000', new Map(dates.map((d, i) => [d, i ? 2 : 1]))]]);
  const result = calculate(sh(end), undefined, shares, nav, plan(dates, end), false, {
    reports: new Map(), estimates: new Map(), indices: new Map(),
    splits: new Map([['510300', new Map([['2024-08-21', 2], ['2024-09-20', 0.5]])]]),
  });
  expect(result.daily.total).toEqual([0, 96, 0]);
  expect(result.quarterly.total).toEqual([-4]);
  expect(result.rows[0]?.bases[1]).toBe(600);
});

it('空注册表的首次启动按宿主工作区写入，之后从规范路径订阅复用同一份额', async () => {
  const home = mkdtempSync(join(tmpdir(), 'market-etf-headless-'));
  vi.stubEnv('DSH_INVEST_WORKSPACE', home);
  vi.useFakeTimers();
  vi.setSystemTime(new Date('2026-12-25T02:00:00Z'));
  const dataset = vi.fn<InvestReadsService['dataset']>(async (id, params) => {
    if (id === 'eastmoney:fund-net-value') return { ok: true, data: { rows: days.map((date) => ({ date, netValue: 2 })) } };
    if (id === 'tencent:etf-shares') return { ok: true, data: { rows: tx(days[3]!, 10000, 30000) } };
    return { ok: true, data: sh(String(params?.date)) };
  });
  const flow = flowDataset({ dataset, hasDataset: (id: string) =>
    ['eastmoney:fund-net-value', 'tencent:etf-shares', 'sse:etf-shares'].includes(id),
  }, home);
  const scheduler = createInvestSchedule();
  try {
    flow.start(scheduler, () => []);
    await vi.advanceTimersByTimeAsync(10000);
    const workspace = realpathSync.native(home);
    expect(dataset.mock.calls[0]?.[2]?.workspace).toBe(workspace);
    dataset.mockClear();
    const panel = await flow.provider.read({ workspace, signal: new AbortController().signal, params: {} } as DatasetReadContext);
    expect(panel).toMatchObject({ date: days[3], szDate: days[3], stale: false });
    expect(dataset).not.toHaveBeenCalled();
  } finally {
    flow.close();
    await scheduler.dispose();
    vi.unstubAllEnvs();
    vi.useRealTimers();
    rmSync(home, { recursive: true, force: true });
  }
});

it('上午完成历史核对后，次日收到的前一日净值仍会检查折算', () => {
  vi.useFakeTimers();
  try {
    vi.setSystemTime(new Date('2026-12-24T02:00:00Z'));
    const history = new EtfHistory(undefined, 'A', vi.fn());
    history.addNav('510310', [['2026-12-23', 1.6]], []);
    vi.setSystemTime(new Date('2026-12-25T02:00:00Z'));
    history.addQuotes('2026-12-24', [['510310', 3.2]]);
    expect(history.needsSplits('510310')).toBe(true);
    history.addNav('510310', [['2026-12-24', 3.2]], [['2026-12-24', 0.5]]);
    expect(history.needsSplits('510310')).toBe(false);
  } finally { vi.useRealTimers(); }
});

it.each([true, false])('没有净值日历时优先深交所，空日历才读 BaoStock，深交所有数据 %s', async primary => {
  const home = mkdtempSync(join(tmpdir(), 'market-calendar-'));
  vi.useFakeTimers({ toFake: ['Date'] });
  vi.setSystemTime(new Date('2026-12-24T00:00:00Z'));
  const calls: string[] = [];
  const history: unknown[] = [];
  const dataset: InvestReadsService['dataset'] = async (id, params) => {
    if (id === 'sse:etf-shares') {
      history.push(params?.date);
      return { ok: true, data: sh(String(params?.date)) };
    }
    calls.push(id);
    const open = primary || id === 'baostock:trade-dates';
    return { ok: true, data: { days: open ? [{ date: '2026-12-21', isOpen: true }] : [] } };
  };
  const flow = flowDataset({
    dataset,
    hasDataset: id => ['sse:etf-shares', 'szse:trading-calendar', 'baostock:trade-dates'].includes(id),
  }, home);
  const scheduler = createInvestSchedule();
  try {
    flow.start(scheduler, () => ['A']);
    await scheduler.runNow('market:etf-flow');
    expect(calls).toEqual(primary ? ['szse:trading-calendar'] : ['szse:trading-calendar', 'baostock:trade-dates']);
    expect(history).toContain('2026-12-21');
    expect(history).not.toContain('2026-12-22');
  } finally {
    flow.close();
    await scheduler.dispose();
    vi.useRealTimers();
    rmSync(home, { recursive: true, force: true });
  }
});
