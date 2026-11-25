import { describe, expect, it } from 'vitest';
import { chartUrl, retentionMsOf } from '../src/host/url.ts';

const DAY = 86_400_000;

describe('retentionMsOf', () => {
  it('按上游保留期给档位', () => {
    expect(retentionMsOf('1m')).toBe(7 * DAY);
    expect(retentionMsOf('5m')).toBe(60 * DAY);
    expect(retentionMsOf('60m')).toBe(60 * DAY);
    expect(retentionMsOf('1d')).toBeUndefined();
  });
});

describe('chartUrl', () => {
  const to = Date.UTC(2026, 10, 25, 12);

  it('把窗口夹进保留期，右端 +1s', () => {
    const url = new URL(chartUrl({ symbol: '600519.SS', timeframe: '1m', from: to - 30 * DAY, to }));
    expect(url.origin).toBe('https://query1.finance.yahoo.com');
    expect(url.pathname).toBe('/v8/finance/chart/600519.SS');
    expect(url.searchParams.get('interval')).toBe('1m');
    expect(Number(url.searchParams.get('period1'))).toBe(Math.floor((to - 7 * DAY) / 1000));
    expect(Number(url.searchParams.get('period2'))).toBe(Math.floor((to + 1000) / 1000));
    expect(url.searchParams.get('includePrePost')).toBe('false');
  });

  it('短窗口不夹', () => {
    const url = new URL(chartUrl({ symbol: 'AAPL', timeframe: '5m', from: to - DAY, to }));
    expect(Number(url.searchParams.get('period1'))).toBe(Math.floor((to - DAY) / 1000));
  });

  it('日线不夹起点', () => {
    const from = Date.UTC(2000, 0, 1);
    const url = new URL(chartUrl({ symbol: 'AAPL', timeframe: '1d', from, to }));
    expect(Number(url.searchParams.get('period1'))).toBe(Math.floor(from / 1000));
  });

  it('符号里的特殊字符要编码', () => {
    const url = chartUrl({ symbol: '^GSPC', timeframe: '1d', from: to - DAY, to });
    expect(url).toContain('chart/%5EGSPC');
  });
});
