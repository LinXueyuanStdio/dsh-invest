import { describe, expect, it } from 'vitest';
import type { DatasetProvider, EgressPort } from 'dsh-invest';
import {
  DatasetError,
  dayQueryUrl,
  parseAssignments,
  parseDayHistory,
  parseIndexQuotes,
  parseQuoteFields,
  quoteUrl,
  resolveMarketStatus,
  tencentDatasets,
} from '../src/host/datasets.ts';
import {
  INDEX_QUOTES_DATASET,
  TURNOVER_DATASET,
  type IndexQuote,
} from '../src/shared/datasets.ts';

/** 造一行腾讯 `v_` 快照：38 个位置，按索引覆盖。 */
function quoteLine(code: string, fields: Readonly<Record<number, string>>): string {
  const parts = Array.from({ length: 38 }, () => '0');
  for (const [index, value] of Object.entries(fields)) parts[Number(index)] = value;
  return `v_${code}="${parts.join('~')}";`;
}

/** 四个指数，行情时间都是 2026-11-18 10:00。 */
const QUOTE_TEXT = [
  quoteLine('sh000001', {
    1: '上证指数', 3: '3587.83', 4: '3584.58', 5: '3596.55', 30: '20261118100000',
    31: '3.25', 32: '0.09', 33: '3596.55', 34: '3560.45',
    35: '3587.83/423934832/650231688071', 37: '65023169',
  }),
  quoteLine('sz399001', {
    1: '深证成指', 3: '12000.50', 4: '11900.25', 5: '11950.00', 30: '20261118100000',
    31: '100.25', 32: '0.84', 33: '12010.00', 34: '11940.00',
    35: '12000.50/100/1200000000', 37: '120000',
  }),
  quoteLine('sz399006', {
    1: '创业板指', 3: '2500.10', 4: '2480.00', 5: '2490.00', 30: '20261118100000',
    31: '20.10', 32: '0.81', 33: '2505.00', 34: '2485.00',
    35: '2500.10/100/250000000', 37: '25000',
  }),
  quoteLine('sh000680', {
    1: '科创综指', 3: '1200.00', 4: '1190.00', 5: '1195.00', 30: '20261118100000',
    31: '10.00', 32: '0.84', 33: '1202.00', 34: '1192.00',
    35: '1200.00/100/120000000', 37: '12000',
  }),
].join('\n');

/** 一个记下 URL 的出站替身。 */
function fakePort(
  handler: (url: string) => { status?: number; body?: unknown; error?: Error } = () => ({}),
): { port: EgressPort; urls: string[] } {
  const urls: string[] = [];
  return {
    urls,
    port: {
      async fetchJson(url: string) {
        urls.push(url);
        const { status = 200, body, error } = handler(url);
        if (error !== undefined) throw error;
        return { status, body };
      },
    },
  };
}

function read(provider: DatasetProvider, params: Record<string, unknown>, port: EgressPort): Promise<unknown> {
  return provider.read({ params, port, signal: new AbortController().signal });
}

function providerOf(id: string, options?: { now?: () => number }): DatasetProvider {
  const found = tencentDatasets(options).find((one) => one.id === id);
  if (found === undefined) throw new Error(`没有 dataset ${id}`);
  return found;
}

describe('parseQuoteFields', () => {
  it('取最新价/昨收/开高低/涨跌/成交额/行情时间', () => {
    const fields = parseAssignments(QUOTE_TEXT).get('sh000001')!;
    expect(parseQuoteFields(fields)).toEqual({
      price: 3587.83,
      previousClose: 3584.58,
      open: 3596.55,
      high: 3596.55,
      low: 3560.45,
      change: 3.25,
      changePct: 0.09,
      amount: 650231688071,
      marketTime: '2026-11-18 10:00:00',
    });
  });

  it('价格/昨收缺失或非正时 undefined（不补 0）', () => {
    expect(parseQuoteFields(['', '', '', '', '', ''])).toBeUndefined();
    expect(parseQuoteFields(Array(38).fill('0'))).toBeUndefined();
  });
});

