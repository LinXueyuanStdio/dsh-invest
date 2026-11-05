/** venue:请求 URL、列序、时间口径与"不在覆盖内"的判定。 */

import { describe, expect, it } from 'vitest';
import { eastmoneyVenue } from '../src/host/venue.ts';
import { eastmoneySymbolOf } from '../src/host/symbol.ts';

const KLINE = {
  rc: 0,
  data: {
    code: '510050',
    market: 1,
    name: '上证50ETF华夏',
    klines: [
      '2026-10-29,2.8600,2.8630,2.8700,2.8500,111,222.5',
      '2026-10-30,2.8630,2.8800,2.8850,2.8600,333,444.5',
    ],
  },
};

describe('symbol', () => {
  it('裸代码按代码段判市场', () => {
    expect(eastmoneySymbolOf('510050')).toEqual({ code: '510050', market: 1 });
    expect(eastmoneySymbolOf(' 159915 ')).toEqual({ code: '159915', market: 0 });
    expect(eastmoneySymbolOf('161725')).toEqual({ code: '161725', market: 0 });
  });

  it('显式前缀必须与代码段一致,不能借前缀绕过代码段', () => {
    expect(eastmoneySymbolOf('sh510050')).toEqual({ code: '510050', market: 1 });
    expect(eastmoneySymbolOf('SZ159915')).toEqual({ code: '159915', market: 0 });
    // 股票代码不是这个源的覆盖范围;带前缀也不能放行(实测上游认 1.600519 = 贵州茅台)。
    expect(eastmoneySymbolOf('600519')).toBeUndefined();
    expect(eastmoneySymbolOf('000001')).toBeUndefined();
    expect(eastmoneySymbolOf('sh600519')).toBeUndefined();
    expect(eastmoneySymbolOf('sz000001')).toBeUndefined();
    // 前缀与代码段冲突:159915 是深市代码,写 sh 会让上游收到不存在的 1.159915。
    expect(eastmoneySymbolOf('sh159915')).toBeUndefined();
    expect(eastmoneySymbolOf('sz510050')).toBeUndefined();
    expect(eastmoneySymbolOf('51005')).toBeUndefined();
  });
});

