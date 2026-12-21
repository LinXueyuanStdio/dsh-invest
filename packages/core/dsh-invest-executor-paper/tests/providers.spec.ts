/** 走真实 manifest 和宿主投影，行情与账户都用隔离的测试数据。 */
import { expect, it, vi } from 'vitest';
import type { ExecutorScope, OrderIntent, PaperBarQuery, TradingAccount, VenueManifest } from 'dsh-invest';
import type { CashPaperExecutor } from '../src/index.ts';
import { projectExecution } from '../../../dsh-invest/src/host/invest/execution.ts';
import { TdxDays } from '../../../../integrations/dsh-invest-provider-tdx/src/host/days.ts';
import { alpacaManifests } from '../../../../integrations/dsh-invest-provider-alpaca/src/shared/manifest.ts';
import { ecbManifests } from '../../../../integrations/dsh-invest-provider-ecb/src/shared/manifest.ts';
import { finnhubManifests } from '../../../../integrations/dsh-invest-provider-finnhub/src/shared/manifest.ts';
import { fortytwoManifests } from '../../../../integrations/dsh-invest-provider-fortytwo/src/shared/manifest.ts';
import { futuManifests } from '../../../../integrations/dsh-invest-provider-futu/src/shared/manifest.ts';
import { jpxManifests } from '../../../../integrations/dsh-invest-provider-jpx/src/shared/manifest.ts';
import { kalshiManifests } from '../../../../integrations/dsh-invest-provider-kalshi/src/shared/manifest.ts';
import { klineShareManifests } from '../../../../integrations/dsh-invest-provider-klineshare/src/shared/manifest.ts';
import { krxManifests } from '../../../../integrations/dsh-invest-provider-krx/src/shared/manifest.ts';
import { nseManifests } from '../../../../integrations/dsh-invest-provider-nse/src/shared/manifest.ts';
import { polygonManifests } from '../../../../integrations/dsh-invest-provider-polygon/src/shared/manifest.ts';
import { sinaManifests } from '../../../../integrations/dsh-invest-provider-sina/src/shared/manifest.ts';
import { tdxVenue } from '../../../../integrations/dsh-invest-provider-tdx/src/shared/manifest.ts';
import { tickDbManifests } from '../../../../integrations/dsh-invest-provider-tickdb/src/shared/manifest.ts';
import { tiingoManifests } from '../../../../integrations/dsh-invest-provider-tiingo/src/shared/manifest.ts';
import { tushareManifests } from '../../../../integrations/dsh-invest-provider-tushare/src/shared/manifest.ts';
import { twelveManifests } from '../../../../integrations/dsh-invest-provider-twelvedata/src/shared/manifest.ts';
import { twseManifests } from '../../../../integrations/dsh-invest-provider-twse/src/shared/manifest.ts';
import { yahooManifests } from '../../../../integrations/dsh-invest-provider-yahoo/src/shared/manifest.ts';

