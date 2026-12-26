import { fixture, stocks } from './fixture.ts';
import { expect, it, vi } from 'vitest';
import type { HistoryQuery, InvestHostCtx } from 'dsh-invest';
import { assertVenue } from 'dsh-invest/testing';
import { apply, baostockDatasets, baostockManifests, name } from '../src/index.ts';
import { createInvestRuntime } from '../../../packages/dsh-invest/src/host/invest/runtime.ts';
import { createVenueRegistry } from '../../../packages/dsh-invest/src/host/lake/venues/registry.ts';
import { createLakeVenueService } from '../../../packages/dsh-invest/src/host/lake/venues/service.ts';
import { MARKET_SCENES } from '../../../packages/dsh-invest-market/src/shared/scenes.ts';
import { BaoClient } from '../src/host/client.ts';

function query(timeframe = '1d', adjust: 'none' | 'qfq' | 'hfq' = 'none'): HistoryQuery {
  return {
    series: { venue: 'baostock.sh.stock', family: 'stock', symbol: '600000.SH', timeframe, adjust } as HistoryQuery['series'],
    from: Date.UTC(2025, 0, 1), to: Date.UTC(2025, 0, 31),
  };
}

it('核心注册表挂载沪深两市、湖、模拟盘、数据集和场景，卸载时逐项撤销', () => {
  const registry = createVenueRegistry();
  const lake = createLakeVenueService(registry, () => undefined);
  const detach = vi.fn();
  const invest = createInvestRuntime({
    lakeSink: factory => lake.registerMany!(factory),
    executorSink: () => detach,
    catalogSink: () => detach,
  });
  for (const scene of MARKET_SCENES) invest.provideScene(scene);
  const cleanups: (() => void)[] = [];
  apply({
    invest,
    effect(register: () => () => void) { cleanups.push(register()); },
  } as unknown as InvestHostCtx);
  expect(invest.ids()).toEqual(['baostock.sh.stock', 'baostock.sz.stock']);
  for (const venue of baostockManifests()) {
    assertVenue(venue);
    expect(registry.get(venue.id, 'stock')).toHaveProperty('timeframes', ['1d']);
  }
  expect(invest.datasets()).toHaveLength(25);
  const sources = invest.scenes().flatMap(scene => scene.candidates);
  expect(sources).toHaveLength(6);
  for (const source of sources) expect(invest.datasetOf(source)?.plugin).toBe(name);
  expect(invest.stats().detailProviders).toBe(2);
  cleanups.reverse().forEach(fn => fn());
  expect(detach).toHaveBeenCalledTimes(4);
  expect(invest.ids()).toEqual([]);
  expect(invest.datasets()).toEqual([]);
  expect(invest.scenes().flatMap(scene => scene.candidates)).toEqual([]);
  expect(registry.get('baostock.sh.stock', 'stock')).toBeUndefined();
  invest.dispose();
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

it('证券资料包含退市日期，交易日历保留休市日，数据集和场景绑定串行执行', async () => {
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
