import { crc32, deflateSync } from 'node:zlib';
import { expect, it, vi } from 'vitest';
import type { DatasetProvider, EgressPort, HistoryQuery, InvestHostCtx, VenueManifest } from 'dsh-invest';
import { assertVenue } from 'dsh-invest/testing';
import { apply, baostockDatasets, baostockManifests, name } from '../src/index.ts';
import { BaoClient } from '../src/host/client.ts';

const SEP = '\x01';
const basic = 'code,code_name,ipoDate,outDate,type,status';
const stocks = [
  ['sh.600000', '浦发银行', '1999-11-10', '', '1', '1'],
  ['sz.000001', '平安银行', '1991-04-03', '', '1', '1'],
  ['sh.000001', '上证指数', '', '', '2', '1'],
  ['sh.600001', '邯郸钢铁', '1998-01-22', '2009-12-29', '1', '0'],
];

function packet(type: string, parts: string[]) {
  const body = Buffer.from(parts.join(SEP));
  const payload = type === '96' ? deflateSync(body) : body;
  const header = Buffer.from(['00.9.10', type, String(payload.length).padStart(10, '0')].join(SEP));
  return Buffer.concat([header, payload, Buffer.from(SEP + '123<![CDATA[]]>\n')]);
}

/** 验证完整出站帧，响应分割在包头、正文和尾标记内部。 */
function fixture(data: (method: string, page: number) => string[][], blocked = false) {
  const checksums: number[] = [];
  const calls: string[][] = [];
  const close = vi.fn();
  const openTcp = vi.fn(async (host: string, port: number) => {
    expect([host, port]).toEqual(['public-api.baostock.com', 10030]);
    const chunks: Buffer[] = [];
    return {
      close,
      send(bytes: Uint8Array) {
        const frame = Buffer.from(bytes).toString();
        const request = frame.slice(0, frame.lastIndexOf(SEP));
        expect(frame).toBe(request + SEP + String(crc32(request)) + '\n');
        const [version, type, length] = request.slice(0, 21).split(SEP);
        expect(version).toBe('00.9.40');
        expect(Number(length)).toBe(request.length - 21);
        const parts = request.slice(21).split(SEP);
        const [method, user, page, size, ...args] = parts;
        checksums.push(crc32(request));
        calls.push(parts);
        let reply: Buffer;
        if (blocked) reply = packet('04', ['10001011', '访问受限']);
        else if (type === '00' || type === '02') {
          reply = packet(type === '00' ? '01' : '03', ['0', 'ok', method!, user!]);
        } else {
          const records = data(method!, Number(page));
          const tail = type === '45' ? [...args, basic]
            : type === '33' ? [...args, 'calendar_date,is_trading_day'] : args;
          reply = packet(String(Number(type) + 1), [
            '0', 'ok', method!, user!, page!, size!, JSON.stringify({ record: records }), ...tail,
          ]);
        }
        chunks.push(reply.subarray(0, 7), reply.subarray(7, 24), reply.subarray(24, -5), reply.subarray(-5));
      },
      async receive() {
        const chunk = chunks.shift();
        if (!chunk) throw new Error('unexpected read');
        return chunk;
      },
    };
  });
  const port: EgressPort = { fetchJson: async () => { throw new Error('unexpected HTTP'); }, openTcp };
  return { port, openTcp, close, calls, checksums };
}

function query(timeframe = '1d', adjust: 'none' | 'qfq' | 'hfq' = 'none'): HistoryQuery {
  return {
    series: { venue: 'baostock.sh.stock', family: 'stock', symbol: '600000.SH', timeframe, adjust } as HistoryQuery['series'],
    from: Date.UTC(2025, 0, 1), to: Date.UTC(2025, 0, 31),
  };
}

it('宿主注册两个合法 venue 与两个数据集，卸载时撤销', () => {
  const dispose = vi.fn();
  const venues: VenueManifest[] = [];
  const datasets: DatasetProvider[] = [];
  const cleanups: (() => void)[] = [];
  apply({
    invest: {
      provideVenues(rows: VenueManifest[]) { venues.push(...rows); return dispose; },
      provideDatasets(rows: DatasetProvider[]) { datasets.push(...rows); return dispose; },
    },
    effect(register: () => () => void) { cleanups.push(register()); },
  } as unknown as InvestHostCtx);
  expect(venues.map(v => v.id)).toEqual(['baostock.sh.stock', 'baostock.sz.stock']);
  for (const venue of venues) assertVenue(venue);
  expect(datasets.map(d => d.id)).toEqual(['baostock:stock-basic', 'baostock:trade-dates']);
  expect([...venues, ...datasets].every(row => row.plugin === name)).toBe(true);
  cleanups.reverse().forEach(fn => fn());
  expect(dispose).toHaveBeenCalledTimes(2);
});

