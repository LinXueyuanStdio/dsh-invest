/**
 * Venue 的请求与解析分派。
 *
 * `parse` 拿不到 query(HostFeed 的契约只给 payload),所以它必须从响应本身认出
 * 标的与周期。这个测试钉住那条推导:日线 key 是 `qfqday` / `day`,分钟 key 是 `m5`。
 * @module tests/venue
 */

import { describe, expect, it } from 'vitest';
import { BASE_URL } from '../src/shared/descriptor.ts';
import { tencentVenue } from '../src/host/venue.ts';

/** 一次日线查询。 */
const dayQuery = {
  ticker: 'SH600519',
  timeframe: 'D',
  from: Date.parse('2026-09-20T00:00:00Z'),
  to: Date.parse('2026-10-21T00:00:00Z'),
  limit: 40,
};

describe('tencentVenue', () => {
  it('声明八档周期、320 根上限、没有可判定的 4xx', () => {
    const venue = tencentVenue();
    expect(venue.id).toBe('tencent');
    expect(venue.provider).toBe('tencent');
    expect(venue.timeframes).toEqual(['1', '5', '15', '30', '60', 'D', 'W', 'M']);
    expect(venue.maxLimit).toBe(320);
    expect(venue.notCoveredStatus).toEqual([]);
  });

  it('声明 A 股连续竞价时钟（午休两段）', () => {
    expect(tencentVenue().clock).toMatchObject({
      timezone: 'Asia/Shanghai',
      sessions: [
        { open: '09:30', close: '11:30' },
        { open: '13:00', close: '15:00' },
      ],
    });
    expect(tencentVenue().clock?.holidays).toContain('2026-10-01');
  });

  it('accepts 只认 A 股形状', () => {
    const venue = tencentVenue();
    expect(venue.accepts?.('600519')).toBe(true);
    expect(venue.accepts?.('sh600519')).toBe(true);
    expect(venue.accepts?.('BTCUSDT')).toBe(false);
  });

  it('日线请求带 UTC 日期、qfq、根数,并归一化代码', () => {
    const url = tencentVenue().request!(dayQuery).url;
    expect(url).toBe(
      `${BASE_URL}/appstock/app/fqkline/get?param=sh600519,day,2026-09-20,2026-10-21,40,qfq`,
    );
  });

  it('周/月线用 week/month', () => {
    const week = tencentVenue().request!({ ...dayQuery, timeframe: 'W' }).url;
    const month = tencentVenue().request!({ ...dayQuery, timeframe: 'M' }).url;
    expect(week).toContain(',week,');
    expect(month).toContain(',month,');
  });

  it('分钟请求走 mkline,并忽略 from/to', () => {
    const url = tencentVenue().request!({ ...dayQuery, timeframe: '5' }).url;
    expect(url).toBe(`${BASE_URL}/appstock/app/kline/mkline?param=sh600519,m5,,40`);
    expect(url).not.toContain('2026-');
  });

  it('直接拿坏 ticker 调 request 抛错(正常路径由 accepts 先挡)', () => {
    expect(() => tencentVenue().request!({ ...dayQuery, ticker: 'BTCUSDT' }))
      .toThrow(/不是 A 股/);
  });

  it('baseUrl 可注入(测试/代理镜像)', () => {
    expect(tencentVenue('https://mirror.test').request!(dayQuery).url)
      .toMatch(/^https:\/\/mirror\.test\/appstock\//);
  });

  it('parse 从响应里认出日线并归一化', () => {
    const bars = tencentVenue().parse!({
      code: 0,
      data: {
        sh600519: {
          qfqday: [['2026-10-20', '1321.01', '1331.88', '1335.00', '1316.14', '34136']],
        },
      },
    });
    expect(bars[0]).toMatchObject({ open: 1321.01, close: 1331.88, high: 1335, low: 1316.14 });
    expect(bars[0]?.time).toBe(Date.parse('2026-10-20T00:00:00Z'));
  });

  it('parse 从响应里认出分钟并归一化', () => {
    const bars = tencentVenue().parse!({
      code: 0,
      data: {
        sh600519: {
          m5: [['202610201500', '1330.00', '1331.88', '1331.99', '1328.01', '2274.00', {}, '1.82']],
        },
      },
    });
    expect(bars[0]?.time).toBe(Date.parse('2026-10-20T15:00:00+08:00'));
    expect(bars[0]?.close).toBe(1331.88);
  });

  it('parse 对空/坏的 data 报可读错误', () => {
    expect(() => tencentVenue().parse!({ code: 0, data: {} })).toThrow(/没有数据/);
    expect(() => tencentVenue().parse!({ code: 0, data: { sh600519: {} } })).toThrow(/没有数据/);
    expect(() => tencentVenue().parse!({ code: 0 })).toThrow(/没有数据/);
  });
});

describe('标的目录', () => {
  it('symbols 用目录端点,把股票折成裸代码并带上中文名', async () => {
    const requests: string[] = [];
    const venue = tencentVenue(BASE_URL, 'https://catalog.test');
    const symbols = await venue.symbols!({
      fetchJson: async (url) => {
        requests.push(url);
        return {
          status: 200,
          body: {
            code: 0,
            data: {
              total: 2,
              rank_list: [
                { code: 'sh600519', name: '贵州茅台', stock_type: 'GP-A' },
                { code: 'sz000001', name: '平安银行', stock_type: 'GP-A' },
              ],
            },
          },
        };
      },
    });
    expect(requests[0]).toMatch(/^https:\/\/catalog\.test\/cgi\/cgi-bin\/rank\/hs\/getBoardRankList\?/);
    expect(symbols).toEqual([
      { ticker: '600519', description: '贵州茅台', type: 'stock', mintick: 0.01 },
      { ticker: '000001', description: '平安银行', type: 'stock', mintick: 0.01 },
    ]);
  });

  it('目录请求失败时分类器把 429 说成限速', () => {
    const venue = tencentVenue();
    expect(venue.classifyError!(Object.assign(new Error('x'), { status: 429 }))).toBe('rate-limited');
    expect(venue.classifyError!(Object.assign(new Error('x'), { status: 500 }))).toBe('upstream-error');
    expect(venue.classifyError!(new Error('别的东西'))).toBeUndefined();
  });
});

describe('不支持的周期', () => {
  it('直接调 request 时抛错(正常路径由 timeframes 先挡)', () => {
    expect(() => tencentVenue().request!({ ...dayQuery, timeframe: '240' }))
      .toThrow(/不支持周期 240/);
  });
});