describe('parseIndexQuotes', () => {
  it('四个指数按固定顺序；缺失的进 unavailable', () => {
    const payload = parseIndexQuotes(QUOTE_TEXT);
    expect(payload.quotes.map((one) => one.id)).toEqual(['sse', 'szse', 'chinext', 'star50']);
    expect(payload.unavailable).toEqual([]);
    expect(payload.quotes[0]?.ticker).toBe('sh000001');
    expect(payload.quotes[0]?.amount).toBe(650231688071);
  });

  it('缺一个指数只记 unavailable；全坏/没有 v_ 行才抛', () => {
    const withoutStar = QUOTE_TEXT.split('\n').filter((one) => !one.includes('sh000680')).join('\n');
    expect(parseIndexQuotes(withoutStar).unavailable).toEqual(['star50']);
    expect(() => parseIndexQuotes('v_sh000001="x";')).toThrowError(DatasetError);
    expect(() => parseIndexQuotes('<html></html>')).toThrowError(DatasetError);
  });
});

describe('resolveMarketStatus', () => {
  const quotes = (marketTime: string): IndexQuote[] => [{
    id: 'sse', ticker: 'sh000001', price: 1, previousClose: 1, open: 1, high: 1, low: 1,
    change: 0, changePct: 0, amount: 0, marketTime,
  }];

  it('北京时间五条边界', () => {
    const today = '2026-11-18 10:00:00';
    expect(resolveMarketStatus(Date.parse('2026-11-18T01:00:00Z'), quotes(today))).toBe('preopen');
    expect(resolveMarketStatus(Date.parse('2026-11-18T01:20:00Z'), quotes(today))).toBe('auction');
    expect(resolveMarketStatus(Date.parse('2026-11-18T02:00:00Z'), quotes(today))).toBe('trading');
    expect(resolveMarketStatus(Date.parse('2026-11-18T04:00:00Z'), quotes(today))).toBe('break');
    expect(resolveMarketStatus(Date.parse('2026-11-18T08:00:00Z'), quotes(today))).toBe('closed');
  });

  it('行情日期不是今天、或周末 → closed', () => {
    expect(resolveMarketStatus(Date.parse('2026-11-18T02:00:00Z'), quotes('2026-11-17 15:00:00'))).toBe('closed');
    expect(resolveMarketStatus(Date.parse('2026-11-21T02:00:00Z'), quotes('2026-11-21 10:00:00'))).toBe('closed');
  });
});

describe('eastmoney:index-quotes（腾讯）', () => {
  it('声明 id/5s；带四个代码请求，载荷带交易状态', async () => {
    const { port, urls } = fakePort(() => ({ body: QUOTE_TEXT }));
    const provider = providerOf(INDEX_QUOTES_DATASET, { now: () => Date.parse('2026-11-18T02:00:00Z') });
    expect(provider.minIntervalMs).toBe(5000);
    const payload = await read(provider, {}, port) as { marketStatus: string; quotes: unknown[]; unavailable: unknown[] };
    expect(payload.marketStatus).toBe('trading');
    expect(payload.quotes).toHaveLength(4);
    expect(urls[0]).toBe(quoteUrl(['sh000001', 'sz399001', 'sz399006', 'sh000680']));
  });

  it('带参数是 bad-args', async () => {
    const { port } = fakePort(() => ({ body: QUOTE_TEXT }));
    await expect(read(providerOf(INDEX_QUOTES_DATASET), { limit: 1 }, port))
      .rejects.toMatchObject({ code: 'bad-args' });
  });
});

/** 一个交易日的分钟累计序列。 */
function day(code: string, tradeDate: string, rows: ReadonlyArray<readonly [string, string]>): unknown {
  return {
    date: tradeDate.replaceAll('-', ''),
    data: rows.map(([minute, amount]) => `${minute} 1 1 ${amount}`),
  };
}

/** 成交额历史：两个代码各三天（16/17/18），17 日 15:00 的总额是 10000。 */
function dayBody(code: string): unknown {
  return {
    code: 0,
    data: {
      [code]: {
        data: [
          day(code, '2026-11-16', [['0930', '1000'], ['1500', '3000']]),
          day(code, '2026-11-17', [['0930', '2000'], ['1500', code === 'sh000001' ? '4000' : '6000']]),
          day(code, '2026-11-18', [['0930', '3000'], ['1500', code === 'sh000001' ? '5000' : '7000']]),
        ],
      },
    },
  };
}