const blocked = async (): Promise<never> => { throw new Error('unexpected network access'); };
const auth = { headers: () => undefined, resolve: blocked, refName: () => '' };
const gate = { take: blocked };
const manifests: readonly VenueManifest[] = [
  ...alpacaManifests({ auth }), ...ecbManifests(), ...finnhubManifests({ auth: {} }),
  ...fortytwoManifests(), ...futuManifests(), ...jpxManifests(), ...kalshiManifests(),
  ...klineShareManifests(auth), ...krxManifests(), ...nseManifests(), ...polygonManifests({ auth, gate }),
  ...sinaManifests(), tdxVenue({ days: new TdxDays({ now: () => 0 }) }), ...tickDbManifests(auth),
  ...tiingoManifests({ auth, gate }), ...tushareManifests(), ...twelveManifests({ auth, gate }),
  ...twseManifests(), ...yahooManifests(),
];
const factories = manifests.flatMap((m) => m.facets.execution ? projectExecution(m, m.facets.execution) : []);
const outcome = '0x38d8ca35d8662b2c6c94199497d787c93aa34fee.2';
const cases: [venue: string, market: string, currency: string, ticker: string, normalized?: string][] = [
  ['alpaca', 'stock', 'USD', 'aapl', 'AAPL'],
  ['ecb.fx', 'fx', 'USD', 'EURUSD'],
  ['finnhub', 'stock', 'USD', 'AAPL'],
  ['finnhub.crypto', 'spot', 'USDT', 'BTCUSDT', 'BINANCE:BTCUSDT'],
  ['finnhub.forex', 'fx', 'USD', 'EUR_USD', 'OANDA:EUR_USD'],
  ['fortytwo', 'prediction', 'USDT', outcome],
  ['futu.hk', 'stock', 'HKD', '700.HK'],
  ['futu.us', 'stock', 'USD', 'AAPL.US'],
  ['futu.sh', 'stock', 'CNY', '600519.SH'],
  ['futu.sz', 'stock', 'CNY', '000001.SZ'],
  ['jpx', 'stock', 'JPY', '7203.T', '7203'],
  ['kalshi', 'prediction', 'USD', 'KXBTCD-26NOV2817-T58999.99'],
  ['klineshare', 'stock', 'CNY', '600519.SS'],
  ['klineshare', 'etf', 'CNY', '510300.SS'],
  ['krx', 'stock', 'KRW', '005930'],
  ['nse', 'stock', 'INR', 'INFY.NS', 'INFY'],
  ['polygon', 'stock', 'USD', 'AAPL'],
  ['sina.cn', 'stock', 'CNY', 'sh600519'],
  ['sina.cn.etf', 'etf', 'CNY', 'sh510300'],
  ['tdx', 'stock', 'CNY', '600519'],
  ['tickdb', 'stock', 'CNY', '600519.SH'],
  ['tiingo', 'stock', 'USD', 'AAPL'],
  ['tiingo.fx', 'fx', 'USD', 'EUR/USD', 'EURUSD'],
  ['tushare.sh.stock', 'stock', 'CNY', '600519.SH', '600519'],
  ['tushare.sz.stock', 'stock', 'CNY', '000001'],
  ['tushare.bj.stock', 'stock', 'CNY', '920982'],
  ['twelvedata', 'stock', 'USD', 'AAPL'],
  ['twelvedata.fx', 'fx', 'USD', 'EURUSD'],
  ['twse', 'stock', 'TWD', '2330'],
  ['yahoo.us', 'stock', 'USD', 'AAPL'],
  ['yahoo.hk', 'stock', 'HKD', 'hk00700', '0700.HK'],
  ['yahoo.cn', 'stock', 'CNY', 'sh600519', '600519.SS'],
  ['yahoo.jp', 'stock', 'JPY', '7203.T'],
  ['yahoo.kr', 'stock', 'KRW', '005930.KS'],
  ['yahoo.tw', 'stock', 'TWD', '2330.TW'],
  ['yahoo.in', 'stock', 'INR', 'INFY.NS'],
];

function setup(venue: string, market: string, ticker: string, price = 10, open = true) {
  const id = `paper:${venue}:${market}`;
  const factory = factories.find((f) => f.id === id)!;
  const bar = vi.fn(async (_query: PaperBarQuery) => ({
    at: 100, open: price, high: price, low: price, close: price,
  }));
  let now = 100;
  function advance(close: number) {
    now += 86_400_000;
    bar.mockResolvedValue({ at: now, open: close, high: close, low: close, close });
  }
  const scope: ExecutorScope = {
    root: '.', now: () => now, egress: blocked,
    credentialStore: () => { throw new Error('unexpected credentials'); },
    paper: { bar, instrument: async () => undefined, funding: async () => [], session: async () => ({ open }) },
  };
  const account: TradingAccount = {
    id: 'a', label: 'paper', executorId: id, mode: 'paper', balance: 100_000,
    defaultRiskRuleId: 'full-access', createdAt: 1, updatedAt: 1,
  };
  const intent: OrderIntent = {
    clientOrderId: 'c', executorSessionId: 's', accountId: 'a', basis: 'test',
    instrument: { venue, market, ticker }, side: 'buy', type: 'market', qty: 1000, referencePrice: price * 1.01,
  };
  const executor = factory.create(scope) as CashPaperExecutor;
  return { id, factory, scope, executor, bar, account, intent, advance };
}