describe('venue', () => {
  it('请求带 secid / klt / 前复权与窗口', () => {
    const venue = eastmoneyVenue('https://kline.test', 'https://catalog.test');
    const request = venue.request!({
      ticker: '159915',
      timeframe: 'D',
      from: Date.UTC(2026, 0, 5),
      to: Date.UTC(2026, 9, 30),
      limit: 120,
    });
    const url = new URL(request.url);
    expect(url.origin).toBe('https://kline.test');
    expect(url.searchParams.get('secid')).toBe('0.159915');
    expect(url.searchParams.get('klt')).toBe('101');
    expect(url.searchParams.get('fqt')).toBe('1');
    expect(url.searchParams.get('beg')).toBe('20260105');
    expect(url.searchParams.get('end')).toBe('20261030');
    expect(url.searchParams.get('lmt')).toBe('120');
  });

  it('分钟周期用分钟 klt,窗口缺省时给全量区间', () => {
    const venue = eastmoneyVenue();
    const request = venue.request!({ ticker: '510050', timeframe: '15', from: 0, to: 0, limit: 50 });
    const url = new URL(request.url);
    expect(url.searchParams.get('klt')).toBe('15');
    expect(url.searchParams.get('beg')).toBe('0');
    expect(url.searchParams.get('end')).toBe('20500101');
  });

  it('不认识的周期在请求前就抛(不打上游)', () => {
    const venue = eastmoneyVenue();
    expect(() => venue.request!({ ticker: '510050', timeframe: '4h', from: 0, to: 0, limit: 10 }))
      .toThrow(/不支持周期/);
  });

  it('按列序解析:open, close, high, low(第 3 列是收盘)', () => {
    const venue = eastmoneyVenue();
    const bars = venue.parse!(KLINE);
    expect(bars).toHaveLength(2);
    expect(bars[0]).toMatchObject({ open: 2.86, close: 2.863, high: 2.87, low: 2.85, volume: 111 });
    expect(bars[0]!.quoteVolume).toBe(222.5);
    // 日线固定为 UTC 零点。
    expect(bars[0]!.time).toBe(Date.UTC(2026, 9, 29));
    expect(bars[0]!.time).toBeLessThan(bars[1]!.time);
  });

  it('分钟线按上海时区换算成 epoch', () => {
    const venue = eastmoneyVenue();
    const bars = venue.parse!({
      rc: 0,
      data: { klines: ['2026-10-30 09:35,2.860,2.862,2.865,2.858,10,20'] },
    });
    expect(bars[0]!.time).toBe(Date.parse('2026-10-30T09:35:00+08:00'));
  });

  it('缺 data 折成可读错误而不是空数组', () => {
    const venue = eastmoneyVenue();
    expect(() => venue.parse!({ rc: 0, data: null })).toThrow(/没有 data/);
  });

  it('不存在的代码是 rc=100 + data:null(实测 2026-11-02),折成可读错误', () => {
    const venue = eastmoneyVenue();
    // `secid=1.999999` 的真实响应:HTTP 200,rc 非 0,data 为 null。
    expect(() => venue.parse!({ rc: 100, data: null })).toThrow(/rc=100/);
  });

  it('日期/时刻不存在时抛错,不静默滚成邻日', () => {
    const venue = eastmoneyVenue();
    // Date.UTC 会把 2 月 30 日滚到 3 月 2 日,Date.parse 对日部分也一样。
    expect(() => venue.parse!({ rc: 0, data: { klines: ['2026-02-30,1,1,1,1,1,1'] } }))
      .toThrow(/日期不存在/);
    expect(() => venue.parse!({ rc: 0, data: { klines: ['2026-02-30 09:35,1,1,1,1,1,1'] } }))
      .toThrow(/时间不合法/);
    expect(() => venue.parse!({ rc: 0, data: { klines: ['2026-10-30 25:00,1,1,1,1,1,1'] } }))
      .toThrow(/时间不合法/);
  });

  it('accepts 只认场内基金代码段', () => {
    const venue = eastmoneyVenue();
    expect(venue.accepts!('510050')).toBe(true);
    expect(venue.accepts!('sh510300')).toBe(true);
    expect(venue.accepts!('600519')).toBe(false);
    expect(venue.accepts!('sh600519')).toBe(false);
  });

  it('目录走 symbols 面且上报 type: etf', async () => {
    const venue = eastmoneyVenue('https://kline.test', 'https://catalog.test');
    const seen: string[] = [];
    const symbols = await venue.symbols!({
      fetchJson: async (url) => {
        seen.push(url);
        return {
          status: 200,
          body: { rc: 0, data: { total: 1, diff: [{ f12: '510050', f13: 1, f14: '上证50ETF' }] } },
        };
      },
    });
    expect(symbols).toEqual([{ ticker: '510050', description: '上证50ETF', type: 'etf' }]);
    expect(seen[0]).toContain('https://catalog.test/api/qt/clist/get');
  });

  it('目录 429 由 classifyError 折成 rate-limited(核心 SDK 面靠它分类)', async () => {
    const venue = eastmoneyVenue('https://kline.test', 'https://catalog.test');
    const error = await venue.symbols!({
      fetchJson: async () => ({ status: 429, body: null }),
    }).then(() => undefined, (reason: unknown) => reason);
    expect(error).toBeInstanceOf(Error);
    expect(venue.classifyError!(error)).toBe('rate-limited');
    // 其它非 2xx 交给核心的默认值(upstream-error),不能被误报成限速。
    expect(venue.classifyError!(new Error('东方财富列表返回 HTTP 503。'))).toBeUndefined();
  });
});

describe('交易时钟', () => {
  it('声明 A 股连续竞价（午休两段）', () => {
    expect(eastmoneyVenue().clock).toMatchObject({
      timezone: 'Asia/Shanghai',
      sessions: [
        { open: '09:30', close: '11:30' },
        { open: '13:00', close: '15:00' },
      ],
    });
    expect(eastmoneyVenue().clock?.holidays).toContain('2026-10-01');
  });
});
