import { expect, it, vi } from 'vitest';
import { createDatasetGate } from '../src/host/dataset-http.ts';
import { instrumentDatasets } from '../src/host/instrument-context.ts';
import { usdmMarketDataset } from '../src/host/usdm-market.ts';
import sample from './fixtures/tsla-usdm.json';

const symbol = { venue: 'binance', market: 'linear-usdt', ticker: 'TSLA/USDT:USDT' };
// Binance public API responses, 2027-01-01, restricted to TSLAUSDT and two settlements.
const contract = sample.exchangeInfo.symbols[0]!;
const [first, second] = sample.brackets.data.brackets[0]!.riskBrackets;
function table(riskBrackets: unknown[]) {
  return { data: { brackets: [{ symbol: 'TSLAUSDT', updateTime: 1787119105343, riskBrackets }] } };
}

function fixture() {
  let now = 0;
  const responses: Record<string, unknown> = {
    ...sample,
    exchangeInfo: { symbols: [contract, { ...contract, symbol: 'DELISTED', status: 'SETTLING' },
      { ...contract, symbol: 'BTCUSDT', contractType: 'PERPETUAL' }] },
  };
  const fetchJson = vi.fn(async (url: string) => ({ status: 200, body: responses[new URL(url).pathname.split('/').pop()!] }));
  const clock = () => now;
  const datasets = instrumentDatasets(clock).map(createDatasetGate(clock, async ms => { now += ms; }));
  const get = (id: string) => datasets.find(item => item.id === 'binance:' + id)!;
  const ctx = { port: { fetchJson }, signal: new AbortController().signal, params: {} };
  return {
    ctx, responses, fetchJson, clock, advance: (ms: number) => { now += ms; },
    index: (workspace?: string) => get('underlyings').read({ ...ctx, workspace }),
    read: (sections: string[], params = {}, signal = ctx.signal) =>
      get('instrument-context').read({ ...ctx, params: { instrument: symbol, sections, ...params }, signal }),
  };
}

it('TradFi 搜索与合约规格合并同一工作区的在途读取，测试网与主网行情也识别 TradFi 永续', async () => {
  const f = fixture();
  const [list, context] = await Promise.all([f.index(), f.read(['specification', 'underlying'])]);
  expect(list).toMatchObject({ items: [{ instrument: symbol, underlyingType: 'EQUITY', baseAsset: 'TSLA' }] });
  expect(context).toMatchObject({
    specification: { available: true, tickSize: 0.01, minQty: 0.01, minNotional: 5, maxQty: 20000, marketMaxQty: 2000 },
    underlying: { tradFi: true, underlyingType: 'EQUITY', underlyingSubType: ['TradFi'] },
  });
  await f.read(['underlying'], { instrument: { ...symbol, ticker: 'BTCUSDT' } });
  expect(f.fetchJson).toHaveBeenCalledTimes(1);
  await f.index('other');
  f.advance(60_000);
  await f.index();
  expect(f.fetchJson).toHaveBeenCalledTimes(3);
  for (const testnet of [false, true]) {
    await expect(usdmMarketDataset(testnet).read({ ...f.ctx, params: { kind: 'instruments' } }))
      .resolves.toMatchObject({ items: expect.arrayContaining([expect.objectContaining({ ticker: 'TSLAUSDT', perpetual: true })]) });
  }
});

it('名义价值取右闭档，第二档扣除速算额，超杠杆与缺少账户时不编造结果', async () => {
  const f = fixture();
  await expect(f.read(['leverage', 'margin'], { notional: 150000, leverage: 25 })).resolves.toMatchObject({
    leverage: { available: true, selectedTier: { maxLeverage: 25 }, updateTime: 1787119105343 },
    margin: { initialMargin: 6000, maintenanceMargin: 3000, liquidationPrice: { available: false } },
  });
  await expect(f.read(['margin'], { notional: 180000, leverage: 10, side: 'sell' })).resolves.toMatchObject({
    margin: { available: true, initialMargin: 18000, maintenanceMargin: 3750, selectedTier: { maxLeverage: 20 }, side: 'sell' },
  });
  await expect(f.read(['margin'], { notional: 180000, leverage: 21 })).resolves.toMatchObject({
    margin: { available: false, reason: 'leverage-exceeds-tier' },
  });
  await expect(f.read(['margin'], { notional: 100000001 })).resolves.toMatchObject({ margin: { reason: 'notional-out-of-range' } });
  await expect(f.read(['margin'])).resolves.toMatchObject({ margin: { reason: 'notional-required' } });
  expect(f.fetchJson).toHaveBeenCalledTimes(1);
});