it('只投影已声明的模拟盘，排除指数、连续期货和真实交易模式', () => {
  expect(factories.map((f) => f.id).sort()).toEqual(cases.map(([v, m]) => `paper:${v}:${m}`).sort());
  for (const { facets: { execution } } of manifests) {
    if (!execution) continue;
    expect(execution.credential).toEqual([]);
    expect(execution.adapter).toBeUndefined();
    expect(execution.caps.modes).toEqual(['paper']);
  }
});

it.each(cases)('%s / %s 用本市场行情成交并恢复持仓', async (venue, market, currency, ticker, normalized) => {
  const price = venue === 'kalshi' ? 0.5 : 10;
  const { id, factory, executor, bar, scope, account, intent } = setup(venue, market, ticker, price);
  expect(executor).toMatchObject({ id, venue, marketType: market, mode: 'paper', settleCurrency: currency });
  await expect(executor.place(intent, account)).resolves.toMatchObject({ price, qty: 1000 });
  const query = { venue, marketType: market, ticker: normalized ?? ticker };
  expect(bar).toHaveBeenCalledWith(expect.objectContaining(query));
  const restored = factory.create(scope);
  restored.restoreState!('s', executor.readState!('s'));
  bar.mockClear();
  expect((await restored.snapshotExecutorSession!(account, 's')).positions).toMatchObject([{ qty: 1000, markPrice: price }]);
  expect(bar).toHaveBeenCalledWith(expect.objectContaining(query));
});

it.each([
  ['klineshare', 'stock', '510300.SS'], ['klineshare', 'etf', '600519.SS'],
  ['futu.sh', 'stock', '000001.SZ'], ['tushare.sh.stock', 'stock', '000001'],
  ['tickdb', 'stock', '000001.SH'], ['klineshare', 'stock', '000001.SS'],
  ['klineshare', 'etf', '510300.SZ'], ['sina.cn', 'stock', 'sz399001'],
  ['sina.cn', 'stock', 'sh000001'], ['yahoo.cn', 'stock', '000001.SS'],
  ['finnhub.crypto', 'spot', 'ETHBTC'], ['finnhub.forex', 'fx', 'USD_JPY'],
  ['tiingo.fx', 'fx', 'EURGBP'], ['twelvedata.fx', 'fx', 'USDJPY'], ['ecb.fx', 'fx', 'EURJPY'],
])('%s / %s 拒绝不适用的 %s', async (venue, market, ticker) => {
  const { executor, intent, account, bar } = setup(venue, market, ticker);
  await expect(executor.place(intent, account)).rejects.toMatchObject({ code: 'not-covered' });
  expect(bar).not.toHaveBeenCalled();
});

it('闭市拒绝市价单，限价单可以挂单、撤单', async () => {
  const { executor, intent, account } = setup('alpaca', 'stock', 'AAPL', 10, false);
  await expect(executor.place(intent, account)).rejects.toMatchObject({ code: 'rejected' });
  await executor.place({ ...intent, type: 'limit', limitPrice: 10 }, account);
  expect(await executor.openOrders!(account)).toHaveLength(1);
  expect(await executor.cancel!(account, 'c')).toBe(true);
  expect(await executor.openOrders!(account)).toHaveLength(0);
});

