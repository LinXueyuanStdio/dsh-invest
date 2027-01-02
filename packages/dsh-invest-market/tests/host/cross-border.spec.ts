import { expect, it, vi } from 'vitest';
import type { InvestReadsService } from 'dsh-invest';
import { crossBorderDataset } from '../../src/host/cross-border.ts';
import { GLOBAL, GLOBAL_SCENES } from '../../src/shared/global-scenes.ts';

it('按披露日复用交易所截面，只计算对齐的份额差，并跳过拆分和过期数据', async () => {
  const date = '2026-12-30', before = '2026-12-29';
  const sheets: string[] = [];
  const dataset = async (id: string, params: { date: string; ticker: string }) => {
    if (id === 'sse:etf-shares') {
      sheets.push(params.date);
      const rows = ['513100', '513500'].map(code => ({
        code, name: 'ETF', shares10k: params.date === date ? 15000 : 10000,
      }));
      return { ok: true, data: { date: params.date, rows } };
    }
    const code = params.ticker;
    return { ok: true, stale: code === '513080', data: { rows: [
      { date: before, netValue: 2.1 }, { date, netValue: 2, ...(code === '513500' && { splitFactor: 2 }) },
    ] } };
  };
  const reads = { dataset, hasDataset: () => true } as unknown as InvestReadsService;
  const result = await crossBorderDataset(reads, 'market').read({
    params: {}, signal: new AbortController().signal, workspace: 'test', port: { fetchJson: vi.fn() },
  });
  const scene = GLOBAL_SCENES.find(s => s.id === GLOBAL.funds)!;
  expect(scene.validate(result)).toBe(true);
  expect(scene.validate({ rows: [{ code: '513100', nav: 2, date, flow: 1 }] })).not.toBe(true);
  expect(sheets.sort()).toEqual([before, date]);
  expect(result).toEqual({ rows: [
    { code: '513030', date, nav: 2 },
    { code: '513100', date, nav: 2, since: before, flow: 1 },
    { code: '513500', date, nav: 2 },
    { code: '513520', date, nav: 2 },
  ] });
});

it('样本权重使用相同的两个披露日，五只合计 100%，变动之和为零', async () => {
  const codes = ['513030', '513080', '513100', '513500', '513520'];
  const days = ['2026-12-31', '2026-12-30', '2026-12-29'];
  const dataset = async (id: string, { date, ticker }: { date: string; ticker: string }) => {
    if (id === 'sse:etf-shares') return { ok: true, data: { date, rows: codes.map(code => ({
      code, name: 'ETF', shares10k: date === days[1] && code === codes[0] ? 20000 : 10000,
    })) } };
    return { ok: true, data: { rows: days.slice(ticker === codes[0] ? 1 : 0).map(date => ({ date, netValue: 2 })) } };
  };
  const reads = { dataset, hasDataset: () => true } as unknown as InvestReadsService;
  const board = await crossBorderDataset(reads, 'market').read({
    params: {}, signal: new AbortController().signal, workspace: 'test', port: { fetchJson: vi.fn() },
  }) as import('../../src/shared/global-scenes.ts').CrossBoard;
  expect(board.basket).toMatchObject({ date: days[1], since: days[2] });
  expect(board.basket!.weights.reduce((s,w) => s + w.pct, 0)).toBeCloseTo(100);
  expect(board.basket!.weights.reduce((s,w) => s + w.delta, 0)).toBeCloseTo(0);
});
