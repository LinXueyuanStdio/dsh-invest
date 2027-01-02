import { expect, it, vi } from 'vitest';
import type { DatasetReadContext } from 'dsh-invest';
import { signalPrices } from '../src/host/signal-prices.ts';

function fixture(body: (url: string) => unknown) {
  let now = 0;
  let status = 200;
  const fetchJson = vi.fn(async (url: string) => ({ status, body: await body(url) }));
  const datasets = signalPrices(() => now);
  const read = (symbol: string, signal = new AbortController().signal) =>
    datasets[symbol === 'daily' ? 2 : 1]!.read({
      signal, params: symbol === 'daily' ? {} : { symbol }, port: { fetchJson },
    } as unknown as DatasetReadContext);
  return { read, fetchJson, advance(ms: number) { now += ms; }, respond(code: number) { status = code; } };
}

const jsonp = (rows: unknown) => 'var _dsh=(' + JSON.stringify(rows) + ');';
const bar = (day: string, amount?: number) => ({ day, open: 1, close: 1.2, high: 1.5, low: 1, amount });

it('保留外盘整场跨夜时刻，第一行跳过额外的表头字段', async () => {
  const f = fixture(() => jsonp({ minLine_1d: [
    ['2026-01-06', '13001', 'sgxq', '', '17:00', '13000', '0', '0', '12900', '2026-01-05 17:00:00'],
    ['00:01', '13002', '3', '0', '13000', '2026-01-06 00:01:00'],
  ] }));
  expect(await f.read('a50')).toEqual({ symbol: 'a50', points: [
    { date: '2026-01-05 17:00', value: 13000 }, { date: '2026-01-06 00:01', value: 13002 },
  ] });
  expect(f.fetchJson.mock.calls[0]![0]).toContain('symbol=CHA50CFD');
});

it('国债期货只取最新交易日，人民币次日凌晨属于前一交易时段，同一分钟以最后值为准', async () => {
  const f = fixture(() => jsonp([
    { d: '2026-01-05 02:59:00', c: '6.8' }, { d: '2026-01-05 09:31:00', c: '6.9' },
    { d: '2026-01-06 00:01:00', c: '7.1' }, { d: '2026-01-06 00:01:00', c: '7.2' },
  ]));
  const last = { date: '2026-01-06 00:01', value: 7.2 };
  expect(await f.read('USDCNY')).toMatchObject({ points: [{ date: '2026-01-05 09:31', value: 6.9 }, last] });
  expect(await f.read('ts')).toMatchObject({ points: [last] });
  expect(f.fetchJson.mock.calls[1]![0]).toContain('symbol=TS0&type=1');
});

it('指数和逆回购按北京时间取最近交易日，日线使用独立周期', async () => {
  const f = fixture(url => url.includes('scale=240') ? [bar('2026-01-05')] : [
    bar('2026-01-05 15:00:00'), bar('2026-01-06 09:31:00'),
  ]);
  for (const symbol of ['000001', '000016', '399296', 'GC001']) {
    expect(await f.read(symbol)).toEqual({ symbol, points: [{ date: '2026-01-06 09:31', value: 1.2 }] });
  }
  expect(await f.read('daily')).toEqual({ symbol: 'GC001', points: [{ date: '2026-01-05', close: 1.2 }] });
  expect(f.fetchJson.mock.calls.at(-1)![0]).toContain('symbol=sh204001&scale=240');
});

it('成交额分别累计后取交集，缺失、无共同交易日不能算成零', async () => {
  const f = fixture(url => [
    bar('2026-01-05 15:00:00', 999), bar('2026-01-06 09:31:00', 1),
    ...(url.includes('sh000001') ? [bar('2026-01-06 09:32:00', 2)] : []), bar('2026-01-06 09:33:00', 3),
  ]);
  expect(await f.read('turnover')).toMatchObject({ points: [
    { date: '2026-01-06 09:31', value: 2 }, { date: '2026-01-06 09:33', value: 10 },
  ] });
  expect(f.fetchJson.mock.calls.map(([url]) => new URL(url).searchParams.get('symbol'))).toEqual(['sh000001', 'sz399106']);
  await expect(fixture(() => [bar('2026-01-06 09:31:00')]).read('turnover')).rejects.toThrow();
  await expect(fixture(url => [bar(url.includes('sh000001') ? '2026-01-06 09:31:00' : '2026-01-05 09:31:00', 2)])
    .read('turnover')).rejects.toThrow();
});

it('拒绝非法代码、已取消和坏数据，同主机 429 后冷却', async () => {
  const f = fixture(() => jsonp([{ d: '2026-01-06 09:31:00', c: '-' }]));
  await expect(f.read('other')).rejects.toMatchObject({ code: 'bad-args' });
  await expect(f.read('t', AbortSignal.abort())).rejects.toThrow();
  expect(f.fetchJson).not.toHaveBeenCalled();
  await expect(f.read('t')).rejects.toThrow();
  f.respond(429);
  await expect(f.read('ym')).rejects.toThrow();
  await expect(f.read('ts')).rejects.toMatchObject({ code: 'rate-limited' });
  expect(f.fetchJson).toHaveBeenCalledTimes(2);
  f.advance(60_000);
  await expect(f.read('ts')).rejects.toThrow();
  expect(f.fetchJson).toHaveBeenCalledTimes(3);
});

it('同主机最多五个在途，每五秒八次，超过时不排队', async () => {
  const f = fixture(() => [bar('2026-01-06 09:31:00')]);
  const reads = Array.from({ length: 5 }, () => f.read('000001'));
  await expect(f.read('GC001')).rejects.toMatchObject({ code: 'rate-limited' });
  await Promise.all(reads);
  for (let i = 0; i < 3; i++) await f.read('GC001');
  await expect(f.read('daily')).rejects.toMatchObject({ code: 'rate-limited' });
  expect(f.fetchJson).toHaveBeenCalledTimes(8);
  f.advance(5000);
  await f.read('000001');
  expect(f.fetchJson).toHaveBeenCalledTimes(9);
});