it('概率价格上限也适用于限价单，异常行情不能按委托参考价成交', async () => {
  const { executor, intent, account } = setup('kalshi', 'prediction', 'KXBTCD-26NOV2817-T58999.99', 1.1);
  await expect(executor.place({ ...intent, type: 'limit', limitPrice: 1.1 }, account)).rejects.toThrow('price-out-of-range');
  await expect(executor.place({ ...intent, type: 'market', referencePrice: 0.5 }, account)).rejects.toMatchObject({ code: 'not-covered' });
});

it('A 股按手数和 T+1 校验，跨境 ETF 可当日卖出', async () => {
  const stock = setup('klineshare', 'stock', '600519.SS');
  const etf = setup('klineshare', 'etf', '513100.SS');
  await expect(stock.executor.place({ ...stock.intent, qty: 1 }, stock.account)).rejects.toThrow('order-lot-size');
  for (const { executor, intent, account } of [stock, etf]) {
    await executor.place(intent, account);
  }
  const sell = { side: 'sell', clientOrderId: 'sell' } as const;
  await expect(stock.executor.place({ ...stock.intent, ...sell }, stock.account)).rejects.toMatchObject({ code: 'rejected' });
  await expect(etf.executor.place({ ...etf.intent, ...sell }, etf.account)).resolves.toMatchObject({ side: 'sell' });
});

it('日线源固定周期，分钟源拒绝上一交易日的行情', async () => {
  for (const [venue, ticker] of [['tdx', '600519'], ['sina.cn', 'sh600519']] as const) {
    const { factory, scope, intent, account, bar } = setup(venue, 'stock', ticker);
    const executor = factory.create({
      ...scope, now: () => 86_400_000,
      paper: { ...scope.paper!, session: async () => ({ open: true, start: 86_400_000 }) },
    });
    if (venue === 'tdx') {
      await expect(executor.place(intent, account)).resolves.toMatchObject({ price: 10 });
      expect(bar).toHaveBeenCalledWith(expect.objectContaining({ timeframe: '1d' }));
    } else {
      await expect(executor.place(intent, account)).rejects.toThrow('no-recent-trade');
    }
  }
});

it('不接受错误的结构化身份，工厂也不能创建实盘执行器', async () => {
  const { executor, intent, account, scope, bar } = setup('klineshare', 'stock', '600519.SS');
  for (const changed of [{ venue: 'tickdb' }, { market: 'etf' }]) {
    const instrument = { ...intent.instrument, ...changed };
    await expect(executor.place({ ...intent, instrument }, account)).rejects.toMatchObject({ code: 'not-covered' });
  }
  expect(bar).not.toHaveBeenCalled();
  const execution = manifests.find((m) => m.id === 'klineshare')!.facets.execution!;
  expect(() => execution.createIn!('live', 'stock', scope)).toThrow();
  expect(() => execution.createIn!('paper', 'spot', scope)).toThrow();
});

// 独立手算 1000 份的四笔费用。买入价 20、19，卖出价 21、20。
// 另列 1000 份、单价 10 的买卖费用，覆盖最低佣金。概率合约按 1/40 缩放价格。
function expectedFees(currency: string, market: string) {
  if (currency === 'HKD') return [26, 24.7, 27.3, 26, 15, 15] as const;
  if (currency !== 'CNY') return [0, 0, 0, 0, 0, 0] as const;
  return market === 'etf' ? [6, 5.7, 6.3, 6, 5, 5] as const : [6.2, 5.89, 17.01, 16.2, 5.1, 10.1] as const;
}

