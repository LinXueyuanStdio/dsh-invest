import { describe, expect, it } from 'vitest';
import type { DatasetReadContext } from 'dsh-invest';
import { tushareDatasets } from '../src/host/datasets.ts';
import { classifyTushareError, TushareError } from '../src/host/errors.ts';
import { createTushareClient } from '../src/host/http.ts';
import {
  DAILY_BASIC_DATASET,
  DIVIDEND_DATASET,
  FINANCIALS_DATASET,
  FINA_INDICATOR_DATASET,
  HOLDER_NUMBER_DATASET,
  INDEX_VALUATION_DATASET,
  MONEYFLOW_DATASET,
  TOP_LIST_DATASET,
} from '../src/shared/dataset.ts';
import { okEnvelope, routedPort, type RecordedPort } from './helpers.ts';

/** 造一套 dataset（同一个假上游 + 固定 token）。 */
function datasetsOf(port: RecordedPort, extra: { now?: () => number } = {}) {
  return tushareDatasets({
    client: createTushareClient({}),
    environment: () => ({ TUSHARE_TOKEN: 'test-token-not-real' }),
    ...extra,
  });
}

/**
 * 读一份 dataset。
 * @param port - 假上游。
 * @param id - dataset id。
 * @param params - 参数。
 * @returns 载荷。
 */
async function read(
  port: RecordedPort,
  id: string,
  params: Record<string, unknown>,
  extra: { now?: () => number } = {},
): Promise<unknown> {
  const provider = datasetsOf(port, extra).find((one) => one.id === id);
  if (provider === undefined) throw new Error(`没有 dataset ${id}`);
  const ctx: DatasetReadContext = {
    params,
    port,
    signal: new AbortController().signal,
  };
  return await provider.read(ctx);
}

describe('tushare datasets：身份与参数', () => {
  it('八个 dataset，id 都是 <plugin>:<local>', () => {
    const port = routedPort({});
    const ids = datasetsOf(port).map((one) => one.id);
    expect(ids).toEqual([
      DAILY_BASIC_DATASET,
      FINANCIALS_DATASET,
      FINA_INDICATOR_DATASET,
      MONEYFLOW_DATASET,
      TOP_LIST_DATASET,
      HOLDER_NUMBER_DATASET,
      DIVIDEND_DATASET,
      INDEX_VALUATION_DATASET,
    ]);
    for (const id of ids) expect(id).toMatch(/^tushare:[a-z0-9-]+$/);
  });

  it('每份都有标题、说明与参数表（agent 靠它填参）', () => {
    const port = routedPort({});
    for (const provider of datasetsOf(port)) {
      expect(provider.title.zh).not.toBe('');
      expect(provider.title.en).not.toBe('');
      expect(provider.description?.zh).not.toBe('');
      expect(provider.params).toBeDefined();
    }
  });

  it('daily-basic 需要 ticker 或 tradeDate 之一', async () => {
    const port = routedPort({});
    const error = await read(port, DAILY_BASIC_DATASET, {}).catch((caught: unknown) => caught);
    expect(error).toBeInstanceOf(TushareError);
    expect((error as TushareError).message).toContain('ticker 或 tradeDate');
    expect(port.calls).toHaveLength(0);
  });

  it('非 A 股代码被拒绝，并说清该写什么', async () => {
    const port = routedPort({});
    const error = await read(port, FINA_INDICATOR_DATASET, { ticker: '510050' }).catch((caught: unknown) => caught);
    expect((error as TushareError).message).toContain('6 位 A 股代码');
  });

  it('日期接受 YYYY-MM-DD 与 YYYYMMDD，统一成上游写法', async () => {
    const port = routedPort({ daily_basic: okEnvelope(['ts_code'], [['000001.SZ']]) });
    await read(port, DAILY_BASIC_DATASET, { tsCode: '000001.SZ', startDate: '2026-01-05', endDate: '20260120' });
    expect(port.calls[0]!.params).toMatchObject({ ts_code: '000001.SZ', start_date: '20260105', end_date: '20260120' });
  });

  it('坏日期与超大 limit 都是 bad-args', async () => {
    const port = routedPort({});
    await expect(read(port, DAILY_BASIC_DATASET, { tsCode: '000001.SZ', startDate: '2026/01/05' }))
      .rejects.toBeInstanceOf(TushareError);
    await expect(read(port, DAILY_BASIC_DATASET, { tsCode: '000001.SZ', limit: 99999 }))
      .rejects.toBeInstanceOf(TushareError);
  });
});

