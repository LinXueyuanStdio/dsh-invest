/** venue:K 线列序与 UTC 时间、周/月聚合、窗口裁剪、accepts、URL 与两个 SDK 面。 */

import { describe, expect, it } from 'vitest';
import type { FetchJson, FetchJsonInit } from 'dsh-invest';
import { bucketStartOf } from '../src/host/aggregate.ts';
import { httpStatusError, statusOf } from '../src/host/catalog.ts';
import { sseCodeOf } from '../src/host/symbol.ts';
import { klineUrl, parseDailyKline, sseVenue } from '../src/host/venue.ts';

/**
 * 实测 2026-11-02 `yunhq.sse.com.cn:32041/v1/sh1/dayk/510050` 的最后 6 根
 * (`begin=0&end=100000`,total=5271、begin=0、end=5271;数字照抄)。
 */
const REAL_KLINE = {
  code: '510050',
  total: 5271,
  begin: 0,
  end: 5271,
  kline: [
    [20261026, 2.864, 2.883, 2.846, 2.878, 752363166],
    [20261027, 2.879, 2.89, 2.862, 2.862, 655990000],
    [20261028, 2.896, 2.896, 2.854, 2.866, 865108090],
    [20261029, 2.872, 2.883, 2.85, 2.871, 821965081],
    [20261030, 2.866, 2.885, 2.842, 2.862, 748586026],
    [20261102, 2.885, 2.885, 2.856, 2.882, 486534700],
  ],
};

/** 10-26(周一)到 10-30 那根周线的成交量之和(上式 5 根相加)。 */
const WEEK_VOLUME = 3_844_012_363;

interface Call {
  readonly url: string;
  readonly init?: FetchJsonInit;
}

/** 固定响应的出站面,顺便记下 URL 与 init(Referer 只能从这里证明)。 */
function stub(body: unknown, status = 200): { fetchJson: FetchJson; calls: Call[] } {
  const calls: Call[] = [];
  const fetchJson: FetchJson = async (url, init) => {
    calls.push({ url, init });
    return { status, body };
  };
  return { fetchJson, calls };
}

describe('symbol', () => {
  it('裸 6 位与 sh 前缀都认,折成裸代码', () => {
    expect(sseCodeOf('510050')).toBe('510050');
    expect(sseCodeOf(' sh510050 ')).toBe('510050');
    expect(sseCodeOf('SH588000')).toBe('588000');
  });

  it('非沪市 ETF 代码段一律拒绝(不打上游)', () => {
    // 600519 沪市股票(上游 dayk 实测也回数据,不挡就会变成第二个 A 股源)。
    expect(sseCodeOf('600519')).toBeUndefined();
    expect(sseCodeOf('sh600519')).toBeUndefined();
    // 159915 深市 ETF;sz 前缀是明确的「另一个市场」。
    expect(sseCodeOf('159915')).toBeUndefined();
    expect(sseCodeOf('sz510050')).toBeUndefined();
    // 501xxx 是沪市 LOF,不在这份 ETF 目录里。
    expect(sseCodeOf('501050')).toBeUndefined();
    expect(sseCodeOf('51005')).toBeUndefined();
    expect(sseCodeOf('')).toBeUndefined();
  });

  it('accepts 与服务端过滤用同一只筛子', () => {
    const venue = sseVenue();
    expect(venue.accepts!('510050')).toBe(true);
    expect(venue.accepts!('sh510300')).toBe(true);
    expect(venue.accepts!('600519')).toBe(false);
    expect(venue.accepts!('159915')).toBe(false);
  });
});