it('沪深目录共用全量分页结果，排除指数和退市股票，保留六位代码', async () => {
  const { port, calls, openTcp, close, checksums } = fixture((_, page) => page === 1 ? Array(2000).fill(stocks[0]) : stocks);
  const listed = await Promise.all(baostockManifests().map(m => m.facets.catalog!.list('stock', port)));
  expect(listed).toMatchObject([[{ ticker: '600000', description: '浦发银行' }], [{ ticker: '000001' }]]);
  expect(calls.map(row => row[0])).toEqual(['login', 'query_stock_basic', 'query_stock_basic', 'logout']);
  expect(checksums[1]).toBe(1475972960);
  expect(calls[2]?.slice(2)).toEqual(['2', '2000', '', '']);
  expect(openTcp).toHaveBeenCalledTimes(1);
  expect(close).toHaveBeenCalledTimes(1);
});

it('日线过滤停牌，按时间排序、去重、裁尾，量转手，额保留元', async () => {
  const daily = (day: string, close: string, status = '1') =>
    ['2025-01-' + day, 'sh.600000', '10', '12', '9', close, '12300', '123000', status];
  const { port, calls, checksums } = fixture(() => [daily('03', '11'), daily('02', '10'), daily('03', '12'), daily('06', '', '0')]);
  const page = await baostockManifests()[0]!.facets.history!.fetch({ ...query('1d', 'qfq'), limit: 1 }, port);
  // 同参数调用官方 0.9.4 客户端，在 send_msg 之前截取的匿名登录与日线请求校验值。
  expect(checksums.slice(0, 2)).toEqual([1790200140, 1845246046]);
  expect(calls[1]?.slice(4)).toEqual(['sh.600000', 'date,code,open,high,low,close,volume,amount,tradestatus',
    '2025-01-01', '2025-01-31', 'd', '2']);
  expect(page.bars).toEqual([{ eventTime: Date.UTC(2025, 0, 3), open: 10, high: 12, low: 9, close: 12, volume: 123, amount: 123000 }]);
});

it.each([['5m', '5', '0935'], ['15m', '15', '0945'], ['30m', '30', '1000'], ['1h', '60', '1030']])(
  '%s 按北京时间收盘时刻还原开盘，按毫秒裁窗', async (tf, freq, time) => {
    const { port, calls } = fixture(() => ['02', '03'].map(day => [
      '2025-01-' + day, '202501' + day + time + '00000', 'sh.600000', '10', '12', '9', '11', '100', '1000',
    ]));
    const from = Date.UTC(2025, 0, 2, 1, 31);
    const page = await baostockManifests()[0]!.facets.history!.fetch({ ...query(tf, 'hfq'), from }, port);
    expect(page.bars.map(b => b.eventTime)).toEqual([Date.UTC(2025, 0, 3, 1, 30)]);
    expect(calls[1]?.slice(-2)).toEqual([freq, '1']);
  },
);

it.each([['1w', 6], ['1M', 1]] as const)('%s 归到周期起点', async (tf, day) => {
  const { port, calls } = fixture(() => [['2025-01-10', 'sh.600000', '10', '12', '9', '11', '100', '1000']]);
  const page = await baostockManifests()[0]!.facets.history!.fetch(query(tf), port);
  expect(page.bars[0]?.eventTime).toBe(Date.UTC(2025, 0, day));
  expect(calls[1]?.at(-1)).toBe('3');
});