describe('tushare datasets：载荷', () => {
  it('回显接口名、列序与行对象（ticker 是裸码）', async () => {
    const port = routedPort({
      daily_basic: okEnvelope(['ts_code', 'trade_date', 'pe'], [['600519.SH', '20261020', 22.5]]),
    });
    const payload = await read(port, DAILY_BASIC_DATASET, { ticker: '600519' }) as {
      api: string; ticker?: string; fields: string[]; rows: Record<string, unknown>[];
    };
    expect(payload).toEqual({
      api: 'daily_basic',
      ticker: '600519',
      fields: ['ts_code', 'trade_date', 'pe'],
      rows: [{ ts_code: '600519.SH', trade_date: '20261020', pe: 22.5 }],
    });
  });

  it('空表原样返回（没有记录不是故障）', async () => {
    const port = routedPort({ dividend: { status: 200, body: { code: 0, msg: '', data: null } } });
    const payload = await read(port, DIVIDEND_DATASET, { ticker: '600519' }) as { rows: unknown[] };
    expect(payload.rows).toEqual([]);
  });

  it('limit 只在本地切，不发明上游参数', async () => {
    const port = routedPort({
      dividend: okEnvelope(['ts_code', 'end_date'], [
        ['600519.SH', '20251231'],
        ['600519.SH', '20241231'],
        ['600519.SH', '20231231'],
      ]),
    });
    const payload = await read(port, DIVIDEND_DATASET, { ticker: '600519', limit: 2 }) as { rows: unknown[] };
    expect(payload.rows).toHaveLength(2);
    // 上游参数里没有 limit（TuShare 的输入参数表里没有这个键）。
    expect(port.calls[0]!.params['limit']).toBeUndefined();
  });

  it('财务三表按 statement 换接口名', async () => {
    const port = routedPort({
      income: okEnvelope(['ts_code'], [['600519.SH']]),
      balancesheet: okEnvelope(['ts_code'], [['600519.SH']]),
      cashflow: okEnvelope(['ts_code'], [['600519.SH']]),
    });
    await read(port, FINANCIALS_DATASET, { ticker: '600519', statement: 'income' });
    await read(port, FINANCIALS_DATASET, { ticker: '600519', statement: 'balancesheet' });
    const payload = await read(port, FINANCIALS_DATASET, { ticker: '600519', statement: 'cashflow' }) as { api: string };
    expect(payload.api).toBe('cashflow');
    expect(port.calls.map((call) => call.api)).toEqual(['income', 'balancesheet', 'cashflow']);
  });

  it('未知 statement 是 bad-args', async () => {
    const port = routedPort({});
    await expect(read(port, FINANCIALS_DATASET, { ticker: '600519', statement: 'equity' }))
      .rejects.toBeInstanceOf(TushareError);
  });

  it('龙虎榜给 tradeDate 时只打一次上游', async () => {
    const port = routedPort({ top_list: okEnvelope(['trade_date'], [['20261020']]) });
    const payload = await read(port, TOP_LIST_DATASET, { tradeDate: '2026-10-20' }) as { rows: unknown[] };
    expect(payload.rows).toHaveLength(1);
    expect(port.calls[0]!.params['trade_date']).toBe('20261020');
  });

  it('长假后仍能回退到节前最后一个交易日', async () => {
    const port = routedPort({
      top_list: (call) => call.params['trade_date'] === '20261009'
        ? okEnvelope(['trade_date'], [['20261009']])
        : { status: 200, body: { code: 0, msg: '', data: null } },
    });
    const payload = await read(port, TOP_LIST_DATASET, {}, {
      now: () => Date.UTC(2026, 9, 20, 4),
    }) as { rows: unknown[] };
    expect(payload.rows).toHaveLength(1);
    expect(port.calls).toHaveLength(12);
  });

  it('龙虎榜缺省取最近一个交易日：今天的表为空就回退', async () => {
    const port = routedPort({
      top_list: (call) => call.params['trade_date'] === '20261020'
        ? okEnvelope(['trade_date'], [['20261020']])
        : { status: 200, body: { code: 0, msg: '', data: null } },
    });
    const payload = await read(port, TOP_LIST_DATASET, {}, {
      now: () => Date.UTC(2026, 9, 22, 4),
    }) as { rows: unknown[] };
    expect(payload.rows).toHaveLength(1);
    expect(port.calls.map((call) => call.params['trade_date']))
      .toEqual(['20261022', '20261021', '20261020']);
  });

  it('限流在 dataset 上也折成 rate-limited', async () => {
    const port = routedPort({ moneyflow: { status: 200, body: { code: 0, msg: '', data: null } } });
    const provider = datasetsOf(port).find((one) => one.id === MONEYFLOW_DATASET)!;
    const ctx: DatasetReadContext = { params: { ticker: '600519' }, port, signal: new AbortController().signal };
    await provider.read(ctx);
    const limited = new TushareError('rate-limited', '每分钟');
    expect(provider.classifyError?.(limited)).toBe('rate-limited');
    // 权限/网络这类不改变状态码，让核心按 upstream-error 处理。
    expect(provider.classifyError?.(new TushareError('upstream-error', '缺权限'))).toBeUndefined();
  });

  it('缺 Token 时不发请求，且是可操作的错误', async () => {
    const port = routedPort({});
    const provider = tushareDatasets({ environment: () => ({}) }).find((one) => one.id === HOLDER_NUMBER_DATASET)!;
    const ctx: DatasetReadContext = { params: { ticker: '600519' }, port, signal: new AbortController().signal };
    const error = await provider.read(ctx).catch((caught: unknown) => caught);
    expect((error as TushareError).message).toContain('TUSHARE_TOKEN');
    expect(port.calls).toHaveLength(0);
  });

  it('分类器不会把 bad-args 说成 not-covered', async () => {
    const port = routedPort({});
    const provider = datasetsOf(port).find((one) => one.id === HOLDER_NUMBER_DATASET)!;
    const error = new TushareError('bad-args', '缺 ticker');
    // dataset 的闭集里没有 bad-args，交给核心按 upstream-error 报；
    // 不存在「悄悄说成没有这份数据」的路径。
    expect(provider.classifyError?.(error)).toBeUndefined();
    expect(classifyTushareError(error)).toBe('not-covered');
  });
});

