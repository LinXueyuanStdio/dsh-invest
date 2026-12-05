import { describe, expect, it, vi } from 'vitest';
import { deflateRawSync } from 'node:zlib';
import {
  archiveKlinesUrl,
  fetchArchiveKlines,
  monthsBetween,
  parseKlinesCsv,
  unzipSingle,
  utcMonthOf,
} from '../src/host/binance-archive.ts';

function zipOf(name: string, data: Uint8Array, deflate: boolean): Uint8Array {
  const nameBytes = new TextEncoder().encode(name);
  const payload = new Uint8Array(deflate ? deflateRawSync(data) : data);
  const method = deflate ? 8 : 0;
  const local = new Uint8Array(30 + nameBytes.length + payload.length);
  const lv = new DataView(local.buffer);
  lv.setUint32(0, 0x04034b50, true);
  lv.setUint16(4, 20, true);
  lv.setUint16(8, method, true);
  lv.setUint32(18, payload.length, true);
  lv.setUint32(22, payload.length, true);
  lv.setUint16(26, nameBytes.length, true);
  local.set(nameBytes, 30);
  local.set(payload, 30 + nameBytes.length);
  const central = new Uint8Array(46 + nameBytes.length);
  const cv = new DataView(central.buffer);
  cv.setUint32(0, 0x02014b50, true);
  cv.setUint16(4, 20, true);
  cv.setUint16(6, 20, true);
  cv.setUint16(10, method, true);
  cv.setUint32(20, payload.length, true);
  cv.setUint32(24, payload.length, true);
  cv.setUint16(28, nameBytes.length, true);
  cv.setUint32(42, 0, true);
  central.set(nameBytes, 46);
  const eocd = new Uint8Array(22);
  const ev = new DataView(eocd.buffer);
  ev.setUint32(0, 0x06054b50, true);
  ev.setUint16(8, 1, true);
  ev.setUint16(10, 1, true);
  ev.setUint32(12, central.length, true);
  ev.setUint32(16, local.length, true);
  const out = new Uint8Array(local.length + central.length + 22);
  out.set(local);
  out.set(central, local.length);
  out.set(eocd, local.length + central.length);
  return out;
}

const CSV = [
  'open_time,open,high,low,close,volume,close_time,quote_volume,count,taker_base,taker_quote,ignore',
  '1704067200000,42000,43000,41000,42500,10,1704153599999,425000,100,5,212500,0',
  '1704153600000,42500,43500,42000,43000,12,1704239999999,516000,110,6,258000,0',
  '',
].join('\n');

describe('binance archive', () => {
  it('URL 按市场/周期/月', () => {
    expect(archiveKlinesUrl('spot', 'BTCUSDT', '1d', '2024-01'))
      .toBe('https://data.binance.vision/data/spot/monthly/klines/BTCUSDT/1d/BTCUSDT-1d-2024-01.zip');
    expect(archiveKlinesUrl('um', 'BTCUSDT', '1h', '2024-02'))
      .toBe('https://data.binance.vision/data/futures/um/monthly/klines/BTCUSDT/1h/BTCUSDT-1h-2024-02.zip');
    expect(archiveKlinesUrl('cm', 'BTCUSD_PERP', '4h', '2024-03'))
      .toBe('https://data.binance.vision/data/futures/cm/monthly/klines/BTCUSD_PERP/4h/BTCUSD_PERP-4h-2024-03.zip');
  });

  it('UTC 月份与跨月列表', () => {
    expect(utcMonthOf(Date.UTC(2024, 0, 31, 23, 59))).toBe('2024-01');
    expect(monthsBetween(Date.UTC(2023, 11, 5), Date.UTC(2024, 1, 1))).toEqual(['2023-12', '2024-01', '2024-02']);
  });

  it('CSV 跳过表头与空行', () => {
    const bars = parseKlinesCsv(CSV);
    expect(bars.map((bar) => bar.eventTime)).toEqual([1704067200000, 1704153600000]);
    expect(parseKlinesCsv('')).toEqual([]);
  });

  it('ZIP store 与 deflate 都能解出原 CSV', () => {
    const raw = new TextEncoder().encode(CSV);
    for (const deflate of [false, true]) {
      const bytes = zipOf('BTCUSDT-1d-2024-01.csv', raw, deflate);
      expect(new TextDecoder().decode(unzipSingle(bytes))).toBe(CSV);
    }
  });

  it('按 UTC 月并发取归档，404 的月份跳过，过滤窗口', async () => {
    const http = vi.fn(async (url: string) => {
      if (url.includes('2023-12')) return { status: 404, body: undefined };
      return { status: 200, body: undefined, bytes: zipOf('x.csv', new TextEncoder().encode(CSV), true) };
    });
    const bars = await fetchArchiveKlines(http, {
      market: 'spot', symbol: 'BTCUSDT', tf: '1d',
      from: Date.UTC(2023, 11, 20), to: Date.UTC(2024, 0, 10), clock: Date.UTC(2024, 5, 1),
    });
    expect(http).toHaveBeenCalledTimes(2);
    expect(bars.map((bar) => bar.eventTime)).toEqual([1704067200000, 1704153600000]);
  });
});
