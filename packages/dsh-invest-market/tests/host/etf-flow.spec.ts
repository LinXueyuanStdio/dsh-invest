import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { expect, it, vi } from 'vitest';
import type { DatasetReadContext, InvestReadsService } from 'dsh-invest';
import { alignQuotes, calculate, plan, shift } from '../../src/host/etf-calculate.ts';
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
].map((row) => ({ ...row, quoteDate: shift(date, 1), previousNav: 2 }));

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
  const result = calculate(sheet, undefined, shares, nav, plan(days, sheet.date), false);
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
  const reads = { dataset, hasDataset: () => true } as unknown as InvestReadsService;
  let flow = flowDataset(reads, home);
  const read = (workspace = 'A') => flow.provider.read({
    workspace, signal: new AbortController().signal, params: {},
  } as DatasetReadContext) as Promise<FlowPanel>;
  try {
    const first = await read();
    expect(first.szSource).toBe('tencent');
    expect(first.rows.at(-1)?.bases[0]).toBeNull();
    dataset.mockClear();
    await read();
    expect(dataset).not.toHaveBeenCalled();
    end++;
    vi.setSystemTime(new Date('2026-12-25T00:00:00Z'));
    const next = await read();
    expect(next.rows.at(-1)).toMatchObject({ shares: 3, nav: 2 });
    expect(next.rows.at(-1)?.bases[0]).toBe(2);
    expect(dataset.mock.calls.filter(([id]) => id === 'sse:etf-shares')).toHaveLength(1);
    flow.close();
    offline = true;
    flow = flowDataset(reads, home);
    expect(await read()).toMatchObject({ stale: true, date: days[3], rows: next.rows });
    await expect(read('B')).rejects.toThrow();
  } finally {
    flow.close();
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