it.each(cases)('%s / %s 逐笔核对加仓、减仓、清仓的成本、费用、损益与权益', async (venue, market, currency, ticker) => {
  const scale = venue === 'kalshi' ? 1 / 40 : 1;
  const { executor, account, intent, advance } = setup(venue, market, ticker, 20 * scale);
  const fees = expectedFees(currency, market);
  let cash = 100_000;
  let paid = 0;
  for (const [i, price, side, held, avg, realized] of [
    [0, 20, 'buy', 1000, 20, 0],
    [1, 19, 'buy', 2000, 19.5, 0],
    [2, 21, 'sell', 1000, 19.5, 1500],
    [3, 20, 'sell', 0, 0, 2000],
  ] as const) {
    const mark = price * scale;
    advance(mark);
    const fill = await executor.place({ ...intent, type: 'market', referencePrice: mark, clientOrderId: String(i), side }, account);
    if ('resting' in fill) throw new Error('expected an immediate fill');
    expect(fill).toMatchObject({ side, price: mark, qty: 1000, notional: mark * 1000 });
    expect(fill.feeNotional ?? 0).toBeCloseTo(fees[i], 8);
    cash += (side === 'sell' ? 1 : -1) * mark * 1000 - fees[i];
    paid += fees[i];
    const snapshot = await executor.snapshotExecutorSession(account, 's');
    expect(snapshot.cash).toBeCloseTo(cash, 8);
    expect(snapshot.availableCash).toBeCloseTo(cash, 8);
    expect(snapshot.fees).toBeCloseTo(paid, 8);
    expect(snapshot.realizedPnl).toBeCloseTo(realized * scale, 8);
    expect(snapshot.equity).toBeCloseTo(cash + held * mark, 8);
    expect(snapshot.positions).toHaveLength(held ? 1 : 0);
    if (held) {
      expect(snapshot.positions[0]?.qty).toBe(held);
      expect(snapshot.positions[0]?.avgPrice).toBeCloseTo(avg * scale, 8);
    }
  }
});

it.each(cases)('%s / %s 限价买卖的冻结、恢复、成交与终态', async (venue, market, currency, ticker) => {
  const unit = venue === 'kalshi' ? 0.025 : 1;
  const { executor, factory, scope, account, intent, advance } = setup(venue, market, ticker, 10.5 * unit);
  const [, , , , buyFee, sellFee] = expectedFees(currency, market);
  const notional = 10000 * unit;
  const buy = await executor.place({ ...intent, type: 'limit', limitPrice: 10 * unit }, account);
  if (!('resting' in buy)) throw new Error('expected a resting buy');
  const restored = factory.create(scope) as CashPaperExecutor;
  restored.restoreState('s', structuredClone(executor.readState('s')));
  const pending = await restored.snapshotExecutorSession(account, 's');
  expect(pending.cash).toBe(100_000);
  expect(pending.availableCash).toBeCloseTo(100_000 - notional - buyFee, 8);
  advance(10 * unit);
  const bought = await restored.orderStatus(account, buy);
  expect(bought).toMatchObject({ status: 'filled', filledQty: 1000, filledNotional: notional });
  expect(bought.feeNotional ?? 0).toBeCloseTo(buyFee, 8);
  expect(await restored.orderStatus(account, buy)).toEqual(bought);
  advance(9.8 * unit);
  const sell = await restored.place({
    ...intent, clientOrderId: 'close', side: 'sell', type: 'limit', limitPrice: 10 * unit,
  }, account);
  if (!('resting' in sell)) throw new Error('expected a resting sell');
  const frozen = await restored.snapshotExecutorSession(account, 's');
  expect(frozen.positions[0]).toMatchObject({ sellableQty: 0, frozenQty: 1000 });
  await expect(restored.place({ ...intent, clientOrderId: 'oversell', side: 'sell' }, account)).rejects.toThrow('insufficient-position');
  advance(10 * unit);
  const sold = await restored.orderStatus(account, sell);
  expect(sold).toMatchObject({ status: 'filled', filledQty: 1000, filledNotional: notional });
  expect(sold.feeNotional ?? 0).toBeCloseTo(sellFee, 8);
  const after = await restored.snapshotExecutorSession(account, 's');
  expect(after.positions).toEqual([]);
  expect(after.availableCash).toBeCloseTo(100_000 - buyFee - sellFee, 8);
  expect(after.equity).toBeCloseTo(after.availableCash, 8);
  expect(await restored.cancel(account, 'close')).toBe(false);
  expect(await restored.orderStatus(account, sell)).toEqual(sold);
});