it('上游空页、损坏的行和不覆盖的请求分开处理', async () => {
  const history = baostockManifests()[0]!.facets.history!;
  const { port, openTcp } = fixture(() => []);
  await expect(history.fetch(query('1m'), port)).rejects.toMatchObject({ code: 'not-covered' });
  await expect(history.fetch({ ...query(), series: { ...query().series, symbol: 'sh.000001' } }, port))
    .rejects.toMatchObject({ code: 'not-covered' });
  expect(openTcp).not.toHaveBeenCalled();
  expect(await history.fetch(query(), port)).toEqual({ bars: [] });
  const broken = fixture(() => [['bad']]);
  await expect(history.fetch(query(), broken.port)).rejects.toMatchObject({ code: 'upstream-error' });
  expect(broken.close).toHaveBeenCalledOnce();
});

it('证券资料包含退市日期，交易日历保留休市日，两个数据集串行执行', async () => {
  const { port, calls, checksums } = fixture(m => m === 'query_stock_basic' ? stocks : [['2025-01-01', '0'], ['2025-01-02', '1']]);
  const [info, calendar] = baostockDatasets();
  const ctx = { port, signal: new AbortController().signal };
  const [basicData, dates] = await Promise.all([
    info!.read({ ...ctx, params: { ticker: 'sh600001' } }),
    calendar!.read({ ...ctx, params: { start: '2025-01-01', end: '2025-01-02' } }),
  ]);
  expect(basicData).toMatchObject({ rows: [{ listed: false, outDate: '2009-12-29' }] });
  expect(checksums[4]).toBe(275099250);
  expect(dates).toEqual({ rows: [{ date: '2025-01-01', trading: false }, { date: '2025-01-02', trading: true }] });
  expect(calls.map(row => row[0])).toEqual(['login', 'query_stock_basic', 'logout', 'login', 'query_trade_dates', 'logout']);
  await expect(calendar!.read({ ...ctx, params: { start: '2025-02-29', end: '2025-03-01' } })).rejects.toMatchObject({ code: 'bad-args' });
  await expect(info!.read({ ...ctx, params: { ticker: '600000\nother' } })).rejects.toMatchObject({ code: 'bad-args' });
});

it('访问受限时关闭连接，并拦住已排队的其它请求', async () => {
  const client = new BaoClient();
  const { port, openTcp, close } = fixture(() => [], true);
  const outcomes = await Promise.allSettled(baostockManifests(client).map(m => m.facets.catalog!.list('stock', { ...port, fetchJson: vi.fn() })));
  for (const result of outcomes) expect(result).toMatchObject({ status: 'rejected', reason: { code: 'rate-limited' } });
  expect(openTcp).toHaveBeenCalledOnce();
  expect(close).toHaveBeenCalledOnce();
});

it('复用同一日期窗口的盘后行情，切换复权或工作区则重新查询', async () => {
  const history = baostockManifests()[0]!.facets.history!;
  const { port, openTcp } = fixture(() => []);
  await Promise.all([history.fetch(query(), port), history.fetch({ ...query(), limit: 10 }, port)]);
  await history.fetch(query(), port);
  expect(openTcp).toHaveBeenCalledTimes(1);
  await history.fetch(query('1d', 'hfq'), port);
  await history.fetch(query(), { ...port, fetchJson: vi.fn() });
  expect(openTcp).toHaveBeenCalledTimes(3);
});

it('取消的 dataset 在排队期间不会再登录', async () => {
  const { port, openTcp } = fixture(() => []);
  const controller = new AbortController();
  const pending = baostockDatasets()[0]!.read({ port, signal: controller.signal, params: {} });
  controller.abort();
  await expect(pending).rejects.toMatchObject({ name: 'AbortError' });
  expect(openTcp).not.toHaveBeenCalled();
});

it('冷却期间的本地重试不会延长一小时的暂停时间', async () => {
  vi.useFakeTimers();
  try {
    const info = baostockDatasets()[0]!;
    const ctx = { params: {}, signal: new AbortController().signal };
    const limited = fixture(() => [], true);
    const recovered = fixture(() => stocks);
    await expect(info.read({ ...ctx, port: limited.port })).rejects.toMatchObject({ code: 'rate-limited' });
    vi.advanceTimersByTime(3_599_000);
    await expect(info.read({ ...ctx, port: recovered.port })).rejects.toMatchObject({ code: 'rate-limited' });
    expect(recovered.openTcp).not.toHaveBeenCalled();
    vi.advanceTimersByTime(1_000);
    await expect(info.read({ ...ctx, port: recovered.port })).resolves.toHaveProperty('rows');
  } finally { vi.useRealTimers(); }
});