/** 两市当前快照：15:00 的累计额 5000 + 7000。 */
const TURNOVER_QUOTES = [
  quoteLine('sh000001', {
    3: '3587.83', 4: '3584.58', 5: '3596.55', 30: '20261118150000',
    31: '3.25', 32: '0.09', 33: '3596.55', 34: '3560.45',
    35: '3587.83/1/5000', 37: '1',
  }),
  quoteLine('sz399106', {
    3: '2000.00', 4: '1990.00', 5: '1995.00', 30: '20261118150000',
    31: '10.00', 32: '0.50', 33: '2005.00', 34: '1985.00',
    35: '2000.00/1/7000', 37: '1',
  }),
].join('\n');

describe('tencent:turnover', () => {
  it('今日累计 vs 上一交易日同期；series 按日期升序并按 limit 截断', async () => {
    const { port, urls } = fakePort((url) => {
      if (url.includes('qt.gtimg.cn')) return { body: TURNOVER_QUOTES };
      const code = new URL(url).searchParams.get('code')!;
      return { body: dayBody(code) };
    });
    const payload = await read(providerOf(TURNOVER_DATASET), { limit: 2 }, port);
    expect(payload).toEqual({
      tradeDate: '2026-11-18',
      marketMinute: '1500',
      todayAmount: 12000,
      previousTradeDate: '2026-11-17',
      previousAmount: 10000,
      changePct: 20,
      series: [
        { date: '2026-11-17', amount: 10000 },
        { date: '2026-11-18', amount: 12000 },
      ],
      unavailable: [],
    });
    expect(urls[0]).toBe(quoteUrl(['sh000001', 'sz399106']));
    expect(urls.slice(1).sort()).toEqual([
      dayQueryUrl('sh000001'), dayQueryUrl('sz399106'),
    ].sort());
  });

  it('历史取不到时保留今日累计，其余如实标 unavailable', async () => {
    const { port } = fakePort((url) => (
      url.includes('qt.gtimg.cn') ? { body: TURNOVER_QUOTES } : { body: {} }
    ));
    const payload = await read(providerOf(TURNOVER_DATASET), {}, port) as {
      todayAmount: number; previousAmount: number | null; series: unknown[]; unavailable: string[];
    };
    expect(payload.todayAmount).toBe(12000);
    expect(payload.previousAmount).toBeNull();
    expect(payload.series).toEqual([]);
    expect(payload.unavailable).toEqual(['comparison', 'series']);
  });

  it('快照缺一行是 upstream-error；limit 非整数是 bad-args', async () => {
    const { port } = fakePort(() => ({ body: QUOTE_TEXT }));
    await expect(read(providerOf(TURNOVER_DATASET), {}, port))
      .rejects.toMatchObject({ code: 'upstream-error' });

    const ok = fakePort(() => ({ body: TURNOVER_QUOTES }));
    await expect(read(providerOf(TURNOVER_DATASET), { limit: 1.5 }, ok.port))
      .rejects.toMatchObject({ code: 'bad-args' });
  });
});

describe('声明', () => {
  it('两个 read-only dataset：指数 5s、成交额 10s', () => {
    const all = tencentDatasets();
    expect(all.map((one) => one.id)).toEqual([INDEX_QUOTES_DATASET, TURNOVER_DATASET]);
    expect(all[0]?.minIntervalMs).toBe(5000);
    expect(all[1]?.minIntervalMs).toBe(10_000);
    for (const provider of all) {
      expect(provider.subscribe).toBeUndefined();
      expect(provider.control).toBeUndefined();
      expect(provider.title.zh.length).toBeGreaterThan(0);
      expect(provider.title.en.length).toBeGreaterThan(0);
    }
  });
});

describe('parseDayHistory', () => {
  it('缺 data/code 非 0/坏日期返回空表', () => {
    expect(parseDayHistory({}, 'sh000001')).toEqual([]);
    expect(parseDayHistory({ code: 1 }, 'sh000001')).toEqual([]);
    expect(parseDayHistory({ code: 0, data: { sh000001: { data: [{ date: 'x', data: [] }] } } }, 'sh000001')).toEqual([]);
  });
});