describe('tushare index-valuation', () => {
  it('index_dailybasic 归一成 market/index/peTtm/pb/psTtm/股息率/总市值', async () => {
    const port = routedPort({
      index_dailybasic: okEnvelope(
        ['ts_code', 'trade_date', 'pe_ttm', 'pb', 'ps_ttm', 'dv_ttm', 'total_mv'],
        [
          ['000300.SH', '20261119', 12.0, 1.3, 1.7, 2.8, 5_000_000],
          ['000300.SH', '20261120', 12.5, 1.4, 1.8, 2.9, 5_100_000],
        ],
      ),
    });
    const payload = await read(port, INDEX_VALUATION_DATASET, { index: '000300' }) as {
      market: string; index: string; asOf?: string; peTtm?: number; pb?: number;
      psTtm?: number; dividendYieldPercent?: number; marketCap?: number;
    };
    expect(payload).toEqual({
      market: 'cn',
      index: '000300',
      asOf: '2026-11-20',
      peTtm: 12.5,
      pb: 1.4,
      psTtm: 1.8,
      dividendYieldPercent: 2.9,
      marketCap: 51_000_000_000,
    });
    expect(port.calls[0]?.api).toBe('index_dailybasic');
    expect(port.calls[0]?.params['ts_code']).toBe('000300.SH');
    expect(port.calls[0]?.params['start_date']).toMatch(/^\d{8}$/u);
    expect(port.calls[0]?.params['end_date']).toMatch(/^\d{8}$/u);
  });
});