it('参考费率和实际结算独立保留时间与零费率，缺失调整公告不推测周期', async () => {
  const f = fixture();
  await expect(f.read(['funding'], { limit: 2 })).resolves.toMatchObject({
    funding: {
      reference: { available: true, rate: 0, time: 1798808497445, nextFundingTime: 1798819200000, markPrice: 394.94751733, indexPrice: 394.85029251 },
      settlements: { items: [{ time: 1798790400001, rate: 0, markPrice: 394.55665031 }, { time: 1798761600001, rate: 0 }] },
      terms: { intervalHours: 8, floor: -0.02, cap: 0.02 },
    },
  });
  expect(f.fetchJson.mock.calls.map(([url]) => url)).toContain('https://fapi.binance.com/fapi/v1/fundingRate?symbol=TSLAUSDT&limit=2');
  f.advance(60_000);
  f.responses.fundingInfo = [];
  f.responses.premiumIndex = { symbol: 'WRONG', time: 500, nextFundingTime: 600, lastFundingRate: '1' };
  await expect(f.read(['funding'])).resolves.toMatchObject({
    funding: { available: true, reference: { available: false }, settlements: { available: true },
      terms: { available: false, reason: 'no-published-adjustment' } },
  });
});

it('档位失败不影响规格，冷却期不拨号，畸形或缺失的档位不采用默认值', async () => {
  const f = fixture();
  f.fetchJson.mockResolvedValueOnce({ status: 429, body: {} });
  await expect(f.read(['leverage', 'specification'])).resolves.toMatchObject({
    leverage: { available: false, reason: 'rate-limited' }, specification: { available: true },
  });
  await expect(f.read(['margin'])).resolves.toMatchObject({ margin: { reason: 'rate-limited' } });
  expect(f.fetchJson).toHaveBeenCalledTimes(2);
  f.advance(30_000);
  f.responses.brackets = table([second]);
  await expect(f.read(['leverage'])).resolves.toMatchObject({ leverage: { available: false } });
  f.advance(60_000);
  f.responses.brackets = table([{ ...first, cumFastMaintenanceAmount: undefined }]);
  await expect(f.read(['margin'], { notional: 100 })).resolves.toMatchObject({
    margin: { initialMargin: { reason: 'leverage-required' }, maintenanceMargin: { reason: 'maintenance-amount-missing' } },
  });
});

it('非法参数、未覆盖的市场与取消信号都不出站', async () => {
  const f = fixture();
  for (const params of [{ instrument: { ...symbol, venue: 'other' } }, { instrument: { ...symbol, ticker: 'TSLA/USDT:BTC' } }, { unknown: 0 }, { sections: ['unknown'] },
    { limit: 1001 }, { notional: -1 }, { leverage: 1.5 }, { side: 'short' }]) {
    await expect(f.read(['funding'], params)).rejects.toMatchObject({ code: 'bad-args' });
  }
  await expect(f.read(['funding'], { instrument: { ...symbol, market: 'spot' } })).resolves.toMatchObject({
    funding: { available: false, reason: 'unsupported-market' },
  });
  await expect(f.read(['funding'], {}, AbortSignal.abort())).rejects.toMatchObject({ name: 'AbortError' });
  expect(f.fetchJson).not.toHaveBeenCalled();
});

it('同源数据缺项分别标记，空清单有别于格式错误', async () => {
  const f = fixture();
  f.responses.exchangeInfo = {};
  await expect(f.index()).rejects.toThrow();
  f.responses.exchangeInfo = { symbols: [] };
  f.responses.brackets = { data: { brackets: [] } };
  f.responses.fundingRate = [];
  await expect(f.index()).resolves.toEqual({ items: [] });
  await expect(f.read(['specification', 'leverage', 'funding'], { limit: 1000 })).resolves.toMatchObject({
    specification: { reason: 'perpetual-not-found' },
    leverage: { reason: 'no-public-brackets' },
    funding: { reference: { available: true }, settlements: { available: false, reason: 'no-settlements' } },
  });
});

it('共享请求进行中取消单个调用者，不把取消变成业务缺项', async () => {
  const f = fixture();
  const controller = new AbortController();
  const cancelled = f.read(['underlying'], {}, controller.signal);
  const active = f.index();
  controller.abort();
  await expect(cancelled).rejects.toMatchObject({ name: 'AbortError' });
  await expect(active).resolves.toMatchObject({ items: [{ instrument: symbol }] });
  expect(f.fetchJson).toHaveBeenCalledTimes(1);
});

it('批量标的第六次查费率时已等待本地滑窗，参考与结算仍分别可读', async () => {
  const f = fixture();
  for (let i = 0; i < 6; i++) {
    await expect(f.read(['funding'], { limit: 2 })).resolves.toMatchObject({
      funding: { reference: { available: true }, settlements: { available: true } },
    });
  }
  expect(f.clock()).toBe(5000);
  expect(f.fetchJson.mock.calls.filter(([url]) => url.includes('/fundingRate?'))).toHaveLength(6);
});