it.each(cases)('%s / %s 重复撤单不解冻另一笔买单，超额下单不改变余额', async (venue, market, currency, ticker) => {
  const unit = venue === 'kalshi' ? 0.025 : 1;
  const { executor, account, intent } = setup(venue, market, ticker, 10.5 * unit);
  const buy = { ...intent, type: 'limit' as const, limitPrice: 10 * unit };
  await executor.place(buy, account);
  await executor.place({ ...buy, clientOrderId: 'other' }, account);
  expect(await executor.cancel(account, 'c')).toBe(true);
  expect(await executor.cancel(account, 'c')).toBe(false);
  const expected = 100_000 - 10_000 * unit - expectedFees(currency, market)[4];
  const snapshot = () => executor.snapshotExecutorSession(account, 's');
  expect((await snapshot()).availableCash).toBeCloseTo(expected, 8);
  await expect(executor.place({ ...buy, clientOrderId: 'excess', qty: 10_000 / unit }, account)).rejects.toThrow('insufficient-funds');
  expect((await snapshot()).availableCash).toBeCloseTo(expected, 8);
  expect(await executor.cancel(account, 'other')).toBe(true);
  expect((await snapshot()).availableCash).toBe(100_000);
});

it.each(cases)('%s / %s 撤销卖单只释放该单持仓，另一笔穿价按更优价格成交', async (venue, market, currency, ticker) => {
  const unit = venue === 'kalshi' ? 0.025 : 1;
  const { executor, account, intent, advance } = setup(venue, market, ticker, 20 * unit);
  await executor.place({ ...intent, qty: 2000 }, account);
  advance(20 * unit);
  const sell = { ...intent, side: 'sell' as const, type: 'limit' as const, limitPrice: 20.5 * unit };
  await executor.place({ ...sell, clientOrderId: 'first' }, account);
  const second = await executor.place({ ...sell, clientOrderId: 'second' }, account);
  if (!('resting' in second)) throw new Error('expected a resting sell');
  expect(await executor.cancel(account, 'first')).toBe(true);
  expect(await executor.cancel(account, 'first')).toBe(false);
  const snapshot = () => executor.snapshotExecutorSession(account, 's');
  expect((await snapshot()).positions[0]).toMatchObject({ sellableQty: 1000, frozenQty: 1000 });
  advance(21 * unit);
  const filled = await executor.orderStatus(account, second);
  expect(filled).toMatchObject({ status: 'filled', filledQty: 1000, filledNotional: 21000 * unit });
  const [buyFee, , sellFee] = expectedFees(currency, market);
  const after = await snapshot();
  expect(after.cash).toBeCloseTo(100_000 - 19_000 * unit - 2 * buyFee - sellFee, 8);
  expect(after.positions[0]).toMatchObject({ qty: 1000, sellableQty: 1000, frozenQty: 0 });
  expect(after.realizedPnl).toBeCloseTo(1000 * unit, 8);
});

it('加密现货按 1e-8 步长成交，拒绝小于一步及非整步的数量', async () => {
  const { executor, account, intent } = setup('finnhub.crypto', 'spot', 'BTCUSDT', 50000);
  for (const qty of [1e-18, 0.000000015]) {
    await expect(executor.place({ ...intent, qty }, account)).rejects.toThrow('order-lot-size');
  }
  const fill = await executor.place({ ...intent, qty: 0.12345678 }, account);
  if ('resting' in fill) throw new Error('expected an immediate fill');
  expect(fill.notional).toBeCloseTo(6172.839, 8);
  expect((await executor.snapshotExecutorSession(account, 's')).cash).toBeCloseTo(93827.161, 8);
});