describe('venue', () => {
  it('URL:dayk 路径 + 全量序号区间 + 六列 select', () => {
    const url = new URL(klineUrl('510050'));
    expect(url.origin).toBe('http://yunhq.sse.com.cn:32041');
    expect(url.pathname).toBe('/v1/sh1/dayk/510050');
    expect(url.searchParams.get('begin')).toBe('0');
    // end=100000 被上游夹到 total(实测 5271),所以它是「全量」而不是日期窗口。
    expect(url.searchParams.get('end')).toBe('100000');
    expect(url.searchParams.get('select')).toBe('date,open,high,low,close,volume');
  });

  it('按列序解析:第 3 列是最高价、第 4 列是最低价,时间为该日 00:00 UTC', () => {
    const bars = parseDailyKline(REAL_KLINE, '510050');
    expect(bars).toHaveLength(6);
    const oct29 = bars[3]!;
    expect(oct29).toMatchObject({ open: 2.872, high: 2.883, low: 2.85, close: 2.871, volume: 821965081 });
    // 日线固定为 UTC 零点:上海零点会让每个交易日都被判成「缺少今日」。
    expect(oct29.time).toBe(Date.UTC(2026, 9, 29));
    expect(bars[0]!.time).toBe(Date.UTC(2026, 9, 26));
    expect(bars[5]!.time).toBe(Date.UTC(2026, 10, 2));
    // 列序写反时 high/low 会落在 open/close 之外 —— 这条对所有行成立。
    for (const bar of bars) {
      expect(bar.high).toBeGreaterThanOrEqual(Math.max(bar.open, bar.close));
      expect(bar.low).toBeLessThanOrEqual(Math.min(bar.open, bar.close));
    }
  });

  it('坏行整份作废(序列错一根比少一只更难发现)', () => {
    expect(() => parseDailyKline({ code: '510050', kline: [[20261029, 1, 2, 3, 4]] }))
      .toThrow(/6 列/);
    expect(() => parseDailyKline({ code: '510050', kline: [[20261029, 1, 2, 3, 'x', 5]] }))
      .toThrow(/不是数字/);
    // 形状合法但不存在的日期:不校验会被 Date.UTC 滚到下一年。
    expect(() => parseDailyKline({ code: '510050', kline: [[20261340, 1, 2, 3, 4, 5]] }))
      .toThrow(/日期不合法/);
    expect(() => parseDailyKline({ code: '510050' })).toThrow(/kline/);
    expect(() => parseDailyKline(undefined)).toThrow(/不是对象/);
  });

  it('响应代码与请求不一致时抛错(不拿另一只票的价格画图)', () => {
    expect(() => parseDailyKline({ code: '510300', kline: [] }, '510050')).toThrow(/不是请求的/);
  });

  it('D:只回窗口内最后 limit 根,并带 Referer', async () => {
    const { fetchJson, calls } = stub(REAL_KLINE);
    const bars = await sseVenue().bars!({
      ticker: 'sh510050',
      timeframe: 'D',
      from: Date.UTC(2026, 9, 26),
      to: Date.UTC(2026, 10, 2),
      limit: 2,
    }, { fetchJson });
    expect(calls[0]!.url).toContain('http://yunhq.sse.com.cn:32041/v1/sh1/dayk/510050?');
    expect(calls[0]!.init?.headers?.Referer).toBe('http://www.sse.com.cn/');
    expect(bars.map((bar) => bar.time)).toEqual([Date.UTC(2026, 9, 30), Date.UTC(2026, 10, 2)]);
  });

  it('W:ISO 周(周一起点),open 首根 / close 末根 / high max / low min / volume 求和', async () => {
    const { fetchJson } = stub(REAL_KLINE);
    const bars = await sseVenue().bars!({
      ticker: '510050',
      timeframe: 'W',
      from: Date.UTC(2026, 9, 1),
      to: Date.UTC(2026, 10, 30),
      limit: 10,
    }, { fetchJson });
    expect(bars).toHaveLength(2);
    expect(bars[0]).toEqual({
      time: Date.UTC(2026, 9, 26),
      open: 2.864,
      high: 2.896,
      low: 2.842,
      close: 2.862,
      volume: WEEK_VOLUME,
    });
    expect(bars[1]).toEqual({
      time: Date.UTC(2026, 10, 2),
      open: 2.885,
      high: 2.885,
      low: 2.856,
      close: 2.882,
      volume: 486534700,
    });
  });

  it('M:自然月(1 日 00:00 UTC)', async () => {
    const { fetchJson } = stub(REAL_KLINE);
    const bars = await sseVenue().bars!({
      ticker: '510050',
      timeframe: 'M',
      from: Date.UTC(2026, 8, 1),
      to: Date.UTC(2026, 10, 30),
      limit: 10,
    }, { fetchJson });
    expect(bars.map((bar) => bar.time)).toEqual([Date.UTC(2026, 9, 1), Date.UTC(2026, 10, 1)]);
    expect(bars[0]).toMatchObject({
      open: 2.864,
      high: 2.896,
      low: 2.842,
      close: 2.862,
      volume: WEEK_VOLUME,
    });
  });

  it('周桶按 ISO 周切:周日属于前一个周一,周一属于自己', () => {
    // 2026-11-01 是周日(ISO 周 44),2026-11-02 是周一(第 45 周)。
    expect(bucketStartOf(Date.UTC(2026, 10, 1), 'W')).toBe(Date.UTC(2026, 9, 26));
    expect(bucketStartOf(Date.UTC(2026, 10, 2), 'W')).toBe(Date.UTC(2026, 10, 2));
    expect(bucketStartOf(Date.UTC(2026, 9, 15), 'M')).toBe(Date.UTC(2026, 9, 1));
  });

  it('窗口按重叠裁:月线起点早于 from,仍必须保留(否则当前月线会消失)', async () => {
    // from 落在 10 月中:核心给缺省窗口用的 30d 是按 epoch 对齐的,月线起点可能
    // 早于窗口起点;只认 time >= from 时,正在形成的月线会整根丢掉。
    const { fetchJson } = stub(REAL_KLINE);
    const venue = sseVenue();
    const overlapped = await venue.bars!({
      ticker: '510050',
      timeframe: 'M',
      from: Date.UTC(2026, 9, 4),
      to: Date.UTC(2026, 10, 31),
      limit: 10,
    }, { fetchJson });
    expect(overlapped.map((bar) => bar.time)).toEqual([Date.UTC(2026, 9, 1), Date.UTC(2026, 10, 1)]);

    // 窗口整体落在 11 月时,10 月那根确实不要。
    const onlyNovember = await venue.bars!({
      ticker: '510050',
      timeframe: 'M',
      from: Date.UTC(2026, 10, 1),
      to: Date.UTC(2026, 10, 31),
      limit: 10,
    }, { fetchJson });
    expect(onlyNovember.map((bar) => bar.time)).toEqual([Date.UTC(2026, 10, 1)]);
  });

  it('不认识的周期与代码在请求前就抛(不打上游)', async () => {
    const { fetchJson, calls } = stub(REAL_KLINE);
    const venue = sseVenue();
    await expect(venue.bars!({
      ticker: '510050',
      timeframe: '60',
      from: 0,
      to: Date.UTC(2026, 10, 2),
      limit: 10,
    }, { fetchJson })).rejects.toThrow(/不支持周期/);
    await expect(venue.bars!({
      ticker: '600519',
      timeframe: 'D',
      from: 0,
      to: Date.UTC(2026, 10, 2),
      limit: 10,
    }, { fetchJson })).rejects.toThrow(/不是上交所 ETF 代码/);
    expect(calls).toHaveLength(0);
  });

  it('HTTP 非 2xx 折成带状态码的错误;429/404 分类,其余留给 upstream-error', async () => {
    const { fetchJson } = stub(null, 503);
    const venue = sseVenue();
    const error = await venue.bars!({
      ticker: '510050',
      timeframe: 'D',
      from: 0,
      to: Date.UTC(2026, 10, 2),
      limit: 10,
    }, { fetchJson }).catch((reason: unknown) => reason);
    expect((error as Error).message).toMatch(/HTTP 503/);
    expect(statusOf(error)).toBe(503);

    expect(venue.classifyError!(httpStatusError(429, 'x'))).toBe('rate-limited');
    // 代码段已由 accepts 挡过,这里的 404 只可能是「上游没有这只 ETF」。
    expect(venue.classifyError!(httpStatusError(404, 'x'))).toBe('not-covered');
    expect(venue.classifyError!(httpStatusError(503, 'x'))).toBeUndefined();
    expect(venue.classifyError!(new Error('boom'))).toBeUndefined();
  });

  it('目录走 symbols 面,带 Referer,并上报 type: etf', async () => {
    const { fetchJson, calls } = stub({
      pageHelp: {
        total: 2,
        data: [
          { SEC_CODE: '510050', SEC_NAME: '上证50ETF' },
          { SEC_CODE: '588000', SEC_NAME: '科创50ETF' },
        ],
      },
      result: [],
    });
    const symbols = await sseVenue().symbols!({ fetchJson });
    expect(symbols).toEqual([
      { ticker: '510050', description: '上证50ETF', type: 'etf' },
      { ticker: '588000', description: '科创50ETF', type: 'etf' },
    ]);
    expect(calls[0]!.url).toContain('http://query.sse.com.cn/commonQuery.do');
    expect(calls[0]!.init?.headers?.Referer).toBe('http://www.sse.com.cn/');
  });
});

describe('交易时钟', () => {
  it('声明 A 股连续竞价（午休两段）', () => {
    expect(sseVenue().clock).toMatchObject({
      timezone: 'Asia/Shanghai',
      sessions: [
        { open: '09:30', close: '11:30' },
        { open: '13:00', close: '15:00' },
      ],
    });
    expect(sseVenue().clock?.holidays).toContain('2026-10-01');
  });
});
